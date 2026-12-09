from fastapi import APIRouter, Depends, HTTPException

from app.core.database import get_supabase_admin
from app.core.security import AuthenticatedUser, get_current_user, require_roles, write_audit_log
from app.models.schemas import KioskCreate

router = APIRouter(prefix="/api/kiosk", tags=["Smart Lost & Found Kiosk"])


@router.get("/list")
def list_kiosks(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    q = sb.table("kiosks").select("*").order("created_at", desc=True)
    if user.role == "institution_admin" and user.primary_institution_id:
        q = q.eq("institution_id", user.primary_institution_id)
    elif user.role != "super_admin":
        q = q.eq("is_authorized", True)
    return q.execute().data or []


@router.post("/register")
def register_kiosk(
    payload: KioskCreate,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    req = (
        sb.table("management_access_requests")
        .select("id")
        .eq("id", payload.access_request_id)
        .eq("institution_id", payload.institution_id)
        .eq("module_type", "kiosk")
        .eq("status", "approved")
        .limit(1)
        .execute()
    )
    if not req.data:
        raise HTTPException(
            status_code=403,
            detail="Kiosk terminal registration requires an APPROVED college/institution management access request.",
        )

    res = sb.table("kiosks").insert(
        {
            **payload.model_dump(),
            "is_authorized": True,
            "status": "active",
        }
    ).execute()
    created = res.data[0]
    write_audit_log(user.id, "kiosk_registered", "kiosks", created["id"], payload.institution_id)
    return created


@router.get("/status/{report_code}")
def kiosk_check_recovery_status(report_code: str):
    """Kiosk-safe non-sensitive status check using unique report code (exposes zero PII)."""
    sb = get_supabase_admin()
    code = report_code.strip().upper()
    lost = (
        sb.table("lost_items")
        .select("report_code, item_name, category, status, lost_date, location_name")
        .eq("report_code", code)
        .limit(1)
        .execute()
        .data
    )
    if lost:
        return {"type": "lost", **lost[0]}
    found = (
        sb.table("found_items")
        .select("found_code, item_name, category, status, found_date, location_name, handover_preference")
        .eq("found_code", code)
        .limit(1)
        .execute()
        .data
    )
    if found:
        return {"type": "found", **found[0]}
    raise HTTPException(status_code=404, detail="No report found with that code.")
