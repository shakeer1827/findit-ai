import secrets
from datetime import date, datetime, timezone
from fastapi import APIRouter, Depends, HTTPException

from app.core.config import get_settings
from app.core.database import get_supabase_admin
from app.core.privacy import scrub_public_text
from app.core.security import AuthenticatedUser, get_current_user, get_optional_user, write_audit_log
from app.models.schemas import QRRegisterRequest, QRScanReportRequest
from app.services.qr_service import generate_secure_qr_token, render_qr_png_base64

router = APIRouter(prefix="/api/qr", tags=["QR Code Identification"])


@router.get("/my")
def list_my_qr_codes(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    rows = sb.table("qr_registrations").select("*").eq("user_id", user.id).order("created_at", desc=True).execute().data or []
    base = get_settings().QR_BASE_URL.rstrip("/")
    for row in rows:
        scan_url = f"{base}/{row['secure_token']}"
        row["scan_url"] = scan_url
        row["qr_image_base64"] = render_qr_png_base64(scan_url)
    return rows


@router.post("/register")
def register_qr_item(payload: QRRegisterRequest, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    token = generate_secure_qr_token()
    row = {
        **payload.model_dump(),
        "user_id": user.id,
        "secure_token": token,
    }
    res = sb.table("qr_registrations").insert(row).execute()
    created = res.data[0]
    scan_url = f"{get_settings().QR_BASE_URL.rstrip('/')}/{token}"
    created["scan_url"] = scan_url
    created["qr_image_base64"] = render_qr_png_base64(scan_url)
    write_audit_log(user.id, "qr_registered", "qr_registrations", created["id"], payload.institution_id)
    return created


@router.get("/public/{token}")
def lookup_qr_public(token: str):
    """Privacy-preserving public QR recovery lookup — never exposes owner's name, email, or phone."""
    sb = get_supabase_admin()
    res = (
        sb.table("qr_registrations")
        .select("id, institution_id, item_name, category, brand, colour, recovery_instructions, is_active")
        .eq("secure_token", token)
        .limit(1)
        .execute()
    )
    if not res.data or not res.data[0].get("is_active", True):
        raise HTTPException(status_code=404, detail="QR code not found or deactivated.")
    item = res.data[0]
    inst = sb.table("institutions").select("id, name, contact_office_name").eq("id", item["institution_id"]).limit(1).execute()
    return {
        "message": "This item is registered with FindIt AI. Would you like to report it as found?",
        "item_name": scrub_public_text(item["item_name"]),
        "category": item["category"],
        "brand": scrub_public_text(item.get("brand", "")),
        "colour": scrub_public_text(item.get("colour", "")),
        "recovery_instructions": scrub_public_text(item.get("recovery_instructions", "")),
        "institution": inst.data[0] if inst.data else None,
    }


@router.post("/public/{token}/report-found")
def report_qr_item_found(
    token: str,
    payload: QRScanReportRequest,
    user: AuthenticatedUser | None = Depends(get_optional_user),
):
    sb = get_supabase_admin()
    res = sb.table("qr_registrations").select("*").eq("secure_token", token).limit(1).execute()
    if not res.data or not res.data[0].get("is_active", True):
        raise HTTPException(status_code=404, detail="QR code not found or inactive.")
    qr = res.data[0]

    safe_location = scrub_public_text(payload.found_location)
    safe_note = scrub_public_text(payload.finder_note)
    now_iso = datetime.now(timezone.utc).isoformat()
    sb.table("qr_registrations").update(
        {"scan_count": (qr.get("scan_count") or 0) + 1, "last_scanned_at": now_iso}
    ).eq("id", qr["id"]).execute()

    created_found_id = None
    if user is not None:
        found_res = sb.table("found_items").insert(
            {
                "found_code": f"FND-{secrets.token_hex(3).upper()}",
                "finder_id": user.id,
                "institution_id": payload.institution_id or qr["institution_id"],
                "item_name": scrub_public_text(qr["item_name"]),
                "category": qr["category"],
                "brand": scrub_public_text(qr.get("brand", "")),
                "colour": scrub_public_text(qr.get("colour", "")),
                "description": f"Found via FindIt AI QR tag scan. Note: {safe_note}",
                "found_date": date.today().isoformat(),
                "location_name": safe_location,
                "handover_preference": "institution_office",
                "reported_via": "qr",
                "status": "potential_match_identified",
            }
        ).execute()
        if found_res.data:
            created_found_id = found_res.data[0]["id"]

    sb.table("qr_scan_events").insert(
        {
            "qr_id": qr["id"],
            "scanner_user_id": user.id if user else None,
            "found_location": safe_location,
            "finder_note": safe_note,
            "created_found_item_id": created_found_id,
        }
    ).execute()

    # Notify registered owner privately
    sb.table("notifications").insert(
        {
            "user_id": qr["user_id"],
            "notification_type": "qr_item_scanned",
            "title": f"Your QR-Tagged Item '{scrub_public_text(qr['item_name'])}' Was Scanned!",
            "message": f"Someone reported finding your item near '{safe_location}'. Note: {safe_note or 'No extra note.'}",
            "related_entity_type": "qr_registration",
            "related_entity_id": qr["id"],
            "link_path": "/qr-register",
        }
    ).execute()

    return {
        "reported": True,
        "message": "Thank you! The registered owner has been notified securely without exposing their personal contact details.",
        "created_found_item_id": created_found_id,
    }
