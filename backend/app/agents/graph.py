import uuid
from typing import Any, Callable, Dict, List

try:
    from langgraph.graph import END, START, StateGraph  # type: ignore
    LANGGRAPH_AVAILABLE = True
except Exception:
    LANGGRAPH_AVAILABLE = False
    START = "__start__"
    END = "__end__"

    class _FallbackCompiledGraph:
        def __init__(self, steps: List[Callable]):
            self._steps = steps

        def invoke(self, state: Dict[str, Any]) -> Dict[str, Any]:
            current = dict(state)
            for fn in self._steps:
                current = fn(current)
            return current

    class StateGraph:  # type: ignore
        def __init__(self, _state_schema: Any):
            self._nodes: Dict[str, Callable] = {}
            self._edges: List[tuple[str, str]] = []

        def add_node(self, name: str, fn: Callable) -> None:
            self._nodes[name] = fn

        def add_edge(self, src: str, dst: str) -> None:
            self._edges.append((src, dst))

        def compile(self) -> _FallbackCompiledGraph:
            ordered: List[Callable] = []
            nxt = {s: d for s, d in self._edges}
            curr = nxt.get(START)
            while curr and curr != END and curr in self._nodes:
                ordered.append(self._nodes[curr])
                curr = nxt.get(curr)
            return _FallbackCompiledGraph(ordered)

from app.agents.image_agent import run_image_intelligence_agent
from app.agents.location_agent import run_location_intelligence_agent
from app.agents.matching_agent import run_matching_agent
from app.agents.notification_agent import run_notification_agent
from app.agents.state import AgentPipelineState
from app.agents.text_agent import run_text_understanding_agent
from app.core.database import get_supabase_admin


def _persist_matches_and_ownership_readiness(state: AgentPipelineState) -> AgentPipelineState:
    """Persist ranked potential matches and mark items as potential_match_identified when strong/possible."""
    sb = get_supabase_admin()
    ranked = state.get("ranked_matches", [])
    updated_ranked: List[Dict[str, Any]] = []

    for m in ranked:
        payload = {
            "lost_item_id": m["lost_item_id"],
            "found_item_id": m["found_item_id"],
            "overall_score": m["overall_score"],
            "match_tier": m["match_tier"],
            "signal_breakdown": m["signal_breakdown"],
            "matching_reasons": m["matching_reasons"],
            "conflicting_flags": m["conflicting_flags"],
            "explanation": m["explanation"],
        }
        res = (
            sb.table("potential_matches")
            .upsert(payload, on_conflict="lost_item_id,found_item_id")
            .execute()
        )
        row = res.data[0] if res.data else {}
        updated_ranked.append({**m, "match_id": row.get("id")})

        if m["match_tier"] in ("strong_potential", "possible"):
            sb.table("lost_items").update({"status": "potential_match_identified"}).eq(
                "id", m["lost_item_id"]
            ).in_("status", ["reported_lost", "searching_for_match"]).execute()
            sb.table("found_items").update({"status": "potential_match_identified"}).eq(
                "id", m["found_item_id"]
            ).in_("status", ["reported_found", "searching_for_match"]).execute()

    return {**state, "ranked_matches": updated_ranked}


def build_findit_agent_graph():
    builder = StateGraph(AgentPipelineState)
    builder.add_node("image_agent", run_image_intelligence_agent)
    builder.add_node("text_agent", run_text_understanding_agent)
    builder.add_node("location_agent", run_location_intelligence_agent)
    builder.add_node("matching_agent", run_matching_agent)
    builder.add_node("persist_matches", _persist_matches_and_ownership_readiness)
    builder.add_node("notification_agent", run_notification_agent)

    builder.add_edge(START, "image_agent")
    builder.add_edge("image_agent", "text_agent")
    builder.add_edge("text_agent", "location_agent")
    builder.add_edge("location_agent", "matching_agent")
    builder.add_edge("matching_agent", "persist_matches")
    builder.add_edge("persist_matches", "notification_agent")
    builder.add_edge("notification_agent", END)
    return builder.compile()


_compiled_graph = build_findit_agent_graph()


def execute_matching_pipeline(item_type: str, item_id: str, trigger_type: str = "report_submitted") -> Dict[str, Any]:
    """Run the full 5-agent LangGraph matching workflow for a lost or found item."""
    sb = get_supabase_admin()
    run_id = str(uuid.uuid4())

    source_table = "lost_items" if item_type == "lost" else "found_items"
    target_table = "found_items" if item_type == "lost" else "lost_items"
    target_img_type = "found" if item_type == "lost" else "lost"

    src_res = sb.table(source_table).select("*").eq("id", item_id).limit(1).execute()
    if not src_res.data:
        raise ValueError(f"{item_type} item {item_id} not found.")
    source_item = src_res.data[0]

    # Attach images for source item
    src_imgs = (
        sb.table("item_images")
        .select("id, storage_path, embedding, dominant_colors, detected_labels")
        .eq("item_type", item_type)
        .eq("item_id", item_id)
        .execute()
    )
    source_item["images"] = src_imgs.data or []

    # Candidate pool: open items in same institution OR cross-institution searchable items
    cand_query = (
        sb.table(target_table)
        .select("*")
        .not_.in_("status", ["successfully_recovered", "closed"])
        .limit(80)
    )
    cand_res = cand_query.execute()
    raw_candidates = cand_res.data or []

    # Enforce cross-institution isolation
    candidates = [
        c
        for c in raw_candidates
        if c.get("institution_id") == source_item.get("institution_id")
        or (source_item.get("cross_institution_searchable", True) and c.get("cross_institution_searchable", True))
    ]

    if candidates:
        cand_ids = [c["id"] for c in candidates]
        img_res = (
            sb.table("item_images")
            .select("item_id, storage_path, embedding, dominant_colors, detected_labels")
            .eq("item_type", target_img_type)
            .in_("item_id", cand_ids)
            .execute()
        )
        img_by_id: Dict[str, list] = {}
        for row in img_res.data or []:
            img_by_id.setdefault(row["item_id"], []).append(row)
        for c in candidates:
            c["images"] = img_by_id.get(c["id"], [])

    # Load institution or global matching weights
    weights_res = (
        sb.table("matching_weights_config")
        .select("*")
        .or_(f"institution_id.eq.{source_item['institution_id']},institution_id.is.null")
        .execute()
    )
    weight_row = next(
        (w for w in (weights_res.data or []) if w.get("institution_id") == source_item["institution_id"]),
        next((w for w in (weights_res.data or []) if w.get("institution_id") is None), {}),
    )
    weights = {
        "image_weight": weight_row.get("image_weight", 0.30),
        "description_weight": weight_row.get("description_weight", 0.25),
        "attributes_weight": weight_row.get("attributes_weight", 0.20),
        "location_weight": weight_row.get("location_weight", 0.15),
        "datetime_weight": weight_row.get("datetime_weight", 0.10),
    }
    thresholds = {
        "strong_threshold": weight_row.get("strong_threshold", 0.78),
        "possible_threshold": weight_row.get("possible_threshold", 0.52),
        "low_threshold": weight_row.get("low_threshold", 0.30),
    }

    initial_state: AgentPipelineState = {
        "pipeline_run_id": run_id,
        "trigger_type": trigger_type,
        "source_item_type": item_type,
        "source_item": source_item,
        "candidate_items": candidates,
        "weights": weights,
        "thresholds": thresholds,
        "agent_steps": [],
        "warnings": [],
    }

    final_state = _compiled_graph.invoke(initial_state)

    # Persist each agent execution step to agent_execution_logs
    log_rows = [
        {
            "pipeline_run_id": run_id,
            "trigger_type": trigger_type,
            "item_type": item_type,
            "item_id": item_id,
            "agent_name": step["agent_name"],
            "status": step["status"],
            "input_summary": {"candidate_count": len(candidates)},
            "output_summary": step["summary"],
            "error_message": step["error_message"],
            "duration_ms": step["duration_ms"],
        }
        for step in final_state.get("agent_steps", [])
    ]
    if log_rows:
        sb.table("agent_execution_logs").insert(log_rows).execute()

    return {
        "pipeline_run_id": run_id,
        "matches": final_state.get("ranked_matches", []),
        "agent_steps": final_state.get("agent_steps", []),
        "warnings": final_state.get("warnings", []),
        "notifications_sent": len(final_state.get("notifications_dispatched", [])),
    }
