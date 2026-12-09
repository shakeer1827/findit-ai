import hashlib
import time
from collections import defaultdict
from typing import Any, Dict, Iterable, Optional, Tuple

import httpx
import jwt
from jwt import PyJWKClient
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.database import get_supabase_admin

bearer_scheme = HTTPBearer(auto_error=False)
_jwks_client: Optional[PyJWKClient] = None
# Verified token -> (expires_at, AuthenticatedUser)
_auth_cache: Dict[str, Tuple[float, "AuthenticatedUser"]] = {}


def invalidate_user_cache(user_id: Optional[str] = None) -> None:
    if not user_id:
        _auth_cache.clear()
        return
    stale = [k for k, (_, u) in _auth_cache.items() if u.id == user_id]
    for k in stale:
        _auth_cache.pop(k, None)


class AuthenticatedUser(BaseModel):
    id: str
    email: str = ""
    role: str = "student_user"
    full_name: str = ""
    primary_institution_id: Optional[str] = None


# Simple in-memory sliding window rate limiter per client IP
_rate_buckets: Dict[str, list] = defaultdict(list)


def check_rate_limit(request: Request) -> None:
    settings = get_settings()
    limit = settings.RATE_LIMIT_PER_MINUTE
    client_ip = request.client.host if request.client else "unknown"
    now = time.time()
    window_start = now - 60.0
    bucket = [t for t in _rate_buckets[client_ip] if t >= window_start]
    if len(bucket) >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please retry in a minute.",
        )
    bucket.append(now)
    _rate_buckets[client_ip] = bucket


async def _decode_supabase_token(token: str) -> Dict[str, Any]:
    global _jwks_client
    settings = get_settings()

    # 1. Try local JWKS verification (ES256 / RS256)
    if settings.SUPABASE_URL and "your-project-id" not in settings.SUPABASE_URL:
        try:
            if _jwks_client is None:
                _jwks_client = PyJWKClient(
                    f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/.well-known/jwks.json",
                    cache_keys=True,
                )
            signing_key = _jwks_client.get_signing_key_from_jwt(token)
            return jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256", "RS256"],
                audience="authenticated",
            )
        except Exception:
            pass

    # 2. Try HS256 secret if configured
    if settings.SUPABASE_JWT_SECRET and "your-supabase" not in settings.SUPABASE_JWT_SECRET:
        try:
            return jwt.decode(
                token,
                settings.SUPABASE_JWT_SECRET,
                algorithms=["HS256"],
                audience="authenticated",
            )
        except jwt.PyJWTError:
            pass

    # 3. Fallback: verify token directly against Supabase Auth /user endpoint
    if not settings.SUPABASE_URL or not settings.SUPABASE_ANON_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service is not configured yet.",
        )

    async with httpx.AsyncClient(timeout=8.0) as client:
        resp = await client.get(
            f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/user",
            headers={
                "Authorization": f"Bearer {token}",
                "apikey": settings.SUPABASE_ANON_KEY,
            },
        )
    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        )
    data = resp.json()
    return {"sub": data.get("id"), "email": data.get("email", "")}


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> AuthenticatedUser:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )

    raw_token = credentials.credentials
    tok_key = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    now = time.time()
    cached = _auth_cache.get(tok_key)
    if cached and cached[0] > now:
        return cached[1]

    claims = await _decode_supabase_token(raw_token)
    user_id = claims.get("sub")
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token subject.")

    sb = get_supabase_admin()
    res = (
        sb.table("profiles")
        .select("id, email, full_name, role, primary_institution_id, is_active")
        .eq("id", user_id)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User profile not found. Please complete registration.",
        )

    profile = res.data[0]
    if not profile.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated.")

    auth_user = AuthenticatedUser(
        id=profile["id"],
        email=profile.get("email", claims.get("email", "")),
        role=profile.get("role", "student_user"),
        full_name=profile.get("full_name", ""),
        primary_institution_id=profile.get("primary_institution_id"),
    )
    exp = float(claims.get("exp") or (now + 45.0))
    if len(_auth_cache) > 500:
        _auth_cache.clear()
    _auth_cache[tok_key] = (min(now + 45.0, exp), auth_user)
    return auth_user


async def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Optional[AuthenticatedUser]:
    if credentials is None or not credentials.credentials:
        return None
    try:
        return await get_current_user(credentials)
    except HTTPException:
        return None


def require_roles(allowed_roles: Iterable[str]):
    allowed = set(allowed_roles)

    async def dependency(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
        if user.role not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action.",
            )
        return user

    return dependency


def write_audit_log(
    actor_id: Optional[str],
    action: str,
    target_table: str = "",
    target_id: str = "",
    institution_id: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> None:
    try:
        sb = get_supabase_admin()
        sb.table("audit_logs").insert(
            {
                "actor_id": actor_id,
                "institution_id": institution_id,
                "action": action,
                "target_table": target_table,
                "target_id": str(target_id),
                "metadata": metadata or {},
            }
        ).execute()
    except Exception:
        # Audit logging should never crash a primary request if non-critical
        pass
