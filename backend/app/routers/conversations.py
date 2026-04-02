from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from uuid import UUID
from typing import List
from database import get_db
from models.conversation import Conversation
from models.data_collection_result import DataCollectionResult
from models.agent import Agent
from models.user import User
from schemas.conversation import (
    ConversationSave,
    ConversationResponse,
    ConversationDetailResponse,
    DataCollectionResponse
)
from services.conversation_service import save_conversation_to_db
from logger import get_logger

logger = get_logger("routers.conversations")

router = APIRouter(prefix="/conversations", tags=["Conversations"])


# ─── Helper: Validate conversation belongs to user ────────────────────────────

def get_conversation_or_403(conversation_id: UUID, user_id: UUID, db: Session):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        logger.warning(f"Conversation not found | conversation_id={conversation_id}")
        raise HTTPException(status_code=404, detail="Conversation not found.")
    if conv.user_id != user_id:
        logger.warning(f"Ownership check failed | conversation_id={conversation_id} | user_id={user_id} | owner={conv.user_id}")
        raise HTTPException(status_code=403, detail="Access denied.")
    return conv


# ─── 1. Save Conversation After Call Ends ─────────────────────────────────────

@router.post("/save", response_model=ConversationResponse)
async def save_conversation(body: ConversationSave, db: Session = Depends(get_db)):
    logger.info(f"Save conversation request | user_id={body.user_id} | agent_id={body.agent_id} | elevenlabs_conversation_id={body.elevenlabs_conversation_id}")

    user = db.query(User).filter(User.id == body.user_id).first()
    if not user:
        logger.warning(f"User not found | user_id={body.user_id}")
        raise HTTPException(status_code=404, detail="User not found.")

    agent = db.query(Agent).filter(
        Agent.id == body.agent_id,
        Agent.user_id == body.user_id
    ).first()
    if not agent:
        logger.warning(f"Agent ownership check failed | agent_id={body.agent_id} | user_id={body.user_id}")
        raise HTTPException(status_code=403, detail="Agent not found or does not belong to this user.")

    existing = db.query(Conversation).filter(
        Conversation.elevenlabs_conversation_id == body.elevenlabs_conversation_id
    ).first()
    if existing:
        logger.warning(f"Conversation already saved | elevenlabs_conversation_id={body.elevenlabs_conversation_id}")
        raise HTTPException(status_code=400, detail="Conversation already saved.")

    conversation = await save_conversation_to_db(
        db=db,
        user_id=body.user_id,
        agent_id=body.agent_id,
        elevenlabs_conversation_id=body.elevenlabs_conversation_id
    )

    logger.info(f"Conversation saved | conversation_id={conversation.id}")
    return conversation


# ─── 2. List All Conversations of a User ──────────────────────────────────────

@router.get("", response_model=List[ConversationResponse])
def list_conversations(user_id: UUID, db: Session = Depends(get_db)):
    logger.info(f"Listing conversations | user_id={user_id}")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        logger.warning(f"User not found | user_id={user_id}")
        raise HTTPException(status_code=404, detail="User not found.")

    conversations = db.query(Conversation)\
        .filter(Conversation.user_id == user_id)\
        .order_by(Conversation.created_at.desc())\
        .all()

    logger.info(f"Found {len(conversations)} conversations | user_id={user_id}")
    return conversations


# ─── 3. Get Full Conversation With Transcript + Data Collection ───────────────

@router.get("/{conversation_id}", response_model=ConversationDetailResponse)
def get_conversation(conversation_id: UUID, user_id: UUID, db: Session = Depends(get_db)):
    logger.info(f"Fetching conversation detail | conversation_id={conversation_id} | user_id={user_id}")

    conv = get_conversation_or_403(conversation_id, user_id, db)

    data_collection = db.query(DataCollectionResult)\
        .filter(DataCollectionResult.conversation_id == conversation_id)\
        .all()

    logger.info(f"Conversation fetched | conversation_id={conversation_id} | data_collection_fields={len(data_collection)}")

    return {
        **conv.__dict__,
        "data_collection": data_collection
    }


# ─── 4. Get Only Data Collection Results ──────────────────────────────────────

@router.get("/{conversation_id}/data-collection", response_model=List[DataCollectionResponse])
def get_data_collection(conversation_id: UUID, user_id: UUID, db: Session = Depends(get_db)):
    logger.info(f"Fetching data collection | conversation_id={conversation_id} | user_id={user_id}")

    get_conversation_or_403(conversation_id, user_id, db)

    results = db.query(DataCollectionResult)\
        .filter(DataCollectionResult.conversation_id == conversation_id)\
        .all()

    logger.info(f"Data collection fetched | conversation_id={conversation_id} | fields={len(results)}")
    return results