#!/usr/bin/env python3
"""Render PDF pages or raster images into bounded base64 JPEG previews for
bilingual HTML specification books (Nadia Kamara editorial format)."""
import argparse
import base64
import io
import json
import sys
from pathlib import Path


def encode_image_jpeg(img, max_width: int, quality: int) -> dict:
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    elif img.mode == "L":
        img = img.convert("RGB")
    w, h = img.size
    if w > max_width and max_width > 0:
        ratio = max_width / float(w)
        img = img.resize((max_width, max(1, int(round(h * ratio)))))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {
        "width": img.size[0],
        "height": img.size[1],
        "dataUrl": f"data:image/jpeg;base64,{b64}",
    }


def render_pdf(path: Path, max_pages: int, max_width: int, quality: int) -> list:
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(str(path))
    pages = []
    try:
        total = min(len(doc), max_pages)
        for idx in range(total):
            page = doc[idx]
            try:
                bitmap = page.render(scale=1.6)
                pil = bitmap.to_pil()
                encoded = encode_image_jpeg(pil, max_width=max_width, quality=quality)
                encoded["page"] = idx + 1
                pages.append(encoded)
            finally:
                page.close()
    finally:
        doc.close()
    return pages


def render_raster(path: Path, max_width: int, quality: int) -> list:
    from PIL import Image

    with Image.open(path) as img:
        encoded = encode_image_jpeg(img, max_width=max_width, quality=quality)
        encoded["page"] = 1
        return [encoded]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--ext", required=True)
    parser.add_argument("--max-pages", type=int, default=18)
    parser.add_argument("--max-width", type=int, default=1080)
    parser.add_argument("--quality", type=int, default=76)
    args = parser.parse_args()

    src = Path(args.input)
    ext = args.ext.lower().lstrip(".")
    if not src.exists():
        print(json.dumps({"ok": False, "error": "file not found", "pages": []}))
        return 1

    try:
        if ext == "pdf":
            pages = render_pdf(src, args.max_pages, args.max_width, args.quality)
        elif ext in ("png", "jpg", "jpeg", "webp"):
            pages = render_raster(src, args.max_width, args.quality)
        else:
            pages = []
        print(json.dumps({"ok": True, "pages": pages}))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)[:300], "pages": []}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
