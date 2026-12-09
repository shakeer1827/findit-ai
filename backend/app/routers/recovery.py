from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException

from app.core.database import get_supabase_admin
from app.core.privacy import scrub_public_text
from app.core.security import AuthenticatedUser, get_current_user, require_roles, write_audit_log
from app.models.schemas import OwnerRecoveryConfirmRequest, RecoveryUpdateRequest

router = APIRouter(prefix="/api/recovery", tags=["Recovery & Handover Management"])


def _derive_confirmed_by_label(rec: dict) -> str:
    notes = rec.get("notes") or ""
    if "Confirmed recovered by verified owner" in notes:
        return "Verified Owner"
    if rec.get("handled_by_admin_id") or "Confirmed by staff" in notes:
        return "Authorized Institution Staff"
    if rec.get("status") == "successfully_recovered":
        return "Verified Participant"
    return ""


@router.get("")
def list_recovery_records(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    q = sb.table("recovery_records").select("*").order("created_at", desc=True).limit(100)
    if user.role == "institution_admin" and user.primary_institution_id:
        q = q.or_(
            f"institution_id.eq.{user.primary_institution_id},owner_id.eq.{user.id},finder_id.eq.{user.id}"
        )
    elif user.role != "super_admin":
        q = q.or_(f"owner_id.eq.{user.id},finder_id.eq.{user.id}")
    records = q.execute().data or []
    if not records:
        return []

    found_ids = list({r["found_item_id"] for r in records})
    found_rows = (
        sb.table("found_items")
        .select("id, found_code, item_name, category, location_name, custody_location")
        .in_("id", found_ids)
        .execute()
        .data
        or []
    )
    found_map = {f["id"]: f for f in found_rows}

    out = []
    for r in records:
        is_owner = r.get("owner_id") == user.id
        is_admin = user.role == "super_admin" or (
            user.role == "institution_admin" and r.get("institution_id") == user.primary_institution_id
        )
        viewer_role = "owner" if is_owner else ("admin" if is_admin else "finder")
        can_see_private = is_owner or is_admin

        found_info = dict(found_map.get(r["found_item_id"]) or {})
        if found_info and not can_see_private:
            found_info["custody_location"] = ""

        safe_row = {
            **r,
            "viewer_role": viewer_role,
            "recovered_by_label": _derive_confirmed_by_label(r),
            "can_mark_recovered": bool(
                can_see_private and r.get("status") in ("ready_for_collection", "collection_scheduled")
            ),
            "found_item": found_info or None,
        }
        if not can_see_private:
            safe_row["confirmation_code"] = ""
            safe_row["collection_location"] = "Private pickup instructions visible only to verified owner & staff"
            safe_row["collection_scheduled_at"] = None
            safe_row["notes"] = scrub_public_text(r.get("notes") or "")
        out.append(safe_row)
    return out


@router.get("/{record_id}/history")
def get_recovery_receipt_and_history(record_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    """Return read-only recovery receipt details & status-change audit timeline for authorized participants."""
    sb = get_supabase_admin()
    res = sb.table("recovery_records").select("*").eq("id", record_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Recovery record not found.")
    rec = res.data[0]

    is_owner = rec.get("owner_id") == user.id
    is_finder = rec.get("finder_id") == user.id
    is_admin = user.role == "super_admin" or (
        user.role == "institution_admin" and rec.get("institution_id") == user.primary_institution_id
    )
    if not (is_owner or is_finder or is_admin):
        raise HTTPException(status_code=403, detail="Not authorized to view this recovery history.")

    found_item = None
    if rec.get("found_item_id"):
        f_rows = sb.table("found_items").select("id, found_code, item_name, category, location_name, status").eq("id", rec["found_item_id"]).limit(1).execute().data
        found_item = f_rows[0] if f_rows else None

    target_ids = [tid for tid in (record_id, rec.get("claim_id"), rec.get("found_item_id"), rec.get("lost_item_id")) if tid]
    raw_logs = (
        sb.table("audit_logs")
        .select("id, action, target_table, target_id, metadata, created_at")
        .in_("target_id", target_ids)
        .order("created_at", desc=False)
        .limit(80)
        .execute()
        .data
        or []
    )
    history = []
    for entry in raw_logs:
        if entry.get("action") == "claim_message":
            continue
        meta = dict(entry.get("metadata") or {})
        history.append(
            {
                "id": entry.get("id"),
                "action": entry.get("action", ""),
                "target_table": entry.get("target_table", ""),
                "previous_status": meta.get("previous_status"),
                "new_status": meta.get("new_status"),
                "close_reason": scrub_public_text(str(meta.get("close_reason") or "")),
                "created_at": entry.get("created_at"),
            }
        )

    can_see_private = is_owner or is_admin
    return {
        "record": {
            "id": rec.get("id"),
            "status": rec.get("status"),
            "handover_method": rec.get("handover_method", "institution_office"),
            "recovered_at": rec.get("recovered_at"),
            "recovered_by_label": _derive_confirmed_by_label(rec),
            "confirmation_code": rec.get("confirmation_code", "") if can_see_private else "",
            "collection_location": rec.get("collection_location", "") if can_see_private else "Private to verified owner & staff",
            "found_item": found_item,
        },
        "history": history,
    }


def _sync_linked_recovered_records(sb, rec: dict, new_status: str, actor_id: str, now_iso: str) -> None:
    sb.table("found_items").update({"status": new_status}).eq("id", rec["found_item_id"]).execute()
    if rec.get("lost_item_id"):
        sb.table("lost_items").update({"status": new_status}).eq("id", rec["lost_item_id"]).execute()
    if new_status == "successfully_recovered" and rec.get("claim_id"):
        claim_rows = (
            sb.table("ownership_claims")
            .select("id, match_id")
            .eq("id", rec["claim_id"])
            .limit(1)
            .execute()
            .data
            or []
        )
        if claim_rows and claim_rows[0].get("match_id"):
            sb.table("potential_matches").update(
                {"status": "verified", "reviewed_at": now_iso, "reviewed_by": actor_id}
            ).eq("id", claim_rows[0]["match_id"]).execute()


@router.post("/{record_id}/confirm-recovered")
def confirm_owner_recovery(
    record_id: str,
    payload: OwnerRecoveryConfirmRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Allow the verified owner (or authorized institution staff) to confirm physical receipt once."""
    if not payload.confirm_physical_receipt:
        raise HTTPException(
            status_code=400,
            detail="Please confirm that you physically received the item before marking it recovered.",
        )

    sb = get_supabase_admin()
    res = sb.table("recovery_records").select("*").eq("id", record_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Recovery record not found.")
    rec = res.data[0]

    is_owner = rec.get("owner_id") == user.id
    is_admin = user.role == "super_admin" or (
        user.role == "institution_admin" and rec.get("institution_id") == user.primary_institution_id
    )
    if not (is_owner or is_admin):
        raise HTTPException(
            status_code=403,
            detail="Only the verified owner or authorized institution staff can confirm item recovery.",
        )

    if rec.get("status") == "successfully_recovered" or rec.get("recovered_at"):
        raise HTTPException(
            status_code=409,
            detail="Recovery has already been confirmed and recorded in history.",
        )

    if rec.get("status") not in ("ready_for_collection", "collection_scheduled"):
        raise HTTPException(
            status_code=400,
            detail="Item must be Ready for Collection before marking it recovered.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    role_tag = "verified owner" if is_owner else "staff"
    safe_note = scrub_public_text(payload.note.strip())
    audit_note = f"Confirmed recovered by {role_tag} on {now_iso[:19].replace('T', ' ')} UTC"
    if safe_note:
        audit_note = f"{audit_note} ({safe_note})"
    existing_notes = (rec.get("notes") or "").strip()
    combined_notes = f"{existing_notes}\n{audit_note}".strip() if existing_notes else audit_note

    updates: dict = {
        "status": "successfully_recovered",
        "recovered_at": now_iso,
        "notes": combined_notes,
    }
    if is_admin:
        updates["handled_by_admin_id"] = user.id

    updated = sb.table("recovery_records").update(updates).eq("id", record_id).execute().data[0]
    _sync_linked_recovered_records(sb, rec, "successfully_recovered", user.id, now_iso)

    # Mark older collection/claim notifications for this recovery record as read so alerts don't appear pending
    sb.table("notifications").update({"is_read": True}).eq("user_id", rec["owner_id"]).eq("related_entity_id", record_id).execute()
    if rec.get("claim_id"):
        sb.table("notifications").update({"is_read": True}).eq("user_id", rec["owner_id"]).eq("related_entity_id", rec["claim_id"]).execute()

    sb.table("notifications").insert(
        {
            "user_id": rec["owner_id"],
            "notification_type": "item_recovered",
            "title": "Item Marked as Recovered",
            "message": f"Your item recovery ({rec.get('confirmation_code', '')}) is complete and archived in Recovery History.",
            "related_entity_type": "recovery_record",
            "related_entity_id": record_id,
            "link_path": "/recovery",
        }
    ).execute()

    if rec.get("finder_id") and rec["finder_id"] != rec["owner_id"]:
        sb.table("notifications").insert(
            {
                "user_id": rec["finder_id"],
                "notification_type": "item_recovered",
                "title": "Found Item Returned to Owner",
                "message": "The verified owner has confirmed physical receipt of the item. No further action is needed from you.",
                "related_entity_type": "recovery_record",
                "related_entity_id": record_id,
                "link_path": "/recovery",
            }
        ).execute()

    write_audit_log(
        user.id,
        "recovery_confirmed_by_owner" if is_owner else "recovery_confirmed_by_staff",
        "recovery_records",
        record_id,
        rec.get("institution_id"),
        {
            "confirmed_by_id": user.id,
            "confirmed_by_role": user.role,
            "confirmed_at": now_iso,
            "claim_id": rec.get("claim_id"),
            "lost_item_id": rec.get("lost_item_id"),
            "found_item_id": rec.get("found_item_id"),
        },
    )
    return {
        **updated,
        "viewer_role": "owner" if is_owner else "admin",
        "recovered_by_label": "Verified Owner" if is_owner else "Authorized Institution Staff",
        "can_mark_recovered": False,
    }


@router.patch("/{record_id}")
def update_recovery_status(
    record_id: str,
    payload: RecoveryUpdateRequest,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    res = sb.table("recovery_records").select("*").eq("id", record_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Recovery record not found.")
    rec = res.data[0]
    if user.role == "institution_admin" and rec["institution_id"] != user.primary_institution_id:
        raise HTTPException(status_code=403, detail="Cannot manage recovery records outside your institution.")

    if payload.status == "successfully_recovered" and (
        rec.get("status") == "successfully_recovered" or rec.get("recovered_at")
    ):
        raise HTTPException(status_code=409, detail="Recovery has already been confirmed and recorded.")

    now_iso = datetime.now(timezone.utc).isoformat()
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if "collection_scheduled_at" in updates and updates["collection_scheduled_at"] is not None:
        updates["collection_scheduled_at"] = updates["collection_scheduled_at"].isoformat()
    if payload.status == "successfully_recovered":
        updates["recovered_at"] = now_iso
        existing_notes = (rec.get("notes") or "").strip()
        staff_line = f"Confirmed by staff on {now_iso[:19].replace('T', ' ')} UTC"
        updates["notes"] = f"{existing_notes}\n{staff_line}".strip() if existing_notes else staff_line
    updates["handled_by_admin_id"] = user.id

    updated = sb.table("recovery_records").update(updates).eq("id", record_id).execute().data[0]
    _sync_linked_recovered_records(sb, rec, payload.status, user.id, now_iso)

    sb.table("notifications").insert(
        {
            "user_id": rec["owner_id"],
            "notification_type": "recovery_status_updated",
            "title": f"Recovery Status: {payload.status.replace('_', ' ').title()}",
            "message": f"Your item handover status is now '{payload.status.replace('_', ' ')}'. Location: {updated.get('collection_location', '')}.",
            "related_entity_type": "recovery_record",
            "related_entity_id": record_id,
            "link_path": "/recovery",
        }
    ).execute()

    write_audit_log(
        user.id,
        f"recovery_{payload.status}",
        "recovery_records",
        record_id,
        rec["institution_id"],
        {"confirmed_by_id": user.id, "confirmed_by_role": user.role, "confirmed_at": now_iso},
    )
    return updated
