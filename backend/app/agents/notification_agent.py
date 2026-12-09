import time
from typing import Any, Dict, List

from app.agents.state import AgentPipelineState
from app.core.database import get_supabase_admin
from app.services.email_service import send_notification_email


def run_notification_agent(state: AgentPipelineState) -> AgentPipelineState:
    """Agent 5: Dispatches deduplicated in-app and optional email alerts for strong/possible matches."""
    t0 = time.perf_counter()
    source = state.get("source_item", {})
    source_type = state.get("source_item_type", "lost")
    ranked = state.get("ranked_matches", [])
    sb = get_supabase_admin()

    dispatched: List[Dict[str, Any]] = []
    source_owner_id = source.get("user_id") if source_type == "lost" else source.get("finder_id")

    for match in ranked:
        if match["match_tier"] not in ("strong_potential", "possible"):
            continue

        pct = int(match["overall_score"] * 100)
        targets = []
        if source_owner_id:
            targets.append((source_owner_id, source.get("item_name", "your item")))
        if match.get("candidate_owner_id"):
            targets.append((match["candidate_owner_id"], match.get("candidate_item_name", "reported item")))

        for user_id, item_label in targets:
            dedupe_key = f"match:{match['lost_item_id']}:{match['found_item_id']}:{user_id}"
            email_status = "not_requested"
            try:
                prof_res = (
                    sb.table("profiles")
                    .select("email, full_name, notification_preferences")
                    .eq("id", user_id)
                    .limit(1)
                    .execute()
                )
                prof = prof_res.data[0] if prof_res.data else {}
                prefs = prof.get("notification_preferences") or {}
                if prefs.get("email", True) and prof.get("email"):
                    email_status = send_notification_email(
                        to_email=prof["email"],
                        subject=f"FindIt AI: Potential Match ({pct}%) for {item_label}",
                        body=(
                            f"Hello {prof.get('full_name', 'User')},\n\n"
                            f"FindIt AI identified a {match['match_tier'].replace('_', ' ')} ({pct}%) involving '{item_label}'.\n"
                            "Please log in to FindIt AI to review the match and complete ownership verification.\n"
                        ),
                    )
                sb.table("notifications").upsert(
                    {
                        "user_id": user_id,
                        "notification_type": "potential_match",
                        "title": f"Potential Match Identified ({pct}%)",
                        "message": f"AI found a {match['match_tier'].replace('_', ' ')} for '{item_label}'. Verification required before release.",
                        "related_entity_type": "potential_match",
                        "related_entity_id": match.get("match_id"),
                        "link_path": "/matches",
                        "email_status": email_status,
                        "dedupe_key": dedupe_key,
                    },
                    on_conflict="user_id,dedupe_key",
                ).execute()
                dispatched.append({"user_id": user_id, "email_status": email_status})
            except Exception:
                pass

    duration_ms = int((time.perf_counter() - t0) * 1000)
    steps = list(state.get("agent_steps", []))
    steps.append(
        {
            "agent_name": "Notification Agent",
            "status": "completed",
            "duration_ms": duration_ms,
            "summary": {"notifications_created": len(dispatched)},
            "error_message": "",
        }
    )

    return {
        **state,
        "notifications_dispatched": dispatched,
        "agent_steps": steps,
    }
