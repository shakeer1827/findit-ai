import base64
import io
import secrets
import qrcode


def generate_secure_qr_token() -> str:
    """Generate a cryptographically random, unpredictable QR token (never exposes database IDs)."""
    return f"FIA-{secrets.token_urlsafe(18)}"


def render_qr_png_base64(url: str) -> str:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=3,
    )
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0f172a", back_color="#ffffff")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")
