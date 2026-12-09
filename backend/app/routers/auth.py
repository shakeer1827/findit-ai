from fastapi import APIRouter, Depends, HTTPException
from app.core.config import get_settings
from app.core.database import get_supabase_admin
from app.core.security import AuthenticatedUser, get_current_user, invalidate_user_cache, write_audit_log
from app.models.schemas import ProfileUpdateRequest
from app.agents.image_agent import get_image_capabilities
from app.services.voice_service import get_voice_capabilities
from app.services.cctv_service import get_cctv_capabilities

router = APIRouter(prefix="/api/auth", tags=["Authentication & Capabilities"])


@router.get("/capabilities")
def platform_capabilities():
    """Return honest runtime status of external services and local AI models."""
    settings = get_settings()
    return {
        "supabase_configured": settings.supabase_configured,
        "gemini_configured": settings.gemini_configured,
        "email_configured": settings.email_configured,
        "image_ai": get_image_capabilities(),
        "voice_ai": get_voice_capabilities(),
        "cctv_ai": get_cctv_capabilities(),
    }


@router.get("/me")
def get_my_profile(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    res = (
        sb.table("profiles")
        .select("id, full_name, email, phone, role, primary_institution_id, avatar_url, theme_preference, notification_preferences, created_at")
        .eq("id", user.id)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=404, detail="Profile not found.")
    profile = res.data[0]
    if profile.get("primary_institution_id"):
        inst = sb.table("institutions").select("id, name, code, city, is_verified").eq("id", profile["primary_institution_id"]).limit(1).execute()
        profile["institution"] = inst.data[0] if inst.data else None
    else:
        profile["institution"] = None
    return profile


@router.patch("/me")
def update_my_profile(payload: ProfileUpdateRequest, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not updates:
        return {"updated": False}
    res = sb.table("profiles").update(updates).eq("id", user.id).execute()
    invalidate_user_cache(user.id)
    write_audit_log(user.id, "profile_updated", "profiles", user.id, user.primary_institution_id)
    return res.data[0] if res.data else {"updated": True}
