import time
from datetime import date, datetime
from typing import Any, Dict, List

from app.agents.state import AgentPipelineState


def _parse_date(val: Any) -> date | None:
    if isinstance(val, date):
        return val
    if isinstance(val, str) and val:
        try:
            return datetime.fromisoformat(val[:10]).date()
        except ValueError:
            return None
    return None


def _datetime_proximity_score(source: Dict[str, Any], cand: Dict[str, Any], source_type: str) -> tuple[float, str]:
    lost_d = _parse_date(source.get("lost_date") if source_type == "lost" else cand.get("lost_date"))
    found_d = _parse_date(cand.get("found_date") if source_type == "lost" else source.get("found_date"))
    if not lost_d or not found_d:
        return 0.5, "Date unavailable"

    diff_days = (found_d - lost_d).days
    # Usually found date >= lost date; slightly negative (-1 day) allowed for timezone/memory uncertainty
    if diff_days < -2:
        return 0.15, f"Found {abs(diff_days)} days BEFORE reported lost date"
    abs_days = abs(diff_days)
    if abs_days == 0:
        return 1.0, "Same day"
    if abs_days <= 2:
        return 0.85, f"Within {abs_days} day(s)"
    if abs_days <= 7:
        return 0.65, f"Within {abs_days} days"
    if abs_days <= 30:
        return 0.40, f"Within {abs_days} days"
    return 0.20, f"{abs_days} days apart"


def run_matching_agent(state: AgentPipelineState) -> AgentPipelineState:
    """Agent 4: Combines image, text, attributes, location, and date signals with explainable scoring."""
    t0 = time.perf_counter()
    source = state.get("source_item", {})
    source_type = state.get("source_item_type", "lost")
    candidates = state.get("candidate_items", [])

    weights = state.get(
        "weights",
        {
            "image_weight": 0.30,
            "description_weight": 0.25,
            "attributes_weight": 0.20,
            "location_weight": 0.15,
            "datetime_weight": 0.10,
        },
    )
    thresholds = state.get(
        "thresholds",
        {"strong_threshold": 0.78, "possible_threshold": 0.50, "low_threshold": 0.30},
    )

    img_map = state.get("image_analysis", {}).get("by_candidate_id", {})
    txt_map = state.get("text_analysis", {}).get("by_candidate_id", {})
    loc_map = state.get("location_analysis", {}).get("by_candidate_id", {})

    ranked: List[Dict[str, Any]] = []
    for cand in candidates:
        cid = cand["id"]
        img_info = img_map.get(cid, {})
        txt_info = txt_map.get(cid, {})
        loc_info = loc_map.get(cid, {})

        img_score = img_info.get("score")
        desc_score = txt_info.get("description_score", 0.0)
        attr_score = txt_info.get("attribute_score", 0.5)
        loc_score = loc_info.get("score", 0.3)
        dt_score, dt_note = _datetime_proximity_score(source, cand, source_type)

        # Dynamically re-normalize weights if visual comparison is unavailable
        active_components = {
            "description": (desc_score, weights["description_weight"]),
            "attributes": (attr_score, weights["attributes_weight"]),
            "location": (loc_score, weights["location_weight"]),
            "datetime": (dt_score, weights["datetime_weight"]),
        }
        if img_score is not None:
            active_components["image"] = (img_score, weights["image_weight"])

        total_weight = sum(w for _, w in active_components.values()) or 1.0
        overall = sum(s * w for s, w in active_components.values()) / total_weight
        overall = round(max(0.0, min(1.0, overall)), 4)

        if overall >= thresholds["strong_threshold"]:
            tier = "strong_potential"
        elif overall >= thresholds["possible_threshold"]:
            tier = "possible"
        elif overall >= thresholds["low_threshold"]:
            tier = "low_confidence"
        else:
            continue  # Below minimum relevance threshold

        reasons: List[str] = []
        conflicts: List[str] = []

        if txt_info.get("category_match"):
            reasons.append(f"Matching category ({cand.get('category')})")
        else:
            conflicts.append(f"Category differs ({source.get('category')} vs {cand.get('category')})")

        if txt_info.get("colour_match"):
            reasons.append(f"Matching colour ({cand.get('colour')})")
        elif source.get("colour") and cand.get("colour"):
            conflicts.append(f"Colour differs ({source.get('colour')} vs {cand.get('colour')})")

        if txt_info.get("brand_match"):
            reasons.append(f"Matching brand ({cand.get('brand')})")
        elif source.get("brand") and cand.get("brand"):
            conflicts.append(f"Brand differs ({source.get('brand')} vs {cand.get('brand')})")

        if loc_info.get("location_summary"):
            reasons.append(loc_info["location_summary"])

        if img_score is not None and img_score >= 0.65:
            reasons.append(f"Visual similarity score {round(img_score * 100)}% ({img_info.get('method')})")
        elif img_score is None:
            conflicts.append("Visual image similarity unavailable (missing photo or embedding model)")

        if "BEFORE" in dt_note:
            conflicts.append(dt_note)
        else:
            reasons.append(f"Timeline: {dt_note}")

        if txt_info.get("shared_keywords"):
            reasons.append(f"Shared keywords: {', '.join(txt_info['shared_keywords'][:5])}")

        lost_id = source["id"] if source_type == "lost" else cid
        found_id = cid if source_type == "lost" else source["id"]

        img_method = img_info.get("method") or "unavailable"
        text_mode = txt_info.get("method") or "token_similarity"
        models_used = [f"Text ({text_mode})", "Location (Haversine + Campus Proximity)", "Date/Time Proximity"]
        unavailable_components = []
        if img_score is not None:
            models_used.insert(0, f"Image ({img_method})")
        else:
            unavailable_components.append("Image similarity (no photo or visual embedding unavailable)")

        ranked.append(
            {
                "lost_item_id": lost_id,
                "found_item_id": found_id,
                "candidate_id": cid,
                "overall_score": overall,
                "match_tier": tier,
                "signal_breakdown": {
                    "image": img_score,
                    "image_method": img_method,
                    "description": desc_score,
                    "attributes": attr_score,
                    "location": loc_score,
                    "datetime": dt_score,
                    "weights_applied": weights,
                    "models_used": models_used,
                    "unavailable_components": unavailable_components,
                },
                "matching_reasons": reasons,
                "conflicting_flags": conflicts,
                "explanation": (
                    f"{tier.replace('_', ' ').title()} ({round(overall * 100)}%) — AI similarity estimate. "
                    f"Based on {', '.join(models_used)}. "
                    f"AI match scores are estimates only, not proof of ownership."
                ),
                "candidate_owner_id": cand.get("user_id") or cand.get("finder_id"),
                "candidate_item_name": cand.get("item_name"),
            }
        )

    ranked.sort(key=lambda r: r["overall_score"], reverse=True)
    verification_ready = sum(1 for r in ranked if r["match_tier"] in ("strong_potential", "possible"))

    duration_ms = int((time.perf_counter() - t0) * 1000)
    steps = list(state.get("agent_steps", []))
    steps.append(
        {
            "agent_name": "Matching Agent",
            "status": "completed",
            "duration_ms": duration_ms,
            "summary": {
                "matches_found": len(ranked),
                "strong_or_possible_count": verification_ready,
                "top_score": ranked[0]["overall_score"] if ranked else 0.0,
            },
            "error_message": "",
        }
    )

    return {
        **state,
        "ranked_matches": ranked[:15],
        "verification_ready_count": verification_ready,
        "agent_steps": steps,
    }
