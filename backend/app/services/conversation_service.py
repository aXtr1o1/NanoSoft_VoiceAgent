from sqlalchemy.orm import Session
from datetime import datetime
from uuid import UUID
from fastapi import HTTPException
from models.conversation import Conversation
from models.data_collection_result import DataCollectionResult
from services.elevenlabs import fetch_conversation
import asyncio
from logger import get_logger

logger = get_logger("services.conversation")


async def save_conversation_to_db(
    db: Session,
    user_id: UUID,
    agent_id: UUID,
    elevenlabs_conversation_id: str,
    sub_user_id: str = None
) -> Conversation:

    logger.info(f"Saving conversation | user_id={user_id} | agent_id={agent_id} | elevenlabs_conversation_id={elevenlabs_conversation_id} | sub_user_id={sub_user_id}")

    # Fetch full conversation data from ElevenLabs.
    # If ElevenLabs is temporarily unavailable, save a minimal record instead of failing.
    MAX_ATTEMPTS = 15
    POLL_INTERVAL = 3

    data = {}
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            data = await fetch_conversation(elevenlabs_conversation_id)
            status = data.get("status", "")
            logger.info(f"Poll attempt {attempt}/{MAX_ATTEMPTS} | status={status}")
            if status in ("done", "completed") and len(data.get("transcript", [])) > 0:
                break
        except HTTPException as exc:
            logger.warning(f"ElevenLabs fetch failed on attempt {attempt} | status={exc.status_code} | detail={exc.detail}")
            data = {}
        except Exception as exc:
            logger.warning(f"Unexpected fetch error on attempt {attempt} | error={exc}")
            data = {}

        if attempt < MAX_ATTEMPTS:
            logger.info(f"Still processing, waiting {POLL_INTERVAL}s before retry...")
            await asyncio.sleep(POLL_INTERVAL)
    else:
        logger.warning(f"Still processing after {MAX_ATTEMPTS} attempts, saving available data.")

    transcript = data.get("transcript") or []
    metadata = data.get("metadata") or {}
    analysis = data.get("analysis") or {}
    data_collection = analysis.get("data_collection_results", {})
    summary = analysis.get("transcript_summary", None)

    logger.debug(f"Transcript lines={len(transcript)} | Data collection fields={list(data_collection.keys())}")

    # Parse times and duration
    start_time = metadata.get("start_time_unix_secs")
    end_time = metadata.get("call_end_time_unix_secs") or metadata.get("end_time_unix_secs")
    duration = 0

    started_at = datetime.utcfromtimestamp(start_time) if start_time else None
    ended_at = datetime.utcfromtimestamp(end_time) if end_time else None

    if started_at and ended_at:
        duration = int((ended_at - started_at).total_seconds())

    logger.debug(f"Duration={duration}s | started_at={started_at} | ended_at={ended_at}")

    # Save conversation row with transcript as JSON
    conversation = Conversation(
        user_id=user_id,
        agent_id=agent_id,
        elevenlabs_conversation_id=elevenlabs_conversation_id,
        duration_seconds=duration,
        started_at=started_at,
        ended_at=ended_at,
        status=data.get("status", "completed"),
        transcript=transcript,
        summary=summary,
        sub_user_id=sub_user_id
    )
    db.add(conversation)
    db.flush()

    logger.debug(f"Conversation row created | conversation_id={conversation.id}")

    # Save data collection results
    for field_name, field_data in data_collection.items():
        result = DataCollectionResult(
            conversation_id=conversation.id,
            field_name=field_name,
            field_value=str(field_data.get("value", "")) if field_data.get("value") else None
        )
        db.add(result)
        logger.debug(f"Data collection saved | field={field_name} | value={field_data.get('value')}")

    db.commit()
    db.refresh(conversation)

    logger.info(f"Conversation saved successfully | conversation_id={conversation.id} | duration={duration}s")
    return conversation