import copy
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.security import AuthenticatedUser, get_current_user
from app.main import app
from app.models.schemas import FoundItemCreate
from app.routers import admin as admin_router
from app.routers import dashboard as dashboard_router
from app.routers import institutions as institutions_router
from app.routers import items as items_router
from app.routers import matching as matching_router
from app.routers import notifications as notifications_router
from app.routers import qr as qr_router
from app.routers import recovery as recovery_router
from app.routers import verification as verification_router
from app.agents.matching_agent import run_matching_agent


class _FakeResponse:
    def __init__(self, data, count=None):
        self.data = data
        self.count = count if count is not None else len(data)


class _FakeTableQuery:
    def __init__(self, tables: dict, table_name: str):
        self._tables = tables
        self._table_name = table_name
        self._op = "select"
        self._filters = []
        self._negate_next = False
        self._or_expr = None
        self._order_col = None
        self._order_desc = False
        self._limit_n = None
        self._payload = None

    @property
    def not_(self):
        self._negate_next = True
        return self

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def insert(self, payload):
        self._op = "insert"
        self._payload = copy.deepcopy(payload)
        return self

    def update(self, payload):
        self._op = "update"
        self._payload = copy.deepcopy(payload)
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, col, val):
        neg = self._negate_next
        self._negate_next = False
        self._filters.append(("eq", col, val, neg))
        return self

    def neq(self, col, val):
        neg = self._negate_next
        self._negate_next = False
        self._filters.append(("eq", col, val, not neg))
        return self

    def in_(self, col, vals):
        neg = self._negate_next
        self._negate_next = False
        self._filters.append(("in", col, set(vals), neg))
        return self

    def or_(self, expr: str):
        self._or_expr = expr
        return self

    def order(self, col, desc=False):
        self._order_col = col
        self._order_desc = desc
        return self

    def limit(self, n: int):
        self._limit_n = n
        return self

    def _matches(self, row: dict) -> bool:
        for kind, col, val, neg in self._filters:
            hit = True
            if kind == "eq":
                hit = row.get(col) == val
            elif kind == "in":
                hit = row.get(col) in val
            if neg:
                hit = not hit
            if not hit:
                return False
        if self._or_expr:
            clauses = [c.strip() for c in self._or_expr.split(",") if ".eq." in c]
            if clauses:
                ok = False
                for c in clauses:
                    col, val = c.split(".eq.", 1)
                    if str(row.get(col)) == val:
                        ok = True
                        break
                if not ok:
                    return False
        return True

    def execute(self):
        rows = self._tables.setdefault(self._table_name, [])
        if self._op == "insert":
            to_insert = self._payload if isinstance(self._payload, list) else [self._payload]
            inserted = []
            for item in to_insert:
                rec = copy.deepcopy(item)
                rec.setdefault("id", f"{self._table_name}-{len(rows) + 1}")
                rec.setdefault("created_at", f"2026-12-09T10:{len(rows):02d}:00+00:00")
                rows.append(rec)
                inserted.append(copy.deepcopy(rec))
            return _FakeResponse(inserted)

        matched = [r for r in rows if self._matches(r)]

        if self._op == "update":
            updated = []
            for r in matched:
                r.update(copy.deepcopy(self._payload))
                updated.append(copy.deepcopy(r))
            return _FakeResponse(updated)

        if self._op == "delete":
            matched_ids = {id(r) for r in matched}
            self._tables[self._table_name] = [r for r in rows if id(r) not in matched_ids]
            return _FakeResponse(copy.deepcopy(matched))

        result = [copy.deepcopy(r) for r in matched]
        if self._order_col:
            result.sort(key=lambda r: str(r.get(self._order_col, "")), reverse=self._order_desc)
        if self._limit_n is not None:
            result = result[: self._limit_n]
        return _FakeResponse(result)


class _FakeStorageBucket:
    def create_signed_url(self, path, _expires):
        return {"signedURL": f"https://signed.example/{path}"}


class _FakeStorage:
    def from_(self, _bucket):
        return _FakeStorageBucket()


class FakeSupabase:
    def __init__(self, seed_tables: dict):
        self.tables = seed_tables
        self.storage = _FakeStorage()

    def table(self, name: str):
        return _FakeTableQuery(self.tables, name)


def _seed_db():
    return {
        "institutions": [
            {
                "id": "inst-1",
                "name": "Bestiu University",
                "code": "BESTIU",
                "institution_type": "university",
                "city": "Anantapur",
                "state": "AP",
                "country": "India",
                "contact_office_name": "Main Security",
                "is_verified": True,
                "allow_cross_institution_matching": True,
                "created_at": "2026-12-01T00:00:00Z",
            },
            {
                "id": "inst-pending",
                "name": "Pending Tech",
                "code": "PTECH",
                "institution_type": "college",
                "city": "Bengaluru",
                "state": "KA",
                "country": "India",
                "contact_office_name": "Admin",
                "is_verified": False,
                "allow_cross_institution_matching": True,
                "created_at": "2026-12-02T00:00:00Z",
            },
        ],
        "profiles": [
            {"id": "student-1", "full_name": "Shakeer Student", "email": "s@example.edu", "role": "student_user", "primary_institution_id": "inst-1", "is_active": True},
            {"id": "finder-1", "full_name": "Ravi Finder", "email": "f@example.edu", "role": "finder", "primary_institution_id": "inst-1", "is_active": True},
            {"id": "stranger-1", "full_name": "Other User", "email": "o@example.edu", "role": "student_user", "primary_institution_id": "inst-1", "is_active": True},
            {"id": "instadmin-1", "full_name": "Campus Admin", "email": "ia@example.edu", "role": "institution_admin", "primary_institution_id": "inst-1", "is_active": True},
            {"id": "super-1", "full_name": "Super Admin", "email": "sa@example.edu", "role": "super_admin", "primary_institution_id": "inst-1", "is_active": True},
        ],
        "lost_items": [
            {
                "id": "lost-1",
                "report_code": "LST-111111",
                "user_id": "student-1",
                "institution_id": "inst-1",
                "item_name": "Black Samsung Phone",
                "category": "Mobile phones",
                "brand": "Samsung",
                "colour": "Black",
                "description": "Black Samsung Galaxy with mountain wallpaper",
                "distinguishing_marks": "tiny scratch on camera ring",
                "lost_date": "2026-12-07",
                "location_name": "Central Library",
                "building_or_zone": "2nd Floor",
                "cross_institution_searchable": True,
                "status": "searching_for_match",
                "ai_extracted_attributes": {},
                "created_at": "2026-12-07T09:00:00Z",
            }
        ],
        "found_items": [
            {
                "id": "found-1",
                "found_code": "FND-222222",
                "finder_id": "finder-1",
                "institution_id": "inst-1",
                "item_name": "Samsung Galaxy Phone",
                "category": "Mobile phones",
                "brand": "Samsung",
                "colour": "Black",
                "description": "Found black Samsung phone with mountain wallpaper",
                "distinguishing_marks": "scratch on camera bezel",
                "found_date": "2026-12-08",
                "location_name": "Central Library",
                "building_or_zone": "2nd Floor",
                "handover_preference": "arrange_collection",
                "custody_location": "Library Main Inquiry Counter",
                "cross_institution_searchable": True,
                "status": "searching_for_match",
                "ai_extracted_attributes": {
                    "custody": {
                        "custody_holder_type": "with_finder",
                        "custody_holder_name": "Ravi Finder",
                        "custody_location": "Library Main Inquiry Counter",
                        "custody_contact": "Available 10am-4pm via claim chat",
                    }
                },
                "created_at": "2026-12-08T10:00:00Z",
            },
            {
                "id": "found-other-inst",
                "found_code": "FND-999999",
                "finder_id": "finder-1",
                "institution_id": "inst-pending",
                "item_name": "Blue Wallet",
                "category": "Wallets",
                "brand": "Wildcraft",
                "colour": "Blue",
                "description": "Blue wallet found near auditorium",
                "distinguishing_marks": "",
                "found_date": "2026-12-01",
                "location_name": "Auditorium",
                "handover_preference": "institution_office",
                "custody_location": "Main Desk",
                "cross_institution_searchable": True,
                "status": "reported_found",
                "ai_extracted_attributes": {},
                "created_at": "2026-12-01T10:00:00Z",
            },
        ],
        "item_images": [],
        "potential_matches": [
            {
                "id": "match-1",
                "lost_item_id": "lost-1",
                "found_item_id": "found-1",
                "overall_score": 0.84,
                "match_tier": "strong",
                "status": "pending",
                "explanation": "Strong match on category, brand, colour, and location",
                "signal_breakdown": {"image": None, "description": 0.8, "attributes": 0.9, "location": 0.95, "datetime": 0.8},
                "matching_reasons": ["Same brand Samsung"],
                "conflicting_flags": [],
            }
        ],
        "ownership_claims": [],
        "verification_questions": [],
        "recovery_records": [],
        "notifications": [],
        "audit_logs": [],
        "agent_execution_logs": [],
        "management_access_requests": [],
        "qr_registrations": [],
    }


@pytest.fixture
def fake_env(monkeypatch):
    fake_sb = FakeSupabase(_seed_db())
    for mod in (
        admin_router,
        dashboard_router,
        institutions_router,
        items_router,
        matching_router,
        notifications_router,
        qr_router,
        recovery_router,
        verification_router,
    ):
        monkeypatch.setattr(mod, "get_supabase_admin", lambda: fake_sb)
    import app.core.security as sec_mod
    monkeypatch.setattr(sec_mod, "get_supabase_admin", lambda: fake_sb)

    current = {"user": AuthenticatedUser(id="student-1", email="s@example.edu", role="student_user", full_name="Shakeer", primary_institution_id="inst-1")}
    app.dependency_overrides[get_current_user] = lambda: current["user"]
    yield fake_sb, current
    app.dependency_overrides.clear()


def _set_role(current, user_id: str, role: str, inst_id: str = "inst-1"):
    current["user"] = AuthenticatedUser(id=user_id, email=f"{user_id}@example.edu", role=role, full_name=user_id, primary_institution_id=inst_id)


def test_found_item_custody_conditional_validation():
    # With Me (Finder) succeeds without desk details when handoff location & safe coordination note are given
    ok_with_me = FoundItemCreate(
        item_name="Black Phone",
        category="Mobile phones",
        description="Black phone found near gate",
        found_date="2026-12-08",
        location_name="Main Gate",
        institution_id="inst-1",
        custody_holder_type="with_finder",
        custody_location="Campus Library Entrance Bench",
        custody_contact="Coordinate in claim chat between 10am and 4pm",
    )
    assert ok_with_me.custody_holder_type == "with_finder"

    # With Me fails if safe coordination note is missing
    with pytest.raises(ValidationError):
        FoundItemCreate(
            item_name="Black Phone",
            category="Mobile phones",
            description="Black phone found near gate",
            found_date="2026-12-08",
            location_name="Main Gate",
            institution_id="inst-1",
            custody_holder_type="with_finder",
            custody_location="Campus Library Entrance Bench",
            custody_contact="",
        )

    # Police Station requires station name
    with pytest.raises(ValidationError):
        FoundItemCreate(
            item_name="Wallet",
            category="Wallets",
            description="Brown wallet",
            found_date="2026-12-08",
            location_name="Bus Stand",
            institution_id="inst-1",
            custody_holder_type="police_station",
            custody_holder_name="",
            custody_location="Platform 1 Outpost",
        )


def test_institution_registration_and_modification_restricted_to_admins(fake_env):
    _sb, current = fake_env
    client = TestClient(app)

    payload = {"name": "Unauthorized Campus", "code": "UNAUTH", "institution_type": "college"}
    # Student cannot create, modify, verify, or view unverified institutions
    _set_role(current, "student-1", "student_user")
    assert client.post("/api/institutions", json=payload).status_code == 403
    assert client.patch("/api/institutions/inst-1", json={"city": "Hack"}).status_code == 403
    assert client.post("/api/institutions/inst-pending/verify").status_code == 403
    student_list = client.get("/api/institutions?include_unverified=true")
    assert student_list.status_code == 200
    assert all(r["is_verified"] for r in student_list.json())
    assert "inst-pending" not in {r["id"] for r in student_list.json()}

    # Finder cannot create either
    _set_role(current, "finder-1", "finder")
    assert client.post("/api/institutions", json=payload).status_code == 403

    # Institution Admin can create (starts unverified) and update own institution, not verify or touch other inst
    _set_role(current, "instadmin-1", "institution_admin", "inst-1")
    created = client.post("/api/institutions", json={"name": "New Campus", "code": "NEWC"})
    assert created.status_code == 200
    assert created.json()["is_verified"] is False
    assert client.patch("/api/institutions/inst-1", json={"city": "Tirupati"}).status_code == 200
    assert client.patch("/api/institutions/inst-pending", json={"city": "Other"}).status_code == 403
    assert client.post("/api/institutions/inst-pending/verify").status_code == 403

    # Super Admin can verify
    _set_role(current, "super-1", "super_admin", "inst-1")
    verified = client.post("/api/institutions/inst-pending/verify")
    assert verified.status_code == 200
    assert verified.json()["is_verified"] is True


def test_dashboard_and_matches_counts_are_consistent(fake_env):
    _sb, current = fake_env
    client = TestClient(app)
    _set_role(current, "student-1", "student_user")

    dash = client.get("/api/dashboard/summary").json()
    matches = client.get("/api/matching/list?mine_only=true").json()
    assert dash["stats"]["total_lost_reports"] == 1
    assert dash["stats"]["potential_matches"] == len(matches) == 1


def test_claim_lifecycle_cancel_redaction_handoff_and_messaging(fake_env):
    sb, current = fake_env
    client = TestClient(app)
    _set_role(current, "student-1", "student_user")

    # 1. Start claim & cancel before submitting
    c1 = client.post("/api/verification/claims", json={"found_item_id": "found-1", "lost_item_id": "lost-1", "match_id": "match-1"})
    assert c1.status_code == 200
    c1_id = c1.json()["claim"]["id"]
    cancel_resp = client.post(f"/api/verification/claims/{c1_id}/cancel")
    assert cancel_resp.status_code == 200
    assert cancel_resp.json()["cancelled"] is True
    assert sb.tables["found_items"][0]["status"] == "potential_match_identified"

    # 2. Start a second claim and verify sensitive PIN/card rejection
    c2 = client.post("/api/verification/claims", json={"found_item_id": "found-1", "lost_item_id": "lost-1", "match_id": "match-1"})
    assert c2.status_code == 200
    claim_id = c2.json()["claim"]["id"]
    questions = c2.json()["questions"]

    bad_submit = client.post(
        "/api/verification/submit",
        json={
            "claim_id": claim_id,
            "answers": [{"question_id": q["id"], "answer": "My PIN: 4821 and card 4111 2222 3333 4444"} for q in questions],
        },
    )
    assert bad_submit.status_code == 400

    # 3. Submit safe matching answers -> approved & creates recovery record
    good_submit = client.post(
        "/api/verification/submit",
        json={
            "claim_id": claim_id,
            "answers": [{"question_id": q["id"], "answer": "Samsung Black mountain wallpaper scratch camera"} for q in questions],
        },
    )
    assert good_submit.status_code == 200
    assert good_submit.json()["status"] == "approved"
    assert good_submit.json()["collection_status"] == "ready_for_collection"

    # Cannot cancel an already submitted/approved claim
    assert client.post(f"/api/verification/claims/{claim_id}/cancel").status_code == 400

    # 4. Schedule safe handoff -> blocks PII in location/note, succeeds with campus spot
    bad_sched = client.post(
        f"/api/verification/claims/{claim_id}/schedule",
        json={
            "public_meetup_point": "Library desk call 9876543210",
            "scheduled_at": "2026-12-10T14:00:00Z",
            "coordination_note": "Reach me at leak@example.com",
        },
    )
    assert bad_sched.status_code == 400

    ok_sched = client.post(
        f"/api/verification/claims/{claim_id}/schedule",
        json={
            "public_meetup_point": "Central Library Helpdesk",
            "scheduled_at": "2026-12-10T14:00:00Z",
            "coordination_note": "Will wear a green backpack at desk",
        },
    )
    assert ok_sched.status_code == 200
    assert ok_sched.json()["recovery"]["status"] == "collection_scheduled"

    # 5. Privacy-preserving messaging -> redacts phone & email, forbids stranger
    msg_resp = client.post(
        f"/api/verification/claims/{claim_id}/messages",
        json={"message": "Meet at security desk, my phone is 9876543210 and email owner@gmail.com"},
    )
    assert msg_resp.status_code == 200
    body = msg_resp.json()
    assert body["redacted"] is True
    assert "9876543210" not in body["message"]
    assert "owner@gmail.com" not in body["message"]

    # Stranger cannot read or post messages on another user's claim
    _set_role(current, "stranger-1", "student_user")
    assert client.get(f"/api/verification/claims/{claim_id}/messages").status_code == 403
    assert client.post(f"/api/verification/claims/{claim_id}/messages", json={"message": "hi"}).status_code == 403

    # Finder sees approved claim for handoff without private verification answers
    _set_role(current, "finder-1", "finder")
    finder_claims = client.get("/api/verification/claims").json()
    assert len(finder_claims) == 1
    assert finder_claims[0]["viewer_role"] == "finder"
    assert finder_claims[0]["questions"] == []
    assert finder_claims[0]["admin_notes"] == ""


def test_search_filters_and_report_management_audit_and_duplicates(fake_env):
    _sb, current = fake_env
    client = TestClient(app)
    _set_role(current, "student-1", "student_user")

    # Search with date_to excludes found-1 (2026-12-08) and keeps found-other-inst (2026-12-01)
    res = client.get("/api/search?item_type=found&date_to=2026-12-05").json()
    assert res["count"] == 1
    assert res["total_available"] == 2
    assert res["results"][0]["found_code"] == "FND-999999"

    # Duplicate check detects existing lost Samsung Phone
    dups = client.get(
        "/api/items/check-duplicates?item_type=lost&item_name=Black%20Samsung%20Phone&category=Mobile%20phones&institution_id=inst-1&location_name=Central%20Library&brand=Samsung&colour=Black"
    ).json()
    assert len(dups) >= 1
    assert dups[0]["code"] == "LST-111111"

    # Edit & close with reason -> recorded in audit history; unauthorized user blocked
    _set_role(current, "stranger-1", "student_user")
    assert client.patch("/api/lost-items/lost-1", json={"item_name": "Tampered"}).status_code == 403
    assert client.get("/api/items/lost/lost-1/history").status_code == 403

    _set_role(current, "student-1", "student_user")
    upd = client.patch("/api/lost-items/lost-1", json={"status": "closed", "close_reason": "Found in hostel"})
    assert upd.status_code == 200
    hist = client.get("/api/items/lost/lost-1/history").json()
    assert len(hist) >= 1
    assert hist[0]["metadata"]["close_reason"] == "Found in hostel"


def test_moderation_queue_authorization_and_actions(fake_env):
    _sb, current = fake_env
    client = TestClient(app)

    _set_role(current, "student-1", "student_user")
    assert client.get("/api/admin/moderation-queue").status_code == 403
    assert client.post("/api/admin/reports/lost/lost-1/moderate", json={"action": "flag_suspicious"}).status_code == 403

    _set_role(current, "instadmin-1", "institution_admin", "inst-1")
    q = client.get("/api/admin/moderation-queue")
    assert q.status_code == 200
    assert q.json()["pending_institutions"] == []  # Only super_admin reviews institution registrations

    # Cross-institution moderation is blocked for institution_admin
    assert client.post("/api/admin/reports/found/found-other-inst/moderate", json={"action": "flag_suspicious"}).status_code == 403

    # Own-institution moderation succeeds
    mod = client.post(
        "/api/admin/reports/lost/lost-1/moderate",
        json={"action": "mark_duplicate", "duplicate_of_id": "LST-000001", "moderation_note": "Duplicate entry"},
    )
    assert mod.status_code == 200
    assert mod.json()["status"] == "closed"


def test_found_item_public_details_visible_below_and_above_50_with_strict_privacy(fake_env):
    sb, current = fake_env
    # Add a low-score (<50%) found item held at a secure campus cabinet, plus accidental PII in text
    sb.tables["found_items"].append(
        {
            "id": "found-low",
            "found_code": "FND-LOW25",
            "finder_id": "finder-1",
            "institution_id": "inst-1",
            "item_name": "Silver Casio Watch",
            "category": "Watches",
            "brand": "Casio",
            "colour": "Silver",
            "description": "Analog silver watch with PIN 9988 engraved? Call 9876543210 or email secret@leak.edu",
            "distinguishing_marks": "chipped bezel near 3 o'clock",
            "found_date": "2026-12-08",
            "location_name": "Main Auditorium",
            "building_or_zone": "Ground Lobby",
            "handover_preference": "institution_office",
            "custody_location": "Security Vault Room B-204 Locker 9",
            "cross_institution_searchable": True,
            "status": "potential_match_identified",
            "ai_extracted_attributes": {
                "custody": {
                    "custody_holder_type": "institution_office",
                    "custody_holder_name": "Officer Kumar Private Desk",
                    "custody_location": "Security Vault Room B-204 Locker 9",
                    "custody_contact": "ext-4421 / vault@inst.edu",
                }
            },
            "created_at": "2026-12-08T11:00:00Z",
        }
    )
    sb.tables["potential_matches"].append(
        {
            "id": "match-low",
            "lost_item_id": "lost-1",
            "found_item_id": "found-low",
            "overall_score": 0.25,
            "match_tier": "low_confidence",
            "status": "pending",
            "explanation": "Low score (25%) guidance only",
            "signal_breakdown": {"image": None, "description": 0.2, "attributes": 0.25, "location": 0.4, "datetime": 0.3},
            "matching_reasons": ["Same campus"],
            "conflicting_flags": ["Different category"],
        }
    )
    # Add private verification clue on lost item
    sb.tables["lost_items"][0]["private_verification_notes"] = "Secret IMEI tail or wallpaper: family dog photo"

    client = TestClient(app)
    _set_role(current, "stranger-1", "student_user", "inst-1")

    # 1. Public viewer on /api/search, /api/found-items, /api/found-items/{id} sees ALL public fields, ZERO private fields
    search_items = client.get("/api/search?item_type=found").json()["results"]
    low_search = next(r for r in search_items if r["id"] == "found-low")
    high_search = next(r for r in search_items if r["id"] == "found-1")
    for item in (low_search, high_search):
        assert item["item_name"]
        assert item["category"]
        assert item["brand"]
        assert item["colour"]
        assert item["description"]
        assert item["distinguishing_marks"]
        assert item["found_date"]
        assert item["location_name"]
        assert item["held_where_label"]
        assert item["safe_pickup_location"]
        # Private & theft-sensitive details MUST be withheld from public viewers
        assert "finder_id" not in item
        assert item["custody_location"] == ""
        assert item["custody_details"] is None

    # Scrubbed PII / PIN / exact locker room
    assert "9876543210" not in low_search["description"]
    assert "secret@leak.edu" not in low_search["description"]
    assert "9988" not in low_search["description"]
    assert "Room B-204" not in low_search["safe_pickup_location"]
    assert "Officer Kumar" not in str(low_search)
    assert "ext-4421" not in str(low_search)

    # Single detail endpoint & list endpoint enforce identical policy
    detail_low = client.get("/api/found-items/found-low").json()
    assert detail_low["brand"] == "Casio"
    assert detail_low["distinguishing_marks"] == "chipped bezel near 3 o'clock"
    assert detail_low["custody_location"] == ""
    assert detail_low["custody_details"] is None

    # Private verification clue NEVER exposed in lost-item search
    lost_search = client.get("/api/search?item_type=lost").json()["results"]
    assert "private_verification_notes" not in lost_search[0]
    assert "family dog" not in str(lost_search[0])

    # 2. Student owner viewing /api/matching/list and /api/matching/by-location sees full public details BELOW 50% (25%) AND ABOVE 50% (84%)
    _set_role(current, "student-1", "student_user", "inst-1")
    matches = client.get("/api/matching/list?mine_only=true").json()
    m_low = next(m for m in matches if m["id"] == "match-low")
    m_high = next(m for m in matches if m["id"] == "match-1")
    for m in (m_low, m_high):
        f = m["found_item"]
        assert f["brand"]
        assert f["colour"]
        assert f["description"]
        assert f["distinguishing_marks"]
        assert f["held_where_label"]
        assert f["safe_pickup_location"]
        assert "finder_id" not in f
        assert f["custody_location"] == ""
        assert f["custody_details"] is None  # Still unverified!

    loc_groups = client.get("/api/matching/by-location").json()
    loc_items = {f["id"]: f for f in loc_groups[0]["found_items"]}
    assert loc_items["found-low"]["description"]
    assert loc_items["found-low"]["custody_location"] == ""
    assert loc_items["found-low"]["custody_details"] is None


def test_verification_unlocks_private_custody_after_approval_only(fake_env):
    _sb, current = fake_env
    client = TestClient(app)

    _set_role(current, "student-1", "student_user", "inst-1")
    started = client.post("/api/verification/claims", json={"found_item_id": "found-1", "lost_item_id": "lost-1", "match_id": "match-1"}).json()
    claim_id = started["claim"]["id"]

    # Before submitting/approval: finder's exact name/contact are still hidden on found-item endpoints
    pre = client.get("/api/found-items/found-1").json()
    assert pre["custody_details"] is None
    assert pre["custody_location"] == ""

    # Submit passing answers -> claim approved -> custody details unlocked ONLY for verified owner
    qs = started["questions"]
    sub = client.post(
        "/api/verification/submit",
        json={"claim_id": claim_id, "answers": [{"question_id": q["id"], "answer": "Samsung Black mountain wallpaper scratch camera"} for q in qs]},
    )
    assert sub.status_code == 200
    assert sub.json()["custody_details"]["custody_location"] == "Library Main Inquiry Counter"

    # Verified owner now sees custody_details on /api/found-items/found-1 & /api/recovery
    post_owner = client.get("/api/found-items/found-1").json()
    assert post_owner["custody_details"]["custody_holder_name"] == "Ravi Finder"
    assert post_owner["custody_location"] == "Library Main Inquiry Counter"
    recs = client.get("/api/recovery").json()
    assert len(recs) == 1 and recs[0]["confirmation_code"].startswith("RCV-")

    # Another unverified user still CANNOT see private custody details for found-1
    _set_role(current, "stranger-1", "student_user", "inst-1")
    post_stranger = client.get("/api/found-items/found-1").json()
    assert post_stranger["custody_details"] is None
    assert post_stranger["custody_location"] == ""


def test_score_rounding_consistency_across_agent_dashboard_and_matches(fake_env):
    from app.agents.matching_agent import run_matching_agent

    sb, current = fake_env
    # Case 1: Agent pipeline computes fractional score (e.g. 0.576 -> 58%)
    state = {
        "source_item_type": "lost",
        "source_item": {"id": "l1", "category": "Bags", "colour": "Blue", "brand": "Skybags", "lost_date": "2026-12-08"},
        "candidate_items": [{"id": "f1", "category": "Bags", "colour": "Blue", "brand": "Nike", "found_date": "2026-12-07"}],
        "image_analysis": {"by_candidate_id": {}},
        "text_analysis": {"by_candidate_id": {"f1": {"description_score": 0.42, "attribute_score": 0.55, "category_match": True, "colour_match": True, "brand_match": False}}},
        "location_analysis": {"by_candidate_id": {"f1": {"score": 0.72, "location_summary": "Nearby"}}},
        "agent_steps": [],
    }
    res_state = run_matching_agent(state)
    top = res_state["ranked_matches"][0]
    expected_pct = round(top["overall_score"] * 100)
    assert f"({expected_pct}%)" in top["explanation"]

    # Case 2: Even if a legacy DB row has stale truncated percent (57% for 0.576), API normalizes it to 58%
    sb.tables["potential_matches"][0]["overall_score"] = 0.576
    sb.tables["potential_matches"][0]["match_tier"] = "possible"
    sb.tables["potential_matches"][0]["explanation"] = "Possible (57%). Note: This is an AI-assisted similarity estimate."

    client = TestClient(app)
    _set_role(current, "student-1", "student_user", "inst-1")
    dash = client.get("/api/dashboard/summary").json()
    matches = client.get("/api/matching/list?mine_only=true").json()
    assert round(dash["potential_matches"][0]["overall_score"] * 100) == 58
    assert "(58%)" in dash["potential_matches"][0]["explanation"]
    assert round(matches[0]["overall_score"] * 100) == 58
    assert "(58%)" in matches[0]["explanation"]


def test_secret_blocking_and_write_time_redaction_on_reports(fake_env, monkeypatch):
    monkeypatch.setattr(items_router, "execute_matching_pipeline", lambda *_args, **_kwargs: {"matches": [], "agent_steps": [], "warnings": []})
    sb, current = fake_env
    client = TestClient(app)
    _set_role(current, "student-1", "student_user", "inst-1")

    # Explicit PIN / lock code / card numbers are rejected with 422
    bad_lost = client.post(
        "/api/lost-items",
        json={
            "item_name": "Phone",
            "category": "Mobile phones",
            "description": "Phone with lock code 8421",
            "lost_date": "2026-12-08",
            "location_name": "Library",
            "institution_id": "inst-1",
        },
    )
    assert bad_lost.status_code == 422

    bad_found = client.post(
        "/api/found-items",
        json={
            "item_name": "Bank Card Wallet",
            "category": "Wallets",
            "description": "Contains card 4111 2222 3333 4444",
            "found_date": "2026-12-08",
            "location_name": "Gate 2",
            "institution_id": "inst-1",
            "custody_holder_type": "institution_office",
            "custody_location": "Security Desk",
        },
    )
    assert bad_found.status_code == 422

    # Contact PII in description / marks is redacted at write-time before saving
    ok_lost = client.post(
        "/api/lost-items",
        json={
            "item_name": "Blue Bag",
            "category": "Bags",
            "description": "Call me at 9876543210 or email student@uni.edu if found",
            "distinguishing_marks": "Name tag test@uni.edu",
            "lost_date": "2026-12-08",
            "location_name": "Library",
            "institution_id": "inst-1",
            "private_verification_notes": "Red notebook inside",
        },
    )
    assert ok_lost.status_code == 200
    saved_lost = ok_lost.json()["item"]
    assert "9876543210" not in saved_lost["description"]
    assert "student@uni.edu" not in saved_lost["description"]
    assert "test@uni.edu" not in saved_lost["distinguishing_marks"]


def test_claim_resumes_existing_unsubmitted_session_and_full_recovery_journey(fake_env, monkeypatch):
    monkeypatch.setattr(items_router, "execute_matching_pipeline", lambda *_args, **_kwargs: {"matches": [], "agent_steps": [], "warnings": []})
    sb, current = fake_env
    client = TestClient(app)

    # 1. Student reports a lost item
    _set_role(current, "student-1", "student_user", "inst-1")
    lost_resp = client.post(
        "/api/lost-items",
        json={
            "item_name": "Green HydroFlask Bottle",
            "category": "Water bottles",
            "brand": "HydroFlask",
            "colour": "Green",
            "description": "Green insulated bottle with mountain decal",
            "distinguishing_marks": "small dent near bottom",
            "lost_date": "2026-12-08",
            "location_name": "Sports Ground",
            "institution_id": "inst-1",
            "private_verification_notes": "yellow rubber boot inside cap",
        },
    )
    assert lost_resp.status_code == 200
    lost_id = lost_resp.json()["item"]["id"]

    # 2. Finder logs matching found item held at Campus Helpdesk
    _set_role(current, "finder-1", "finder", "inst-1")
    found_resp = client.post(
        "/api/found-items",
        json={
            "item_name": "Green Insulated Water Bottle",
            "category": "Water bottles",
            "brand": "HydroFlask",
            "colour": "Green",
            "description": "Green HydroFlask found near bleachers",
            "distinguishing_marks": "dent at base",
            "found_date": "2026-12-08",
            "location_name": "Sports Ground",
            "institution_id": "inst-1",
            "custody_holder_type": "institution_office",
            "custody_location": "Sports Complex Locker Room B12",
        },
    )
    assert found_resp.status_code == 200
    found_id = found_resp.json()["item"]["id"]

    # 3. Student searches public listing -> sees full public details, NOT locker room B12
    _set_role(current, "student-1", "student_user", "inst-1")
    search_rows = client.get("/api/search?item_type=found&q=HydroFlask").json()["results"]
    assert len(search_rows) == 1
    assert search_rows[0]["distinguishing_marks"] == "dent at base"
    assert search_rows[0]["custody_location"] == ""
    assert "B12" not in search_rows[0]["safe_pickup_location"]

    # 4. Student starts claim, leaves and retries -> resumes existing unsubmitted claim
    c_first = client.post("/api/verification/claims", json={"found_item_id": found_id, "lost_item_id": lost_id}).json()
    c_resume = client.post("/api/verification/claims", json={"found_item_id": found_id, "lost_item_id": lost_id}).json()
    assert c_resume.get("resumed") is True
    claim_id = c_first["claim"]["id"]
    assert c_resume["claim"]["id"] == claim_id

    # 5. Low-confidence answers route claim to administrator review
    sub_low = client.post(
        "/api/verification/submit",
        json={"claim_id": claim_id, "answers": [{"question_id": q["id"], "answer": "unsure"} for q in c_first["questions"]]},
    )
    assert sub_low.status_code == 200
    assert sub_low.json()["status"] == "awaiting_administrator_review"

    # 6. Institution Admin reviews & approves claim in moderation queue
    _set_role(current, "instadmin-1", "institution_admin", "inst-1")
    q_data = client.get("/api/admin/moderation-queue").json()
    assert any(c["id"] == claim_id for c in q_data["pending_claims"])
    review = client.post(
        f"/api/verification/claims/{claim_id}/review",
        json={"decision": "approved", "collection_location": "Sports Complex Front Desk", "admin_notes": "Verified base dent"},
    )
    assert review.status_code == 200
    rec_id = review.json()["recovery"]["id"]

    # 7. Student schedules safe public handoff & verifies /recovery + /dashboard counts
    _set_role(current, "student-1", "student_user", "inst-1")
    sched = client.post(
        f"/api/verification/claims/{claim_id}/schedule",
        json={"public_meetup_point": "Sports Complex Front Desk", "scheduled_at": "2026-12-10T11:00:00Z", "coordination_note": "Will bring student ID"},
    )
    assert sched.status_code == 200
    assert sched.json()["recovery"]["status"] == "collection_scheduled"

    # 8. Check collection code & exact pickup location privacy:
    # Finder sees recovery status ONLY without confirmation_code or exact pickup instructions, and CANNOT confirm owner recovery
    _set_role(current, "finder-1", "finder", "inst-1")
    finder_recs = client.get("/api/recovery").json()
    finder_rec = next(r for r in finder_recs if r["id"] == rec_id)
    assert finder_rec["confirmation_code"] == ""
    assert "Sports Complex Front Desk" not in finder_rec["collection_location"]
    assert finder_rec["can_mark_recovered"] is False
    finder_claims = client.get("/api/verification/claims").json()
    assert finder_claims[0]["confirmation_code"] is None
    assert client.post(
        f"/api/recovery/{rec_id}/confirm-recovered",
        json={"confirm_physical_receipt": True},
    ).status_code == 403

    # 9. Verified owner confirms physical receipt -> updates recovery, lost_item, found_item, claims, notifications & history; prevents duplicate confirmation
    _set_role(current, "student-1", "student_user", "inst-1")
    # Must explicitly confirm physical receipt
    assert client.post(
        f"/api/recovery/{rec_id}/confirm-recovered",
        json={"confirm_physical_receipt": False},
    ).status_code == 400

    owner_confirm = client.post(
        f"/api/recovery/{rec_id}/confirm-recovered",
        json={"confirm_physical_receipt": True, "note": "Picked up bottle in person"},
    )
    assert owner_confirm.status_code == 200
    assert owner_confirm.json()["status"] == "successfully_recovered"
    assert owner_confirm.json()["recovered_by_label"] == "Verified Owner"
    assert owner_confirm.json()["can_mark_recovered"] is False

    # Accidental duplicate confirmation is blocked (409 Conflict)
    dup_confirm = client.post(
        f"/api/recovery/{rec_id}/confirm-recovered",
        json={"confirm_physical_receipt": True},
    )
    assert dup_confirm.status_code == 409

    # Linked lost item, found item, claims, notifications, dashboard & recovery history all show consistent Recovered state
    dash = client.get("/api/dashboard/summary").json()
    recs = client.get("/api/recovery").json()
    my_lost = client.get("/api/lost-items?mine_only=true").json()
    my_claims = client.get("/api/verification/claims").json()
    assert dash["stats"]["successfully_recovered"] == 1
    assert dash["stats"]["pending_claims"] == 0
    assert recs[0]["status"] == "successfully_recovered"
    assert recs[0]["recovered_at"]
    assert recs[0]["confirmation_code"].startswith("RCV-")
    assert next(i for i in my_lost if i["id"] == lost_id)["status"] == "successfully_recovered"
    assert next(c for c in my_claims if c["id"] == claim_id)["effective_status"] == "successfully_recovered"
    assert len(client.get("/api/search?item_type=found&q=HydroFlask").json()["results"]) == 0
    assert len(client.get("/api/search?item_type=found&q=HydroFlask&include_resolved=true").json()["results"]) == 1
    assert client.post("/api/verification/claims", json={"found_item_id": found_id}).status_code == 400


def test_report_bad_match_dismisses_and_updates_counts(fake_env):
    _sb, current = fake_env
    client = TestClient(app)

    # Stranger cannot dismiss someone else's match
    _set_role(current, "stranger-1", "student_user", "inst-1")
    assert client.post("/api/matching/match-1/report-bad", json={"reason": "Wrong color"}).status_code == 403

    # Owner sees 1 match on dashboard and /matches, then reports bad match
    _set_role(current, "student-1", "student_user", "inst-1")
    assert client.get("/api/dashboard/summary").json()["stats"]["potential_matches"] == 1
    assert len(client.get("/api/matching/list?mine_only=true").json()) == 1

    rep = client.post("/api/matching/match-1/report-bad", json={"reason": "Different model"})
    assert rep.status_code == 200
    assert rep.json()["status"] == "dismissed"

    # Both dashboard and /matches drop consistently to 0
    assert client.get("/api/dashboard/summary").json()["stats"]["potential_matches"] == 0
    assert len(client.get("/api/matching/list?mine_only=true").json()) == 0


def test_recovered_items_excluded_and_blocked_until_admin_reopen(fake_env):
    sb, current = fake_env
    client = TestClient(app)

    # Seed a recovered found item and a duplicate historical claim on it
    sb.tables["found_items"].append(
        {
            "id": "found-recovered",
            "found_code": "FND-RECOV1",
            "finder_id": "finder-1",
            "institution_id": "inst-1",
            "item_name": "Recovered Earbuds",
            "category": "Earphones",
            "brand": "Sony",
            "colour": "White",
            "description": "Recovered white earbuds",
            "distinguishing_marks": "",
            "found_date": "2026-12-05",
            "location_name": "Cafeteria",
            "handover_preference": "institution_office",
            "custody_location": "Security Desk",
            "cross_institution_searchable": True,
            "status": "successfully_recovered",
            "ai_extracted_attributes": {},
            "created_at": "2026-12-05T10:00:00Z",
        }
    )
    sb.tables["potential_matches"].append(
        {
            "id": "match-recov",
            "lost_item_id": "lost-1",
            "found_item_id": "found-recovered",
            "overall_score": 0.72,
            "match_tier": "possible",
            "status": "pending",
            "explanation": "Historical match",
            "signal_breakdown": {"image": None},
            "matching_reasons": [],
            "conflicting_flags": [],
        }
    )

    _set_role(current, "student-1", "student_user", "inst-1")

    # 1. Default active search and active matches exclude recovered item
    active_search_ids = {r["id"] for r in client.get("/api/search?item_type=found").json()["results"]}
    assert "found-recovered" not in active_search_ids
    assert "found-1" in active_search_ids

    active_match_ids = {m["id"] for m in client.get("/api/matching/list?mine_only=true").json()}
    assert "match-recov" not in active_match_ids

    # 2. Explicit include_resolved=true shows historical recovered item in search
    hist_search_ids = {r["id"] for r in client.get("/api/search?item_type=found&include_resolved=true").json()["results"]}
    assert "found-recovered" in hist_search_ids

    # 3. Direct claim on recovered item is blocked server-side
    blocked = client.post("/api/verification/claims", json={"found_item_id": "found-recovered"})
    assert blocked.status_code == 400

    # 4. Non-admin cannot reopen recovered item
    assert (
        client.post(
            "/api/admin/reports/found/found-recovered/reopen",
            json={"reason": "Trying without permission"},
        ).status_code
        == 403
    )

    # 5. Institution admin reopens item with an audit reason -> item becomes claimable again & audit log recorded
    _set_role(current, "instadmin-1", "institution_admin", "inst-1")
    reopen_res = client.post(
        "/api/admin/reports/found/found-recovered/reopen",
        json={"reason": "Owner reported wrong item picked up"},
    )
    assert reopen_res.status_code == 200
    assert reopen_res.json()["status"] == "searching_for_match"
    assert any(
        log["action"] == "report_reopened" and log["target_id"] == "found-recovered"
        for log in sb.tables["audit_logs"]
    )

    _set_role(current, "student-1", "student_user", "inst-1")
    reopened_claim = client.post("/api/verification/claims", json={"found_item_id": "found-recovered"})
    assert reopened_claim.status_code == 200


def test_duplicate_active_claims_prevented_and_notifications_marked_historical(fake_env):
    sb, current = fake_env
    client = TestClient(app)
    _set_role(current, "student-1", "student_user", "inst-1")

    # Resumable unsubmitted claim returns the same single claim ID without duplicating
    c1 = client.post("/api/verification/claims", json={"found_item_id": "found-1"}).json()["claim"]["id"]
    c2 = client.post("/api/verification/claims", json={"found_item_id": "found-1"}).json()["claim"]["id"]
    assert c1 == c2

    # Move claim to awaiting_administrator_review -> another POST for same (owner, item) returns 409 Conflict
    for row in sb.tables["ownership_claims"]:
        if row["id"] == c1:
            row["status"] = "awaiting_administrator_review"

    dup = client.post("/api/verification/claims", json={"found_item_id": "found-1"})
    assert dup.status_code == 409

    # Notifications linked to a resolved/recovered claim are labeled is_historical & read automatically
    sb.tables["recovery_records"].append(
        {
            "id": "rec-old-1",
            "claim_id": c1,
            "lost_item_id": "lost-1",
            "found_item_id": "found-1",
            "owner_id": "student-1",
            "finder_id": "finder-1",
            "status": "successfully_recovered",
        }
    )
    sb.tables["notifications"].append(
        {
            "id": "notif-old-1",
            "user_id": "student-1",
            "notification_type": "claim_approved",
            "title": "Match Verified - Ready for Collection",
            "message": "Your collection is ready",
            "link_path": f"/recovery?claim={c1}",
            "is_read": False,
            "email_status": "sent",
            "created_at": "2026-12-08T10:00:00Z",
        }
    )
    notifs_res = client.get("/api/notifications").json()
    assert notifs_res["unread_count"] == 0
    items = notifs_res["items"]
    assert len(items) == 1
    assert items[0]["is_historical"] is True
    assert items[0]["resolved_status"] == "successfully_recovered"
    assert items[0]["is_read"] is True


def test_matching_agent_truthful_model_disclosure_and_qr_pii_scrub(fake_env):
    sb, _current = fake_env
    client = TestClient(app)

    # Matching agent without images must NOT claim visual embeddings ran
    state = {
        "source_item_type": "lost",
        "source_item": sb.tables["lost_items"][0],
        "candidate_items": [sb.tables["found_items"][0]],
        "image_analysis": {"by_candidate_id": {"found-1": {"score": None, "method": "unavailable"}}},
        "text_analysis": {
            "by_candidate_id": {
                "found-1": {
                    "description_score": 0.8,
                    "attribute_score": 0.9,
                    "category_match": True,
                    "colour_match": True,
                    "brand_match": True,
                    "method": "token_similarity_fallback",
                    "shared_keywords": ["samsung"],
                }
            }
        },
        "location_analysis": {"by_candidate_id": {"found-1": {"score": 0.9, "location_summary": "Same campus"}}},
        "agent_steps": [],
    }
    res_state = run_matching_agent(state)
    top = res_state["ranked_matches"][0]
    sb_break = top["signal_breakdown"]
    assert sb_break["image"] is None
    assert sb_break["image_method"] == "unavailable"
    assert len(sb_break["unavailable_components"]) == 1
    assert "image" not in " ".join(sb_break["models_used"]).lower()
    assert "estimate" in top["explanation"].lower()

    # QR public lookup scrubs embedded emails, phones, and PINs
    sb.tables["qr_registrations"].append(
        {
            "id": "qr-1",
            "secure_token": "FINDIT-SAFE-TOKEN-123",
            "user_id": "student-1",
            "item_name": "Phone call 9876543210 PIN 4321",
            "category": "Mobile phones",
            "institution_id": "inst-1",
            "recovery_instructions": "Email owner@example.edu if found, PIN: 4321",
            "is_active": True,
        }
    )
    pub = client.get("/api/qr/public/FINDIT-SAFE-TOKEN-123")
    assert pub.status_code == 200
    body = pub.json()
    assert "9876543210" not in body["item_name"]
    assert "4321" not in body["item_name"]
    assert "owner@example.edu" not in body["recovery_instructions"]
    assert "4321" not in body["recovery_instructions"]


def test_non_owner_privacy_and_agent_log_scoping(fake_env):
    sb, current = fake_env
    client = TestClient(app)

    # Seed an agent log tied to student-1's lost-1 and finder-1's found-1
    sb.tables["agent_execution_logs"].append(
        {
            "id": "alog-1",
            "item_id": "lost-1",
            "agent_name": "Matching Agent",
            "status": "completed",
            "duration_ms": 12,
            "error_message": "",
            "created_at": "2026-12-09T09:00:00Z",
        }
    )

    # Finder creates a found item with accidental PII inside custody_location & description
    _set_role(current, "finder-1", "finder", "inst-1")
    created = client.post(
        "/api/found-items",
        json={
            "item_name": "Silver Watch",
            "category": "Watches",
            "brand": "Titan",
            "colour": "Silver",
            "description": "Found watch, call 9988776655 or write finder@private.edu",
            "distinguishing_marks": "engraved initials SK",
            "found_date": "2026-12-09",
            "location_name": "Science Block",
            "institution_id": "inst-1",
            "custody_holder_type": "institution_office",
            "custody_location": "Vault Room 4B call 9988776655",
        },
    )
    assert created.status_code == 200
    f_id = created.json()["item"]["id"]
    assert "9988776655" not in created.json()["item"]["custody_location"]

    # Non-owner account checks search, detail, recovery, claims & agent-logs
    _set_role(current, "stranger-1", "student_user", "inst-1")
    s_res = client.get("/api/search?item_type=found&q=Silver+Watch").json()["results"][0]
    assert "9988776655" not in s_res["description"]
    assert "finder@private.edu" not in s_res["description"]
    assert "Vault Room 4B" not in str(s_res)
    assert s_res["custody_details"] is None
    assert "finder_id" not in s_res

    d_res = client.get(f"/api/found-items/{f_id}").json()
    assert d_res["custody_details"] is None
    assert d_res["custody_location"] == ""

    # Non-owner cannot view student-1's agent execution logs or claims/recoveries
    assert client.get("/api/matching/agent-logs").json() == []
    assert client.get("/api/recovery").json() == []
    assert client.get("/api/verification/claims").json() == []


def test_completed_recovery_blocks_scheduling_messaging_and_exposes_history(fake_env, monkeypatch):
    monkeypatch.setattr(items_router, "execute_matching_pipeline", lambda *_args, **_kwargs: {"matches": [], "agent_steps": [], "warnings": []})
    sb, current = fake_env
    client = TestClient(app)

    # Approve existing claim via admin -> creates ready_for_collection recovery
    _set_role(current, "student-1", "student_user", "inst-1")
    started = client.post("/api/verification/claims", json={"found_item_id": "found-1", "lost_item_id": "lost-1"}).json()
    claim_id = started["claim"]["id"]
    sub = client.post(
        "/api/verification/submit",
        json={"claim_id": claim_id, "answers": [{"question_id": q["id"], "answer": "Samsung Black mountain wallpaper scratch camera"} for q in started["questions"]]},
    )
    assert sub.status_code == 200
    assert sub.json()["collection_status"] == "ready_for_collection"

    rec_id = client.get("/api/recovery").json()[0]["id"]

    # Confirm physical recovery as verified owner
    conf = client.post(f"/api/recovery/{rec_id}/confirm-recovered", json={"confirm_physical_receipt": True, "note": "Received cleanly"})
    assert conf.status_code == 200

    # Completed recovery blocks scheduling & messaging server-side
    sched_after = client.post(
        f"/api/verification/claims/{claim_id}/schedule",
        json={"public_meetup_point": "Main Gate", "scheduled_at": "2026-12-12T10:00:00Z", "coordination_note": ""},
    )
    assert sched_after.status_code == 400

    msg_after = client.post(
        f"/api/verification/claims/{claim_id}/messages",
        json={"message": "Still waiting?"},
    )
    assert msg_after.status_code == 400

    # Owner gets full receipt + audit history
    hist_owner = client.get(f"/api/recovery/{rec_id}/history")
    assert hist_owner.status_code == 200
    assert hist_owner.json()["record"]["confirmation_code"].startswith("RCV-")
    assert hist_owner.json()["record"]["recovered_by_label"] == "Verified Owner"
    assert len(hist_owner.json()["history"]) >= 1

    # Finder sees history WITHOUT private confirmation code or collection location
    _set_role(current, "finder-1", "finder", "inst-1")
    hist_finder = client.get(f"/api/recovery/{rec_id}/history")
    assert hist_finder.status_code == 200
    assert hist_finder.json()["record"]["confirmation_code"] == ""
    assert "Private" in hist_finder.json()["record"]["collection_location"]

    # Non-owner stranger gets 403 on recovery history
    _set_role(current, "stranger-1", "student_user", "inst-1")
    assert client.get(f"/api/recovery/{rec_id}/history").status_code == 403

    # Owner dashboard notifications reflect historical resolved state and pending_claims == 0
    _set_role(current, "student-1", "student_user", "inst-1")
    sb.tables["notifications"].append(
        {
            "id": "n-dash-old",
            "user_id": "student-1",
            "notification_type": "ready_for_collection",
            "title": "Ready for Collection",
            "message": "Old pickup alert",
            "related_entity_type": "recovery_record",
            "related_entity_id": rec_id,
            "link_path": "/recovery",
            "is_read": False,
            "email_status": "sent",
            "created_at": "2026-12-08T12:00:00Z",
        }
    )
    dash = client.get("/api/dashboard/summary").json()
    assert dash["stats"]["pending_claims"] == 0
    assert dash["stats"]["successfully_recovered"] == 1
    old_notif = next(n for n in dash["notifications"] if n["id"] == "n-dash-old")
    assert old_notif["is_historical"] is True
    assert old_notif["resolved_status"] == "successfully_recovered"
    assert old_notif["is_read"] is True




