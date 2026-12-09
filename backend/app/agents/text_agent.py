import json
import re
import time
from typing import Any, Dict, List, Set

from app.agents.state import AgentPipelineState
from app.core.config import get_settings

try:
    from google import genai  # type: ignore
    GENAI_SDK_AVAILABLE = True
except Exception:
    GENAI_SDK_AVAILABLE = False

KNOWN_COLORS = {
    "black", "white", "blue", "navy", "red", "green", "grey", "gray", "silver",
    "gold", "brown", "tan", "pink", "purple", "yellow", "orange", "maroon",
}
KNOWN_BRANDS = {
    "apple", "iphone", "macbook", "airpods", "samsung", "oneplus", "xiaomi", "redmi",
    "realme", "dell", "hp", "lenovo", "asus", "acer", "sony", "jbl", "boat",
    "skybags", "wildcraft", "americantourister", "fastrack", "casio", "titan",
    "fossil", "nike", "adidas", "puma", "milton", "cello", "hydroflask",
}
STOPWORDS = {
    "the", "a", "an", "and", "or", "near", "in", "on", "at", "my", "i", "lost",
    "found", "with", "of", "to", "for", "is", "was", "it", "this", "that", "yesterday",
    "today", "item", "belonging", "please", "help",
}


def _tokenize(text: str) -> Set[str]:
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    return {w for w in words if len(w) > 1 and w not in STOPWORDS}


def extract_structured_attributes_deterministic(text: str) -> Dict[str, Any]:
    tokens = _tokenize(text)
    colors = sorted(tokens & KNOWN_COLORS)
    brands = sorted(tokens & KNOWN_BRANDS)
    return {
        "colors": colors,
        "brands": brands,
        "keywords": sorted(list(tokens))[:20],
        "extractor": "deterministic_nlp",
    }


def extract_structured_attributes_with_llm(text: str) -> Dict[str, Any]:
    settings = get_settings()
    if not settings.gemini_configured or not GENAI_SDK_AVAILABLE:
        return extract_structured_attributes_deterministic(text)

    try:
        client = genai.Client(api_key=settings.GEMINI_API_KEY)
        prompt = (
            "Extract structured lost/found item attributes as strict JSON with keys: "
            "item_name, category, brand, colour, location, date_hint, distinguishing_features (array of strings), keywords (array of strings). "
            f"Text: {text}"
        )
        resp = client.models.generate_content(
            model=settings.GEMINI_MODEL,
            contents=prompt,
            config={"response_mime_type": "application/json"},
        )
        parsed = json.loads(resp.text or "{}")
        parsed["extractor"] = f"gemini:{settings.GEMINI_MODEL}"
        return parsed
    except Exception:
        fallback = extract_structured_attributes_deterministic(text)
        fallback["extractor"] = "deterministic_nlp_after_llm_error"
        return fallback


def _jaccard_similarity(a: Set[str], b: Set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def run_text_understanding_agent(state: AgentPipelineState) -> AgentPipelineState:
    """Agent 2: Extracts structured item semantics and compares text descriptions."""
    t0 = time.perf_counter()
    source = state.get("source_item", {})
    candidates = state.get("candidate_items", [])
    settings = get_settings()

    src_full_text = " ".join(
        [
            source.get("item_name", ""),
            source.get("category", ""),
            source.get("brand", ""),
            source.get("colour", ""),
            source.get("description", ""),
            source.get("distinguishing_marks", ""),
        ]
    )
    src_attrs = extract_structured_attributes_with_llm(src_full_text)
    src_tokens = _tokenize(src_full_text)

    by_candidate: Dict[str, Dict[str, Any]] = {}
    for cand in candidates:
        c_full_text = " ".join(
            [
                cand.get("item_name", ""),
                cand.get("category", ""),
                cand.get("brand", ""),
                cand.get("colour", ""),
                cand.get("description", ""),
                cand.get("distinguishing_marks", ""),
            ]
        )
        c_tokens = _tokenize(c_full_text)
        desc_sim = _jaccard_similarity(src_tokens, c_tokens)

        # Boost if distinguishing marks share specific tokens
        src_marks = _tokenize(source.get("distinguishing_marks", ""))
        c_marks = _tokenize(cand.get("distinguishing_marks", ""))
        marks_overlap = _jaccard_similarity(src_marks, c_marks)

        combined_desc = min(1.0, desc_sim * 0.75 + marks_overlap * 0.25 + (0.15 if len(src_tokens & c_tokens) >= 3 else 0.0))

        # Structured attribute score: category, brand, colour
        attr_checks = []
        if source.get("category") and cand.get("category"):
            attr_checks.append(1.0 if source["category"].lower() == cand["category"].lower() else 0.0)
        if source.get("colour") and cand.get("colour"):
            s_col = source["colour"].lower().strip()
            c_col = cand["colour"].lower().strip()
            attr_checks.append(1.0 if (s_col in c_col or c_col in s_col) else 0.0)
        if source.get("brand") and cand.get("brand"):
            s_br = source["brand"].lower().strip()
            c_br = cand["brand"].lower().strip()
            attr_checks.append(1.0 if (s_br in c_br or c_br in s_br) else 0.0)

        attr_score = sum(attr_checks) / len(attr_checks) if attr_checks else 0.5
        by_candidate[cand["id"]] = {
            "description_score": round(combined_desc, 4),
            "attribute_score": round(attr_score, 4),
            "shared_keywords": sorted(list(src_tokens & c_tokens))[:10],
            "category_match": source.get("category", "").lower() == cand.get("category", "").lower(),
            "colour_match": bool(
                source.get("colour")
                and cand.get("colour")
                and (source["colour"].lower() in cand["colour"].lower() or cand["colour"].lower() in source["colour"].lower())
            ),
            "brand_match": bool(
                source.get("brand")
                and cand.get("brand")
                and (source["brand"].lower() in cand["brand"].lower() or cand["brand"].lower() in source["brand"].lower())
            ),
        }

    mode = src_attrs.get("extractor", "deterministic_nlp")
    status = "completed" if settings.gemini_configured else "degraded"
    err = "" if settings.gemini_configured else "GEMINI_API_KEY not configured; using deterministic NLP extraction."

    duration_ms = int((time.perf_counter() - t0) * 1000)
    steps = list(state.get("agent_steps", []))
    steps.append(
        {
            "agent_name": "Text Understanding Agent",
            "status": status,
            "duration_ms": duration_ms,
            "summary": {
                "extractor_mode": mode,
                "extracted_source_attributes": src_attrs,
                "candidates_evaluated": len(candidates),
            },
            "error_message": err,
        }
    )

    return {
        **state,
        "text_analysis": {"source_attributes": src_attrs, "by_candidate_id": by_candidate},
        "agent_steps": steps,
    }
