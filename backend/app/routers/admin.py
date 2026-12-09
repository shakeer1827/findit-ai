from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.database import get_supabase_admin
from app.core.security import AuthenticatedUser, invalidate_user_cache, require_roles, write_audit_log
from app.models.schemas import ModerationReportActionRequest

router = APIRouter(prefix="/api/admin", tags=["Administration & Governance"])


class ReopenReportPayload(BaseModel):
    reason: str = Field(..., min_length=3, max_length=400)


class RoleUpdatePayload(BaseModel):
    role: str
    primary_institution_id: Optional[str] = None


class CategoryCreatePayload(BaseModel):
    name: str
    slug: str
    icon_name: str = "package"
    description: str = ""


@router.get("/overview")
def admin_overview(
    institution_id: Optional[str] = None,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    target_inst = user.primary_institution_id if user.role == "institution_admin" else institution_id

    def _count(table: str, inst_col: Optional[str] = "institution_id", status_filter: Optional[str] = None):
        q = sb.table(table).select("id", count="exact")
        if target_inst and inst_col:
            q = q.eq(inst_col, target_inst)
        if status_filter:
            q = q.eq("status", status_filter)
        res = q.execute()
        return res.count if res.count is not None else len(res.data or [])

    audit_q = sb.table("audit_logs").select("*").order("created_at", desc=True).limit(15)
    if target_inst:
        audit_q = audit_q.eq("institution_id", target_inst)

    agent_logs = sb.table("agent_execution_logs").select("*").order("created_at", desc=True).limit(30).execute().data or []
    if target_inst:
        inst_lost = {r["id"] for r in (sb.table("lost_items").select("id").eq("institution_id", target_inst).execute().data or [])}
        inst_found = {r["id"] for r in (sb.table("found_items").select("id").eq("institution_id", target_inst).execute().data or [])}
        inst_item_ids = inst_lost | inst_found
        agent_logs = [log for log in agent_logs if log.get("item_id") in inst_item_ids]

    return {
        "scope_institution_id": target_inst,
        "metrics": {
            "total_users": _count("profiles", "primary_institution_id"),
            "total_institutions": _count("institutions", None),
            "total_lost_reports": _count("lost_items"),
            "total_found_reports": _count("found_items"),
            "potential_matches": _count("potential_matches", None),
            "pending_claims": _count("ownership_claims", "institution_id", "awaiting_administrator_review"),
            "successful_recoveries": _count("recovery_records", "institution_id", "successfully_recovered"),
            "pending_access_requests": _count("management_access_requests", "institution_id", "pending"),
        },
        "recent_audit_logs": audit_q.execute().data or [],
        "recent_agent_logs": agent_logs[:15],
    }


@router.get("/users")
def list_users(user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"]))):
    sb = get_supabase_admin()
    q = sb.table("profiles").select("id, full_name, email, role, primary_institution_id, is_active, created_at").order("created_at", desc=True).limit(100)
    if user.role == "institution_admin" and user.primary_institution_id:
        q = q.eq("primary_institution_id", user.primary_institution_id)
    return q.execute().data or []


@router.patch("/users/{target_user_id}/role")
def update_user_role(
    target_user_id: str,
    payload: RoleUpdatePayload,
    user: AuthenticatedUser = Depends(require_roles(["super_admin"])),
):
    if payload.role not in ("student_user", "finder", "institution_admin", "super_admin"):
        raise HTTPException(status_code=400, detail="Invalid role.")
    sb = get_supabase_admin()
    updates = {"role": payload.role}
    if payload.primary_institution_id is not None:
        updates["primary_institution_id"] = payload.primary_institution_id
    res = sb.table("profiles").update(updates).eq("id", target_user_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="User not found.")
    invalidate_user_cache(target_user_id)
    write_audit_log(user.id, "user_role_updated", "profiles", target_user_id, payload.primary_institution_id, updates)
    return res.data[0]


@router.post("/categories")
def create_category(
    payload: CategoryCreatePayload,
    user: AuthenticatedUser = Depends(require_roles(["super_admin"])),
):
    sb = get_supabase_admin()
    res = sb.table("item_categories").insert(payload.model_dump()).execute()
    write_audit_log(user.id, "category_created", "item_categories", payload.slug)
    return res.data[0] if res.data else {}


@router.get("/audit-logs")
def list_audit_logs(
    limit: int = 60,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    q = sb.table("audit_logs").select("*").order("created_at", desc=True).limit(limit)
    if user.role == "institution_admin" and user.primary_institution_id:
        q = q.eq("institution_id", user.primary_institution_id)
    return q.execute().data or []


@router.get("/moderation-queue")
def get_moderation_queue(
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    target_inst = user.primary_institution_id if user.role == "institution_admin" else None

    pending_institutions = []
    if user.role == "super_admin":
        pending_institutions = (
            sb.table("institutions")
            .select("id, name, code, institution_type, city, state, contact_office_name, is_verified, created_at")
            .eq("is_verified", False)
            .order("created_at", desc=True)
            .limit(40)
            .execute()
            .data
            or []
        )

    cq = (
        sb.table("ownership_claims")
        .select("id, found_item_id, lost_item_id, institution_id, status, verification_score, ai_recommendation, created_at")
        .eq("status", "awaiting_administrator_review")
        .order("created_at", desc=True)
        .limit(50)
    )
    if target_inst:
        cq = cq.eq("institution_id", target_inst)
    pending_claims = cq.execute().data or []
    if pending_claims:
        f_ids = list({c["found_item_id"] for c in pending_claims})
        f_rows = sb.table("found_items").select("id, found_code, item_name, location_name").in_("id", f_ids).execute().data or []
        f_map = {f["id"]: f for f in f_rows}
        for c in pending_claims:
            c["found_item"] = f_map.get(c["found_item_id"])

    lq = (
        sb.table("lost_items")
        .select("id, report_code, item_name, category, location_name, institution_id, status, ai_extracted_attributes, created_at")
        .order("created_at", desc=True)
        .limit(40)
    )
    fq = (
        sb.table("found_items")
        .select("id, found_code, item_name, category, location_name, institution_id, status, ai_extracted_attributes, created_at")
        .order("created_at", desc=True)
        .limit(40)
    )
    if target_inst:
        lq = lq.eq("institution_id", target_inst)
        fq = fq.eq("institution_id", target_inst)

    reports = []
    for r in lq.execute().data or []:
        mod = (r.get("ai_extracted_attributes") or {}).get("moderation")
        reports.append(
            {
                "id": r["id"],
                "item_type": "lost",
                "code": r.get("report_code", ""),
                "item_name": r.get("item_name", ""),
                "category": r.get("category", ""),
                "location_name": r.get("location_name", ""),
                "institution_id": r.get("institution_id"),
                "status": r.get("status", ""),
                "moderation": mod,
                "created_at": r.get("created_at"),
            }
        )
    for r in fq.execute().data or []:
        mod = (r.get("ai_extracted_attributes") or {}).get("moderation")
        reports.append(
            {
                "id": r["id"],
                "item_type": "found",
                "code": r.get("found_code", ""),
                "item_name": r.get("item_name", ""),
                "category": r.get("category", ""),
                "location_name": r.get("location_name", ""),
                "institution_id": r.get("institution_id"),
                "status": r.get("status", ""),
                "moderation": mod,
                "created_at": r.get("created_at"),
            }
        )

    # Sort flagged reports first, then recent
    reports.sort(key=lambda r: (0 if r.get("moderation") else 1, r.get("created_at") or ""), reverse=False)
    return {
        "pending_institutions": pending_institutions,
        "pending_claims": pending_claims,
        "reports": reports[:50],
    }


@router.post("/reports/{item_type}/{item_id}/moderate")
def moderate_report(
    item_type: str,
    item_id: str,
    payload: ModerationReportActionRequest,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    if item_type not in ("lost", "found"):
        raise HTTPException(status_code=400, detail="item_type must be 'lost' or 'found'.")
    sb = get_supabase_admin()
    table = "lost_items" if item_type == "lost" else "found_items"
    res = sb.table(table).select("id, institution_id, status, ai_extracted_attributes").eq("id", item_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Report not found.")
    row = res.data[0]
    if user.role == "institution_admin" and row.get("institution_id") != user.primary_institution_id:
        raise HTTPException(status_code=403, detail="Cannot moderate reports outside your institution.")

    attrs = dict(row.get("ai_extracted_attributes") or {})
    if payload.action == "clear_flag":
        attrs.pop("moderation", None)
        updates: dict = {"ai_extracted_attributes": attrs}
    else:
        attrs["moderation"] = {
            "flag": payload.action,
            "duplicate_of_id": payload.duplicate_of_id or "",
            "note": payload.moderation_note.strip(),
            "moderated_by": user.id,
            "moderated_at": datetime.now(timezone.utc).isoformat(),
        }
        updates = {"ai_extracted_attributes": attrs}
        if payload.action == "mark_duplicate":
            updates["status"] = "closed"
            attrs["close_reason"] = f"Linked duplicate of {payload.duplicate_of_id or 'existing report'}".strip()

    updated = sb.table(table).update(updates).eq("id", item_id).execute()
    write_audit_log(
        user.id,
        f"report_{payload.action}",
        table,
        item_id,
        row.get("institution_id"),
        {"action": payload.action, "duplicate_of_id": payload.duplicate_of_id, "note": payload.moderation_note},
    )
    return updated.data[0] if updated.data else {"id": item_id, **updates}


@router.post("/reports/{item_type}/{item_id}/reopen")
def reopen_report(
    item_type: str,
    item_id: str,
    payload: ReopenReportPayload,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    """Allow authorized administrators to reopen a recovered/closed report with an audit reason."""
    if item_type not in ("lost", "found"):
        raise HTTPException(status_code=400, detail="item_type must be 'lost' or 'found'.")
    sb = get_supabase_admin()
    table = "lost_items" if item_type == "lost" else "found_items"
    res = sb.table(table).select("id, institution_id, status, ai_extracted_attributes").eq("id", item_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Report not found.")
    row = res.data[0]
    if user.role == "institution_admin" and row.get("institution_id") != user.primary_institution_id:
        raise HTTPException(status_code=403, detail="Cannot reopen reports outside your institution.")

    attrs = dict(row.get("ai_extracted_attributes") or {})
    attrs.pop("close_reason", None)
    attrs["reopen_reason"] = payload.reason.strip()
    updates = {"status": "searching_for_match", "ai_extracted_attributes": attrs}
    updated = sb.table(table).update(updates).eq("id", item_id).execute()

    write_audit_log(
        user.id,
        "report_reopened",
        table,
        item_id,
        row.get("institution_id"),
        {
            "previous_status": row.get("status"),
            "new_status": "searching_for_match",
            "reason": payload.reason.strip(),
            "reopened_by": user.id,
        },
    )
    return updated.data[0] if updated.data else {"id": item_id, **updates}
