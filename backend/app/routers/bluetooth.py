import hashlib
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException

from app.core.database import get_supabase_admin
from app.core.security import AuthenticatedUser, get_current_user, write_audit_log
from app.models.schemas import BluetoothPingRequest, BluetoothRegisterRequest

router = APIRouter(prefix="/api/bluetooth", tags=["Bluetooth & IoT Trackers"])


@router.get("/devices")
def list_my_bluetooth_devices(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    return (
        sb.table("bluetooth_devices")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )


@router.post("/devices")
def register_bluetooth_device(payload: BluetoothRegisterRequest, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    ble_hash = hashlib.sha256(payload.ble_identifier.encode("utf-8")).hexdigest()[:24]
    row = {
        "user_id": user.id,
        "institution_id": payload.institution_id or user.primary_institution_id,
        "device_name": payload.device_name,
        "tracker_type": payload.tracker_type,
        "ble_identifier_hash": ble_hash,
        "associated_item_name": payload.associated_item_name,
        "connection_status": "simulated" if payload.is_simulated else "disconnected",
        "is_simulated": payload.is_simulated,
    }
    res = sb.table("bluetooth_devices").insert(row).execute()
    created = res.data[0]
    write_audit_log(user.id, "ble_device_registered", "bluetooth_devices", created["id"], row["institution_id"])
    return created


@router.post("/devices/{device_id}/ping")
def record_bluetooth_detection(
    device_id: str,
    payload: BluetoothPingRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    dev_res = sb.table("bluetooth_devices").select("*").eq("id", device_id).eq("user_id", user.id).limit(1).execute()
    if not dev_res.data:
        raise HTTPException(status_code=404, detail="Bluetooth tracker not found.")

    now_iso = datetime.now(timezone.utc).isoformat()
    status_val = "simulated" if payload.is_simulated else "connected"
    sb.table("bluetooth_devices").update(
        {
            "connection_status": status_val,
            "is_simulated": payload.is_simulated,
            "battery_level": payload.battery_level,
            "last_seen_location": payload.location_name,
            "last_seen_lat": payload.latitude,
            "last_seen_lng": payload.longitude,
            "last_seen_at": now_iso,
        }
    ).eq("id", device_id).execute()

    hist = sb.table("bluetooth_detection_history").insert(
        {
            "device_id": device_id,
            "rssi": payload.rssi,
            "proximity_label": payload.proximity_label,
            "location_name": payload.location_name,
            "latitude": payload.latitude,
            "longitude": payload.longitude,
            "is_simulated": payload.is_simulated,
        }
    ).execute()

    return {"recorded": True, "is_simulated": payload.is_simulated, "event": hist.data[0] if hist.data else {}}


@router.get("/devices/{device_id}/history")
def get_bluetooth_history(device_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    dev = sb.table("bluetooth_devices").select("id").eq("id", device_id).eq("user_id", user.id).limit(1).execute()
    if not dev.data:
        raise HTTPException(status_code=404, detail="Bluetooth tracker not found.")
    return (
        sb.table("bluetooth_detection_history")
        .select("*")
        .eq("device_id", device_id)
        .order("detected_at", desc=True)
        .limit(40)
        .execute()
        .data
        or []
    )
