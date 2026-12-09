from concurrent.futures import ThreadPoolExecutor
from typing import Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.agents.graph import execute_matching_pipeline
from app.agents.image_agent import (
    cosine_similarity,
    extract_gemini_vision_labels,
    generate_image_embedding,
    get_image_capabilities,
)
from app.agents.location_agent import haversine_km
from app.core.database import get_supabase_admin
from app.core.privacy import normalize_match_explanation, serialize_found_item, serialize_lost_item
from app.core.security import AuthenticatedUser, get_current_user, require_roles, write_audit_log
from app.models.schemas import BadMatchReportRequest, MatchRunRequest, MatchingWeightsUpdate

router = APIRouter(prefix="/api/matching", tags=["AI Matching & Multi-Agent Engine"])


def _attach_found_images(sb, rows: list) -> list:
    if not rows:
        return rows
    ids = [r["id"] for r in rows]
    imgs = (
        sb.table("item_images")
        .select("id, item_id, storage_path")
        .eq("item_type", "found")
        .in_("item_id", ids)
        .execute()
        .data
        or []
    )
    def _sign(img: dict) -> tuple[dict, str]:
        try:
            signed = sb.storage.from_("item-images").create_signed_url(img["storage_path"], 3600)
            return img, (signed.get("signedURL") or signed.get("signedUrl") or "")
        except Exception:
            return img, ""

    by_id: dict = {}
    if imgs:
        with ThreadPoolExecutor(max_workers=6) as pool:
            for img, url in pool.map(_sign, imgs):
                by_id.setdefault(img["item_id"], []).append({"id": img["id"], "url": url})
    for r in rows:
        r["images"] = by_id.get(r["id"], [])
    return rows


@router.post("/run")
def trigger_matching(payload: MatchRunRequest, user: AuthenticatedUser = Depends(get_current_user)):
    try:
        return execute_matching_pipeline(payload.item_type, payload.item_id, f"manual_trigger_by_{user.role}")
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/list")
def list_potential_matches(
    mine_only: bool = True,
    include_resolved: bool = False,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    if mine_only or user.role not in ("institution_admin", "super_admin"):
        with ThreadPoolExecutor(max_workers=2) as pool:
            my_lost_f = pool.submit(
                lambda: sb.table("lost_items").select("id").eq("user_id", user.id).execute().data or []
            )
            my_found_f = pool.submit(
                lambda: sb.table("found_items").select("id").eq("finder_id", user.id).execute().data or []
            )
            my_lost_ids = [r["id"] for r in my_lost_f.result()]
            my_found_ids = [r["id"] for r in my_found_f.result()]

        matches = []
        if my_lost_ids or my_found_ids:
            with ThreadPoolExecutor(max_workers=2) as pool:
                m1 = (
                    pool.submit(
                        lambda: sb.table("potential_matches")
                        .select("*")
                        .in_("lost_item_id", my_lost_ids)
                        .order("overall_score", desc=True)
                        .limit(80)
                        .execute()
                        .data
                        or []
                    )
                    if my_lost_ids
                    else None
                )
                m2 = (
                    pool.submit(
                        lambda: sb.table("potential_matches")
                        .select("*")
                        .in_("found_item_id", my_found_ids)
                        .order("overall_score", desc=True)
                        .limit(80)
                        .execute()
                        .data
                        or []
                    )
                    if my_found_ids
                    else None
                )
                if m1:
                    matches.extend(m1.result())
                if m2:
                    seen = {m["id"] for m in matches}
                    matches.extend([m for m in m2.result() if m["id"] not in seen])
            matches.sort(key=lambda m: m.get("overall_score", 0), reverse=True)
    else:
        matches = (
            sb.table("potential_matches")
            .select("*")
            .order("overall_score", desc=True)
            .limit(80)
            .execute()
            .data
            or []
        )

    if not matches:
        return []

    lost_ids = list({m["lost_item_id"] for m in matches})
    found_ids = list({m["found_item_id"] for m in matches})

    lost_rows = (
        sb.table("lost_items")
        .select("id, report_code, user_id, institution_id, item_name, category, brand, colour, location_name, lost_date, status")
        .in_("id", lost_ids)
        .execute()
        .data
        or []
    )
    found_rows = (
        sb.table("found_items")
        .select(
            "id, found_code, finder_id, institution_id, item_name, category, brand, colour, "
            "description, distinguishing_marks, location_name, building_or_zone, found_date, "
            "found_time_approx, latitude, longitude, status, handover_preference, custody_location, "
            "additional_info, ai_extracted_attributes"
        )
        .in_("id", found_ids)
        .execute()
        .data
        or []
    )
    _attach_found_images(sb, found_rows)

    approved_claims = (
        sb.table("ownership_claims")
        .select("found_item_id")
        .eq("claimant_id", user.id)
        .eq("status", "approved")
        .in_("found_item_id", found_ids)
        .execute()
        .data
        or []
    )
    verified_found_ids = {c["found_item_id"] for c in approved_claims}

    lost_map = {r["id"]: r for r in lost_rows}
    found_map = {r["id"]: r for r in found_rows}
    inst_rows = sb.table("institutions").select("id, name, city").execute().data or []
    inst_map = {i["id"]: i for i in inst_rows}

    enriched = []
    for m in matches:
        if m.get("status") == "dismissed":
            continue
        l_item = lost_map.get(m["lost_item_id"])
        f_item = found_map.get(m["found_item_id"])
        if not l_item or not f_item:
            continue
        if not include_resolved and (
            l_item.get("status") in ("successfully_recovered", "closed")
            or f_item.get("status") in ("successfully_recovered", "closed")
        ):
            continue
        is_owner_or_finder = l_item["user_id"] == user.id or f_item["finder_id"] == user.id
        is_admin = user.role == "super_admin" or (
            user.role == "institution_admin"
            and user.primary_institution_id in (l_item["institution_id"], f_item["institution_id"])
        )
        if mine_only and not (is_owner_or_finder or is_admin):
            continue

        is_verified_owner = f_item["id"] in verified_found_ids
        is_finder = f_item["finder_id"] == user.id
        can_see_custody = is_verified_owner or is_finder or is_admin
        finder_name = ""
        if can_see_custody and f_item.get("finder_id"):
            prof = sb.table("profiles").select("full_name").eq("id", f_item["finder_id"]).limit(1).execute().data
            finder_name = prof[0]["full_name"] if prof else ""

        safe_found = serialize_found_item(
            f_item,
            viewer_is_finder=is_finder,
            viewer_is_admin=is_admin,
            viewer_is_verified_owner=is_verified_owner,
            institution=inst_map.get(f_item.get("institution_id")),
            finder_display_name=finder_name,
        )
        safe_lost = serialize_lost_item(
            l_item,
            viewer_is_owner=(l_item.get("user_id") == user.id),
            viewer_is_admin=is_admin,
        )
        enriched.append({
            **m,
            "explanation": normalize_match_explanation(m.get("explanation", ""), m.get("overall_score", 0.0)),
            "details_unlocked": True,
            "is_verified_owner": is_verified_owner,
            "lost_item": safe_lost,
            "found_item": safe_found,
        })
    return enriched


@router.get("/by-location")
def list_found_items_by_lost_location(
    lost_item_id: Optional[str] = None,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Return all open found items in the same institution/location as the user's lost report(s)."""
    sb = get_supabase_admin()
    lq = (
        sb.table("lost_items")
        .select("id, report_code, item_name, category, institution_id, location_name, building_or_zone, latitude, longitude")
        .eq("user_id", user.id)
        .not_.in_("status", ["successfully_recovered", "closed"])
    )
    if lost_item_id:
        lq = lq.eq("id", lost_item_id)
    my_lost = lq.order("created_at", desc=True).limit(10).execute().data or []
    if not my_lost:
        return []

    inst_ids = list({l["institution_id"] for l in my_lost if l.get("institution_id")})
    fq = (
        sb.table("found_items")
        .select(
            "id, found_code, finder_id, institution_id, item_name, category, brand, colour, description, "
            "distinguishing_marks, found_date, found_time_approx, location_name, building_or_zone, "
            "latitude, longitude, handover_preference, custody_location, additional_info, ai_extracted_attributes, status"
        )
        .not_.in_("status", ["successfully_recovered", "closed"])
        .order("created_at", desc=True)
        .limit(120)
    )
    all_found = fq.execute().data or []
    _attach_found_images(sb, all_found)

    # Fetch institution names
    inst_rows = sb.table("institutions").select("id, name, city").execute().data or []
    inst_map = {i["id"]: i for i in inst_rows}

    approved_claims = (
        sb.table("ownership_claims")
        .select("found_item_id")
        .eq("claimant_id", user.id)
        .eq("status", "approved")
        .execute()
        .data
        or []
    )
    verified_found_ids = {c["found_item_id"] for c in approved_claims}

    # Fetch any calculated match scores for this user's lost items
    lost_ids = [l["id"] for l in my_lost]
    match_rows = (
        sb.table("potential_matches")
        .select("lost_item_id, found_item_id, overall_score, match_tier, status")
        .in_("lost_item_id", lost_ids)
        .execute()
        .data
        or []
    )
    score_map = {(m["lost_item_id"], m["found_item_id"]): m for m in match_rows if m.get("status") != "dismissed"}

    grouped = []
    for l in my_lost:
        l_tokens = {w for w in f"{l.get('location_name', '')} {l.get('building_or_zone', '')}".lower().split() if len(w) > 2}
        nearby_items = []
        for f in all_found:
            same_inst = f.get("institution_id") == l.get("institution_id")
            f_tokens = {w for w in f"{f.get('location_name', '')} {f.get('building_or_zone', '')}".lower().split() if len(w) > 2}
            text_overlap = bool(l_tokens & f_tokens)
            dist_km = None
            if l.get("latitude") is not None and l.get("longitude") is not None and f.get("latitude") is not None and f.get("longitude") is not None:
                dist_km = round(haversine_km(float(l["latitude"]), float(l["longitude"]), float(f["latitude"]), float(f["longitude"])), 3)
            within_radius = dist_km is not None and dist_km <= 2.0

            if same_inst or text_overlap or within_radius or f.get("institution_id") in inst_ids:
                m_info = score_map.get((l["id"], f["id"]))
                is_finder = f.get("finder_id") == user.id
                is_admin = user.role == "super_admin" or (
                    user.role == "institution_admin" and user.primary_institution_id == f.get("institution_id")
                )
                is_verified = f["id"] in verified_found_ids
                safe_item = serialize_found_item(
                    {
                        **f,
                        "distance_km": dist_km,
                        "same_institution": same_inst,
                        "match_score": m_info["overall_score"] if m_info else None,
                        "match_tier": m_info["match_tier"] if m_info else None,
                    },
                    viewer_is_finder=is_finder,
                    viewer_is_admin=is_admin,
                    viewer_is_verified_owner=is_verified,
                    institution=inst_map.get(f.get("institution_id")),
                )
                nearby_items.append(safe_item)
        nearby_items.sort(
            key=lambda x: (
                -(x["match_score"] or 0.0),
                0 if x["same_institution"] else 1,
                x["distance_km"] if x["distance_km"] is not None else 9999.0,
            )
        )
        grouped.append({"lost_item": l, "found_items": nearby_items})
    return grouped


@router.post("/{match_id}/report-bad")
def report_bad_match(
    match_id: str,
    payload: BadMatchReportRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Allow lost-item owner, finder, or authorized staff to report and dismiss an incorrect AI match."""
    sb = get_supabase_admin()
    m_res = sb.table("potential_matches").select("*").eq("id", match_id).limit(1).execute()
    if not m_res.data:
        raise HTTPException(status_code=404, detail="Match not found.")
    match_row = m_res.data[0]

    l_res = sb.table("lost_items").select("id, user_id, institution_id, status").eq("id", match_row["lost_item_id"]).limit(1).execute()
    f_res = sb.table("found_items").select("id, finder_id, institution_id, status").eq("id", match_row["found_item_id"]).limit(1).execute()
    l_item = l_res.data[0] if l_res.data else {}
    f_item = f_res.data[0] if f_res.data else {}

    is_participant = l_item.get("user_id") == user.id or f_item.get("finder_id") == user.id
    is_admin = user.role == "super_admin" or (
        user.role == "institution_admin"
        and user.primary_institution_id in (l_item.get("institution_id"), f_item.get("institution_id"))
    )
    if not (is_participant or is_admin):
        raise HTTPException(status_code=403, detail="Only involved users or authorized staff can report a bad match.")

    now_iso = datetime.now(timezone.utc).isoformat()
    sb.table("potential_matches").update(
        {"status": "dismissed", "reviewed_by": user.id, "reviewed_at": now_iso}
    ).eq("id", match_id).execute()

    if l_item.get("status") == "potential_match_identified":
        sb.table("lost_items").update({"status": "searching_for_match"}).eq("id", l_item["id"]).execute()
    if f_item.get("status") == "potential_match_identified":
        sb.table("found_items").update({"status": "searching_for_match"}).eq("id", f_item["id"]).execute()

    write_audit_log(
        user.id,
        "bad_match_reported",
        "potential_matches",
        match_id,
        l_item.get("institution_id") or f_item.get("institution_id"),
        {"reason": payload.reason.strip(), "reported_at": now_iso},
    )
    return {"dismissed": True, "match_id": match_id, "status": "dismissed"}


@router.post("/image-compare")
async def compare_uploaded_image_against_reports(
    target_pool: str = Form(default="found"),  # lost | found
    file: UploadFile = File(...),
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Compare an uploaded photo against stored item embeddings & visual color descriptors."""
    raw = await file.read()
    if len(raw) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 5MB limit.")

    query_emb, model_name, query_colors = generate_image_embedding(raw)
    query_labels = extract_gemini_vision_labels(raw, file.content_type or "image/jpeg")
    caps = get_image_capabilities()
    sb = get_supabase_admin()

    imgs = (
        sb.table("item_images")
        .select("item_id, storage_path, embedding, dominant_colors, detected_labels")
        .eq("item_type", target_pool)
        .limit(100)
        .execute()
        .data
        or []
    )

    query_top_colors = {c["color"] for c in query_colors[:2]}
    q_label_set = set(query_labels)
    scored = []
    for img in imgs:
        emb_sim = cosine_similarity(query_emb, img.get("embedding"))
        c_colors = img.get("dominant_colors") or []
        c_top = {c["color"] for c in c_colors[:2]}
        color_sim = len(query_top_colors & c_top) / max(len(query_top_colors | c_top), 1) if (query_top_colors and c_top) else 0.0
        c_labels = set(img.get("detected_labels") or [])
        label_sim = len(q_label_set & c_labels) / max(len(q_label_set | c_labels), 1) if (q_label_set and c_labels) else None

        if emb_sim is not None:
            score = emb_sim
            method = "openclip_embedding"
        elif label_sim is not None:
            score = min(1.0, label_sim * 0.70 + color_sim * 0.30)
            method = "gemini_vision_plus_opencv"
        elif caps["opencv_available"]:
            score = round(color_sim * 0.65, 4)
            method = "opencv_color_descriptor_only"
        else:
            score = None
            method = "unavailable"

        if score is not None and score >= 0.30:
            scored.append(
                {
                    "item_id": img["item_id"],
                    "visual_score": round(score, 4),
                    "method": method,
                    "dominant_colors": c_colors,
                    "storage_path": img["storage_path"],
                }
            )

    scored.sort(key=lambda x: x["visual_score"], reverse=True)
    top_ids = [s["item_id"] for s in scored[:12]]
    table = "found_items" if target_pool == "found" else "lost_items"
    items_map = {}
    inst_map = {}
    verified_found_ids: set[str] = set()
    if top_ids:
        rows = (
            sb.table(table)
            .select("*")
            .in_("id", top_ids)
            .execute()
            .data
            or []
        )
        items_map = {r["id"]: r for r in rows}
        inst_rows = sb.table("institutions").select("id, name, city").execute().data or []
        inst_map = {i["id"]: i for i in inst_rows}
        if target_pool == "found":
            appr = (
                sb.table("ownership_claims")
                .select("found_item_id")
                .eq("claimant_id", user.id)
                .eq("status", "approved")
                .in_("found_item_id", top_ids)
                .execute()
                .data
                or []
            )
            verified_found_ids = {c["found_item_id"] for c in appr}

    results = []
    for s in scored[:12]:
        item = items_map.get(s["item_id"])
        if item:
            url = ""
            try:
                signed = sb.storage.from_("item-images").create_signed_url(s["storage_path"], 3600)
                url = signed.get("signedURL") or signed.get("signedUrl") or ""
            except Exception:
                pass
            is_admin = user.role == "super_admin" or (
                user.role == "institution_admin" and user.primary_institution_id == item.get("institution_id")
            )
            if target_pool == "found":
                safe_item = serialize_found_item(
                    item,
                    viewer_is_finder=(item.get("finder_id") == user.id),
                    viewer_is_admin=is_admin,
                    viewer_is_verified_owner=(item.get("id") in verified_found_ids),
                    institution=inst_map.get(item.get("institution_id")),
                )
            else:
                safe_item = serialize_lost_item(
                    item,
                    viewer_is_owner=(item.get("user_id") == user.id),
                    viewer_is_admin=is_admin,
                )
            results.append({**s, "item": safe_item, "image_url": url})

    return {
        "capabilities": caps,
        "query_embedding_model": model_name,
        "query_dominant_colors": query_colors,
        "query_detected_labels": query_labels,
        "note": (
            "Visual similarity is computed via OpenCLIP ViT-B-32 embeddings."
            if caps["openclip_available"]
            else "Visual similarity is computed via Gemini Vision object/feature analysis + OpenCV colour descriptors."
            if caps.get("gemini_vision_available")
            else "Only OpenCV colour-descriptor comparison was performed (neither OpenCLIP nor Gemini Vision is configured)."
        ),
        "matches": results,
    }


@router.get("/agent-logs")
def get_agent_execution_logs(
    pipeline_run_id: Optional[str] = None,
    limit: int = 40,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    q = sb.table("agent_execution_logs").select("*").order("created_at", desc=True).limit(limit)
    if pipeline_run_id:
        q = q.eq("pipeline_run_id", pipeline_run_id)
    rows = q.execute().data or []
    if user.role in ("super_admin", "institution_admin"):
        return rows
    own_lost = {r["id"] for r in (sb.table("lost_items").select("id").eq("user_id", user.id).execute().data or [])}
    own_found = {r["id"] for r in (sb.table("found_items").select("id").eq("finder_id", user.id).execute().data or [])}
    own_ids = own_lost | own_found
    return [r for r in rows if r.get("item_id") in own_ids]


@router.get("/weights")
def get_matching_weights(institution_id: Optional[str] = None, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    res = sb.table("matching_weights_config").select("*").execute().data or []
    if institution_id:
        inst_cfg = next((w for w in res if w.get("institution_id") == institution_id), None)
        if inst_cfg:
            return inst_cfg
    return next((w for w in res if w.get("institution_id") is None), {})


@router.put("/weights")
def update_matching_weights(
    payload: MatchingWeightsUpdate,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    total = payload.image_weight + payload.description_weight + payload.attributes_weight + payload.location_weight + payload.datetime_weight
    if abs(total - 1.0) > 0.02:
        raise HTTPException(status_code=400, detail="Matching weights must sum to 1.0 (100%).")

    sb = get_supabase_admin()
    target_inst = payload.institution_id if user.role == "super_admin" else user.primary_institution_id
    data = {**payload.model_dump(), "institution_id": target_inst, "updated_by": user.id}
    if target_inst is None:
        existing = sb.table("matching_weights_config").select("id").is_("institution_id", "null").execute().data
        if existing:
            res = sb.table("matching_weights_config").update(data).eq("id", existing[0]["id"]).execute()
        else:
            res = sb.table("matching_weights_config").insert(data).execute()
    else:
        res = sb.table("matching_weights_config").upsert(data, on_conflict="institution_id").execute()
    write_audit_log(user.id, "matching_weights_updated", "matching_weights_config", target_inst or "global", target_inst)
    return res.data[0] if res.data else data
