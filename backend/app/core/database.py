from typing import Optional
from supabase import Client, create_client
from app.core.config import get_settings

_service_client: Optional[Client] = None


def get_supabase_admin() -> Client:
    """Return a Supabase client authenticated with the service role key for server-side operations."""
    global _service_client
    settings = get_settings()
    if not settings.supabase_configured:
        raise RuntimeError(
            "Supabase is not configured. Set SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY in backend/.env."
        )
    if _service_client is None:
        _service_client = create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)
    return _service_client


def get_supabase_public() -> Client:
    settings = get_settings()
    if not settings.SUPABASE_URL or not settings.SUPABASE_ANON_KEY:
        raise RuntimeError("Supabase public keys are not configured in backend/.env.")
    return create_client(settings.SUPABASE_URL, settings.SUPABASE_ANON_KEY)
