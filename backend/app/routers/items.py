from concurrent.futures import ThreadPoolExecutor
import secrets
import uuid
from typing import Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile

from app.agents.graph import execute_matching_pipeline
from app.agents.image_agent import extract_gemini_vision_labels, generate_image_embedding
from app.core.config import get_settings
from app.core.database import get_supabase_admin
from app.core.privacy import scrub_public_text, serialize_found_item, serialize_lost_item
from app.core.security import AuthenticatedUser, get_current_user, write_audit_log
from app.models.schemas import FoundItemCreate, FoundItemUpdate, LostItemCreate, LostItemUpdate

router = APIRouter(prefix="/api", tags=["Lost & Found Items"])

ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}
_PUBLIC_TEXT_KEYS = (
    "item_name",
    "brand",
    "colour",
    "description",
    "distinguishing_marks",
    "location_name",
    "building_or_zone",
    "additional_info",
    "custody_location",
)


def _scrub_public_payload(data: dict) -> dict:
    for key in _PUBLIC_TEXT_KEYS:
        if key in data and isinstance(data[key], str):
            data[key] = scrub_public_text(data[key])
    return data


def _generate_code(prefix: str) -> str:
    return f"{prefix}-{secrets.token_hex(3).upper()}"


def _tokenize(text: str) -> set[str]:
    return {w for w in "".join(c if c.isalnum() else " " for c in (text or "").lower()).split() if len(w) >= 2}


def find_duplicate_candidates(
    sb,
    item_type: str,
    item_name: str,
    category: str,
    institution_id: str,
    location_name: str = "",
    brand: str = "",
    colour: str = "",
    exclude_id: Optional[str] = None,
) -> list[dict]:
    """Identify likely duplicate open reports of the same type."""
    table = "lost_items" if item_type == "lost" else "found_items"
    code_col = "report_code" if item_type == "lost" else "found_code"
    date_col = "lost_date" if item_type == "lost" else "found_date"
    rows = (
        sb.table(table)
        .select(f"id, {code_col}, item_name, category, brand, colour, location_name, {date_col}, status, institution_id")
        .eq("institution_id", institution_id)
        .order("created_at", desc=True)
        .limit(60)
        .execute()
        .data
        or []
    )
    target_tokens = _tokenize(f"{item_name} {brand} {colour} {location_name}")
    if not target_tokens:
        return []

    warnings = []
    for r in rows:
        if exclude_id and r.get("id") == exclude_id:
            continue
        if r.get("status") in ("closed", "successfully_recovered"):
            continue
        if category and (r.get("category") or "").lower() != category.lower():
            continue
        cand_tokens = _tokenize(
            f"{r.get('item_name', '')} {r.get('brand', '')} {r.get('colour', '')} {r.get('location_name', '')}"
        )
        if not cand_tokens:
            continue
        overlap = len(target_tokens & cand_tokens) / max(1, len(target_tokens | cand_tokens))
        if brand and (r.get("brand") or "").lower() == brand.lower():
            overlap = min(1.0, overlap + 0.15)
        if colour and (r.get("colour") or "").lower() == colour.lower():
            overlap = min(1.0, overlap + 0.1)
        if overlap >= 0.42:
            warnings.append(
                {
                    "id": r["id"],
                    "code": r.get(code_col, ""),
                    "item_name": r.get("item_name", ""),
                    "location_name": r.get("location_name", ""),
                    "date": r.get(date_col, ""),
                    "status": r.get("status", ""),
                    "similarity": round(overlap, 2),
                }
            )
    warnings.sort(key=lambda w: w["similarity"], reverse=True)
    return warnings[:5]


def _attach_signed_images(sb, item_type: str, rows: list) -> list:
    if not rows:
        return rows
    ids = [r["id"] for r in rows]
    imgs = (
        sb.table("item_images")
        .select("id, item_id, storage_path, dominant_colors, embedding_model, is_primary")
        .eq("item_type", item_type)
        .in_("item_id", ids)
        .execute()
    )
    img_list = imgs.data or []
    def _sign(img: dict) -> tuple[dict, str]:
        try:
            signed = sb.storage.from_("item-images").create_signed_url(img["storage_path"], 3600)
            return img, (signed.get("signedURL") or signed.get("signedUrl") or "")
        except Exception:
            return img, ""

    by_item: dict = {}
    if img_list:
        with ThreadPoolExecutor(max_workers=6) as pool:
            for img, url in pool.map(_sign, img_list):
                by_item.setdefault(img["item_id"], []).append({**img, "url": url})
    for row in rows:
        row["images"] = by_item.get(row["id"], [])
    return rows


def _get_verified_found_ids(sb, user_id: str, found_ids: list[str]) -> set[str]:
    if not found_ids:
        return set()
    rows = (
        sb.table("ownership_claims")
        .select("found_item_id")
        .eq("claimant_id", user_id)
        .eq("status", "approved")
        .in_("found_item_id", found_ids)
        .execute()
        .data
        or []
    )
    return {r["found_item_id"] for r in rows}


def _get_institutions_map(sb) -> dict:
    rows = sb.table("institutions").select("id, name, city").execute().data or []
    return {i["id"]: i for i in rows}


def _serialize_found_rows_for_user(sb, user: AuthenticatedUser, rows: list) -> list:
    if not rows:
        return []
    rows = _attach_signed_images(sb, "found", rows)
    inst_map = _get_institutions_map(sb)
    verified_ids = _get_verified_found_ids(sb, user.id, [r["id"] for r in rows])
    out = []
    for r in rows:
        is_finder = r.get("finder_id") == user.id
        is_admin = user.role == "super_admin" or (
            user.role == "institution_admin" and user.primary_institution_id == r.get("institution_id")
        )
        is_verified = r.get("id") in verified_ids
        out.append(
            serialize_found_item(
                r,
                viewer_is_finder=is_finder,
                viewer_is_admin=is_admin,
                viewer_is_verified_owner=is_verified,
                institution=inst_map.get(r.get("institution_id")),
            )
        )
    return out


@router.get("/categories")
def list_categories():
    sb = get_supabase_admin()
    res = sb.table("item_categories").select("*").eq("is_active", True).order("sort_order").execute()
    return res.data or []


@router.get("/lost-items")
def list_lost_items(
    mine_only: bool = False,
    institution_id: Optional[str] = None,
    category: Optional[str] = None,
    status: Optional[str] = None,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    cols = (
        "id, report_code, user_id, institution_id, item_name, category, brand, colour, "
        "description, distinguishing_marks, lost_date, lost_time_approx, location_name, "
        "building_or_zone, latitude, longitude, additional_info, ai_extracted_attributes, "
        "cross_institution_searchable, reported_via, status, created_at, updated_at"
    )
    q = sb.table("lost_items").select(cols).order("created_at", desc=True).limit(100)
    if mine_only:
        q = q.eq("user_id", user.id)
    if institution_id:
        q = q.eq("institution_id", institution_id)
    if category:
        q = q.eq("category", category)
    if status:
        q = q.eq("status", status)
    res = q.execute()
    rows = res.data or []
    # Enforce institution privacy for items not marked cross_institution_searchable
    if not mine_only and user.role != "super_admin":
        rows = [
            r
            for r in rows
            if r["user_id"] == user.id
            or r["institution_id"] == user.primary_institution_id
            or r.get("cross_institution_searchable", True)
        ]
    rows = _attach_signed_images(sb, "lost", rows)
    return [
        serialize_lost_item(
            r,
            viewer_is_owner=(r.get("user_id") == user.id),
            viewer_is_admin=(
                user.role == "super_admin"
                or (user.role == "institution_admin" and user.primary_institution_id == r.get("institution_id"))
            ),
        )
        for r in rows
    ]


@router.post("/lost-items")
def create_lost_item(payload: LostItemCreate, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    data = _scrub_public_payload(payload.model_dump())
    data["lost_date"] = data["lost_date"].isoformat()
    data["user_id"] = user.id
    data["report_code"] = _generate_code("LST")
    data["status"] = "searching_for_match"

    duplicate_warnings = find_duplicate_candidates(
        sb,
        item_type="lost",
        item_name=payload.item_name,
        category=payload.category,
        institution_id=payload.institution_id,
        location_name=payload.location_name,
        brand=payload.brand,
        colour=payload.colour,
    )

    res = sb.table("lost_items").insert(data).execute()
    if not res.data:
        raise HTTPException(status_code=500, detail="Failed to create lost item report.")
    created = res.data[0]
    created.pop("private_verification_notes", None)

    write_audit_log(
        user.id,
        "lost_item_created",
        "lost_items",
        created["id"],
        created["institution_id"],
        {"status": created["status"], "item_name": created["item_name"]},
    )

    # Run 5-agent matching pipeline
    try:
        pipeline_result = execute_matching_pipeline("lost", created["id"], "lost_report_created")
    except Exception as exc:
        pipeline_result = {"warnings": [f"Matching pipeline deferred: {exc}"], "matches": [], "agent_steps": []}

    return {"item": created, "matching": pipeline_result, "duplicate_warnings": duplicate_warnings}


@router.patch("/lost-items/{item_id}")
def update_lost_item(item_id: str, payload: LostItemUpdate, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    existing = (
        sb.table("lost_items")
        .select("id, user_id, institution_id, status, ai_extracted_attributes")
        .eq("id", item_id)
        .limit(1)
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Lost item not found.")
    item = existing.data[0]
    if item["user_id"] != user.id and user.role not in ("super_admin", "institution_admin"):
        raise HTTPException(status_code=403, detail="Not authorized to update this report.")

    updates = _scrub_public_payload({k: v for k, v in payload.model_dump().items() if v is not None})
    close_reason = updates.pop("close_reason", None)
    if "lost_date" in updates and updates["lost_date"] is not None:
        updates["lost_date"] = updates["lost_date"].isoformat()
    if close_reason is not None:
        attrs = dict(item.get("ai_extracted_attributes") or {})
        attrs["close_reason"] = close_reason
        updates["ai_extracted_attributes"] = attrs

    res = sb.table("lost_items").update(updates).eq("id", item_id).execute()
    row = res.data[0] if res.data else {}
    row.pop("private_verification_notes", None)

    prev_status = item.get("status")
    new_status = updates.get("status") or prev_status
    write_audit_log(
        user.id,
        "lost_item_status_changed" if new_status != prev_status else "lost_item_updated",
        "lost_items",
        item_id,
        item["institution_id"],
        {
            "previous_status": prev_status,
            "new_status": new_status,
            "close_reason": close_reason or "",
            "changed_fields": sorted(list(updates.keys())),
        },
    )
    return row


@router.get("/found-items")
def list_found_items(
    mine_only: bool = False,
    institution_id: Optional[str] = None,
    category: Optional[str] = None,
    status: Optional[str] = None,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    q = sb.table("found_items").select("*").order("created_at", desc=True).limit(100)
    if mine_only:
        q = q.eq("finder_id", user.id)
    if institution_id:
        q = q.eq("institution_id", institution_id)
    if category:
        q = q.eq("category", category)
    if status:
        q = q.eq("status", status)
    res = q.execute()
    rows = res.data or []
    if not mine_only and user.role != "super_admin":
        rows = [
            r
            for r in rows
            if r["finder_id"] == user.id
            or r["institution_id"] == user.primary_institution_id
            or r.get("cross_institution_searchable", True)
        ]
    return _serialize_found_rows_for_user(sb, user, rows)


@router.get("/found-items/{item_id}")
def get_found_item_detail(item_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    res = sb.table("found_items").select("*").eq("id", item_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Found item not found.")
    r = res.data[0]
    can_view = (
        r.get("finder_id") == user.id
        or r.get("institution_id") == user.primary_institution_id
        or r.get("cross_institution_searchable", True)
        or user.role == "super_admin"
    )
    if not can_view:
        raise HTTPException(status_code=403, detail="Not authorized to view this found item.")
    return _serialize_found_rows_for_user(sb, user, [r])[0]


@router.post("/found-items")
def create_found_item(payload: FoundItemCreate, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    data = _scrub_public_payload(payload.model_dump())
    holder_type = data.pop("custody_holder_type", "institution_office")
    holder_name = scrub_public_text(data.pop("custody_holder_name", "") or (user.full_name if holder_type == "with_finder" else ""))
    custody_contact = scrub_public_text(data.pop("custody_contact", ""))
    custody_lat = data.pop("custody_latitude", None) or data.get("latitude")
    custody_lng = data.pop("custody_longitude", None) or data.get("longitude")

    if holder_type == "with_finder" and data.get("handover_preference") == "institution_office":
        data["handover_preference"] = "arrange_collection"

    data["ai_extracted_attributes"] = {
        "custody": {
            "custody_holder_type": holder_type,
            "custody_holder_name": holder_name,
            "custody_location": data["custody_location"],
            "custody_contact": custody_contact,
            "custody_latitude": custody_lat,
            "custody_longitude": custody_lng,
        }
    }
    data["found_date"] = data["found_date"].isoformat()
    data["finder_id"] = user.id
    data["found_code"] = _generate_code("FND")
    data["status"] = "searching_for_match"

    duplicate_warnings = find_duplicate_candidates(
        sb,
        item_type="found",
        item_name=payload.item_name,
        category=payload.category,
        institution_id=payload.institution_id,
        location_name=payload.location_name,
        brand=payload.brand,
        colour=payload.colour,
    )

    res = sb.table("found_items").insert(data).execute()
    if not res.data:
        raise HTTPException(status_code=500, detail="Failed to create found item report.")
    created = res.data[0]
    write_audit_log(
        user.id,
        "found_item_created",
        "found_items",
        created["id"],
        created["institution_id"],
        {"status": created["status"], "item_name": created["item_name"]},
    )

    try:
        pipeline_result = execute_matching_pipeline("found", created["id"], "found_report_created")
    except Exception as exc:
        pipeline_result = {"warnings": [f"Matching pipeline deferred: {exc}"], "matches": [], "agent_steps": []}

    return {"item": created, "matching": pipeline_result, "duplicate_warnings": duplicate_warnings}


@router.patch("/found-items/{item_id}")
def update_found_item(item_id: str, payload: FoundItemUpdate, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    existing = (
        sb.table("found_items")
        .select("id, finder_id, institution_id, status, ai_extracted_attributes")
        .eq("id", item_id)
        .limit(1)
        .execute()
    )
    if not existing.data:
        raise HTTPException(status_code=404, detail="Found item not found.")
    item = existing.data[0]
    if item["finder_id"] != user.id and user.role not in ("super_admin", "institution_admin"):
        raise HTTPException(status_code=403, detail="Not authorized to update this report.")
    updates = _scrub_public_payload({k: v for k, v in payload.model_dump().items() if v is not None})
    close_reason = updates.pop("close_reason", None)
    if close_reason is not None:
        attrs = dict(item.get("ai_extracted_attributes") or {})
        attrs["close_reason"] = close_reason
        updates["ai_extracted_attributes"] = attrs

    res = sb.table("found_items").update(updates).eq("id", item_id).execute()
    prev_status = item.get("status")
    new_status = updates.get("status") or prev_status
    write_audit_log(
        user.id,
        "found_item_status_changed" if new_status != prev_status else "found_item_updated",
        "found_items",
        item_id,
        item["institution_id"],
        {
            "previous_status": prev_status,
            "new_status": new_status,
            "close_reason": close_reason or "",
            "changed_fields": sorted(list(updates.keys())),
        },
    )
    return res.data[0] if res.data else {}


@router.get("/items/check-duplicates")
def check_duplicate_reports(
    item_type: str = Query(..., pattern="^(lost|found)$"),
    item_name: str = Query(default=""),
    category: str = Query(default=""),
    institution_id: str = Query(...),
    location_name: str = Query(default=""),
    brand: str = Query(default=""),
    colour: str = Query(default=""),
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    return find_duplicate_candidates(
        sb,
        item_type=item_type,
        item_name=item_name,
        category=category,
        institution_id=institution_id,
        location_name=location_name,
        brand=brand,
        colour=colour,
    )


@router.get("/items/{item_type}/{item_id}/history")
def get_item_audit_history(
    item_type: str,
    item_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
):
    if item_type not in ("lost", "found"):
        raise HTTPException(status_code=400, detail="item_type must be 'lost' or 'found'.")
    sb = get_supabase_admin()
    table = "lost_items" if item_type == "lost" else "found_items"
    owner_col = "user_id" if item_type == "lost" else "finder_id"
    row_res = sb.table(table).select(f"id, {owner_col}, institution_id").eq("id", item_id).limit(1).execute()
    if not row_res.data:
        raise HTTPException(status_code=404, detail="Report not found.")
    row = row_res.data[0]
    is_owner = row.get(owner_col) == user.id
    is_admin = user.role == "super_admin" or (
        user.role == "institution_admin" and user.primary_institution_id == row.get("institution_id")
    )
    if not (is_owner or is_admin):
        raise HTTPException(status_code=403, detail="Not authorized to view report history.")

    logs = (
        sb.table("audit_logs")
        .select("id, action, metadata, created_at")
        .eq("target_table", table)
        .eq("target_id", item_id)
        .order("created_at", desc=True)
        .limit(50)
        .execute()
        .data
        or []
    )
    return logs


@router.post("/items/{item_type}/{item_id}/image")
async def upload_item_image(
    item_type: str,
    item_id: str,
    file: UploadFile = File(...),
    user: AuthenticatedUser = Depends(get_current_user),
):
    if item_type not in ("lost", "found"):
        raise HTTPException(status_code=400, detail="item_type must be 'lost' or 'found'.")
    if file.content_type not in ALLOWED_MIME:
        raise HTTPException(status_code=400, detail="Only JPEG, PNG, and WebP images are allowed.")

    settings = get_settings()
    raw = await file.read()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(raw) > max_bytes:
        raise HTTPException(status_code=400, detail=f"Image exceeds {settings.MAX_UPLOAD_SIZE_MB}MB limit.")

    sb = get_supabase_admin()
    ext = file.filename.split(".")[-1].lower() if file.filename and "." in file.filename else "jpg"
    storage_path = f"{user.id}/{item_type}/{item_id}/{uuid.uuid4()}.{ext}"
    sb.storage.from_("item-images").upload(
        storage_path,
        raw,
        file_options={"content-type": file.content_type, "upsert": "true"},
    )

    embedding, model_name, dominant_colors = generate_image_embedding(raw)
    detected_labels = extract_gemini_vision_labels(raw, file.content_type or "image/jpeg")
    img_record = {
        "item_type": item_type,
        "item_id": item_id,
        "uploaded_by": user.id,
        "storage_path": storage_path,
        "mime_type": file.content_type,
        "file_size_bytes": len(raw),
        "embedding": embedding,
        "embedding_model": model_name,
        "dominant_colors": dominant_colors,
        "detected_labels": detected_labels,
        "is_primary": True,
    }
    res = sb.table("item_images").insert(img_record).execute()

    # Re-run AI matching pipeline now that an image & embedding exist
    try:
        matching_res = execute_matching_pipeline(item_type, item_id, "image_uploaded")
    except Exception:
        matching_res = {}

    return {
        "image": res.data[0] if res.data else img_record,
        "dominant_colors": dominant_colors,
        "embedding_model": model_name,
        "matching": matching_res,
    }


@router.get("/search")
def smart_search(
    q: str = Query(default=""),
    item_type: str = Query(default="all"),  # all | lost | found
    category: Optional[str] = None,
    colour: Optional[str] = None,
    brand: Optional[str] = None,
    institution_id: Optional[str] = None,
    location: Optional[str] = None,
    status: Optional[str] = None,
    include_resolved: bool = Query(default=False),
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    sort_by: str = Query(default="newest"),  # newest | oldest
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    results = []
    total_accessible = 0
    desc_order = sort_by != "oldest"

    def _is_accessible(r: dict) -> bool:
        return bool(
            r.get("user_id") == user.id
            or r.get("finder_id") == user.id
            or r.get("institution_id") == user.primary_institution_id
            or r.get("cross_institution_searchable", True)
            or user.role == "super_admin"
        )

    def _filter_rows(rows: list, kind: str) -> tuple[list, int]:
        out = []
        accessible_count = 0
        term = q.strip().lower()
        show_resolved = include_resolved or (status in ("successfully_recovered", "closed"))
        for r in rows:
            if not _is_accessible(r):
                continue
            row_status = (r.get("status") or "").lower()
            if not show_resolved and row_status in ("successfully_recovered", "closed"):
                continue
            accessible_count += 1
            if status and row_status != status.lower():
                continue
            if category and r.get("category", "").lower() != category.lower():
                continue
            if colour and colour.lower() not in (r.get("colour") or "").lower():
                continue
            if brand and brand.lower() not in (r.get("brand") or "").lower():
                continue
            if institution_id and r.get("institution_id") != institution_id:
                continue
            if location and location.lower() not in f"{r.get('location_name', '')} {r.get('building_or_zone', '')}".lower():
                continue
            row_date = r.get("lost_date") if kind == "lost" else r.get("found_date")
            if date_from and row_date and row_date < date_from:
                continue
            if date_to and row_date and row_date > date_to:
                continue
            if term:
                haystack = " ".join(
                    [
                        r.get("item_name", ""),
                        r.get("category", ""),
                        r.get("brand", ""),
                        r.get("colour", ""),
                        r.get("description", ""),
                        r.get("location_name", ""),
                        r.get("report_code", r.get("found_code", "")),
                    ]
                ).lower()
                if term not in haystack:
                    continue
            r["item_type"] = kind
            out.append(r)
        return out, accessible_count

    if item_type in ("all", "lost"):
        l_cols = (
            "id, report_code, user_id, institution_id, item_name, category, brand, colour, "
            "description, distinguishing_marks, lost_date, location_name, building_or_zone, "
            "latitude, longitude, additional_info, cross_institution_searchable, status, created_at"
        )
        l_rows = sb.table("lost_items").select(l_cols).order("created_at", desc=desc_order).limit(120).execute().data or []
        l_filtered, l_acc = _filter_rows(l_rows, "lost")
        total_accessible += l_acc
        l_with_imgs = _attach_signed_images(sb, "lost", l_filtered)
        results.extend(
            [
                serialize_lost_item(
                    r,
                    viewer_is_owner=(r.get("user_id") == user.id),
                    viewer_is_admin=(
                        user.role == "super_admin"
                        or (user.role == "institution_admin" and user.primary_institution_id == r.get("institution_id"))
                    ),
                )
                for r in l_with_imgs
            ]
        )

    if item_type in ("all", "found"):
        f_rows = sb.table("found_items").select("*").order("created_at", desc=desc_order).limit(120).execute().data or []
        f_filtered, f_acc = _filter_rows(f_rows, "found")
        total_accessible += f_acc
        results.extend(_serialize_found_rows_for_user(sb, user, f_filtered))

    results.sort(key=lambda r: r.get("created_at", ""), reverse=desc_order)
    return {"count": len(results), "total_available": total_accessible, "results": results}
