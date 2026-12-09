from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from app.core.security import AuthenticatedUser, get_current_user
from app.models.schemas import VoiceParseTextRequest
from app.services.voice_service import (
    get_voice_capabilities,
    parse_voice_transcript,
    transcribe_audio_bytes,
)

router = APIRouter(prefix="/api/voice", tags=["Voice Reporting & Search"])


@router.get("/capabilities")
def voice_capabilities():
    return get_voice_capabilities()


@router.post("/transcribe")
async def transcribe_voice(
    file: UploadFile = File(...),
    user: AuthenticatedUser = Depends(get_current_user),
):
    raw = await file.read()
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Audio recording exceeds 10MB limit.")
    suffix = ".webm"
    if file.filename and "." in file.filename:
        suffix = "." + file.filename.split(".")[-1].lower()
    transcription = transcribe_audio_bytes(raw, suffix=suffix)
    if not transcription.get("transcribed"):
        return transcription
    structured = parse_voice_transcript(transcription["transcript"])
    return {**transcription, "structured": structured}


@router.post("/parse")
def parse_transcript(
    payload: VoiceParseTextRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    structured = parse_voice_transcript(payload.transcript)
    return {"transcript": payload.transcript, "intent": payload.intent, "structured": structured}
