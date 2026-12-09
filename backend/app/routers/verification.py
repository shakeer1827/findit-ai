import re
import secrets
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException

from app.core.database import get_supabase_admin
from app.core.privacy import redact_sensitive_text, serialize_found_item
from app.core.security import AuthenticatedUser, get_current_user, require_roles, write_audit_log
from app.models.schemas import (
    ClaimCreateRequest,
    ClaimMessageRequest,
    ClaimReviewRequest,
    HandoffScheduleRequest,
    VerificationSubmitRequest,
)
from app.services.verification_service import (
    evaluate_verification_answers,
    generate_safe_verification_questions,
)

router = APIRouter(prefix="/api/verification", tags=["Ownership Verification Chatbot"])


def _extract_custody_details(found_item: dict, sb) -> dict:
    attrs = found_item.get("ai_extracted_attributes") or {}
    custody = dict(attrs.get("custody") or {})
    holder_type = custody.get("custody_holder_type")
    if not holder_type:
        pref = found_item.get("handover_preference", "institution_office")
        holder_type = "with_finder" if pref in ("arrange_collection", "secure_channel") else "institution_office"

    holder_name = custody.get("custody_holder_name", "")
    if holder_type == "with_finder" and not holder_name and found_item.get("finder_id"):
        prof = sb.table("profiles").select("full_name").eq("id", found_item["finder_id"]).limit(1).execute().data
        if prof:
            holder_name = prof[0].get("full_name", "Finder")

    return {
        "custody_holder_type": holder_type,
        "custody_holder_name": holder_name,
        "custody_location": custody.get("custody_location") or found_item.get("custody_location") or found_item.get("location_name") or "",
        "custody_contact": custody.get("custody_contact", ""),
        "custody_latitude": custody.get("custody_latitude") or found_item.get("latitude"),
        "custody_longitude": custody.get("custody_longitude") or found_item.get("longitude"),
    }


def redact_sensitive_contact_text(text: str) -> tuple[str, bool]:
    """Strip emails, phone/card numbers, and PIN/password hints before persisting."""
    return redact_sensitive_text(text)


@router.get("/claims")
def list_claims(user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    if user.role == "super_admin":
        claims = sb.table("ownership_claims").select("*").order("created_at", desc=True).limit(100).execute().data or []
    elif user.role == "institution_admin" and user.primary_institution_id:
        claims = (
            sb.table("ownership_claims")
            .select("*")
            .eq("institution_id", user.primary_institution_id)
            .order("created_at", desc=True)
            .limit(100)
            .execute()
            .data
            or []
        )
    else:
        own_claims = (
            sb.table("ownership_claims")
            .select("*")
            .eq("claimant_id", user.id)
            .order("created_at", desc=True)
            .limit(80)
            .execute()
            .data
            or []
        )
        finder_found_rows = (
            sb.table("found_items")
            .select("id")
            .eq("finder_id", user.id)
            .limit(80)
            .execute()
            .data
            or []
        )
        finder_found_ids = [r["id"] for r in finder_found_rows]
        finder_claims = []
        if finder_found_ids:
            finder_claims = (
                sb.table("ownership_claims")
                .select("*")
                .in_("found_item_id", finder_found_ids)
                .eq("status", "approved")
                .order("created_at", desc=True)
                .limit(50)
                .execute()
                .data
                or []
            )
        seen_ids = {c["id"] for c in own_claims}
        claims = own_claims + [c for c in finder_claims if c["id"] not in seen_ids]

    if not claims:
        return []
    found_ids = list({c["found_item_id"] for c in claims})
    found_rows = sb.table("found_items").select("*").in_("id", found_ids).execute().data or []
    found_map = {f["id"]: f for f in found_rows}

    claim_ids = [c["id"] for c in claims]
    qs = sb.table("verification_questions").select("*").in_("claim_id", claim_ids).order("question_order").execute().data or []
    q_map: dict = {}
    for item in qs:
        q_map.setdefault(item["claim_id"], []).append(item)

    recs = (
        sb.table("recovery_records")
        .select("id, claim_id, confirmation_code, collection_location, collection_scheduled_at, status")
        .in_("claim_id", claim_ids)
        .execute()
        .data
        or []
    )
    rec_map = {r["claim_id"]: r for r in recs}

    out = []
    seen_active_pairs: set[tuple[str, str]] = set()
    for c in claims:
        f_item = found_map.get(c["found_item_id"])
        is_approved = c.get("status") == "approved"
        is_claimant = c.get("claimant_id") == user.id
        is_finder = bool(f_item and f_item.get("finder_id") == user.id)
        viewer_role = "claimant" if is_claimant else ("finder" if is_finder else "admin")
        item_resolved = bool(f_item and f_item.get("status") in ("successfully_recovered", "closed"))

        rec = rec_map.get(c["id"])
        rec_resolved = bool(rec and rec.get("status") in ("successfully_recovered", "closed"))
        item_resolved = bool(
            (f_item and f_item.get("status") in ("successfully_recovered", "closed"))
            or rec_resolved
        )

        # Deduplicate duplicate unsubmitted claims for the same owner + found item; hide stale unsubmitted claims on already-recovered items
        pair = (c.get("claimant_id", ""), c.get("found_item_id", ""))
        if c.get("status") == "awaiting_verification":
            if item_resolved:
                continue
            if pair in seen_active_pairs:
                continue
            seen_active_pairs.add(pair)

        custody_details = None
        safe_found = None
        if f_item:
            finder_name = ""
            if is_approved or viewer_role == "admin" or is_finder:
                cust_tmp = _extract_custody_details(f_item, sb)
                finder_name = cust_tmp.get("custody_holder_name", "")
            safe_found = serialize_found_item(
                f_item,
                viewer_is_finder=is_finder,
                viewer_is_admin=(viewer_role == "admin"),
                viewer_is_verified_owner=is_approved,
                finder_display_name=finder_name,
            )
            custody_details = safe_found.get("custody_details") if is_approved else None
        can_see_collection_secret = is_claimant or viewer_role == "admin"
        safe_recovery = None
        if rec and is_approved:
            safe_recovery = (
                rec
                if can_see_collection_secret
                else {"id": rec.get("id"), "status": rec.get("status")}
            )
        effective_status = (
            rec["status"]
            if (rec and is_approved)
            else ("closed" if (item_resolved and c.get("status") in ("awaiting_verification", "awaiting_administrator_review")) else c.get("status"))
        )
        out.append({
            **c,
            "admin_notes": "" if viewer_role == "finder" else c.get("admin_notes", ""),
            "viewer_role": viewer_role,
            "effective_status": effective_status,
            "found_item": safe_found,
            "questions": q_map.get(c["id"], []) if can_see_collection_secret else [],
            "custody_details": custody_details if can_see_collection_secret else None,
            "confirmation_code": rec["confirmation_code"] if (rec and is_approved and can_see_collection_secret) else None,
            "recovery": safe_recovery,
        })
    return out


@router.post("/claims")
def start_ownership_claim(payload: ClaimCreateRequest, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    found_res = sb.table("found_items").select("*").eq("id", payload.found_item_id).limit(1).execute()
    if not found_res.data:
        raise HTTPException(status_code=404, detail="Found item not found.")
    found_item = found_res.data[0]

    # Never allow claiming recovered or closed items (unless reopened by staff)
    if found_item.get("status") in ("successfully_recovered", "closed"):
        raise HTTPException(
            status_code=400,
            detail="This item has already been recovered or closed and cannot be claimed unless reopened by an administrator.",
        )

    rec_existing = (
        sb.table("recovery_records")
        .select("id, status")
        .eq("found_item_id", payload.found_item_id)
        .eq("status", "successfully_recovered")
        .limit(1)
        .execute()
        .data
    )
    if rec_existing:
        raise HTTPException(
            status_code=409,
            detail="A recovery record already exists for this item; new claims are blocked.",
        )

    other_approved = (
        sb.table("ownership_claims")
        .select("id, claimant_id")
        .eq("found_item_id", payload.found_item_id)
        .eq("status", "approved")
        .limit(5)
        .execute()
        .data
        or []
    )
    if any(c.get("claimant_id") != user.id for c in other_approved):
        raise HTTPException(
            status_code=409,
            detail="Another claimant has already been verified and approved for this item.",
        )

    # Enforce at most one active claim for the same owner and found item
    existing_active = (
        sb.table("ownership_claims")
        .select("*")
        .eq("claimant_id", user.id)
        .eq("found_item_id", payload.found_item_id)
        .in_("status", ["awaiting_verification", "awaiting_administrator_review", "approved"])
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    if existing_active:
        primary_claim = existing_active[0]
        if primary_claim.get("status") == "awaiting_verification":
            existing_qs = (
                sb.table("verification_questions")
                .select("*")
                .eq("claim_id", primary_claim["id"])
                .order("question_order")
                .execute()
                .data
                or []
            )
            return {"claim": primary_claim, "questions": existing_qs, "resumed": True}
        raise HTTPException(
            status_code=409,
            detail="You already have an active or approved claim for this item. Open Ownership Verification to view or manage it.",
        )

    lost_item = None
    if payload.lost_item_id:
        l_res = sb.table("lost_items").select("id, user_id, item_name, category, brand, colour, description, distinguishing_marks").eq("id", payload.lost_item_id).limit(1).execute()
        if l_res.data:
            if l_res.data[0]["user_id"] != user.id and user.role not in ("institution_admin", "super_admin"):
                raise HTTPException(status_code=403, detail="You can only link your own lost report to a claim.")
            lost_item = l_res.data[0]
    else:
        # Auto-link the user's most recent matching lost item if one exists so wallpaper/lock clues are verified!
        auto_lost = (
            sb.table("lost_items")
            .select("id, user_id, item_name, category, brand, colour, description, distinguishing_marks")
            .eq("user_id", user.id)
            .eq("category", found_item["category"])
            .order("created_at", desc=True)
            .limit(1)
            .execute()
            .data
        )
        if auto_lost:
            lost_item = auto_lost[0]

    claim_res = sb.table("ownership_claims").insert(
        {
            "match_id": payload.match_id,
            "lost_item_id": lost_item["id"] if lost_item else payload.lost_item_id,
            "found_item_id": payload.found_item_id,
            "claimant_id": user.id,
            "institution_id": found_item["institution_id"],
            "status": "awaiting_verification",
        }
    ).execute()
    if not claim_res.data:
        raise HTTPException(status_code=500, detail="Could not create ownership claim.")
    claim = claim_res.data[0]

    questions = generate_safe_verification_questions(found_item, lost_item)
    q_rows = [
        {
            "claim_id": claim["id"],
            "question_order": idx + 1,
            "question_text": q["question_text"],
            "question_attribute": q["question_attribute"],
        }
        for idx, q in enumerate(questions)
    ]
    inserted_qs = sb.table("verification_questions").insert(q_rows).execute().data or []

    sb.table("found_items").update({"status": "awaiting_ownership_verification"}).eq("id", found_item["id"]).execute()
    if payload.lost_item_id:
        sb.table("lost_items").update({"status": "awaiting_ownership_verification"}).eq("id", payload.lost_item_id).execute()

    write_audit_log(user.id, "ownership_claim_started", "ownership_claims", claim["id"], found_item["institution_id"])
    return {"claim": claim, "questions": inserted_qs}


@router.post("/claims/{claim_id}/cancel")
def cancel_unsubmitted_claim(claim_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    """Allow claimant to cancel an unsubmitted verification session before submitting answers."""
    sb = get_supabase_admin()
    claim_res = sb.table("ownership_claims").select("*").eq("id", claim_id).limit(1).execute()
    if not claim_res.data:
        raise HTTPException(status_code=404, detail="Claim not found.")
    claim = claim_res.data[0]
    if claim["claimant_id"] != user.id and user.role not in ("institution_admin", "super_admin"):
        raise HTTPException(status_code=403, detail="Only the claimant can cancel this verification session.")
    if claim["status"] != "awaiting_verification":
        raise HTTPException(status_code=400, detail="Only unsubmitted claims awaiting verification can be cancelled.")

    sb.table("ownership_claims").delete().eq("id", claim_id).execute()

    has_match = bool(claim.get("match_id"))
    restored_found_status = "potential_match_identified" if has_match else "searching_for_match"
    sb.table("found_items").update({"status": restored_found_status}).eq("id", claim["found_item_id"]).eq("status", "awaiting_ownership_verification").execute()
    if claim.get("lost_item_id"):
        sb.table("lost_items").update({"status": restored_found_status}).eq("id", claim["lost_item_id"]).eq("status", "awaiting_ownership_verification").execute()

    write_audit_log(user.id, "ownership_claim_cancelled", "ownership_claims", claim_id, claim["institution_id"])
    return {"cancelled": True, "claim_id": claim_id}


@router.post("/submit")
def submit_verification_answers(payload: VerificationSubmitRequest, user: AuthenticatedUser = Depends(get_current_user)):
    import re
    for ans in payload.answers:
        txt = ans.answer.strip()
        if re.search(r"\b(?:\d[ -]?){12,19}\b", txt) or re.search(
            r"\b(?:pin|password|passcode|cvv)\b\s*[:=#-]?\s*(?:is\s+)?\d{3,}", txt, re.IGNORECASE
        ):
            raise HTTPException(
                status_code=400,
                detail="Do not enter PINs, passwords, or full payment/government card numbers. Describe non-sensitive characteristics instead.",
            )
    sb = get_supabase_admin()
    claim_res = sb.table("ownership_claims").select("*").eq("id", payload.claim_id).limit(1).execute()
    if not claim_res.data:
        raise HTTPException(status_code=404, detail="Claim not found.")
    claim = claim_res.data[0]
    if claim["claimant_id"] != user.id:
        raise HTTPException(status_code=403, detail="Only the claimant can submit verification answers.")

    now_iso = datetime.now(timezone.utc).isoformat()
    for ans in payload.answers:
        sb.table("verification_questions").update(
            {"claimant_answer": ans.answer, "answered_at": now_iso}
        ).eq("id", ans.question_id).eq("claim_id", claim["id"]).execute()

    q_rows = sb.table("verification_questions").select("*").eq("claim_id", claim["id"]).order("question_order").execute().data or []
    found_item = sb.table("found_items").select("*").eq("id", claim["found_item_id"]).limit(1).execute().data[0]
    lost_item = None
    if claim.get("lost_item_id"):
        l_res = sb.table("lost_items").select("*").eq("id", claim["lost_item_id"]).limit(1).execute()
        lost_item = l_res.data[0] if l_res.data else None

    eval_result = evaluate_verification_answers(q_rows, found_item, lost_item)

    per_scores = eval_result.get("per_question_scores", [])
    for idx, q in enumerate(q_rows):
        if idx < len(per_scores):
            sb.table("verification_questions").update({"match_confidence": per_scores[idx]}).eq("id", q["id"]).execute()

    # If verification score >= 50%, allow direct self-service pickup at the submission desk (e.g. unlock phone in person)
    passed_self_service = eval_result["overall_score"] >= 0.50
    custody_loc = found_item.get("custody_location") or found_item.get("location_name") or "Institution Lost & Found Desk"

    if passed_self_service:
        conf_code = f"RCV-{secrets.token_hex(3).upper()}"
        sb.table("ownership_claims").update(
            {
                "verification_score": eval_result["overall_score"],
                "ai_recommendation": eval_result["recommendation"],
                "status": "approved",
                "admin_notes": eval_result["summary_for_admin"],
                "reviewed_at": now_iso,
            }
        ).eq("id", claim["id"]).execute()

        rec_res = sb.table("recovery_records").insert(
            {
                "claim_id": claim["id"],
                "lost_item_id": claim.get("lost_item_id"),
                "found_item_id": claim["found_item_id"],
                "institution_id": claim["institution_id"],
                "owner_id": claim["claimant_id"],
                "finder_id": found_item.get("finder_id"),
                "handover_method": found_item.get("handover_preference", "institution_office"),
                "collection_location": custody_loc,
                "confirmation_code": conf_code,
                "status": "ready_for_collection",
                "notes": "Verified >=50% match; owner to verify device/item in person at submission location.",
            }
        ).execute()

        sb.table("found_items").update({"status": "ready_for_collection"}).eq("id", found_item["id"]).execute()
        if claim.get("lost_item_id"):
            sb.table("lost_items").update({"status": "ready_for_collection"}).eq("id", claim["lost_item_id"]).execute()

        sb.table("notifications").insert(
            {
                "user_id": user.id,
                "notification_type": "ready_for_collection",
                "title": "Match Verified — Ready for Collection",
                "message": f"Visit '{custody_loc}' with code {conf_code} and verify your item in person (e.g., unlock phone).",
                "related_entity_type": "recovery_record",
                "related_entity_id": rec_res.data[0]["id"] if rec_res.data else None,
                "link_path": "/recovery",
            }
        ).execute()

        custody_details = _extract_custody_details(found_item, sb)
        write_audit_log(user.id, "verification_self_service_ready", "ownership_claims", claim["id"], claim["institution_id"])
        return {
            "claim_id": claim["id"],
            "status": "approved",
            "collection_status": "ready_for_collection",
            "confirmation_code": conf_code,
            "custody_location": custody_loc,
            "custody_details": custody_details,
            "found_item_details": {
                "item_name": found_item.get("item_name"),
                "category": found_item.get("category"),
                "brand": found_item.get("brand"),
                "colour": found_item.get("colour"),
                "description": found_item.get("description"),
                "location_name": found_item.get("location_name"),
                "custody_location": custody_loc,
                "handover_preference": found_item.get("handover_preference"),
            },
            "message": f"Verification passed! View exact custody location & pickup details below (code: {conf_code}).",
            "evaluator_mode": eval_result["evaluator_mode"],
        }

    # Low-confidence claims (< 50%) go to administrator review
    sb.table("ownership_claims").update(
        {
            "verification_score": eval_result["overall_score"],
            "ai_recommendation": eval_result["recommendation"],
            "status": "awaiting_administrator_review",
            "admin_notes": eval_result["summary_for_admin"],
        }
    ).eq("id", claim["id"]).execute()

    sb.table("found_items").update({"status": "awaiting_administrator_review"}).eq("id", found_item["id"]).execute()
    if claim.get("lost_item_id"):
        sb.table("lost_items").update({"status": "awaiting_administrator_review"}).eq("id", claim["lost_item_id"]).execute()

    sb.table("notifications").insert(
        {
            "user_id": user.id,
            "notification_type": "verification_submitted",
            "title": "Verification Answers Submitted",
            "message": "Your responses scored below 50% and were forwarded to an institution administrator for manual review.",
            "related_entity_type": "ownership_claim",
            "related_entity_id": claim["id"],
            "link_path": "/verification",
        }
    ).execute()

    write_audit_log(user.id, "verification_answers_submitted", "ownership_claims", claim["id"], claim["institution_id"])
    return {
        "claim_id": claim["id"],
        "status": "awaiting_administrator_review",
        "message": "Verification score was below 50%, so an authorized administrator will review it manually.",
        "evaluator_mode": eval_result["evaluator_mode"],
    }


@router.post("/claims/{claim_id}/review")
def admin_review_claim(
    claim_id: str,
    payload: ClaimReviewRequest,
    user: AuthenticatedUser = Depends(require_roles(["institution_admin", "super_admin"])),
):
    sb = get_supabase_admin()
    claim_res = sb.table("ownership_claims").select("*").eq("id", claim_id).limit(1).execute()
    if not claim_res.data:
        raise HTTPException(status_code=404, detail="Claim not found.")
    claim = claim_res.data[0]
    if user.role == "institution_admin" and claim["institution_id"] != user.primary_institution_id:
        raise HTTPException(status_code=403, detail="Cannot review claims outside your institution.")

    now_iso = datetime.now(timezone.utc).isoformat()
    sb.table("ownership_claims").update(
        {
            "status": payload.decision,
            "admin_notes": payload.admin_notes,
            "reviewed_by": user.id,
            "reviewed_at": now_iso,
        }
    ).eq("id", claim_id).execute()

    found_item = sb.table("found_items").select("*").eq("id", claim["found_item_id"]).limit(1).execute().data[0]
    recovery = None

    if payload.decision == "approved":
        rec_status = "collection_scheduled" if payload.collection_scheduled_at else "ready_for_collection"
        conf_code = f"RCV-{secrets.token_hex(3).upper()}"
        rec_res = sb.table("recovery_records").insert(
            {
                "claim_id": claim_id,
                "lost_item_id": claim.get("lost_item_id"),
                "found_item_id": claim["found_item_id"],
                "institution_id": claim["institution_id"],
                "owner_id": claim["claimant_id"],
                "finder_id": found_item.get("finder_id"),
                "handled_by_admin_id": user.id,
                "handover_method": found_item.get("handover_preference", "institution_office"),
                "collection_location": payload.collection_location or found_item.get("custody_location") or "Institution Lost & Found Desk",
                "collection_scheduled_at": payload.collection_scheduled_at.isoformat() if payload.collection_scheduled_at else None,
                "confirmation_code": conf_code,
                "status": rec_status,
                "notes": payload.admin_notes,
            }
        ).execute()
        recovery = rec_res.data[0] if rec_res.data else None

        sb.table("found_items").update({"status": rec_status}).eq("id", claim["found_item_id"]).execute()
        if claim.get("lost_item_id"):
            sb.table("lost_items").update({"status": rec_status}).eq("id", claim["lost_item_id"]).execute()
        if claim.get("match_id"):
            sb.table("potential_matches").update({"status": "verified", "reviewed_by": user.id, "reviewed_at": now_iso}).eq("id", claim["match_id"]).execute()

        sb.table("notifications").insert(
            {
                "user_id": claim["claimant_id"],
                "notification_type": "claim_approved",
                "title": "Ownership Claim Approved — Ready for Collection",
                "message": f"Your claim for '{found_item['item_name']}' was approved. Collection code: {conf_code}.",
                "related_entity_type": "recovery_record",
                "related_entity_id": recovery["id"] if recovery else None,
                "link_path": "/recovery",
            }
        ).execute()
    else:
        sb.table("found_items").update({"status": "reported_found"}).eq("id", claim["found_item_id"]).execute()
        if claim.get("lost_item_id"):
            sb.table("lost_items").update({"status": "rejected_claim"}).eq("id", claim["lost_item_id"]).execute()
        sb.table("notifications").insert(
            {
                "user_id": claim["claimant_id"],
                "notification_type": "claim_rejected",
                "title": "Ownership Claim Not Approved",
                "message": f"Your claim for '{found_item['item_name']}' could not be verified by the administrator. {payload.admin_notes}",
                "related_entity_type": "ownership_claim",
                "related_entity_id": claim_id,
                "link_path": "/verification",
            }
        ).execute()

    write_audit_log(user.id, f"claim_{payload.decision}", "ownership_claims", claim_id, claim["institution_id"])
    return {"claim_id": claim_id, "decision": payload.decision, "recovery": recovery}


def _authorize_claim_participant(sb, claim_id: str, user: AuthenticatedUser) -> tuple[dict, dict, str]:
    claim_res = sb.table("ownership_claims").select("*").eq("id", claim_id).limit(1).execute()
    if not claim_res.data:
        raise HTTPException(status_code=404, detail="Claim not found.")
    claim = claim_res.data[0]
    found_res = sb.table("found_items").select("*").eq("id", claim["found_item_id"]).limit(1).execute()
    if not found_res.data:
        raise HTTPException(status_code=404, detail="Found item not found.")
    found_item = found_res.data[0]

    is_claimant = claim.get("claimant_id") == user.id
    is_finder = found_item.get("finder_id") == user.id
    is_admin = user.role == "super_admin" or (
        user.role == "institution_admin" and user.primary_institution_id == claim.get("institution_id")
    )
    if not (is_claimant or is_finder or is_admin):
        raise HTTPException(status_code=403, detail="Only claim participants or authorized staff can access this claim.")
    role_label = "Claimant" if is_claimant else ("Finder" if is_finder else "Institution Staff")
    return claim, found_item, role_label


@router.post("/claims/{claim_id}/schedule")
def schedule_safe_handoff(
    claim_id: str,
    payload: HandoffScheduleRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    claim, found_item, role_label = _authorize_claim_participant(sb, claim_id, user)
    if claim.get("status") != "approved":
        raise HTTPException(status_code=400, detail="Handoff scheduling is only available once ownership is approved.")
    if found_item.get("status") in ("successfully_recovered", "closed"):
        raise HTTPException(status_code=400, detail="Handoff scheduling is closed because this item is already recovered or closed.")

    _, loc_has_pii = redact_sensitive_contact_text(payload.public_meetup_point)
    safe_note, note_has_pii = redact_sensitive_contact_text(payload.coordination_note or "")
    if loc_has_pii or note_has_pii:
        raise HTTPException(
            status_code=400,
            detail="Do not include private phone numbers, email addresses, or PINs in handoff scheduling.",
        )

    rec_res = sb.table("recovery_records").select("*").eq("claim_id", claim_id).limit(1).execute()
    if not rec_res.data:
        raise HTTPException(status_code=404, detail="Recovery record for this approved claim was not found.")
    rec = rec_res.data[0]
    if rec.get("status") in ("successfully_recovered", "closed"):
        raise HTTPException(status_code=400, detail="Handoff scheduling is closed because recovery is already completed.")

    scheduled_iso = payload.scheduled_at.isoformat()
    updates = {
        "collection_location": payload.public_meetup_point.strip(),
        "collection_scheduled_at": scheduled_iso,
        "status": "collection_scheduled",
        "notes": safe_note.strip() or rec.get("notes", ""),
    }
    updated_rec = sb.table("recovery_records").update(updates).eq("id", rec["id"]).execute().data[0]
    sb.table("found_items").update({"status": "collection_scheduled"}).eq("id", claim["found_item_id"]).execute()
    if claim.get("lost_item_id"):
        sb.table("lost_items").update({"status": "collection_scheduled"}).eq("id", claim["lost_item_id"]).execute()

    recipient_id = found_item.get("finder_id") if user.id == claim.get("claimant_id") else claim.get("claimant_id")
    if recipient_id and recipient_id != user.id:
        sb.table("notifications").insert(
            {
                "user_id": recipient_id,
                "notification_type": "handoff_scheduled",
                "title": "Safe Handoff Pickup Scheduled",
                "message": f"{role_label} scheduled a public campus meetup at '{payload.public_meetup_point.strip()}' for '{found_item['item_name']}'.",
                "related_entity_type": "recovery_record",
                "related_entity_id": rec["id"],
                "link_path": "/recovery",
            }
        ).execute()

    write_audit_log(
        user.id,
        "handoff_scheduled",
        "ownership_claims",
        claim_id,
        claim.get("institution_id"),
        {"public_meetup_point": payload.public_meetup_point.strip(), "scheduled_at": scheduled_iso},
    )
    return {"scheduled": True, "recovery": updated_rec}


@router.get("/claims/{claim_id}/messages")
def list_claim_messages(claim_id: str, user: AuthenticatedUser = Depends(get_current_user)):
    sb = get_supabase_admin()
    _authorize_claim_participant(sb, claim_id, user)
    rows = (
        sb.table("audit_logs")
        .select("id, actor_id, metadata, created_at")
        .eq("target_table", "ownership_claims")
        .eq("target_id", claim_id)
        .eq("action", "claim_message")
        .order("created_at", desc=False)
        .limit(100)
        .execute()
        .data
        or []
    )
    return [
        {
            "id": r["id"],
            "sender_label": (r.get("metadata") or {}).get("sender_role_label", "Participant"),
            "is_self": r.get("actor_id") == user.id,
            "message": (r.get("metadata") or {}).get("text", ""),
            "redacted": bool((r.get("metadata") or {}).get("redacted", False)),
            "created_at": r.get("created_at") or (r.get("metadata") or {}).get("created_at"),
        }
        for r in rows
    ]


@router.post("/claims/{claim_id}/messages")
def post_claim_message(
    claim_id: str,
    payload: ClaimMessageRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    sb = get_supabase_admin()
    claim, found_item, role_label = _authorize_claim_participant(sb, claim_id, user)
    if claim.get("status") in ("cancelled", "rejected", "closed") or found_item.get("status") in ("successfully_recovered", "closed"):
        raise HTTPException(status_code=400, detail="Messaging is closed for cancelled, rejected, closed, or recovered items.")
    rec_check = sb.table("recovery_records").select("status").eq("claim_id", claim_id).limit(1).execute().data or []
    if rec_check and rec_check[0].get("status") in ("successfully_recovered", "closed"):
        raise HTTPException(status_code=400, detail="Messaging is closed because this item has already been recovered.")

    raw_text = payload.message.strip()
    if not raw_text:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")
    safe_text, was_redacted = redact_sensitive_contact_text(raw_text)
    now_iso = datetime.now(timezone.utc).isoformat()

    meta = {
        "sender_role_label": role_label,
        "text": safe_text,
        "redacted": was_redacted,
        "created_at": now_iso,
    }
    write_audit_log(user.id, "claim_message", "ownership_claims", claim_id, claim.get("institution_id"), meta)

    recipient_id = found_item.get("finder_id") if user.id == claim.get("claimant_id") else claim.get("claimant_id")
    if recipient_id and recipient_id != user.id:
        sb.table("notifications").insert(
            {
                "user_id": recipient_id,
                "notification_type": "claim_message",
                "title": f"New Safe Coordination Message ({found_item['item_name']})",
                "message": f"{role_label} sent a moderated coordination note on claim {found_item['found_code']}.",
                "related_entity_type": "ownership_claim",
                "related_entity_id": claim_id,
                "link_path": f"/verification?claim={claim_id}",
            }
        ).execute()

    return {
        "sent": True,
        "sender_label": role_label,
        "is_self": True,
        "message": safe_text,
        "redacted": was_redacted,
        "created_at": now_iso,
    }
