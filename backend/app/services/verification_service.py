import json
import re
from typing import Any, Dict, List

from app.core.config import get_settings

try:
    from google import genai  # type: ignore
    GENAI_SDK_AVAILABLE = True
except Exception:
    GENAI_SDK_AVAILABLE = False

SENSITIVE_PATTERNS = [
    r"\b\d{4}[\s\-]?\d{4}[\s\-]?\d{4}\b",  # 12-digit ID / Aadhaar-like
    r"\b\d{13,19}\b",  # Card numbers
    r"password",
    r"pin\s*number",
    r"cvv",
    r"ssn",
]


def _is_safe_question(q: str) -> bool:
    lower = q.lower()
    return not any(re.search(pat, lower) for pat in SENSITIVE_PATTERNS)


def generate_safe_verification_questions(
    found_item: Dict[str, Any], lost_item: Dict[str, Any] | None = None
) -> List[Dict[str, str]]:
    """Generate safe, non-sensitive ownership verification questions without leaking secret details."""
    category = (found_item.get("category") or "").lower()
    if "phone" in category or "mobile" in category:
        questions: List[Dict[str, str]] = [
            {
                "question_attribute": "wallpaper_screen",
                "question_text": "What does your phone's lockscreen wallpaper look like, or what appears on the screen when woken?",
            },
            {
                "question_attribute": "screen_lock_and_case",
                "question_text": "What type of screen lock is set (pattern, PIN, fingerprint, face unlock — do NOT share your actual PIN/passcode) and what colour or phone case is on it?",
            },
            {
                "question_attribute": "brand_and_marks",
                "question_text": "What brand/model is the phone, and are there any scratches, cracks, or stickers?",
            },
            {
                "question_attribute": "location_context",
                "question_text": "Approximately where and when did you lose the phone?",
            },
        ]
        return [q for q in questions if _is_safe_question(q["question_text"])]

    questions = [
        {
            "question_attribute": "brand",
            "question_text": f"What exact brand, model, or manufacturer label is on this {found_item.get('category', 'item')}?",
        },
        {
            "question_attribute": "distinguishing_marks",
            "question_text": "Describe any unique scratches, stickers, engravings, keychains, or markings on the item.",
        },
        {
            "question_attribute": "location_context",
            "question_text": "Approximately where and when do you believe you misplaced it?",
        },
    ]

    if "wallet" in category or "bag" in category:
        questions.append(
            {
                "question_attribute": "contents",
                "question_text": "Without sharing sensitive numbers or passwords, what non-sensitive items or accessories were inside?",
            }
        )
    elif "laptop" in category:
        questions.append(
            {
                "question_attribute": "case_wallpaper",
                "question_text": "Describe the protective sleeve, wallpaper, or external stickers (do NOT share passwords or PINs).",
            }
        )
    else:
        questions.append(
            {
                "question_attribute": "additional_detail",
                "question_text": "Is there any additional non-sensitive detail (colour shade, strap, tag, or accessory) that helps confirm it is yours?",
            }
        )

    return [q for q in questions if _is_safe_question(q["question_text"])]


def evaluate_verification_answers(
    questions_and_answers: List[Dict[str, Any]],
    found_item: Dict[str, Any],
    lost_item: Dict[str, Any] | None,
) -> Dict[str, Any]:
    """
    Compare claimant answers against item records and private verification notes.
    Never exposes private notes back to the claimant and never auto-approves handover without admin review.
    """
    reference_text = " ".join(
        [
            found_item.get("brand", ""),
            found_item.get("colour", ""),
            found_item.get("description", ""),
            found_item.get("distinguishing_marks", ""),
            found_item.get("location_name", ""),
            (lost_item or {}).get("brand", ""),
            (lost_item or {}).get("colour", ""),
            (lost_item or {}).get("description", ""),
            (lost_item or {}).get("distinguishing_marks", ""),
            (lost_item or {}).get("private_verification_notes", ""),
        ]
    ).lower()

    ref_tokens = {w for w in re.findall(r"[a-z0-9]+", reference_text) if len(w) > 2}
    settings = get_settings()

    if settings.gemini_configured and GENAI_SDK_AVAILABLE:
        try:
            client = genai.Client(api_key=settings.GEMINI_API_KEY)
            qa_block = "\n".join(
                f"Q ({item.get('question_attribute')}): {item.get('question_text')}\nClaimant Answer: {item.get('claimant_answer')}"
                for item in questions_and_answers
            )
            prompt = (
                "You are an impartial Lost & Found ownership verification assistant. "
                "Compare the claimant's answers against the private ground-truth item notes below. "
                "NEVER reveal the private reference details in your output. "
                "Return strict JSON: {overall_score: float 0..1, recommendation: 'likely_owner'|'manual_review'|'insufficient_match', "
                "per_question_scores: array of floats 0..1, summary_for_admin: string}.\n"
                f"Private Reference Details: {reference_text}\n\n{qa_block}"
            )
            resp = client.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=prompt,
                config={"response_mime_type": "application/json"},
            )
            parsed = json.loads(resp.text or "{}")
            score = float(parsed.get("overall_score", 0.5))
            rec = parsed.get("recommendation", "manual_review")
            if rec not in ("likely_owner", "manual_review", "insufficient_match"):
                rec = "manual_review"
            return {
                "overall_score": round(max(0.0, min(1.0, score)), 3),
                "recommendation": rec,
                "per_question_scores": parsed.get("per_question_scores", []),
                "summary_for_admin": parsed.get("summary_for_admin", "Evaluated by Gemini verification assistant."),
                "evaluator_mode": f"gemini:{settings.GEMINI_MODEL}",
            }
        except Exception:
            pass

    # Deterministic token overlap evaluation
    per_scores: List[float] = []
    for item in questions_and_answers:
        ans = (item.get("claimant_answer") or "").lower()
        ans_tokens = {w for w in re.findall(r"[a-z0-9]+", ans) if len(w) > 2}
        if not ans_tokens:
            per_scores.append(0.0)
            continue
        overlap = len(ans_tokens & ref_tokens)
        score = min(1.0, overlap / max(min(len(ans_tokens), 4), 1))
        per_scores.append(round(score, 3))

    overall = round(sum(per_scores) / max(len(per_scores), 1), 3)
    if overall >= 0.65:
        rec = "likely_owner"
    elif overall >= 0.35:
        rec = "manual_review"
    else:
        rec = "insufficient_match"

    return {
        "overall_score": overall,
        "recommendation": rec,
        "per_question_scores": per_scores,
        "summary_for_admin": f"Deterministic verification overlap score: {int(overall * 100)}%. Administrator confirmation required.",
        "evaluator_mode": "deterministic_overlap_fallback",
    }
