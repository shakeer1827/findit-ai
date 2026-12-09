import secrets
from datetime import date, datetime, timezone
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.core.database import get_supabase_admin
from app.core.privacy import scrub_public_text
from app.core.security import AuthenticatedUser, require_roles, write_audit_log
from app.models.schemas import CCTVCameraCreate
from app.services.cctv_service import analyze_frame_for_unattended_items, get_cctv_capabilities

router = APIRouter(prefix="/api/cctv", tags=["CCTV Unattended Item Detection"])


@router.get("/capabilities")
def cctv_capabilities():
    return get_cctv_capabilities()


@router.get("/cameras")
def list_cameras(user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"]))):
    sb = get_supabase_admin()
    q = sb.table("cctv_cameras").select("*").order("created_at", desc=True)
    if user.role == "institution_admin" and user.primary_institution_id:
        q = q.eq("institution_id", user.primary_institution_id)
    return q.execute().data or []


@router.post("/cameras")
def register_camera(
    payload: CCTVCameraCreate,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    if user.role == "institution_admin" and payload.institution_id != user.primary_institution_id:
        raise HTTPException(status_code=403, detail="Cannot register cameras for another institution.")
    sb = get_supabase_admin()
    # Verify approved management access request exists for this CCTV resource
    req = (
        sb.table("management_access_requests")
        .select("*")
        .eq("id", payload.access_request_id)
        .eq("institution_id", payload.institution_id)
        .eq("module_type", "cctv")
        .eq("status", "approved")
        .limit(1)
        .execute()
    )
    if not req.data:
        raise HTTPException(
            status_code=403,
            detail="CCTV camera registration requires an APPROVED college/institution management access request first.",
        )

    res = sb.table("cctv_cameras").insert(
        {
            **payload.model_dump(),
            "is_authorized": True,
            "created_by": user.id,
        }
    ).execute()
    created = res.data[0]
    write_audit_log(user.id, "cctv_camera_registered", "cctv_cameras", created["id"], payload.institution_id)
    return created


@router.post("/cameras/{camera_id}/analyze-frame")
async def analyze_cctv_frame(
    camera_id: str,
    is_demo_sample: bool = Form(default=True),
    file: UploadFile = File(...),
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    cam_res = sb.table("cctv_cameras").select("*").eq("id", camera_id).limit(1).execute()
    if not cam_res.data:
        raise HTTPException(status_code=404, detail="Camera not found.")
    cam = cam_res.data[0]
    if user.role == "institution_admin" and cam.get("institution_id") != user.primary_institution_id:
        raise HTTPException(status_code=403, detail="Cannot access cameras outside your institution.")
    if not cam.get("is_authorized"):
        raise HTTPException(status_code=403, detail="Camera does not have institutional management authorization.")

    raw = await file.read()
    if len(raw) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Frame image exceeds 5MB limit.")

    result = analyze_frame_for_unattended_items(raw, is_demo_sample=is_demo_sample)
    now_iso = datetime.now(timezone.utc).isoformat()
    sb.table("cctv_cameras").update({"last_analyzed_at": now_iso}).eq("id", camera_id).execute()

    created_events = []
    for det in result.get("detections", []):
        ev = sb.table("cctv_detection_events").insert(
            {
                "camera_id": camera_id,
                "institution_id": cam["institution_id"],
                "detected_category": det["category"],
                "confidence": det["confidence"],
                "bounding_box": det["bounding_box"],
                "is_demo_sample": is_demo_sample,
                "review_status": "pending",
            }
        ).execute()
        if ev.data:
            created_events.append(ev.data[0])

    return {**result, "events_recorded": created_events}


@router.get("/detections")
def list_detections(user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"]))):
    sb = get_supabase_admin()
    q = sb.table("cctv_detection_events").select("*").order("detected_at", desc=True).limit(80)
    if user.role == "institution_admin" and user.primary_institution_id:
        q = q.eq("institution_id", user.primary_institution_id)
    return q.execute().data or []


@router.post("/detections/{event_id}/convert")
def convert_detection_to_found(
    event_id: str,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    ev_res = sb.table("cctv_detection_events").select("*").eq("id", event_id).limit(1).execute()
    if not ev_res.data:
        raise HTTPException(status_code=404, detail="Detection event not found.")
    ev = ev_res.data[0]
    if user.role == "institution_admin" and ev.get("institution_id") != user.primary_institution_id:
        raise HTTPException(status_code=403, detail="Cannot convert detections outside your institution.")
    cam = sb.table("cctv_cameras").select("camera_name, location_name, latitude, longitude").eq("id", ev["camera_id"]).limit(1).execute().data[0]

    safe_loc = scrub_public_text(cam["location_name"])
    found = sb.table("found_items").insert(
        {
            "found_code": f"FND-{secrets.token_hex(3).upper()}",
            "finder_id": user.id,
            "institution_id": ev["institution_id"],
            "item_name": f"Unattended {ev['detected_category'].title()}",
            "category": "Other personal belongings",
            "description": f"Converted from authorized CCTV detection at {cam['camera_name']} ({safe_loc}). Demo sample: {ev['is_demo_sample']}.",
            "found_date": date.today().isoformat(),
            "location_name": safe_loc,
            "latitude": cam.get("latitude"),
            "longitude": cam.get("longitude"),
            "handover_preference": "authorized_staff",
            "custody_location": f"{cam['camera_name']} Security Desk",
            "ai_extracted_attributes": {
                "custody": {
                    "custody_holder_type": "institution_office",
                    "custody_holder_name": "Campus Security Desk",
                    "custody_location": f"{cam['camera_name']} Security Desk",
                    "custody_contact": "",
                }
            },
            "reported_via": "cctv",
            "status": "searching_for_match",
        }
    ).execute().data[0]

    sb.table("cctv_detection_events").update(
        {
            "review_status": "converted_to_found",
            "converted_found_item_id": found["id"],
            "reviewed_by": user.id,
        }
    ).eq("id", event_id).execute()

    write_audit_log(user.id, "cctv_detection_converted", "cctv_detection_events", event_id, ev["institution_id"])
    return {"found_item": found}
