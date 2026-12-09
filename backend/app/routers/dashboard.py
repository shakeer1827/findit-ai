from concurrent.futures import ThreadPoolExecutor
from fastapi import APIRouter, Depends
from app.core.database import get_supabase_admin
from app.core.privacy import normalize_match_explanation, serialize_found_item, serialize_lost_item
from app.core.security import AuthenticatedUser, get_current_user
from app.routers.notifications import enrich_notifications_with_status

router = APIRouter(prefix="/api/dashboard", tags=["User Dashboard"])


@router.get("/summary")
def get_user_dashboard_summary(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()

    with ThreadPoolExecutor(max_workers=7) as pool:
        f_lost = pool.submit(
            lambda: sb.table("lost_items")
            .select("id, report_code, item_name, category, colour, location_name, lost_date, status, created_at")
            .eq("user_id", user.id)
            .order("created_at", desc=True)
            .execute()
            .data
            or []
        )
        f_found = pool.submit(
            lambda: sb.table("found_items")
            .select("id, found_code, item_name, category, colour, location_name, found_date, status, created_at")
            .eq("finder_id", user.id)
            .order("created_at", desc=True)
            .execute()
            .data
            or []
        )
        f_claims = pool.submit(
            lambda: sb.table("ownership_claims")
            .select("id, found_item_id, status, verification_score, created_at")
            .eq("claimant_id", user.id)
            .order("created_at", desc=True)
            .execute()
            .data
            or []
        )
        f_rec = pool.submit(
            lambda: sb.table("recovery_records")
            .select("id, owner_id, status, confirmation_code, collection_location, recovered_at, created_at")
            .or_(f"owner_id.eq.{user.id},finder_id.eq.{user.id}")
            .order("created_at", desc=True)
            .execute()
            .data
            or []
        )
        f_notif = pool.submit(
            lambda: sb.table("notifications")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", desc=True)
            .limit(8)
            .execute()
            .data
            or []
        )
        f_recent_lost = pool.submit(
            lambda: sb.table("lost_items")
            .select("id, user_id, report_code, item_name, category, brand, colour, location_name, lost_date, status, institution_id, created_at")
            .order("created_at", desc=True)
            .limit(6)
            .execute()
            .data
            or []
        )
        f_recent_found = pool.submit(
            lambda: sb.table("found_items")
            .select("id, finder_id, found_code, item_name, category, brand, colour, description, distinguishing_marks, location_name, building_or_zone, found_date, handover_preference, status, institution_id, created_at")
            .order("created_at", desc=True)
            .limit(6)
            .execute()
            .data
            or []
        )

        my_lost = f_lost.result()
        my_found = f_found.result()
        claims = f_claims.result()
        recoveries = f_rec.result()
        notifs = enrich_notifications_with_status(sb, f_notif.result())
        recent_lost = f_recent_lost.result()
        recent_found = f_recent_found.result()

    my_lost_ids = [r["id"] for r in my_lost]
    my_found_ids = [r["id"] for r in my_found]

    matches = []
    if my_lost_ids or my_found_ids:
        with ThreadPoolExecutor(max_workers=2) as pool:
            m1_f = (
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
            m2_f = (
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
            if m1_f:
                matches.extend(m1_f.result())
            if m2_f:
                existing_ids = {m["id"] for m in matches}
                matches.extend([m for m in m2_f.result() if m["id"] not in existing_ids])
        matches.sort(key=lambda m: m.get("overall_score", 0), reverse=True)
        # Filter out orphan/dismissed/resolved matches so count matches active /api/matching/list
        open_lost_statuses = {r["id"]: r.get("status") for r in my_lost}
        open_found_statuses = {r["id"]: r.get("status") for r in my_found}
        other_lost_ids = list({m["lost_item_id"] for m in matches if m["lost_item_id"] not in open_lost_statuses})
        other_found_ids = list({m["found_item_id"] for m in matches if m["found_item_id"] not in open_found_statuses})
        if other_lost_ids:
            other_l = sb.table("lost_items").select("id, status").in_("id", other_lost_ids).execute().data or []
            for r in other_l:
                open_lost_statuses[r["id"]] = r.get("status")
        if other_found_ids:
            other_f = sb.table("found_items").select("id, status").in_("id", other_found_ids).execute().data or []
            for r in other_f:
                open_found_statuses[r["id"]] = r.get("status")

        resolved_states = ("successfully_recovered", "closed")
        matches = [
            {**m, "explanation": normalize_match_explanation(m.get("explanation", ""), m.get("overall_score", 0.0))}
            for m in matches
            if m.get("status") != "dismissed"
            and m["lost_item_id"] in open_lost_statuses
            and m["found_item_id"] in open_found_statuses
            and open_lost_statuses[m["lost_item_id"]] not in resolved_states
            and open_found_statuses[m["found_item_id"]] not in resolved_states
        ]

    # Exclude claims whose found_item or recovery is already recovered/closed and deduplicate per found_item
    active_claims = [c for c in claims if c["status"] in ("awaiting_verification", "awaiting_administrator_review")]
    if active_claims:
        c_found_ids = list({c["found_item_id"] for c in active_claims})
        c_found_rows = sb.table("found_items").select("id, status").in_("id", c_found_ids).execute().data or []
        c_found_status = {r["id"]: r.get("status") for r in c_found_rows}
        c_rec_rows = sb.table("recovery_records").select("found_item_id, status").in_("found_item_id", c_found_ids).execute().data or []
        c_rec_resolved = {r["found_item_id"] for r in c_rec_rows if r.get("status") in ("successfully_recovered", "closed")}
        pending_claims = []
        seen_found_ids: set[str] = set()
        for c in active_claims:
            fid = c["found_item_id"]
            if c_found_status.get(fid) in ("successfully_recovered", "closed") or fid in c_rec_resolved:
                continue
            if fid in seen_found_ids:
                continue
            seen_found_ids.add(fid)
            pending_claims.append(c)
    else:
        pending_claims = []
    recovered_count = sum(1 for r in recoveries if r["status"] == "successfully_recovered")

    approved_found_ids = {c["found_item_id"] for c in claims if c.get("status") == "approved"}
    safe_recent_lost = [
        serialize_lost_item(
            r,
            viewer_is_owner=(r.get("user_id") == user.id),
            viewer_is_admin=(user.role == "super_admin"),
        )
        for r in recent_lost
    ]
    safe_recent_found = [
        serialize_found_item(
            r,
            viewer_is_finder=(r.get("finder_id") == user.id),
            viewer_is_admin=(user.role == "super_admin"),
            viewer_is_verified_owner=(r.get("id") in approved_found_ids),
        )
        for r in recent_found
    ]

    return {
        "stats": {
            "total_lost_reports": len(my_lost),
            "total_found_reports": len(my_found),
            "potential_matches": len(matches),
            "successfully_recovered": recovered_count,
            "pending_claims": len(pending_claims),
        },
        "my_lost_reports": my_lost[:5],
        "my_found_reports": my_found[:5],
        "potential_matches": matches[:6],
        "notifications": notifs,
        "recent_lost": safe_recent_lost,
        "recent_found": safe_recent_found,
        "pending_verification": pending_claims,
        "recoveries": recoveries[:5],
    }
