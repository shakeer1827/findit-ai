import re
from typing import Any, Dict, Optional

_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_LONG_DIGITS_RE = re.compile(r"(?:\+?\d[\s\-().]*){7,19}")
_PIN_SECRET_RE = re.compile(
    r"\b(?:pin|passcode|password|lock\s*code|unlock\s*code|cvv)\b\s*[:=#-]?\s*(?:is\s+)?[A-Za-z0-9@#$%!*-]{3,20}",
    re.IGNORECASE,
)
_EXPLICIT_SECRET_RE = re.compile(
    r"(?:\b(?:\d[ -]?){12,19}\b|\b(?:pin|passcode|password|lock\s*code|unlock\s*code|cvv)\b\s*[:=#-]?\s*(?:is\s+)?\d{3,})",
    re.IGNORECASE,
)


def contains_explicit_secret(text: str) -> bool:
    """Detect passwords/PINs/lock codes/card or long government ID digit strings."""
    return bool(text and _EXPLICIT_SECRET_RE.search(text))


def normalize_match_explanation(explanation: str, overall_score: float) -> str:
    """Ensure any percentage shown inside explanation matches round(overall_score * 100)%."""
    pct = round(max(0.0, min(1.0, float(overall_score or 0.0))) * 100)
    return re.sub(r"\(\d+%\)", f"({pct}%)", explanation or "")


def redact_sensitive_text(text: str) -> tuple[str, bool]:
    """Strip emails, phone/card/gov-ID digit sequences, and PIN/password hints."""
    raw = text or ""
    cleaned = _EMAIL_RE.sub("[email redacted]", raw)
    cleaned = _PIN_SECRET_RE.sub("[secret redacted]", cleaned)
    cleaned = _LONG_DIGITS_RE.sub("[number redacted]", cleaned)
    return cleaned, cleaned != raw


def scrub_public_text(text: str) -> str:
    cleaned, _ = redact_sensitive_text(text or "")
    return cleaned


def resolve_custody_holder_type(found_item: Dict[str, Any]) -> str:
    attrs = found_item.get("ai_extracted_attributes") or {}
    custody = dict(attrs.get("custody") or {})
    holder_type = custody.get("custody_holder_type")
    if holder_type in ("with_finder", "police_station", "institution_office"):
        return holder_type
    pref = found_item.get("handover_preference", "institution_office")
    return "with_finder" if pref in ("arrange_collection", "secure_channel") else "institution_office"


def build_safe_custody_summary(
    found_item: Dict[str, Any],
    institution: Optional[Dict[str, Any]] = None,
) -> Dict[str, str]:
    """Return safe general custody info without revealing private names, contacts, or exact storage rooms."""
    holder_type = resolve_custody_holder_type(found_item)
    area = scrub_public_text(found_item.get("location_name") or "reported location")

    if holder_type == "with_finder":
        return {
            "custody_holder_type": "with_finder",
            "held_where_label": "Held safely by Finder (public handoff)",
            "safe_pickup_location": f"Public campus or transit meetup near {area} (exact handoff details unlocked after verification)",
        }
    if holder_type == "police_station":
        return {
            "custody_holder_type": "police_station",
            "held_where_label": "Handed over to Police Station",
            "safe_pickup_location": f"Local police station serving {area} (exact station desk & code unlocked after verification)",
        }

    inst_name = (institution or {}).get("name") or "Participating institution"
    return {
        "custody_holder_type": "institution_office",
        "held_where_label": "Held at Institution Lost & Found Office",
        "safe_pickup_location": f"{inst_name} Lost & Found Office (exact room/desk & pickup code unlocked after verification)",
    }


def serialize_found_item(
    found_item: Dict[str, Any],
    *,
    viewer_is_finder: bool = False,
    viewer_is_admin: bool = False,
    viewer_is_verified_owner: bool = False,
    institution: Optional[Dict[str, Any]] = None,
    finder_display_name: str = "",
) -> Dict[str, Any]:
    """Unified public/private serializer for found-item reports across all endpoints."""
    can_see_private_custody = bool(viewer_is_finder or viewer_is_admin or viewer_is_verified_owner)
    holder_type = resolve_custody_holder_type(found_item)
    safe_summary = build_safe_custody_summary(found_item, institution=institution)

    custody_raw = dict(((found_item.get("ai_extracted_attributes") or {}).get("custody")) or {})
    custody_details: Optional[Dict[str, Any]] = None
    exact_custody_location = ""

    if can_see_private_custody:
        holder_name = custody_raw.get("custody_holder_name", "")
        if holder_type == "with_finder" and not holder_name:
            holder_name = finder_display_name or "Verified Finder"
        exact_custody_location = (
            custody_raw.get("custody_location")
            or found_item.get("custody_location")
            or found_item.get("location_name")
            or ""
        )
        custody_contact = custody_raw.get("custody_contact", "")
        if not (viewer_is_finder or viewer_is_admin):
            holder_name = scrub_public_text(holder_name)
            exact_custody_location = scrub_public_text(exact_custody_location)
            custody_contact = scrub_public_text(custody_contact)
        custody_details = {
            "custody_holder_type": holder_type,
            "custody_holder_name": holder_name,
            "custody_location": exact_custody_location,
            "custody_contact": custody_contact,
            "custody_latitude": custody_raw.get("custody_latitude") or found_item.get("latitude"),
            "custody_longitude": custody_raw.get("custody_longitude") or found_item.get("longitude"),
        }

    scrub_text = (lambda v: v or "") if (viewer_is_finder or viewer_is_admin) else scrub_public_text

    out: Dict[str, Any] = {
        "id": found_item.get("id"),
        "found_code": found_item.get("found_code", ""),
        "institution_id": found_item.get("institution_id"),
        "institution": institution,
        "item_name": scrub_text(found_item.get("item_name", "")),
        "category": found_item.get("category", ""),
        "brand": scrub_text(found_item.get("brand", "")),
        "colour": scrub_text(found_item.get("colour", "")),
        "description": scrub_text(found_item.get("description", "")),
        "distinguishing_marks": scrub_text(found_item.get("distinguishing_marks", "")),
        "found_date": found_item.get("found_date"),
        "found_time_approx": found_item.get("found_time_approx", ""),
        "location_name": scrub_text(found_item.get("location_name", "")),
        "building_or_zone": scrub_text(found_item.get("building_or_zone", "")),
        "latitude": found_item.get("latitude"),
        "longitude": found_item.get("longitude"),
        "handover_preference": found_item.get("handover_preference", "institution_office"),
        "additional_info": scrub_text(found_item.get("additional_info", "")),
        "cross_institution_searchable": found_item.get("cross_institution_searchable", True),
        "reported_via": found_item.get("reported_via", "web"),
        "status": found_item.get("status", "reported_found"),
        "created_at": found_item.get("created_at"),
        "images": found_item.get("images", []),
        "custody_holder_type": safe_summary["custody_holder_type"],
        "held_where_label": safe_summary["held_where_label"],
        "safe_pickup_location": safe_summary["safe_pickup_location"],
        "custody_location": exact_custody_location,
        "custody_details": custody_details,
        "is_mine": viewer_is_finder,
    }

    if viewer_is_finder or viewer_is_admin:
        out["finder_id"] = found_item.get("finder_id")
    if "item_type" in found_item:
        out["item_type"] = found_item["item_type"]
    if "distance_km" in found_item:
        out["distance_km"] = found_item["distance_km"]
    if "same_institution" in found_item:
        out["same_institution"] = found_item["same_institution"]
    if "match_score" in found_item:
        out["match_score"] = found_item["match_score"]
    if "match_tier" in found_item:
        out["match_tier"] = found_item["match_tier"]

    return out


def serialize_lost_item(
    lost_item: Dict[str, Any],
    *,
    viewer_is_owner: bool = False,
    viewer_is_admin: bool = False,
) -> Dict[str, Any]:
    """Strip private_verification_notes and accidental PII from public lost-item views."""
    row = dict(lost_item)
    row.pop("private_verification_notes", None)
    if not (viewer_is_owner or viewer_is_admin):
        row.pop("user_id", None)
        for field in ("item_name", "brand", "colour", "description", "distinguishing_marks", "location_name", "building_or_zone", "additional_info"):
            if field in row and row[field] is not None:
                row[field] = scrub_public_text(str(row[field]))
    return row
