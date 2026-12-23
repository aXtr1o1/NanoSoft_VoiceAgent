from sqlalchemy.orm import Session
from sqlalchemy import create_engine
from datetime import datetime, timedelta
from fastapi import HTTPException
from models.conversation import Conversation
from models.data_collection_result import DataCollectionResult
from services.elevenlabs import fetch_conversation
from utils.id_generator import generate_prefixed_id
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
            if exc.status_code in (401, 403):
                logger.error(f"Stopping retries due to auth error | status={exc.status_code}")
                return {}, False
            if exc.status_code == 404 and attempt >= 2:
                logger.warning("Stopping retries after 2 consecutive 404 responses.")
                return {}, False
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
    raw_duration = metadata.get("call_duration_secs")

    started_at = datetime.utcfromtimestamp(start_time) if start_time else None
    ended_at   = datetime.utcfromtimestamp(end_time) if end_time else None

    if raw_duration is not None:
        try:
            duration = max(0, int(round(float(raw_duration))))
        except (TypeError, ValueError):
            duration = 0
    elif started_at and ended_at:
        duration = max(0, int((ended_at - started_at).total_seconds()))
    else:
        duration = 0

    if started_at and not ended_at and duration > 0:
        ended_at = started_at + timedelta(seconds=duration)

    # Update conversation fields
    conversation.transcript       = transcript or conversation.transcript
    conversation.summary          = summary or conversation.summary
    conversation.status           = data.get("status", conversation.status)
    conversation.started_at       = started_at or conversation.started_at
    conversation.ended_at         = ended_at or conversation.ended_at
    conversation.duration_seconds = duration if duration > 0 else (conversation.duration_seconds or 0)

    # Upsert single JSON data collection row per conversation
    if data_collection:
        extracted = {
            field_name: (str(field_data.get("value", "")) if field_data.get("value") else None)
            for field_name, field_data in data_collection.items()
        }
        existing = db.query(DataCollectionResult).filter_by(
            conversation_id=conversation.id
        ).first()
        if existing:
            merged = dict(existing.data or {})
            for k, v in extracted.items():
                if v is not None or k not in merged:
                    merged[k] = v
            existing.data = merged
            logger.debug(f"Data collection JSON updated | conversation_id={conversation.id} | keys={list(merged.keys())}")
        else:
            db.add(DataCollectionResult(
                id=generate_prefixed_id(db, "DCR", "data_collection_results"),
                organization_id=conversation.organization_id,
                agent_id=conversation.agent_id,
                conversation_id=conversation.id,
                data=extracted,
            ))
            db.flush()
            logger.debug(f"Data collection JSON saved | conversation_id={conversation.id} | keys={list(extracted.keys())}")

    db.commit()
    db.refresh(conversation)
    logger.info(f"Conversation updated | conversation_id={conversation.id} | duration={duration}s")

    # Deduct credits idempotently if ElevenLabs returned cost_fiat
    try:
        from models.agent import Agent
        from services.credit_service import deduct_credits_for_conversation, extract_cost_fiat_usd
        cost_fiat_usd = extract_cost_fiat_usd(data)
        agent = db.query(Agent).filter(Agent.id == conversation.agent_id).first()
        if agent:
            deduct_credits_for_conversation(
                db=db,
                agent=agent,
                elevenlabs_conversation_id=conversation.elevenlabs_conversation_id,
                cost_fiat_usd=cost_fiat_usd,
                conversation_id=conversation.id,
            )
    except ValueError as exc:
        logger.warning(
            f"[CREDITS] Skipping deduction — cost_fiat not available yet | "
            f"conversation_id={conversation.id} | reason={exc}"
        )
    except Exception as exc:
        db.rollback()
        logger.error(
            f"[CREDITS] Deduction failed for conversation_id={conversation.id} | error={exc}"
        )

    return conversation


async def _background_retry(db_url: str, conversation_db_id, elevenlabs_conversation_id: str):
    """
    Background task: polls ElevenLabs right away (with short backoff) until
    transcript/analysis/billing are ready, then updates the conversation row
    and triggers idempotent credit deduction.
    """
    await asyncio.sleep(2)
    logger.info(f"[BG FINALIZE] Fetching ElevenLabs data | el_id={elevenlabs_conversation_id}")
    try:
        from database import SessionLocal
        data, done = await _fetch_with_retry(elevenlabs_conversation_id, max_attempts=10, start_interval=3)
        if data:
            db = SessionLocal()
            try:
                conversation = db.query(Conversation).filter(
                    Conversation.id == conversation_db_id
                ).first()
                if conversation:
                    _extract_and_save(db, conversation, data)
                    logger.info(f"[BG FINALIZE] Conversation updated | id={conversation_db_id} | done={done}")
                else:
                    logger.warning(f"[BG FINALIZE] Conversation not found | id={conversation_db_id}")
            finally:
                db.close()
    except Exception as e:
        logger.error(f"[BG FINALIZE] Failed | error={e}")


async def save_conversation_to_db(
    db: Session,
    organization_id: str,
    agent_id: str,
    elevenlabs_conversation_id: str,
    sub_user_id: str = None
) -> Conversation:
    logger.info(
        f"Saving conversation | organization_id={organization_id} | agent_id={agent_id} | "
        f"elevenlabs_conversation_id={elevenlabs_conversation_id} | sub_user_id={sub_user_id}"
    )

    conversation = Conversation(
        id=generate_prefixed_id(db, "CONV", "conversations"),
        organization_id=organization_id,
        agent_id=agent_id,
        elevenlabs_conversation_id=elevenlabs_conversation_id,
        duration_seconds=0,
        status="processing",
        transcript=[],
        summary=None,
        sub_user_id=sub_user_id,
    )
    db.add(conversation)
    db.commit()
    db.refresh(conversation)

    logger.info(f"Conversation row saved immediately | conversation_id={conversation.id}; scheduling background fetch")
    asyncio.create_task(_background_retry(
        db_url=None,
        conversation_db_id=conversation.id,
        elevenlabs_conversation_id=elevenlabs_conversation_id,
    ))

    return conversation
