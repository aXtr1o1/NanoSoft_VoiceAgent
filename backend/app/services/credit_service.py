from typing import Optional
from fastapi import HTTPException
from sqlalchemy.orm import Session

import config
from models.agent import Agent
from models.credit import AgentCredit, CreditTransaction
from services.elevenlabs import fetch_conversation
from utils.id_generator import generate_prefixed_id
from logger import get_logger

logger = get_logger("services.credit")


def _require_billing_config() -> tuple[float, float, float]:
    """Return (usd_to_inr_rate, margin_percent, credit_value_inr) strictly from .env."""
    usd_to_inr = config.USD_TO_INR_RATE
    margin_pct = config.CREDIT_MARGIN_PERCENT
    credit_val = config.CREDIT_VALUE_INR

    missing = []
    if usd_to_inr is None or usd_to_inr <= 0:
        missing.append("USD_TO_INR_RATE")
    if margin_pct is None or margin_pct < 0:
        missing.append("CREDIT_MARGIN_PERCENT")
    if credit_val is None or credit_val <= 0:
        missing.append("CREDIT_VALUE_INR")

    if missing:
        raise HTTPException(
            status_code=500,
            detail=f"Missing or invalid credit billing config in .env: {', '.join(missing)}",
        )
    return usd_to_inr, margin_pct, credit_val


def compute_credit_status(account: AgentCredit) -> str:
    if account.remaining <= 0:
        return "exhausted"
    if account.allocated <= 0:
        return "exhausted"
    pct = (account.remaining / account.allocated) * 100
    if pct <= account.low_threshold_pct:
        return "low"
    return "healthy"


def calculate_credit_cost(cost_fiat_usd: float) -> dict:
    """
    Convert ElevenLabs cost_fiat (USD) into credits using .env pricing config:
      inr_cost          = cost_fiat_usd * USD_TO_INR_RATE
      billed_amount_inr = inr_cost * (1 + CREDIT_MARGIN_PERCENT / 100)
      credits_used      = billed_amount_inr / CREDIT_VALUE_INR
    """
    if cost_fiat_usd < 0:
        raise ValueError("cost_fiat_usd cannot be negative.")

    usd_to_inr, margin_pct, credit_val = _require_billing_config()

    inr_cost = round(cost_fiat_usd * usd_to_inr, 6)
    billed_amount_inr = round(inr_cost * (1.0 + margin_pct / 100.0), 6)
    credits_used = round(billed_amount_inr / credit_val, 4)

    return {
        "cost_fiat_usd": round(cost_fiat_usd, 6),
        "usd_to_inr_rate": usd_to_inr,
        "inr_cost": inr_cost,
        "margin_percent": margin_pct,
        "billed_amount_inr": billed_amount_inr,
        "credit_value_inr": credit_val,
        "credits_used": credits_used,
    }


def extract_cost_fiat_usd(elevenlabs_data: dict) -> float:
    """
    Extract cost_fiat (USD) from ElevenLabs conversation response.
    Raises ValueError if cost_fiat is missing — never fabricates a cost.
    """
    metadata = elevenlabs_data.get("metadata") or {}
    raw_cost = metadata.get("cost_fiat")
    if raw_cost is None:
        raw_cost = elevenlabs_data.get("cost_fiat")

    if raw_cost is None:
        raise ValueError("ElevenLabs conversation response does not contain cost_fiat.")

    return float(raw_cost)


def get_or_create_credit_account(db: Session, agent: Agent, for_update: bool = False) -> AgentCredit:
    query = db.query(AgentCredit).filter(AgentCredit.agent_id == agent.id)
    if for_update:
        query = query.with_for_update()
    account = query.first()
    if account:
        return account

    account = AgentCredit(
        id=generate_prefixed_id(db, "CRD", "agent_credits"),
        organization_id=agent.organization_id,
        agent_id=agent.id,
        allocated=0.0,
        consumed=0.0,
        remaining=0.0,
        low_threshold_pct=20.0,
        block_on_zero=True,
    )
    db.add(account)
    db.flush()
    if for_update:
        account = (
            db.query(AgentCredit)
            .filter(AgentCredit.id == account.id)
            .with_for_update()
            .one()
        )
    logger.info(f"[CREDITS] Created account | id={account.id} | agent_id={agent.id}")
    return account


def allocate_credits(
    db: Session,
    agent: Agent,
    amount: float,
    tx_type: str = "allocation",
    note: Optional[str] = None,
    initiated_by: str = "NanoSoft Admin",
) -> tuple[AgentCredit, CreditTransaction]:
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Allocation amount must be greater than 0.")

    account = get_or_create_credit_account(db, agent, for_update=True)
    account.allocated = round(account.allocated + amount, 4)
    account.remaining = round(max(0.0, account.allocated - account.consumed), 4)

    tx = CreditTransaction(
        id=generate_prefixed_id(db, "CTX", "credit_transactions"),
        organization_id=agent.organization_id,
        agent_id=agent.id,
        credit_account_id=account.id,
        tx_type="allocation",
        amount=round(amount, 4),
        balance_after=account.remaining,
        initiated_by=initiated_by,
        note=note or "Manual allocation",
    )
    db.add(tx)
    db.commit()
    db.refresh(account)
    db.refresh(tx)

    logger.info(
        f"[CREDITS] {tx_type.capitalize()} | agent_id={agent.id} | amount={amount} | "
        f"allocated={account.allocated} | remaining={account.remaining} | by={initiated_by}"
    )
    return account, tx


def deduct_credits_for_conversation(
    db: Session,
    agent: Agent,
    elevenlabs_conversation_id: str,
    cost_fiat_usd: float,
    conversation_id: Optional[str] = None,
    initiated_by: str = "ElevenLabs Billing",
) -> tuple[str, AgentCredit, CreditTransaction]:
    """
    Atomically deduct credits for a single ElevenLabs conversation.
    Idempotent by elevenlabs_conversation_id — never double-charges.
    Returns ("deducted" | "already_deducted", account, transaction).
    """
    existing_tx = (
        db.query(CreditTransaction)
        .filter(CreditTransaction.elevenlabs_conversation_id == elevenlabs_conversation_id)
        .first()
    )
    if existing_tx:
        account = get_or_create_credit_account(db, agent)
        logger.info(
            f"[CREDITS] Already deducted | elv_conv_id={elevenlabs_conversation_id} | tx_id={existing_tx.id}"
        )
        return "already_deducted", account, existing_tx

    breakdown = calculate_credit_cost(cost_fiat_usd)
    credits_used = breakdown["credits_used"]

    account = get_or_create_credit_account(db, agent, for_update=True)
    account.consumed = round(account.consumed + credits_used, 4)
    account.remaining = round(max(0.0, account.allocated - account.consumed), 4)

    tx = CreditTransaction(
        id=generate_prefixed_id(db, "CTX", "credit_transactions"),
        organization_id=agent.organization_id,
        agent_id=agent.id,
        credit_account_id=account.id,
        conversation_id=conversation_id,
        elevenlabs_conversation_id=elevenlabs_conversation_id,
        tx_type="consumption",
        amount=credits_used,
        balance_after=account.remaining,
        cost_fiat_usd=breakdown["cost_fiat_usd"],
        usd_to_inr_rate=breakdown["usd_to_inr_rate"],
        inr_cost=breakdown["inr_cost"],
        margin_percent=breakdown["margin_percent"],
        billed_amount_inr=breakdown["billed_amount_inr"],
        credit_value_inr=breakdown["credit_value_inr"],
        initiated_by=initiated_by,
        note=f"Call deduction ({elevenlabs_conversation_id})",
    )
    db.add(tx)
    db.commit()
    db.refresh(account)
    db.refresh(tx)

    status = compute_credit_status(account)
    logger.info(
        f"[CREDITS] Deducted | agent_id={agent.id} | elv_conv_id={elevenlabs_conversation_id} | "
        f"usd={breakdown['cost_fiat_usd']} | inr={breakdown['inr_cost']} | "
        f"billed_inr={breakdown['billed_amount_inr']} | credits_used={credits_used} | "
        f"remaining={account.remaining} | status={status}"
    )
    return "deducted", account, tx


async def deduct_credits_from_elevenlabs(
    db: Session,
    agent: Agent,
    elevenlabs_conversation_id: str,
    conversation_id: Optional[str] = None,
    initiated_by: str = "ElevenLabs Billing",
) -> tuple[str, AgentCredit, CreditTransaction]:
    """Fetch conversation details from ElevenLabs, read cost_fiat (USD), and deduct credits."""
    existing_tx = (
        db.query(CreditTransaction)
        .filter(CreditTransaction.elevenlabs_conversation_id == elevenlabs_conversation_id)
        .first()
    )
    if existing_tx:
        account = get_or_create_credit_account(db, agent)
        return "already_deducted", account, existing_tx

    data = await fetch_conversation(elevenlabs_conversation_id)
    cost_fiat_usd = extract_cost_fiat_usd(data)
    return deduct_credits_for_conversation(
        db=db,
        agent=agent,
        elevenlabs_conversation_id=elevenlabs_conversation_id,
        cost_fiat_usd=cost_fiat_usd,
        conversation_id=conversation_id,
        initiated_by=initiated_by,
    )
