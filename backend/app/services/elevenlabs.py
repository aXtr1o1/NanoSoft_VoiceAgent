import httpx
from fastapi import HTTPException
from config import ELEVENLABS_API_KEY, ELEVENLABS_BASE_URL
from logger import get_logger

logger = get_logger("services.elevenlabs")

HEADERS = {
    "xi-api-key": ELEVENLABS_API_KEY,
    "Content-Type": "application/json"
}


# ─── Create Agent on ElevenLabs ───────────────────────────────────────────────

async def create_elevenlabs_agent(name: str, system_prompt: str, voice_id: str, data_collection_fields: list) -> str:
    logger.info(f"Creating ElevenLabs agent | name={name} | voice_id={voice_id}")
    logger.debug(f"Data collection fields: {data_collection_fields}")

    payload = {
        "name": name,
        "conversation_config": {
            "agent": {
                "prompt": {
                    "prompt": system_prompt
                },
                "language": "en"
            },
            "tts": {
                "voice_id": voice_id
            }
        },
        "platform_settings": {
            "data_collection": {
                field: {
                    "type": "string",
                    "description": f"Extract the {field.replace('_', ' ')} of the user"
                }
                for field in data_collection_fields
            }
        }
    }

    async with httpx.AsyncClient() as client:
        response = await client.post(
            f"{ELEVENLABS_BASE_URL}/convai/agents/create",
            headers=HEADERS,
            json=payload
        )

    logger.debug(f"ElevenLabs create agent response | status={response.status_code}")

    if response.status_code != 200:
        logger.error(f"Failed to create agent on ElevenLabs | status={response.status_code} | response={response.text}")
        raise HTTPException(status_code=response.status_code, detail=f"ElevenLabs error: {response.text}")

    agent_id = response.json().get("agent_id")
    logger.info(f"Agent created successfully on ElevenLabs | elevenlabs_agent_id={agent_id}")
    return agent_id


# ─── Update Agent on ElevenLabs ───────────────────────────────────────────────

async def update_elevenlabs_agent(elevenlabs_agent_id: str, name: str, system_prompt: str, voice_id: str, data_collection_fields: list):
    logger.info(f"Updating ElevenLabs agent | elevenlabs_agent_id={elevenlabs_agent_id}")
    logger.debug(f"Update payload | name={name} | voice_id={voice_id} | fields={data_collection_fields}")

    payload = {
        "name": name,
        "conversation_config": {
            "agent": {
                "prompt": {
                    "prompt": system_prompt
                }
            },
            "tts": {
                "voice_id": voice_id
            }
        },
        "platform_settings": {
            "data_collection": {
                field: {
                    "type": "string",
                    "description": f"Extract the {field.replace('_', ' ')} of the user"
                }
                for field in data_collection_fields
            }
        }
    }

    async with httpx.AsyncClient() as client:
        response = await client.patch(
            f"{ELEVENLABS_BASE_URL}/convai/agents/{elevenlabs_agent_id}",
            headers=HEADERS,
            json=payload
        )

    logger.debug(f"ElevenLabs update agent response | status={response.status_code}")

    if response.status_code != 200:
        logger.error(f"Failed to update agent on ElevenLabs | status={response.status_code} | response={response.text}")
        raise HTTPException(status_code=response.status_code, detail=f"ElevenLabs error: {response.text}")

    logger.info(f"Agent updated successfully on ElevenLabs | elevenlabs_agent_id={elevenlabs_agent_id}")


# ─── Fetch Conversation from ElevenLabs ───────────────────────────────────────

async def fetch_conversation(elevenlabs_conversation_id: str) -> dict:
    logger.info(f"Fetching conversation from ElevenLabs | elevenlabs_conversation_id={elevenlabs_conversation_id}")

    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"{ELEVENLABS_BASE_URL}/convai/conversations/{elevenlabs_conversation_id}",
            headers=HEADERS
        )

    logger.debug(f"ElevenLabs fetch conversation response | status={response.status_code}")

    if response.status_code != 200:
        logger.error(f"Failed to fetch conversation | status={response.status_code} | response={response.text}")
        raise HTTPException(status_code=response.status_code, detail=f"ElevenLabs error: {response.text}")

    data = response.json()
    logger.info(f"Conversation fetched successfully | status={data.get('status')} | transcript_lines={len(data.get('transcript', []))}")
    return data


# ─── Fetch All Voices from ElevenLabs ─────────────────────────────────────────

async def fetch_voices() -> list:
    logger.info("Fetching all voices from ElevenLabs")

    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"{ELEVENLABS_BASE_URL}/voices",
            headers=HEADERS
        )

    logger.debug(f"ElevenLabs fetch voices response | status={response.status_code}")

    if response.status_code != 200:
        logger.error(f"Failed to fetch voices | status={response.status_code} | response={response.text}")
        raise HTTPException(status_code=response.status_code, detail=f"ElevenLabs error: {response.text}")

    voices = response.json().get("voices", [])
    logger.info(f"Fetched {len(voices)} voices from ElevenLabs")

    return [
        {
            "voice_id": v.get("voice_id"),
            "name": v.get("name"),
            "category": v.get("category"),
            "preview_url": v.get("preview_url"),
            "labels": v.get("labels", {})
        }
        for v in voices
    ]


# ─── Delete Agent on ElevenLabs ───────────────────────────────────────────────

async def delete_elevenlabs_agent(elevenlabs_agent_id: str):
    logger.info(f"Deleting ElevenLabs agent | elevenlabs_agent_id={elevenlabs_agent_id}")

    async with httpx.AsyncClient() as client:
        response = await client.delete(
            f"{ELEVENLABS_BASE_URL}/convai/agents/{elevenlabs_agent_id}",
            headers=HEADERS
        )

    logger.debug(f"ElevenLabs delete agent response | status={response.status_code}")

    if response.status_code not in [200, 204]:
        logger.error(f"Failed to delete agent | status={response.status_code} | response={response.text}")
        raise HTTPException(status_code=response.status_code, detail=f"ElevenLabs error: {response.text}")

    logger.info(f"Agent deleted successfully | elevenlabs_agent_id={elevenlabs_agent_id}")