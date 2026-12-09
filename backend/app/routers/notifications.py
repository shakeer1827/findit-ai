from urllib.parse import parse_qs, urlparse
from fastapi import APIRouter, Depends

from app.core.database import get_supabase_admin
from app.core.security import AuthenticatedUser, get_current_user

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])

_ACTIVE_ALERT_TYPES = {"ready_for_collection", "claim_approved", "handoff_scheduled", "potential_match", "match_found"}


def _extract_entity_ref(row: dict) -> tuple[str | None, str | None]:
    ent_type = row.get("related_entity_type")
    ent_id = row.get("related_entity_id")
    if ent_type and ent_id:
        return ent_type, ent_id
    link = row.get("link_path") or ""
    if "?" in link:
        qs = parse_qs(urlparse(link).query)
        if qs.get("claim"):
            return "ownership_claim", qs["claim"][0]
        if qs.get("recovery"):
            return "recovery_record", qs["recovery"][0]
    return ent_type, ent_id


def enrich_notifications_with_status(sb, rows: list) -> list[dict]:
    """Attach is_historical / resolved_status and mark stale active alerts read once recovered/closed."""
    if not rows:
        return []
    refs = [_extract_entity_ref(r) for r in rows]
    rec_ids = list({eid for etype, eid in refs if etype == "recovery_record" and eid})
    claim_ids = list({eid for etype, eid in refs if etype == "ownership_claim" and eid})

    rec_status_map: dict[str, str] = {}
    if rec_ids:
        recs = sb.table("recovery_records").select("id, status").in_("id", rec_ids).execute().data or []
        rec_status_map = {r["id"]: r.get("status", "") for r in recs}

    claim_resolved_map: dict[str, str] = {}
    if claim_ids:
        claims = sb.table("ownership_claims").select("id, found_item_id, status").in_("id", claim_ids).execute().data or []
        f_ids = list({c["found_item_id"] for c in claims if c.get("found_item_id")})
        f_map: dict[str, str] = {}
        if f_ids:
            f_rows = sb.table("found_items").select("id, status").in_("id", f_ids).execute().data or []
            f_map = {f["id"]: f.get("status", "") for f in f_rows}
        rec_by_claim_rows = sb.table("recovery_records").select("claim_id, status").in_("claim_id", claim_ids).execute().data or []
        rec_by_claim = {r["claim_id"]: r.get("status", "") for r in rec_by_claim_rows if r.get("claim_id")}
        for c in claims:
            r_st = rec_by_claim.get(c["id"], "")
            f_st = f_map.get(c.get("found_item_id", ""), "")
            if r_st in ("successfully_recovered", "closed"):
                claim_resolved_map[c["id"]] = r_st
            elif f_st in ("successfully_recovered", "closed"):
                claim_resolved_map[c["id"]] = f_st
            else:
                claim_resolved_map[c["id"]] = c.get("status", "")

    enriched = []
    for r, (ent_type, ent_id) in zip(rows, refs):
        resolved_status = ""
        if ent_type == "recovery_record" and ent_id:
            resolved_status = rec_status_map.get(ent_id, "")
        elif ent_type == "ownership_claim" and ent_id:
            resolved_status = claim_resolved_map.get(ent_id, "")

        is_historical = bool(
            r.get("notification_type") in _ACTIVE_ALERT_TYPES
            and resolved_status in ("successfully_recovered", "closed", "rejected")
        )
        item = dict(r)
        item["is_historical"] = is_historical
        item["resolved_status"] = resolved_status
        if is_historical and not item.get("is_read"):
            item["is_read"] = True
        enriched.append(item)
    return enriched


@router.get("")
def list_my_notifications(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    rows = (
        sb.table("notifications")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", desc=True)
        .limit(80)
        .execute()
        .data
        or []
    )
    enriched = enrich_notifications_with_status(sb, rows)
    unread = sum(1 for r in enriched if not r.get("is_read"))
    return {"unread_count": unread, "items": enriched}


@router.post("/{notification_id}/read")
def mark_notification_read(notification_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    sb.table("notifications").update({"is_read": True}).eq("id", notification_id).eq("user_id", user.id).execute()
    return {"updated": True}


@router.post("/read-all")
def mark_all_read(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    sb.table("notifications").update({"is_read": True}).eq("user_id", user.id).eq("is_read", False).execute()
    return {"updated": True}
