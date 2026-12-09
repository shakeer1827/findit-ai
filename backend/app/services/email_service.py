import smtplib
from email.message import EmailMessage
import httpx

from app.core.config import get_settings


def send_notification_email(to_email: str, subject: str, body: str) -> str:
    """Send email via Resend or SMTP if configured; otherwise return 'skipped_unconfigured'."""
    settings = get_settings()
    if not settings.email_configured:
        return "skipped_unconfigured"

    if settings.RESEND_API_KEY:
        try:
            resp = httpx.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {settings.RESEND_API_KEY}"},
                json={
                    "from": settings.EMAIL_FROM,
                    "to": [to_email],
                    "subject": subject,
                    "text": body,
                },
                timeout=8.0,
            )
            return "sent" if resp.status_code in (200, 201) else "failed"
        except Exception:
            return "failed"

    try:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.EMAIL_FROM
        msg["To"] = to_email
        msg.set_content(body)
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=8) as server:
            server.starttls()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.send_message(msg)
        return "sent"
    except Exception:
        return "failed"
