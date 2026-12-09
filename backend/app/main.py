from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.core.security import check_rate_limit
from app.routers import (
    access_requests,
    admin,
    auth,
    bluetooth,
    cctv,
    dashboard,
    institutions,
    items,
    kiosk,
    matching,
    notifications,
    qr,
    recovery,
    verification,
    voice,
)

settings = get_settings()

app = FastAPI(
    title=settings.APP_NAME,
    description="AI-Powered Multi-Institution Lost & Found Ecosystem API",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    try:
        check_rate_limit(request)
    except Exception as exc:
        status_code = getattr(exc, "status_code", 429)
        detail = getattr(exc, "detail", "Too many requests.")
        return JSONResponse(status_code=status_code, content={"detail": detail})
    return await call_next(request)


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "supabase_configured": settings.supabase_configured,
        "gemini_configured": settings.gemini_configured,
    }


app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(items.router)
app.include_router(matching.router)
app.include_router(voice.router)
app.include_router(verification.router)
app.include_router(recovery.router)
app.include_router(qr.router)
app.include_router(bluetooth.router)
app.include_router(access_requests.router)
app.include_router(cctv.router)
app.include_router(kiosk.router)
app.include_router(institutions.router)
app.include_router(notifications.router)
app.include_router(admin.router)
