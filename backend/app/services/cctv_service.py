import io
from typing import Any, Dict, List
import numpy as np
from PIL import Image

try:
    import cv2  # type: ignore
    CV2_AVAILABLE = True
except Exception:
    CV2_AVAILABLE = False

try:
    from ultralytics import YOLO  # type: ignore
    YOLO_AVAILABLE = True
except Exception:
    YOLO_AVAILABLE = False

_yolo_model = None

# Personal belonging COCO classes (explicitly excludes 'person' to avoid people-tracking)
BELONGING_CLASSES = {
    "backpack", "umbrella", "handbag", "tie", "suitcase", "bottle", "cup",
    "laptop", "mouse", "keyboard", "cell phone", "book", "clock",
}


def get_cctv_capabilities() -> Dict[str, Any]:
    return {
        "opencv_available": CV2_AVAILABLE,
        "yolo_available": YOLO_AVAILABLE,
        "facial_recognition_enabled": False,
        "mode": "yolo_ready" if YOLO_AVAILABLE else "opencv_contour_fallback" if CV2_AVAILABLE else "unavailable",
    }


def analyze_frame_for_unattended_items(image_bytes: bytes, is_demo_sample: bool = False) -> Dict[str, Any]:
    """
    Detect unattended belongings in a single authorized CCTV frame.
    Never performs facial recognition or person identification.
    """
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    arr = np.array(img)
    detections: List[Dict[str, Any]] = []

    if YOLO_AVAILABLE:
        global _yolo_model
        if _yolo_model is None:
            _yolo_model = YOLO("yolov8n.pt")
        results = _yolo_model.predict(arr, verbose=False, conf=0.35)
        for r in results:
            names = r.names
            for box in r.boxes:
                cls_name = names[int(box.cls[0])]
                if cls_name not in BELONGING_CLASSES:
                    continue
                x1, y1, x2, y2 = [round(float(v), 1) for v in box.xyxy[0].tolist()]
                detections.append(
                    {
                        "category": cls_name,
                        "confidence": round(float(box.conf[0]), 3),
                        "bounding_box": {"x1": x1, "y1": y1, "x2": x2, "y2": y2},
                        "detector": "yolov8n",
                    }
                )
        return {
            "analyzed": True,
            "is_demo_sample": is_demo_sample,
            "detector": "yolov8n",
            "detections": detections,
        }

    if CV2_AVAILABLE:
        gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        edges = cv2.Canny(blurred, 50, 150)
        contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        h, w = gray.shape
        min_area = (h * w) * 0.015
        for c in contours:
            area = cv2.contourArea(c)
            if area < min_area or area > (h * w) * 0.7:
                continue
            x, y, bw, bh = cv2.boundingRect(c)
            detections.append(
                {
                    "category": "Unattended Object Candidate",
                    "confidence": 0.48,
                    "bounding_box": {"x1": x, "y1": y, "x2": x + bw, "y2": y + bh},
                    "detector": "opencv_contour_fallback",
                }
            )
        return {
            "analyzed": True,
            "is_demo_sample": is_demo_sample,
            "detector": "opencv_contour_fallback (install ultralytics for YOLO classification)",
            "detections": detections[:5],
        }

    return {
        "analyzed": False,
        "is_demo_sample": is_demo_sample,
        "detector": "unavailable",
        "detections": [],
        "message": "Neither ultralytics YOLO nor OpenCV is installed on this server.",
    }
