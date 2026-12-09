from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List


def attach_signed_images(sb, item_type: str, rows: List[Dict[str, Any]], *, include_metadata: bool = True) -> List[Dict[str, Any]]:
    """Attach signed item_images URLs in parallel without duplicating signing logic across routers."""
    if not rows:
        return rows
    ids = [r["id"] for r in rows]
    cols = (
        "id, item_id, storage_path, dominant_colors, embedding_model, is_primary"
        if include_metadata
        else "id, item_id, storage_path"
    )
    imgs = (
        sb.table("item_images")
        .select(cols)
        .eq("item_type", item_type)
        .in_("item_id", ids)
        .execute()
        .data
        or []
    )

    def _sign(img: dict) -> tuple[dict, str]:
        try:
            signed = sb.storage.from_("item-images").create_signed_url(img["storage_path"], 3600)
            return img, (signed.get("signedURL") or signed.get("signedUrl") or "")
        except Exception:
            return img, ""

    by_item: dict = {}
    if imgs:
        with ThreadPoolExecutor(max_workers=6) as pool:
            for img, url in pool.map(_sign, imgs):
                entry = {**img, "url": url} if include_metadata else {"id": img["id"], "url": url}
                by_item.setdefault(img["item_id"], []).append(entry)
    for row in rows:
        row["images"] = by_item.get(row["id"], [])
    return rows
