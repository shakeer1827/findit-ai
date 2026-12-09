import math
import re
import time
from typing import Any, Dict

from app.agents.state import AgentPipelineState


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _location_tokens(text: str) -> set:
    return {w for w in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(w) > 2}


def run_location_intelligence_agent(state: AgentPipelineState) -> AgentPipelineState:
    """Agent 3: Computes geographic proximity, same-campus/building relevance, and distance."""
    t0 = time.perf_counter()
    source = state.get("source_item", {})
    candidates = state.get("candidate_items", [])

    src_lat = source.get("latitude")
    src_lng = source.get("longitude")
    src_inst = source.get("institution_id")
    src_loc_tokens = _location_tokens(f"{source.get('location_name', '')} {source.get('building_or_zone', '')}")

    by_candidate: Dict[str, Dict[str, Any]] = {}
    for cand in candidates:
        c_lat = cand.get("latitude")
        c_lng = cand.get("longitude")
        c_inst = cand.get("institution_id")
        c_loc_tokens = _location_tokens(f"{cand.get('location_name', '')} {cand.get('building_or_zone', '')}")

        same_institution = bool(src_inst and c_inst and src_inst == c_inst)
        token_overlap = len(src_loc_tokens & c_loc_tokens) / max(len(src_loc_tokens | c_loc_tokens), 1)

        distance_km = None
        if src_lat is not None and src_lng is not None and c_lat is not None and c_lng is not None:
            distance_km = round(haversine_km(float(src_lat), float(src_lng), float(c_lat), float(c_lng)), 3)

        if distance_km is not None:
            if distance_km <= 0.15:
                geo_score = 1.0
            elif distance_km <= 0.5:
                geo_score = 0.88
            elif distance_km <= 2.0:
                geo_score = 0.72
            elif distance_km <= 10.0:
                geo_score = 0.45
            else:
                geo_score = 0.15
        else:
            geo_score = 0.65 if same_institution else 0.25

        score = min(1.0, geo_score * 0.65 + token_overlap * 0.25 + (0.10 if same_institution else 0.0))

        reason = []
        if same_institution:
            reason.append("Same institution")
        else:
            reason.append("Cross-institution network match")
        if distance_km is not None:
            reason.append(f"~{int(distance_km * 1000)}m apart" if distance_km < 1 else f"~{distance_km} km apart")
        if src_loc_tokens & c_loc_tokens:
            reason.append(f"Shared location terms: {', '.join(sorted(src_loc_tokens & c_loc_tokens))}")

        by_candidate[cand["id"]] = {
            "score": round(score, 4),
            "same_institution": same_institution,
            "distance_km": distance_km,
            "location_summary": "; ".join(reason),
        }

    duration_ms = int((time.perf_counter() - t0) * 1000)
    steps = list(state.get("agent_steps", []))
    steps.append(
        {
            "agent_name": "Location Intelligence Agent",
            "status": "completed",
            "duration_ms": duration_ms,
            "summary": {
                "has_source_coordinates": src_lat is not None and src_lng is not None,
                "candidates_evaluated": len(candidates),
            },
            "error_message": "",
        }
    )

    return {
        **state,
        "location_analysis": {"by_candidate_id": by_candidate},
        "agent_steps": steps,
    }
