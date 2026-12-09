from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException

from app.core.database import get_supabase_admin
from app.core.security import AuthenticatedUser, get_current_user, require_roles, write_audit_log
from app.models.schemas import ManagementAccessRequestCreate, ManagementAccessReview

router = APIRouter(prefix="/api/access-requests", tags=["College Management Hardware Access"])


@router.get("")
def list_management_access_requests(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    q = sb.table("management_access_requests").select("*").order("created_at", desc=True).limit(100)
    if user.role == "institution_admin" and user.primary_institution_id:
        q = q.eq("institution_id", user.primary_institution_id)
    elif user.role != "super_admin":
        q = q.eq("requested_by", user.id)
    return q.execute().data or []


@router.post("")
def request_management_access(
    payload: ManagementAccessRequestCreate,
    user: AuthenticatedUser = Depends(get_current_user),
):
    if not payload.privacy_compliance_confirmed:
        raise HTTPException(
            status_code=400,
            detail="You must confirm institutional privacy compliance (no facial recognition / no unauthorized surveillance).",
        )
    sb = get_supabase_admin()
    res = sb.table("management_access_requests").insert(
        {
            **payload.model_dump(),
            "requested_by": user.id,
            "status": "pending",
        }
    ).execute()
    created = res.data[0]
    write_audit_log(
        user.id,
        "management_access_requested",
        "management_access_requests",
        created["id"],
        payload.institution_id,
        {"module_type": payload.module_type},
    )
    return created


@router.post("/{request_id}/review")
def review_management_access(
    request_id: str,
    payload: ManagementAccessReview,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    req_res = sb.table("management_access_requests").select("*").eq("id", request_id).limit(1).execute()
    if not req_res.data:
        raise HTTPException(status_code=404, detail="Management access request not found.")
    req = req_res.data[0]
    if user.role == "institution_admin" and req["institution_id"] != user.primary_institution_id:
        raise HTTPException(status_code=403, detail="Cannot review access requests for another institution.")

    now_iso = datetime.now(timezone.utc).isoformat()
    updated = (
        sb.table("management_access_requests")
        .update(
            {
                "status": payload.status,
                "review_notes": payload.review_notes,
                "reviewed_by": user.id,
                "reviewed_at": now_iso,
            }
        )
        .eq("id", request_id)
        .execute()
        .data[0]
    )

    sb.table("notifications").insert(
        {
            "user_id": req["requested_by"],
            "notification_type": "management_access_reviewed",
            "title": f"Institution Management Access {payload.status.title()}",
            "message": f"Your {req['module_type'].upper()} access request for '{req['resource_name']}' was {payload.status}. {payload.review_notes}",
            "related_entity_type": "management_access_request",
            "related_entity_id": request_id,
            "link_path": "/cctv" if req["module_type"] == "cctv" else "/kiosk" if req["module_type"] == "kiosk" else "/bluetooth",
        }
    ).execute()

    write_audit_log(user.id, f"management_access_{payload.status}", "management_access_requests", request_id, req["institution_id"])
    return updated
