import io
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.core.security import AuthenticatedUser, get_current_user
from app.main import app
from app.routers import (
    access_requests as access_router,
    admin as admin_router,
    bluetooth as bluetooth_router,
    cctv as cctv_router,
    items as items_router,
    kiosk as kiosk_router,
)
from test_audit_fixes_and_features import FakeSupabase, _seed_db, _set_role


@pytest.fixture
def mod_env(monkeypatch):
    seed = _seed_db()
    seed.update(
        {
            "cctv_cameras": [],
            "cctv_detection_events": [],
            "kiosks": [],
            "bluetooth_devices": [],
            "bluetooth_detection_history": [],
        }
    )
    fake_sb = FakeSupabase(seed)
    for mod in (access_router, admin_router, bluetooth_router, cctv_router, items_router, kiosk_router):
        monkeypatch.setattr(mod, "get_supabase_admin", lambda: fake_sb)
    import app.core.security as sec_mod
    monkeypatch.setattr(sec_mod, "get_supabase_admin", lambda: fake_sb)
    sec_mod._rate_buckets.clear()

    current = {
        "user": AuthenticatedUser(
            id="student-1",
            email="s@example.edu",
            role="student_user",
            full_name="Shakeer",
            primary_institution_id="inst-1",
        )
    }
    app.dependency_overrides[get_current_user] = lambda: current["user"]
    yield fake_sb, current
    app.dependency_overrides.clear()


def _sample_png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=(30, 80, 160)).save(buf, format="PNG")
    return buf.getvalue()


def test_access_requests_and_cctv_cross_institution_security(mod_env):
    sb, current = mod_env
    client = TestClient(app)

    # 1. Privacy compliance checkbox is mandatory
    _set_role(current, "student-1", "student_user", "inst-1")
    bad_req = client.post(
        "/api/access-requests",
        json={
            "institution_id": "inst-1",
            "module_type": "cctv",
            "resource_name": "Library Lobby Cam",
            "location_description": "Main Library entrance",
            "justification": "Needed to detect unattended laptops in study hall.",
            "privacy_compliance_confirmed": False,
        },
    )
    assert bad_req.status_code == 400

    ok_req = client.post(
        "/api/access-requests",
        json={
            "institution_id": "inst-1",
            "module_type": "cctv",
            "resource_name": "Library Lobby Cam",
            "location_description": "Main Library entrance",
            "justification": "Needed to detect unattended laptops in study hall.",
            "privacy_compliance_confirmed": True,
        },
    )
    assert ok_req.status_code == 200
    req_id = ok_req.json()["id"]

    # 2. Other-institution admin cannot review inst-1 access request or register cameras there
    _set_role(current, "other-admin", "institution_admin", "inst-other")
    assert (
        client.post(f"/api/access-requests/{req_id}/review", json={"status": "approved", "review_notes": "ok"}).status_code
        == 403
    )

    # 3. inst-1 admin approves request, registers camera, analyzes demo sample, and converts detection
    _set_role(current, "instadmin-1", "institution_admin", "inst-1")
    assert client.post(f"/api/access-requests/{req_id}/review", json={"status": "approved", "review_notes": "Approved"}).status_code == 200

    cam_res = client.post(
        "/api/cctv/cameras",
        json={
            "institution_id": "inst-1",
            "access_request_id": req_id,
            "camera_name": "Cam 01",
            "location_name": "Library Lobby",
            "mode": "demo_sample",
        },
    )
    assert cam_res.status_code == 200
    cam_id = cam_res.json()["id"]

    # Other-institution admin is blocked from registering or analyzing inst-1 cameras
    _set_role(current, "other-admin", "institution_admin", "inst-other")
    assert (
        client.post(
            "/api/cctv/cameras",
            json={
                "institution_id": "inst-1",
                "access_request_id": req_id,
                "camera_name": "Sneaky Cam",
                "location_name": "Library",
                "mode": "demo_sample",
            },
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/cctv/cameras/{cam_id}/analyze-frame",
            data={"is_demo_sample": "true"},
            files={"file": ("frame.png", _sample_png_bytes(), "image/png")},
        ).status_code
        == 403
    )

    # Convert a detection event as inst-1 admin -> sets searching_for_match & custody metadata
    sb.tables["cctv_detection_events"].append(
        {
            "id": "det-1",
            "camera_id": cam_id,
            "institution_id": "inst-1",
            "detected_category": "backpack",
            "confidence": 0.88,
            "bounding_box": {},
            "is_demo_sample": True,
            "review_status": "pending",
        }
    )
    assert client.post("/api/cctv/detections/det-1/convert").status_code == 403

    _set_role(current, "instadmin-1", "institution_admin", "inst-1")
    conv = client.post("/api/cctv/detections/det-1/convert")
    assert conv.status_code == 200
    found_item = conv.json()["found_item"]
    assert found_item["status"] == "searching_for_match"
    assert found_item["ai_extracted_attributes"]["custody"]["custody_holder_type"] == "institution_office"


def test_kiosk_cross_institution_and_scrubbed_status(mod_env):
    sb, current = mod_env
    client = TestClient(app)

    sb.tables["management_access_requests"].append(
        {
            "id": "req-kiosk-1",
            "institution_id": "inst-1",
            "module_type": "kiosk",
            "resource_name": "Main Gate Kiosk",
            "status": "approved",
        }
    )

    _set_role(current, "other-admin", "institution_admin", "inst-other")
    assert (
        client.post(
            "/api/kiosk/register",
            json={
                "institution_id": "inst-1",
                "access_request_id": "req-kiosk-1",
                "kiosk_name": "Gate Kiosk",
                "building_location": "Main Gate",
            },
        ).status_code
        == 403
    )

    sb.tables["lost_items"].append(
        {
            "id": "lost-kiosk",
            "report_code": "LST-KSK01",
            "user_id": "student-1",
            "institution_id": "inst-1",
            "item_name": "Wallet call 9876543210",
            "category": "Wallets",
            "lost_date": "2026-12-09",
            "location_name": "Email owner@uni.edu Gate",
            "status": "searching_for_match",
        }
    )
    st = client.get("/api/kiosk/status/lst-ksk01")
    assert st.status_code == 200
    body = st.json()
    assert "9876543210" not in body["item_name"]
    assert "owner@uni.edu" not in body["location_name"]
    assert "user_id" not in body


def test_bluetooth_user_isolation_and_identifier_hashing(mod_env):
    _sb, current = mod_env
    client = TestClient(app)

    _set_role(current, "student-1", "student_user", "inst-1")
    reg = client.post(
        "/api/bluetooth/devices",
        json={
            "device_name": "Keys Tile",
            "ble_identifier": "RAW-SERIAL-998877",
            "associated_item_name": "Dorm Keys",
            "is_simulated": True,
        },
    )
    assert reg.status_code == 200
    dev = reg.json()
    assert "RAW-SERIAL-998877" not in str(dev)
    assert dev["ble_identifier_hash"]

    # Another user cannot view or ping student-1's BLE device
    _set_role(current, "stranger-1", "student_user", "inst-1")
    assert client.get("/api/bluetooth/devices").json() == []
    assert client.get(f"/api/bluetooth/devices/{dev['id']}/history").status_code == 404
    assert (
        client.post(f"/api/bluetooth/devices/{dev['id']}/ping", json={"proximity_label": "near", "is_simulated": True}).status_code
        == 404
    )


def test_voice_upload_validation_and_parse(mod_env):
    _sb, current = mod_env
    client = TestClient(app)
    _set_role(current, "student-1", "student_user", "inst-1")

    empty_res = client.post("/api/voice/transcribe", files={"file": ("clip.webm", b"", "audio/webm")})
    assert empty_res.status_code == 400

    bad_ext = client.post("/api/voice/transcribe", files={"file": ("payload.exe", b"1234", "application/octet-stream")})
    assert bad_ext.status_code == 400

    parsed = client.post(
        "/api/voice/parse",
        json={"transcript": "I lost my black Samsung phone near the central library", "intent": "report_lost"},
    )
    assert parsed.status_code == 200
    assert parsed.json()["structured"]["colour"].lower() == "black"


def test_admin_weights_roles_and_scoped_overview(mod_env):
    sb, current = mod_env
    client = TestClient(app)

    sb.tables["audit_logs"].extend(
        [
            {"id": "a1", "institution_id": "inst-1", "action": "lost_item_created", "target_table": "lost_items", "created_at": "2026-12-09T09:00:00Z"},
            {"id": "a2", "institution_id": "inst-pending", "action": "lost_item_created", "target_table": "lost_items", "created_at": "2026-12-09T09:01:00Z"},
        ]
    )
    sb.tables["agent_execution_logs"].extend(
        [
            {"id": "ag1", "item_id": "lost-1", "agent_name": "Text Agent", "status": "completed", "duration_ms": 5, "created_at": "2026-12-09T09:00:00Z"},
            {"id": "ag2", "item_id": "found-other-inst", "agent_name": "Text Agent", "status": "completed", "duration_ms": 5, "created_at": "2026-12-09T09:01:00Z"},
        ]
    )

    _set_role(current, "student-1", "student_user", "inst-1")
    assert client.get("/api/admin/overview").status_code == 403

    _set_role(current, "instadmin-1", "institution_admin", "inst-1")
    ov = client.get("/api/admin/overview").json()
    assert all(log["institution_id"] == "inst-1" for log in ov["recent_audit_logs"])
    assert [log["id"] for log in ov["recent_agent_logs"]] == ["ag1"]

    bad_weights = client.put(
        "/api/matching/weights",
        json={
            "image_weight": 0.5,
            "description_weight": 0.5,
            "attributes_weight": 0.5,
            "location_weight": 0.1,
            "datetime_weight": 0.1,
            "strong_threshold": 0.78,
            "possible_threshold": 0.52,
            "low_threshold": 0.30,
        },
    )
    assert bad_weights.status_code == 400

    _set_role(current, "super-1", "super_admin", "inst-1")
    assert client.patch("/api/admin/users/student-1/role", json={"role": "hacker_admin"}).status_code == 400


def test_item_image_upload_mime_validation(mod_env):
    _sb, current = mod_env
    client = TestClient(app)
    _set_role(current, "student-1", "student_user", "inst-1")

    bad_mime = client.post(
        "/api/items/lost/lost-1/image",
        files={"file": ("notes.txt", b"not an image", "text/plain")},
    )
    assert bad_mime.status_code == 400
