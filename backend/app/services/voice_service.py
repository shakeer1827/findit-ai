import json
import os
import re
import tempfile
from datetime import date, timedelta
from typing import Any, Dict

from app.agents.text_agent import extract_structured_attributes_deterministic
from app.core.config import get_settings

try:
    from faster_whisper import WhisperModel  # type: ignore
    FASTER_WHISPER_AVAILABLE = True
except Exception:
    FASTER_WHISPER_AVAILABLE = False

try:
    from google import genai  # type: ignore
    GENAI_SDK_AVAILABLE = True
except Exception:
    GENAI_SDK_AVAILABLE = False

_whisper_model = None

CATEGORY_HINTS = {
    "Identification cards": ["id card", "student card", "badge", "license", "passport", "aadhaar", "pan card"],
    "Mobile phones": ["phone", "iphone", "smartphone", "mobile", "samsung", "oneplus", "pixel"],
    "Laptops": ["laptop", "macbook", "notebook", "thinkpad", "ipad", "tablet"],
    "Chargers": ["charger", "adapter", "power bank", "powerbank", "cable", "type-c", "magsafe"],
    "Wallets": ["wallet", "purse", "cardholder"],
    "Watches": ["watch", "smartwatch", "apple watch", "rolex", "casio", "fastrack", "titan"],
    "Bags": ["bag", "backpack", "skybags", "wildcraft", "handbag", "rucksack", "tote", "suitcase"],
    "Books": ["book", "textbook", "notebook", "diary", "binder", "folder"],
    "Keys": ["key", "keys", "keychain", "car key", "bike key", "room key"],
    "Water bottles": ["bottle", "flask", "tumbler", "hydroflask", "milton", "cello"],
    "Earphones": ["earphone", "earphones", "earbuds", "airpods", "headphone", "headphones"],
    "Clothing": ["jacket", "hoodie", "sweater", "coat", "cap", "scarf", "shirt", "glasses", "spectacles"],
    "Jewellery": ["ring", "chain", "necklace", "bracelet", "earring", "bangle"],
}


def get_voice_capabilities() -> Dict[str, Any]:
    return {
        "server_whisper_available": FASTER_WHISPER_AVAILABLE,
        "gemini_extraction_available": get_settings().gemini_configured and GENAI_SDK_AVAILABLE,
        "supported_languages": ["en"],
        "client_web_speech_supported": True,
    }


def transcribe_audio_bytes(audio_bytes: bytes, suffix: str = ".webm") -> Dict[str, Any]:
    if not FASTER_WHISPER_AVAILABLE:
        return {
            "transcribed": False,
            "transcript": "",
            "engine": "unavailable",
            "message": "Server Whisper model is not installed. Use browser speech recognition or install faster-whisper.",
        }

    global _whisper_model
    if _whisper_model is None:
        _whisper_model = WhisperModel("base", device="cpu", compute_type="int8")

    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(audio_bytes)
        tmp_path = tmp.name

    try:
        segments, info = _whisper_model.transcribe(tmp_path, language="en")
        transcript = " ".join(seg.text.strip() for seg in segments).strip()
        return {
            "transcribed": True,
            "transcript": transcript,
            "language": info.language,
            "engine": "faster-whisper-base",
        }
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


def parse_voice_transcript(transcript: str) -> Dict[str, Any]:
    """Parse natural-language speech into structured Lost/Found report fields."""
    settings = get_settings()
    if settings.gemini_configured and GENAI_SDK_AVAILABLE:
        try:
            client = genai.Client(api_key=settings.GEMINI_API_KEY)
            prompt = (
                "Extract structured lost/found item fields from this spoken sentence. "
                "Return strict JSON with keys: item_name, category (pick closest from: Identification cards, Mobile phones, "
                "Laptops, Chargers, Wallets, Watches, Bags, Books, Keys, Water bottles, Earphones, Clothing, Jewellery, Other personal belongings), "
                "brand, colour, location_name, date_iso (YYYY-MM-DD using today="
                + date.today().isoformat()
                + "), approximate_time, distinguishing_marks, description.\n"
                f"Spoken text: {transcript}"
            )
            resp = client.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=prompt,
                config={"response_mime_type": "application/json"},
            )
            parsed = json.loads(resp.text or "{}")
            if isinstance(parsed.get("colour"), str) and parsed["colour"]:
                parsed["colour"] = parsed["colour"].strip().title()
            if isinstance(parsed.get("brand"), str) and parsed["brand"]:
                parsed["brand"] = parsed["brand"].strip().title()
            parsed["parser_mode"] = f"gemini:{settings.GEMINI_MODEL}"
            return parsed
        except Exception:
            pass

    # Deterministic NLP extraction fallback
    lower = transcript.lower()
    attrs = extract_structured_attributes_deterministic(transcript)

    detected_category = "Other personal belongings"
    detected_item = "Personal belonging"
    for cat, words in CATEGORY_HINTS.items():
        for w in words:
            if w in lower:
                detected_category = cat
                detected_item = w.title()
                break
        if detected_category != "Other personal belongings":
            break

    loc_match = re.search(r"(?:near|at|in|around|outside|inside)\s+([a-zA-Z0-9\s\-]{3,45}?)(?:\s+(?:yesterday|today|this|last|on|around|at)\b|[.,]|$)", transcript, re.IGNORECASE)
    location_name = loc_match.group(1).strip() if loc_match else ""

    if "yesterday" in lower:
        parsed_date = (date.today() - timedelta(days=1)).isoformat()
    else:
        parsed_date = date.today().isoformat()

    colour = attrs["colors"][0].title() if attrs["colors"] else ""
    brand = attrs["brands"][0].title() if attrs["brands"] else ""
    item_title = " ".join(p for p in [colour, brand, detected_item] if p).strip()

    return {
        "item_name": item_title or detected_item,
        "category": detected_category,
        "brand": brand,
        "colour": colour,
        "location_name": location_name,
        "date_iso": parsed_date,
        "approximate_time": "",
        "distinguishing_marks": "",
        "description": transcript.strip(),
        "parser_mode": "deterministic_nlp_fallback",
    }
