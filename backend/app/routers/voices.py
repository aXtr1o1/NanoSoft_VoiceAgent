from fastapi import APIRouter
from services.elevenlabs import fetch_voices

router = APIRouter(prefix="/voices", tags=["Voices"])


# ─── Get All Available Voices from ElevenLabs ─────────────────────────────────

@router.get("")
async def list_voices():
    voices = await fetch_voices()
    return {
        "total": len(voices),
        "voices": voices
    }