from sqlalchemy.orm import Session
from sqlalchemy import create_engine
from datetime import datetime
from uuid import UUID
from fastapi import HTTPException
from models.conversation import Conversation
from models.data_collection_result import DataCollectionResult
from services.elevenlabs import fetch_conversation
import asyncio
from logger import get_logger

logger = get_logger("services.conversation")


async def _fetch_with_retry(elevenlabs_conversation_id: str, max_attempts: int, start_interval: int):
    """
    Polls ElevenLabs until status is 'done'/'completed' with transcript,
    or until max_attempts is exhausted.
    Uses light exponential backoff: 3s → 4s → 5s → 6s (capped).
    """
    data = {}
    for attempt in range(1, max_attempts + 1):
        try:
            data = await fetch_conversation(elevenlabs_conversation_id)
            status = data.get("status", "")
            logger.info(f"Poll attempt {attempt}/{max_attempts} | status={status}")

            has_transcript = len(data.get("transcript", [])) > 0

            # "done"/"completed" — normal end
            # "failed" with transcript — ElevenLabs marks calls "failed" when the
            #   frontend disconnects after end_conversation. Data is fully present.
            if status in ("done", "completed") and has_transcript:
                return data, True
            if status == "failed" and has_transcript:
                logger.info("Status is 'failed' but transcript data is present — treating as completed.")
                return data, True
        except HTTPException as exc:
            logger.warning(f"ElevenLabs fetch failed on attempt {attempt} | status={exc.status_code}")
            data = {}
        except Exception as exc:
            logger.warning(f"Unexpected fetch error on attempt {attempt} | error={exc}")
            data = {}

        if attempt < max_attempts:
            wait = min(start_interval + (attempt // 3), 8)   # 3s → 4s → 5s → capped at 8s
            logger.info(f"Still processing, waiting {wait}s before retry...")
            await asyncio.sleep(wait)

    logger.warning(f"Still processing after {max_attempts} attempts, saving available data.")
    return data, False


def _extract_and_save(db: Session, conversation: Conversation, data: dict):
    """
    Updates a conversation record and saves data collection results from ElevenLabs data.
    Used both on first save and background retry.
    """
    transcript = data.get("transcript") or []
    metadata   = data.get("metadata") or {}
    analysis   = data.get("analysis") or {}
    data_collection = analysis.get("data_collection_results", {})
    summary    = analysis.get("transcript_summary", None)

    start_time = metadata.get("start_time_unix_secs")
    end_time   = metadata.get("call_end_time_unix_secs") or metadata.get("end_time_unix_secs")
    started_at = datetime.utcfromtimestamp(start_time) if start_time else None
    ended_at   = datetime.utcfromtimestamp(end_time) if end_time else None
    duration   = int((ended_at - started_at).total_seconds()) if started_at and ended_at else 0

    # Update conversation fields
    conversation.transcript       = transcript or conversation.transcript
    conversation.summary          = summary or conversation.summary
    conversation.status           = data.get("status", conversation.status)
    conversation.started_at       = started_at or conversation.started_at
    conversation.ended_at         = ended_at or conversation.ended_at
    conversation.duration_seconds = duration or conversation.duration_seconds

    # Upsert data collection fields
    for field_name, field_data in data_collection.items():
        value = str(field_data.get("value", "")) if field_data.get("value") else None
        existing = db.query(DataCollectionResult).filter_by(
            conversation_id=conversation.id, field_name=field_name
        ).first()
        if existing:
            if value and not existing.field_value:
                existing.field_value = value
                logger.debug(f"Data collection updated | field={field_name} | value={value}")
        else:
            db.add(DataCollectionResult(
                conversation_id=conversation.id,
                field_name=field_name,
                field_value=value
            ))
            logger.debug(f"Data collection saved | field={field_name} | value={value}")

    db.commit()
    db.refresh(conversation)
    logger.info(f"Conversation updated | conversation_id={conversation.id} | duration={duration}s")
    return conversation


async def _background_retry(db_url: str, conversation_db_id, elevenlabs_conversation_id: str):
    """
    Background task: waits 90s then tries to fetch ElevenLabs data again.
    Updates the conversation row if richer data is now available.
    Runs completely independently of the original request lifecycle.
    """
    await asyncio.sleep(90)
    logger.info(f"[BG RETRY] Attempting late fetch | el_id={elevenlabs_conversation_id}")
    try:
        from database import SessionLocal
        data, done = await _fetch_with_retry(elevenlabs_conversation_id, max_attempts=10, start_interval=5)
        if data:
            db = SessionLocal()
            try:
                conversation = db.query(Conversation).filter(
                    Conversation.id == conversation_db_id
                ).first()
                if conversation:
                    _extract_and_save(db, conversation, data)
                    logger.info(f"[BG RETRY] Conversation updated | id={conversation_db_id}")
                else:
                    logger.warning(f"[BG RETRY] Conversation not found | id={conversation_db_id}")
            finally:
                db.close()
    except Exception as e:
        logger.error(f"[BG RETRY] Failed | error={e}")


async def save_conversation_to_db(
    db: Session,
    user_id: UUID,
    agent_id: UUID,
    elevenlabs_conversation_id: str,
    sub_user_id: str = None
) -> Conversation:

    logger.info(f"Saving conversation | user_id={user_id} | agent_id={agent_id} | elevenlabs_conversation_id={elevenlabs_conversation_id} | sub_user_id={sub_user_id}")

    # Poll ElevenLabs — up to 20 attempts with backoff
    data, completed = await _fetch_with_retry(
        elevenlabs_conversation_id, max_attempts=20, start_interval=3
    )

    transcript      = data.get("transcript") or []
    metadata        = data.get("metadata") or {}
    analysis        = data.get("analysis") or {}
    data_collection = analysis.get("data_collection_results", {})
    summary         = analysis.get("transcript_summary", None)

    logger.debug(f"Transcript lines={len(transcript)} | Data collection fields={list(data_collection.keys())}")

    start_time = metadata.get("start_time_unix_secs")
    end_time   = metadata.get("call_end_time_unix_secs") or metadata.get("end_time_unix_secs")
    started_at = datetime.utcfromtimestamp(start_time) if start_time else None
    ended_at   = datetime.utcfromtimestamp(end_time) if end_time else None
    duration   = int((ended_at - started_at).total_seconds()) if started_at and ended_at else 0

    logger.debug(f"Duration={duration}s | started_at={started_at} | ended_at={ended_at}")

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

    # If ElevenLabs hasn't finished processing yet, schedule a background retry
    if not completed:
        logger.info(f"[BG RETRY] Scheduling background retry in 90s | el_id={elevenlabs_conversation_id}")
        asyncio.create_task(_background_retry(
            db_url=None,
            conversation_db_id=conversation.id,
            elevenlabs_conversation_id=elevenlabs_conversation_id
        ))

    return conversation