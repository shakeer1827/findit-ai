import io
import json
import math
import time
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

from app.agents.state import AgentPipelineState
from app.core.config import get_settings

try:
    import cv2  # type: ignore
    CV2_AVAILABLE = True
except Exception:
    CV2_AVAILABLE = False

try:
    import open_clip  # type: ignore
    import torch  # type: ignore
    OPENCLIP_AVAILABLE = True
except Exception:
    OPENCLIP_AVAILABLE = False

try:
    from google import genai  # type: ignore
    from google.genai import types as genai_types  # type: ignore
    GENAI_VISION_SDK_AVAILABLE = True
except Exception:
    GENAI_VISION_SDK_AVAILABLE = False

_clip_model = None
_clip_preprocess = None


def get_image_capabilities() -> Dict[str, Any]:
    settings = get_settings()
    gemini_vision = settings.gemini_configured and GENAI_VISION_SDK_AVAILABLE
    if OPENCLIP_AVAILABLE:
        status = "ready"
        model_label = "OpenCLIP ViT-B-32 + OpenCV"
    elif gemini_vision:
        status = "ready_gemini_vision"
        model_label = f"Gemini Vision ({settings.GEMINI_MODEL}) + OpenCV"
    elif CV2_AVAILABLE:
        status = "partial_opencv_only"
        model_label = "OpenCV Color Descriptors"
    else:
        status = "unavailable"
        model_label = None

    return {
        "opencv_available": CV2_AVAILABLE,
        "openclip_available": OPENCLIP_AVAILABLE,
        "gemini_vision_available": gemini_vision,
        "embedding_model": model_label,
        "status": status,
    }


def _load_openclip():
    global _clip_model, _clip_preprocess
    if not OPENCLIP_AVAILABLE:
        return None, None
    if _clip_model is None:
        model, _, preprocess = open_clip.create_model_and_transforms(
            "ViT-B-32", pretrained="laion2b_s34b_b79k"
        )
        model.eval()
        _clip_model = model
        _clip_preprocess = preprocess
    return _clip_model, _clip_preprocess


def extract_dominant_colors_from_bytes(image_bytes: bytes) -> List[Dict[str, Any]]:
    """Extract real HSV color distribution from image bytes using Pillow/OpenCV."""
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    img.thumbnail((160, 160))
    arr = np.array(img)

    if CV2_AVAILABLE:
        hsv = cv2.cvtColor(arr, cv2.COLOR_RGB2HSV)
        h_vals = hsv[:, :, 0].flatten()
        s_vals = hsv[:, :, 1].flatten()
        v_vals = hsv[:, :, 2].flatten()
    else:
        v_vals = np.max(arr, axis=2).flatten()
        min_rgb = np.min(arr, axis=2).flatten()
        s_vals = np.where(v_vals > 0, ((v_vals - min_rgb) * 255 / np.maximum(v_vals, 1)), 0)
        h_vals = np.zeros_like(v_vals)

    buckets: Dict[str, int] = {}
    for h, s, v in zip(h_vals[::4], s_vals[::4], v_vals[::4]):
        if v < 50:
            label = "black"
        elif s < 35 and v > 200:
            label = "white"
        elif s < 40:
            label = "grey"
        elif CV2_AVAILABLE:
            if h < 10 or h >= 170:
                label = "red"
            elif h < 22:
                label = "orange"
            elif h < 34:
                label = "yellow"
            elif h < 85:
                label = "green"
            elif h < 130:
                label = "blue"
            elif h < 155:
                label = "purple"
            else:
                label = "pink"
        else:
            label = "neutral"
        buckets[label] = buckets.get(label, 0) + 1

    sampled = sum(buckets.values()) or 1
    sorted_colors = sorted(buckets.items(), key=lambda x: x[1], reverse=True)[:3]
    return [{"color": k, "ratio": round(v / sampled, 3)} for k, v in sorted_colors]


def extract_gemini_vision_labels(image_bytes: bytes, mime_type: str = "image/jpeg") -> List[str]:
    """Use Gemini Vision to extract real object, brand, material, and distinguishing visual tags."""
    settings = get_settings()
    if not settings.gemini_configured or not GENAI_VISION_SDK_AVAILABLE:
        return []
    try:
        client = genai.Client(api_key=settings.GEMINI_API_KEY)
        prompt = (
            "Analyze this lost/found belonging photograph. Return strict JSON with keys: "
            "object_type (string), brand (string or empty), colors (array of strings), "
            "material (string or empty), tags (array of up to 8 concise lowercase visual descriptors like stickers, cracks, straps, case)."
        )
        resp = client.models.generate_content(
            model=settings.GEMINI_MODEL,
            contents=[
                genai_types.Part.from_bytes(data=image_bytes, mime_type=mime_type or "image/jpeg"),
                prompt,
            ],
            config={"response_mime_type": "application/json"},
        )
        parsed = json.loads(resp.text or "{}")
        labels: List[str] = []
        for field in ("object_type", "brand", "material"):
            val = str(parsed.get(field) or "").strip().lower()
            if val:
                labels.append(val)
        for arr_key in ("colors", "tags"):
            for item in parsed.get(arr_key) or []:
                val = str(item).strip().lower()
                if val and val not in labels:
                    labels.append(val)
        return labels[:12]
    except Exception:
        return []


def generate_image_embedding(image_bytes: bytes) -> Tuple[Optional[List[float]], str, List[Dict[str, Any]]]:
    """Generate a real 512-d OpenCLIP embedding if installed, plus dominant colors."""
    colors = extract_dominant_colors_from_bytes(image_bytes)
    if not OPENCLIP_AVAILABLE:
        settings = get_settings()
        model_name = (
            f"gemini-vision:{settings.GEMINI_MODEL}"
            if (settings.gemini_configured and GENAI_VISION_SDK_AVAILABLE)
            else "opencv_color_descriptors"
        )
        return None, model_name, colors

    model, preprocess = _load_openclip()
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    tensor = preprocess(img).unsqueeze(0)
    with torch.no_grad():
        features = model.encode_image(tensor)
        features = features / features.norm(dim=-1, keepdim=True)
        vec = features.squeeze(0).cpu().numpy().astype(float).tolist()
    return vec, "openclip-ViT-B-32", colors


def cosine_similarity(vec_a: Optional[List[float]], vec_b: Optional[List[float]]) -> Optional[float]:
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return None
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0 or norm_b == 0:
        return None
    sim = dot / (norm_a * norm_b)
    return max(0.0, min(1.0, (sim + 1.0) / 2.0 if sim < 0 else sim))


def run_image_intelligence_agent(state: AgentPipelineState) -> AgentPipelineState:
    """Agent 1: Compares OpenCLIP embeddings, Gemini Vision labels, and OpenCV color descriptors."""
    t0 = time.perf_counter()
    source = state.get("source_item", {})
    candidates = state.get("candidate_items", [])
    src_images = source.get("images") or []
    src_emb = src_images[0].get("embedding") if src_images else None
    src_colors = src_images[0].get("dominant_colors") if src_images else []
    src_labels = set(src_images[0].get("detected_labels") or []) if src_images else set()

    similarities: Dict[str, Dict[str, Any]] = {}
    warnings = list(state.get("warnings", []))
    caps = get_image_capabilities()

    for cand in candidates:
        cid = cand["id"]
        c_images = cand.get("images") or []
        c_emb = c_images[0].get("embedding") if c_images else None
        c_colors = c_images[0].get("dominant_colors") if c_images else []
        c_labels = set(c_images[0].get("detected_labels") or []) if c_images else set()

        emb_sim = cosine_similarity(src_emb, c_emb)
        color_sim = None
        if src_colors and c_colors:
            src_top = {c["color"] for c in src_colors[:2]}
            c_top = {c["color"] for c in c_colors[:2]}
            color_sim = len(src_top & c_top) / max(len(src_top | c_top), 1)

        label_sim = None
        if src_labels and c_labels:
            label_sim = len(src_labels & c_labels) / max(len(src_labels | c_labels), 1)

        if emb_sim is not None:
            score = emb_sim
            method = "openclip_embedding"
        elif label_sim is not None:
            score = min(1.0, label_sim * 0.70 + (color_sim or 0.5) * 0.30)
            method = "gemini_vision_plus_opencv"
        elif color_sim is not None:
            score = color_sim * 0.65
            method = "opencv_color_histogram_only"
        else:
            score = None
            method = "unavailable"

        similarities[cid] = {
            "score": round(score, 4) if score is not None else None,
            "method": method,
            "has_source_image": bool(src_images),
            "has_candidate_image": bool(c_images),
        }

    status = "completed"
    err = ""
    if not OPENCLIP_AVAILABLE and not caps["gemini_vision_available"]:
        status = "degraded"
        err = "Neither OpenCLIP nor Gemini Vision is active; using OpenCV colour descriptors only."
        warnings.append(err)
    elif not src_images:
        status = "degraded"
        err = "Source report has no uploaded image; matching relies on text, attributes, and location."

    duration_ms = int((time.perf_counter() - t0) * 1000)
    steps = list(state.get("agent_steps", []))
    steps.append(
        {
            "agent_name": "Image Intelligence Agent",
            "status": status,
            "duration_ms": duration_ms,
            "summary": {
                "capabilities": caps,
                "source_has_image": bool(src_images),
                "candidates_evaluated": len(candidates),
            },
            "error_message": err,
        }
    )

    return {
        **state,
        "image_analysis": {"by_candidate_id": similarities, "capabilities": caps},
        "agent_steps": steps,
        "warnings": warnings,
    }
