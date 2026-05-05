import httpx
from fastapi import HTTPException
from config import ELEVENLABS_API_KEY, ELEVENLABS_BASE_URL
from logger import get_logger
import os
import mimetypes

logger = get_logger("services.knowledge_base")

HEADERS = {
    "xi-api-key": ELEVENLABS_API_KEY,
    "Content-Type": "application/json"
}

async def create_kb_from_text(name: str, text: str) -> str:
    """Upload text to ElevenLabs, return kb_id"""
    logger.info(f"Creating KB from text | name={name}")
    
    payload = {
        "name": name,
        "text": text
    }
    
    async with httpx.AsyncClient() as client:
        response = await client.post(
            f"{ELEVENLABS_BASE_URL}/convai/knowledge-base/text",
            headers=HEADERS,
            json=payload
        )
    
    if response.status_code not in [200, 201]:
        logger.error(f"Failed to create KB | status={response.status_code} | response={response.text}")
        raise HTTPException(status_code=response.status_code, detail=f"KB creation failed: {response.text}")
    
    kb_id = response.json().get("id")
    logger.info(f"KB created | kb_id={kb_id}")
    return kb_id


async def create_kb_from_file(name: str, file_path: str) -> str:
    """Upload file to ElevenLabs, return kb_id"""
    logger.info(f"Creating KB from file | name={name} | file={file_path}")
    
    async with httpx.AsyncClient() as client:
        with open(file_path, "rb") as f:
            file_name = os.path.basename(file_path)
            content_type = mimetypes.guess_type(file_name)[0] or "application/octet-stream"
            files = {
                "name": (None, name),
                "file": (file_name, f, content_type)
            }
            response = await client.post(
                f"{ELEVENLABS_BASE_URL}/convai/knowledge-base/file",
                headers={"xi-api-key": ELEVENLABS_API_KEY},
                files=files
            )
    
    if response.status_code not in [200, 201]:
        logger.error(f"Failed to create KB | status={response.status_code} | response={response.text}")
        raise HTTPException(status_code=response.status_code, detail=f"File KB creation failed: {response.text}")
    
    kb_id = response.json().get("id")
    logger.info(f"KB created from file | kb_id={kb_id}")
    return kb_id
async def create_kb_from_url(name: str, url: str) -> str:
    """Create KB from URL scrape on ElevenLabs, return kb_id"""
    logger.info(f"Creating KB from URL | name={name} | url={url}")
    
    payload = {
        "name": name,
        "url": url,
        "enable_auto_sync": False
    }
    
    async with httpx.AsyncClient() as client:
        response = await client.post(
            f"{ELEVENLABS_BASE_URL}/convai/knowledge-base/url",
            headers=HEADERS,
            json=payload
        )
    
    if response.status_code not in [200, 201]:
        logger.error(f"Failed to create URL KB | status={response.status_code} | response={response.text}")
        raise HTTPException(status_code=response.status_code, detail=f"URL KB creation failed: {response.text}")
    
    kb_id = response.json().get("id")
    logger.info(f"KB created from URL | kb_id={kb_id}")
    return kb_id



async def delete_kb_from_elevenlabs(kb_id: str):
    """Delete KB from ElevenLabs"""
    logger.info(f"Deleting KB from ElevenLabs | kb_id={kb_id}")
    
    async with httpx.AsyncClient() as client:
        response = await client.delete(
            f"{ELEVENLABS_BASE_URL}/convai/knowledge-base/{kb_id}",
            headers=HEADERS
        )
    
    if response.status_code == 404:
        logger.warning(f"KB not found on ElevenLabs, skipping upstream delete | kb_id={kb_id}")
        return

    if response.status_code not in [200, 204]:
        logger.error(f"Failed to delete KB | status={response.status_code}")
        raise HTTPException(status_code=response.status_code, detail=f"KB deletion failed: {response.text}")
    
    logger.info(f"KB deleted | kb_id={kb_id}")