from fastapi import APIRouter
from services.elevenlabs import fetch_voices, fetch_models, fetch_languages

router = APIRouter(prefix="/voices", tags=["Voices"])


# ─── Get All Available Voices from ElevenLabs ─────────────────────────────────

@router.get("")
async def list_voices():
    voices = await fetch_voices()
    return {
        "total": len(voices),
        "voices": voices
    }


@router.get("/models")
async def list_models():
    models = await fetch_models()
    return {
        "total": len(models),
        "models": models
    }


@router.get("/languages")
async def list_languages():
    languages = await fetch_languages()
    return {
        "total": len(languages),
        "languages": languages
    }