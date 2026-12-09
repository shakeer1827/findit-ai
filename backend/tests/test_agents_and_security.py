from fastapi.testclient import TestClient

from app.agents.graph import build_findit_agent_graph
from app.agents.location_agent import haversine_km
from app.agents.matching_agent import run_matching_agent
from app.agents.text_agent import run_text_understanding_agent
from app.agents.location_agent import run_location_intelligence_agent
from app.main import app
from app.services.qr_service import generate_secure_qr_token, render_qr_png_base64
from app.services.verification_service import (
    evaluate_verification_answers,
    generate_safe_verification_questions,
)
from app.services.voice_service import parse_voice_transcript

client = TestClient(app)


def test_health_endpoint():
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert "supabase_configured" in body


def test_capabilities_endpoint():
    resp = client.get("/api/auth/capabilities")
    assert resp.status_code == 200
    body = resp.json()
    assert "image_ai" in body
    assert "voice_ai" in body
    assert "cctv_ai" in body


def test_langgraph_compiles():
    graph = build_findit_agent_graph()
    assert graph is not None


def test_matching_pipeline_prioritizes_nearby_matching_item():
    lost = {
        "id": "lost-1",
        "user_id": "u1",
        "institution_id": "inst-a",
        "item_name": "Blue Skybags Backpack",
        "category": "Bags",
        "brand": "Skybags",
        "colour": "Blue",
        "description": "Blue Skybags backpack with silver keychain left near central library",
        "distinguishing_marks": "silver astronaut keychain",
        "lost_date": "2026-12-07",
        "location_name": "College Library",
        "building_or_zone": "Reading Hall",
        "latitude": 12.9716,
        "longitude": 77.5946,
    }
    near_found = {
        "id": "found-near",
        "finder_id": "u2",
        "institution_id": "inst-a",
        "item_name": "Blue Backpack",
        "category": "Bags",
        "brand": "Skybags",
        "colour": "Blue",
        "description": "Found blue Skybags backpack with astronaut keychain at library reading hall",
        "distinguishing_marks": "astronaut keychain",
        "found_date": "2026-12-07",
        "location_name": "College Library",
        "building_or_zone": "Reading Hall",
        "latitude": 12.9717,
        "longitude": 77.5947,
    }
    far_mismatch = {
        "id": "found-far",
        "finder_id": "u3",
        "institution_id": "inst-b",
        "item_name": "Red Water Bottle",
        "category": "Water bottles",
        "brand": "Milton",
        "colour": "Red",
        "description": "Red steel bottle found at transit station",
        "distinguishing_marks": "",
        "found_date": "2026-12-01",
        "location_name": "Transit Station",
        "building_or_zone": "Platform 2",
        "latitude": 13.1000,
        "longitude": 77.8000,
    }

    state = {
        "source_item_type": "lost",
        "source_item": lost,
        "candidate_items": [far_mismatch, near_found],
        "image_analysis": {"by_candidate_id": {}},
        "agent_steps": [],
    }
    state = run_text_understanding_agent(state)
    state = run_location_intelligence_agent(state)
    state = run_matching_agent(state)

    ranked = state["ranked_matches"]
    assert len(ranked) >= 1
    assert ranked[0]["found_item_id"] == "found-near"
    assert ranked[0]["overall_score"] > 0.70


def test_haversine_distance():
    km = haversine_km(12.9716, 77.5946, 12.9716, 77.5946)
    assert km == 0.0


def test_voice_transcript_parser():
    parsed = parse_voice_transcript(
        "I lost my blue Skybags backpack near the college library yesterday."
    )
    assert parsed["category"] == "Bags"
    assert "blue" in parsed["colour"].lower()
    assert "skybags" in parsed["brand"].lower()
    assert "library" in parsed["location_name"].lower()


def test_qr_token_is_cryptographic_and_renders():
    t1 = generate_secure_qr_token()
    t2 = generate_secure_qr_token()
    assert t1.startswith("FIA-")
    assert t1 != t2
    assert len(t1) >= 20
    b64 = render_qr_png_base64("http://localhost:5173/qr/scan/" + t1)
    assert len(b64) > 100


def test_verification_never_exposes_private_notes():
    found = {
        "category": "Wallets",
        "brand": "Fossil",
        "colour": "Black",
        "description": "Black leather wallet",
        "distinguishing_marks": "scratched corner and guitar sticker",
        "location_name": "Cafeteria",
    }
    lost = {
        "brand": "Fossil",
        "colour": "Black",
        "description": "Black Fossil wallet",
        "distinguishing_marks": "guitar sticker",
        "private_verification_notes": "Secret note: student gym membership card inside",
    }
    questions = generate_safe_verification_questions(found, lost)
    assert len(questions) >= 3
    for q in questions:
        assert "gym membership" not in q["question_text"].lower()

    res = evaluate_verification_answers(
        [
            {"question_attribute": "brand", "question_text": "Brand?", "claimant_answer": "Fossil"},
            {"question_attribute": "distinguishing_marks", "question_text": "Marks?", "claimant_answer": "guitar sticker and scratched corner"},
        ],
        found,
        lost,
    )
    assert res["overall_score"] > 0.5


def test_protected_endpoint_rejects_unauthenticated():
    resp = client.get("/api/dashboard/summary")
    assert resp.status_code == 401
