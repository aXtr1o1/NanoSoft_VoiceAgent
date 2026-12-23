from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from typing import List, Optional
from database import get_db
from models.conversation import Conversation
from models.credit import CreditTransaction
from models.data_collection_result import DataCollectionResult
from models.agent import Agent
from models.organization import Organization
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

def get_conversation_or_403(conversation_id: str, organization_id: str, db: Session):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        logger.warning(f"Conversation not found | conversation_id={conversation_id}")
        raise HTTPException(status_code=404, detail="Conversation not found.")
    if conv.organization_id != organization_id:
        logger.warning(f"Ownership check failed | conversation_id={conversation_id} | organization_id={organization_id} | owner={conv.organization_id}")
        raise HTTPException(status_code=403, detail="Access denied.")
    return conv


# ─── 1. Save Conversation After Call Ends ─────────────────────────────────────

@router.post("/save", response_model=ConversationResponse)
async def save_conversation(body: ConversationSave, db: Session = Depends(get_db)):
    org_id = body.organization_id
    if not org_id:
        raise HTTPException(status_code=400, detail="organization_id is required.")

    logger.info(f"Save conversation request | organization_id={org_id} | agent_id={body.agent_id} | elevenlabs_conversation_id={body.elevenlabs_conversation_id}")

    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        logger.warning(f"Organisation not found | organization_id={org_id}")
        raise HTTPException(status_code=404, detail="Organisation not found.")

    agent = db.query(Agent).filter(
        Agent.elevenlabs_agent_id == body.agent_id,
        Agent.organization_id == org_id
    ).first()
    if not agent:
        logger.warning(f"Agent ownership check failed | agent_id={body.agent_id} | organization_id={org_id}")
        raise HTTPException(status_code=403, detail="Agent not found or does not belong to this organisation.")

    existing = db.query(Conversation).filter(
        Conversation.elevenlabs_conversation_id == body.elevenlabs_conversation_id
    ).first()
    if existing:
        logger.warning(f"Conversation already saved | elevenlabs_conversation_id={body.elevenlabs_conversation_id}")
        raise HTTPException(status_code=400, detail="Conversation already saved.")

    conversation = await save_conversation_to_db(
        db=db,
        organization_id=org_id,
        agent_id=agent.id,
        elevenlabs_conversation_id=body.elevenlabs_conversation_id,
        sub_user_id=body.sub_user_id
    )

    logger.info(f"Conversation saved | conversation_id={conversation.id}")
    return conversation


# ─── 2. List Conversations ──────────────────────────────────────

@router.get("", response_model=List[ConversationResponse])
def list_conversations(
    organization_id: Optional[str] = Query(None),
    agent_id: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    date_range: Optional[str] = Query(None, alias="range"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    org_id = organization_id
    logger.info(
        f"Listing conversations | organization_id={org_id} | agent_id={agent_id} | "
        f"status={status} | range={date_range} | limit={limit}"
    )

    query = db.query(Conversation)
    if org_id and org_id != "all":
        org = db.query(Organization).filter(Organization.id == org_id).first()
        if not org:
            logger.warning(f"Organisation not found | organization_id={org_id}")
            raise HTTPException(status_code=404, detail="Organisation not found.")
        query = query.filter(Conversation.organization_id == org_id)

    if agent_id and agent_id != "all":
        query = query.filter(Conversation.agent_id == agent_id)

    if status and status != "all":
        query = query.filter(Conversation.status == status)

    if date_range in ("today", "7d", "14d", "30d"):
        now = datetime.utcnow()
        today_start = datetime(now.year, now.month, now.day)
        days_map = {"today": 0, "7d": 6, "14d": 13, "30d": 29}
        query = query.filter(Conversation.created_at >= today_start - timedelta(days=days_map[date_range]))

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            (Conversation.id.ilike(term))
            | (Conversation.elevenlabs_conversation_id.ilike(term))
            | (Conversation.sub_user_id.ilike(term))
            | (Conversation.summary.ilike(term))
        )

    conversations = (
        query.order_by(Conversation.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    conv_ids = [c.id for c in conversations]
    agent_ids = list({c.agent_id for c in conversations})

    agent_names = (
        {a.id: a.name for a in db.query(Agent).filter(Agent.id.in_(agent_ids)).all()}
        if agent_ids
        else {}
    )
    dc_counts = {}
    credit_map = {}
    if conv_ids:
        dc_rows = (
            db.query(DataCollectionResult)
            .filter(DataCollectionResult.conversation_id.in_(conv_ids))
            .all()
        )
        dc_counts = {r.conversation_id: len(r.data or {}) for r in dc_rows}

        tx_rows = (
            db.query(CreditTransaction)
            .filter(
                CreditTransaction.conversation_id.in_(conv_ids),
                CreditTransaction.tx_type == "consumption",
            )
            .all()
        )
        credit_map = {t.conversation_id: float(t.amount or 0.0) for t in tx_rows}

    enriched = [
        {
            **c.__dict__,
            "agent_name": agent_names.get(c.agent_id),
            "data_collection_count": dc_counts.get(c.id, 0),
            "credits_used": credit_map.get(c.id),
        }
        for c in conversations
    ]

    logger.info(f"Found {len(enriched)} conversations | organization_id={org_id}")
    return enriched


# ─── 5. Delete Conversation ──────────────────────────────────────────────────

@router.delete("/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    organization_id: str = Query(...),
    db: Session = Depends(get_db),
):
    org_id = organization_id
    logger.info(f"Deleting conversation | conversation_id={conversation_id} | organization_id={org_id}")

    conv = get_conversation_or_403(conversation_id, org_id, db)

    db.delete(conv)
    db.commit()

    logger.info(f"Conversation deleted | conversation_id={conversation_id}")
    return {"status": "success", "message": "Conversation deleted."}


@router.delete("/by-agent/{agent_id}")
def delete_agent_conversations(
    agent_id: str,
    organization_id: str = Query(...),
    db: Session = Depends(get_db),
):
    """Deletes all conversation history for a specific agent belonging to the organisation."""
    org_id = organization_id
    logger.info(f"Deleting all conversations for agent | agent_id={agent_id} | organization_id={org_id}")

    agent = db.query(Agent).filter(Agent.id == agent_id, Agent.organization_id == org_id).first()
    if not agent:
        logger.warning(f"Agent not found or ownership check failed | agent_id={agent_id}")
        raise HTTPException(status_code=404, detail="Agent not found.")

    conversations_to_delete = db.query(Conversation).filter(
        Conversation.agent_id == agent_id,
        Conversation.organization_id == org_id
    ).all()
    conv_ids = [c.id for c in conversations_to_delete]

    if conv_ids:
        db.query(DataCollectionResult).filter(
            DataCollectionResult.conversation_id.in_(conv_ids)
        ).delete(synchronize_session=False)

    deleted_count = db.query(Conversation).filter(
        Conversation.agent_id == agent_id,
        Conversation.organization_id == org_id
    ).delete(synchronize_session=False)

    db.commit()

    logger.info(f"Agent conversations cleared | agent_id={agent_id} | count={deleted_count}")
    return {"status": "success", "message": f"Cleared {deleted_count} conversations."}


# ─── 3. Get Full Conversation With Transcript + Data Collection ───────────────

@router.get("/{conversation_id}", response_model=ConversationDetailResponse)
def get_conversation(
    conversation_id: str,
    organization_id: str = Query(...),
    db: Session = Depends(get_db),
):
    org_id = organization_id
    logger.info(f"Fetching conversation detail | conversation_id={conversation_id} | organization_id={org_id}")

    conv = get_conversation_or_403(conversation_id, org_id, db)

    dc_row = db.query(DataCollectionResult)\
        .filter(DataCollectionResult.conversation_id == conversation_id)\
        .first()
    data_collection = [
        {"field_name": k, "field_value": (str(v) if v is not None else None)}
        for k, v in ((dc_row.data or {}).items() if dc_row else [])
    ]

    agent = db.query(Agent).filter(Agent.id == conv.agent_id).first()
    tx = (
        db.query(CreditTransaction)
        .filter(
            CreditTransaction.elevenlabs_conversation_id == conv.elevenlabs_conversation_id,
            CreditTransaction.tx_type == "consumption",
        )
        .first()
    )

    logger.info(f"Conversation fetched | conversation_id={conversation_id} | data_collection_fields={len(data_collection)}")

    return {
        **conv.__dict__,
        "agent_name": agent.name if agent else None,
        "data_collection_count": len(data_collection),
        "data_collection": data_collection,
        "credits_used": float(tx.amount) if tx else None,
        "cost_fiat_usd": tx.cost_fiat_usd if tx else None,
        "usd_to_inr_rate": tx.usd_to_inr_rate if tx else None,
        "inr_cost": tx.inr_cost if tx else None,
        "margin_percent": tx.margin_percent if tx else None,
        "billed_amount_inr": tx.billed_amount_inr if tx else None,
        "credit_value_inr": tx.credit_value_inr if tx else None,
    }


# ─── 4. Get Only Data Collection Results ──────────────────────────────────────

@router.get("/{conversation_id}/data-collection", response_model=List[DataCollectionResponse])
def get_data_collection(
    conversation_id: str,
    organization_id: str = Query(...),
    db: Session = Depends(get_db),
):
    org_id = organization_id
    logger.info(f"Fetching data collection | conversation_id={conversation_id} | organization_id={org_id}")

    get_conversation_or_403(conversation_id, org_id, db)

    dc_row = db.query(DataCollectionResult)\
        .filter(DataCollectionResult.conversation_id == conversation_id)\
        .first()
    results = [
        {"field_name": k, "field_value": (str(v) if v is not None else None)}
        for k, v in ((dc_row.data or {}).items() if dc_row else [])
    ]

    logger.info(f"Data collection fetched | conversation_id={conversation_id} | fields={len(results)}")
    return results