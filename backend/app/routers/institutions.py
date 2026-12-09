from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.core.database import get_supabase_admin
from app.core.security import AuthenticatedUser, get_current_user, get_optional_user, require_roles, write_audit_log
from app.models.schemas import InstitutionCreate

router = APIRouter(prefix="/api/institutions", tags=["Multi-Institution Network"])


class InstitutionUpdate(BaseModel):
    name: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    address: Optional[str] = None
    contact_office_name: Optional[str] = None
    allow_cross_institution_matching: Optional[bool] = None


@router.get("")
def list_institutions(
    include_unverified: bool = False,
    user: Optional[AuthenticatedUser] = Depends(get_optional_user),
):
    """Publicly list verified institutions; unverified queue is restricted to super_admin/institution_admin."""
    sb = get_supabase_admin()
    q = sb.table("institutions").select("*").order("name")
    can_view_unverified = include_unverified and user is not None and user.role in ("super_admin", "institution_admin")
    if not can_view_unverified:
        q = q.eq("is_verified", True)
    return q.execute().data or []


@router.post("")
def register_institution(
    payload: InstitutionCreate,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    existing = sb.table("institutions").select("id").eq("code", payload.code.upper()).limit(1).execute()
    if existing.data:
        raise HTTPException(status_code=409, detail="An institution with this code already exists.")

    res = sb.table("institutions").insert(
        {
            **payload.model_dump(),
            "code": payload.code.upper(),
            "created_by": user.id,
            "is_verified": user.role == "super_admin",
        }
    ).execute()
    created = res.data[0]
    write_audit_log(user.id, "institution_registered", "institutions", created["id"], created["id"])
    return created


@router.patch("/{institution_id}")
def update_institution(
    institution_id: str,
    payload: InstitutionUpdate,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    if user.role == "institution_admin" and user.primary_institution_id != institution_id:
        raise HTTPException(status_code=403, detail="Institution administrators can only update their own institution.")
    sb = get_supabase_admin()
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(status_code=400, detail="No updates provided.")
    res = sb.table("institutions").update(updates).eq("id", institution_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Institution not found.")
    write_audit_log(user.id, "institution_updated", "institutions", institution_id, institution_id, updates)
    return res.data[0]


@router.post("/{institution_id}/verify")
def verify_institution(
    institution_id: str,
    verified: bool = True,
    user: AuthenticatedUser = Depends(require_roles(["super_admin"])),
):
    sb = get_supabase_admin()
    res = sb.table("institutions").update({"is_verified": verified}).eq("id", institution_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Institution not found.")
    write_audit_log(user.id, "institution_verified" if verified else "institution_unverified", "institutions", institution_id, institution_id)
    return res.data[0]


@router.get("/transfers")
def list_transfers(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    q = sb.table("institution_transfers").select("*").order("created_at", desc=True).limit(60)
    if user.role == "institution_admin" and user.primary_institution_id:
        iid = user.primary_institution_id
        q = q.or_(f"source_institution_id.eq.{iid},target_institution_id.eq.{iid}")
    elif user.role != "super_admin":
        q = q.eq("requested_by", user.id)
    return q.execute().data or []


@router.post("/transfers")
def request_cross_institution_transfer(
    source_institution_id: str,
    target_institution_id: str,
    found_item_id: str,
    lost_item_id: Optional[str] = None,
    notes: str = "",
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    res = sb.table("institution_transfers").insert(
        {
            "source_institution_id": source_institution_id,
            "target_institution_id": target_institution_id,
            "found_item_id": found_item_id,
            "lost_item_id": lost_item_id,
            "requested_by": user.id,
            "status": "requested",
            "notes": notes,
        }
    ).execute()
    created = res.data[0]
    write_audit_log(user.id, "transfer_requested", "institution_transfers", created["id"], source_institution_id)
    return created


@router.patch("/transfers/{transfer_id}")
def update_transfer_status(
    transfer_id: str,
    status: str,
    notes: Optional[str] = None,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    updates = {"status": status, "approved_by": user.id}
    if notes is not None:
        updates["notes"] = notes
    res = sb.table("institution_transfers").update(updates).eq("id", transfer_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Transfer record not found.")
    return res.data[0]
