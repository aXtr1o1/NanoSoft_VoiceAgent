from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from database import get_db
from models.agent import Agent
from models.conversation import Conversation
from models.credit import AgentCredit, CreditTransaction
from models.organization import Organization
from schemas.credit import (
    CreditAccountResponse,
    CreditAllocateRequest,
    CreditCheckResponse,
    CreditSettingsUpdate,
    CreditSummaryResponse,
    CreditTransactionResponse,
    DeductResultResponse,
)
from services.credit_service import (
    allocate_credits,
    compute_credit_status,
    deduct_credits_from_elevenlabs,
    get_or_create_credit_account,
)
from logger import get_logger

logger = get_logger("routers.credits")

router = APIRouter(prefix="/credits", tags=["Credits"])


def _resolve_agent(db: Session, agent_identifier: str) -> Agent:
    agent = (
        db.query(Agent)
        .filter((Agent.id == agent_identifier) | (Agent.elevenlabs_agent_id == agent_identifier))
        .first()
    )
    if not agent:
        raise HTTPException(status_code=404, detail=f"Agent not found: {agent_identifier}")
    return agent


def _serialize_account(account: AgentCredit, agent: Agent, org_name: Optional[str]) -> CreditAccountResponse:
    return CreditAccountResponse(
        id=account.id,
        organization_id=account.organization_id,
        organisation_name=org_name,
        agent_id=account.agent_id,
        agent_name=agent.name,
        allocated=account.allocated,
        consumed=account.consumed,
        remaining=account.remaining,
        low_threshold_pct=account.low_threshold_pct,
        block_on_zero=account.block_on_zero,
        status=compute_credit_status(account),
        updated_at=account.updated_at,
    )


def _serialize_tx(tx: CreditTransaction, agent_name: Optional[str]) -> CreditTransactionResponse:
    return CreditTransactionResponse(
        id=tx.id,
        organization_id=tx.organization_id,
        agent_id=tx.agent_id,
        agent_name=agent_name,
        credit_account_id=tx.credit_account_id,
        conversation_id=tx.conversation_id,
        elevenlabs_conversation_id=tx.elevenlabs_conversation_id,
        tx_type=tx.tx_type,
        amount=tx.amount,
        balance_after=tx.balance_after,
        cost_fiat_usd=tx.cost_fiat_usd,
        usd_to_inr_rate=tx.usd_to_inr_rate,
        inr_cost=tx.inr_cost,
        margin_percent=tx.margin_percent,
        billed_amount_inr=tx.billed_amount_inr,
        credit_value_inr=tx.credit_value_inr,
        initiated_by=tx.initiated_by,
        note=tx.note,
        created_at=tx.created_at,
    )


@router.get("", response_model=List[CreditAccountResponse])
def list_credits(
    organization_id: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    agent_query = db.query(Agent)
    if organization_id and organization_id != "all":
        agent_query = agent_query.filter(Agent.organization_id == organization_id)
    agents = agent_query.order_by(Agent.created_at.desc()).all()

    orgs = {o.id: o.name for o in db.query(Organization).all()}
    results: List[CreditAccountResponse] = []
    dirty = False

    for agent in agents:
        account = db.query(AgentCredit).filter(AgentCredit.agent_id == agent.id).first()
        if not account:
            account = get_or_create_credit_account(db, agent)
            dirty = True
        item = _serialize_account(account, agent, orgs.get(agent.organization_id))
        if status and status != "all" and item.status != status:
            continue
        results.append(item)

    if dirty:
        db.commit()

    return results


@router.get("/summary", response_model=CreditSummaryResponse)
def get_credit_summary(
    organization_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    accounts = list_credits(organization_id=organization_id, status=None, db=db)
    total_allocated = round(sum(a.allocated for a in accounts), 4)
    total_consumed = round(sum(a.consumed for a in accounts), 4)
    total_remaining = round(sum(a.remaining for a in accounts), 4)
    need_top_up = sum(1 for a in accounts if a.status in ("low", "exhausted"))
    return CreditSummaryResponse(
        total_allocated=total_allocated,
        total_consumed=total_consumed,
        total_remaining=total_remaining,
        need_top_up_count=need_top_up,
        agent_count=len(accounts),
    )


@router.get("/agents/{agent_id}", response_model=CreditAccountResponse)
def get_agent_credit(agent_id: str, db: Session = Depends(get_db)):
    agent = _resolve_agent(db, agent_id)
    account = get_or_create_credit_account(db, agent)
    db.commit()
    db.refresh(account)
    org = db.query(Organization).filter(Organization.id == agent.organization_id).first()
    return _serialize_account(account, agent, org.name if org else None)


@router.get("/agents/{agent_id}/check", response_model=CreditCheckResponse)
def check_agent_credit(agent_id: str, db: Session = Depends(get_db)):
    agent = _resolve_agent(db, agent_id)
    account = get_or_create_credit_account(db, agent)
    db.commit()
    db.refresh(account)

    status = compute_credit_status(account)
    if agent.is_active is False:
        return CreditCheckResponse(
            agent_id=agent.id,
            allowed=False,
            remaining=account.remaining,
            status=status,
            block_on_zero=account.block_on_zero,
            reason="This agent is currently inactive.",
        )

    blocked = account.block_on_zero and account.remaining <= 0
    return CreditCheckResponse(
        agent_id=agent.id,
        allowed=not blocked,
        remaining=account.remaining,
        status=status,
        block_on_zero=account.block_on_zero,
        reason="Insufficient credits. Please allocate more credits to continue." if blocked else None,
    )


@router.post("/agents/{agent_id}/allocate", response_model=CreditAccountResponse)
def allocate_agent_credits(agent_id: str, body: CreditAllocateRequest, db: Session = Depends(get_db)):
    agent = _resolve_agent(db, agent_id)
    account, _ = allocate_credits(
        db=db,
        agent=agent,
        amount=body.amount,
        tx_type=body.tx_type,
        note=body.note,
        initiated_by=body.initiated_by,
    )
    org = db.query(Organization).filter(Organization.id == agent.organization_id).first()
    return _serialize_account(account, agent, org.name if org else None)


@router.patch("/agents/{agent_id}/settings", response_model=CreditAccountResponse)
def update_agent_credit_settings(agent_id: str, body: CreditSettingsUpdate, db: Session = Depends(get_db)):
    agent = _resolve_agent(db, agent_id)
    account = get_or_create_credit_account(db, agent, for_update=True)
    if body.low_threshold_pct is not None:
        account.low_threshold_pct = body.low_threshold_pct
    if body.block_on_zero is not None:
        account.block_on_zero = body.block_on_zero
    db.commit()
    db.refresh(account)
    org = db.query(Organization).filter(Organization.id == agent.organization_id).first()
    return _serialize_account(account, agent, org.name if org else None)


@router.get("/transactions", response_model=List[CreditTransactionResponse])
def list_credit_transactions(
    organization_id: Optional[str] = Query(None),
    agent_id: Optional[str] = Query(None),
    tx_type: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = db.query(CreditTransaction)
    if organization_id and organization_id != "all":
        query = query.filter(CreditTransaction.organization_id == organization_id)
    if agent_id and agent_id != "all":
        query = query.filter(CreditTransaction.agent_id == agent_id)
    if tx_type and tx_type != "all":
        query = query.filter(CreditTransaction.tx_type == tx_type)

    txs = query.order_by(CreditTransaction.created_at.desc()).limit(limit).all()
    agents = {a.id: a.name for a in db.query(Agent).all()}
    return [_serialize_tx(tx, agents.get(tx.agent_id)) for tx in txs]


@router.post("/deduct/{elevenlabs_conversation_id}", response_model=DeductResultResponse)
async def deduct_conversation_credits(
    elevenlabs_conversation_id: str,
    agent_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    conv = (
        db.query(Conversation)
        .filter(Conversation.elevenlabs_conversation_id == elevenlabs_conversation_id)
        .first()
    )
    if conv:
        agent = db.query(Agent).filter(Agent.id == conv.agent_id).first()
    elif agent_id:
        agent = _resolve_agent(db, agent_id)
    else:
        raise HTTPException(
            status_code=400,
            detail="Conversation not found in DB; pass agent_id query parameter.",
        )

    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found for this conversation.")

    try:
        result_status, account, tx = await deduct_credits_from_elevenlabs(
            db=db,
            agent=agent,
            elevenlabs_conversation_id=elevenlabs_conversation_id,
            conversation_id=conv.id if conv else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    return DeductResultResponse(
        status=result_status,
        agent_id=agent.id,
        elevenlabs_conversation_id=elevenlabs_conversation_id,
        credits_used=tx.amount,
        balance_after=account.remaining,
        cost_fiat_usd=tx.cost_fiat_usd,
        inr_cost=tx.inr_cost,
        billed_amount_inr=tx.billed_amount_inr,
        transaction=_serialize_tx(tx, agent.name),
    )


@router.post("/webhook/elevenlabs-post-call", response_model=DeductResultResponse)
async def elevenlabs_post_call_webhook(request: Request, db: Session = Depends(get_db)):
    payload = await request.json()
    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
    elv_conv_id = data.get("conversation_id") or payload.get("conversation_id")
    elv_agent_id = data.get("agent_id") or payload.get("agent_id")

    if not elv_conv_id:
        raise HTTPException(status_code=400, detail="conversation_id is required in webhook payload.")

    conv = (
        db.query(Conversation)
        .filter(Conversation.elevenlabs_conversation_id == elv_conv_id)
        .first()
    )
    if conv:
        agent = db.query(Agent).filter(Agent.id == conv.agent_id).first()
    elif elv_agent_id:
        agent = _resolve_agent(db, elv_agent_id)
    else:
        raise HTTPException(status_code=400, detail="agent_id is required when conversation is not yet saved.")

    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found.")

    logger.info(
        f"[CREDITS WEBHOOK] Post-call received | elv_conv_id={elv_conv_id} | agent_id={agent.id}"
    )

    try:
        result_status, account, tx = await deduct_credits_from_elevenlabs(
            db=db,
            agent=agent,
            elevenlabs_conversation_id=elv_conv_id,
            conversation_id=conv.id if conv else None,
            initiated_by="ElevenLabs Post-Call Webhook",
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    return DeductResultResponse(
        status=result_status,
        agent_id=agent.id,
        elevenlabs_conversation_id=elv_conv_id,
        credits_used=tx.amount,
        balance_after=account.remaining,
        cost_fiat_usd=tx.cost_fiat_usd,
        inr_cost=tx.inr_cost,
        billed_amount_inr=tx.billed_amount_inr,
        transaction=_serialize_tx(tx, agent.name),
    )
