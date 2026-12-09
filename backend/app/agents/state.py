from typing import Any, Dict, List, Optional, TypedDict


class AgentStepRecord(TypedDict):
    agent_name: str
    status: str  # completed | degraded | failed
    duration_ms: int
    summary: Dict[str, Any]
    error_message: str


class AgentPipelineState(TypedDict, total=False):
    pipeline_run_id: str
    trigger_type: str
    source_item_type: str  # 'lost' | 'found'
    source_item: Dict[str, Any]
    candidate_items: List[Dict[str, Any]]
    weights: Dict[str, float]
    thresholds: Dict[str, float]

    # Outputs from individual agents
    image_analysis: Dict[str, Any]
    text_analysis: Dict[str, Any]
    location_analysis: Dict[str, Any]
    ranked_matches: List[Dict[str, Any]]
    verification_ready_count: int
    notifications_dispatched: List[Dict[str, Any]]

    # Observability
    agent_steps: List[AgentStepRecord]
    warnings: List[str]
