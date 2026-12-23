from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field


class CreditAllocateRequest(BaseModel):
    amount: float = Field(..., description="Credits to add (must be positive)")
    tx_type: Literal["allocation"] = "allocation"
    note: Optional[str] = None
    initiated_by: str = "NanoSoft Admin"


class CreditSettingsUpdate(BaseModel):
    low_threshold_pct: Optional[float] = Field(None, ge=0, le=100)
    block_on_zero: Optional[bool] = None


class CreditAccountResponse(BaseModel):
    id: str
    organization_id: str
    organisation_name: Optional[str] = None
    agent_id: str
    agent_name: Optional[str] = None
    allocated: float
    consumed: float
    remaining: float
    low_threshold_pct: float
    block_on_zero: bool
    status: Literal["healthy", "low", "exhausted"]
    updated_at: datetime


class CreditSummaryResponse(BaseModel):
    total_allocated: float
    total_consumed: float
    total_remaining: float
    need_top_up_count: int
    agent_count: int


class CreditCheckResponse(BaseModel):
    agent_id: str
    allowed: bool
    remaining: float
    status: Literal["healthy", "low", "exhausted"]
    block_on_zero: bool
    reason: Optional[str] = None


class CreditTransactionResponse(BaseModel):
    id: str
    organization_id: str
    agent_id: str
    agent_name: Optional[str] = None
    credit_account_id: str
    conversation_id: Optional[str] = None
    elevenlabs_conversation_id: Optional[str] = None
    tx_type: Literal["allocation", "consumption"]
    amount: float
    balance_after: float
    cost_fiat_usd: Optional[float] = None
    usd_to_inr_rate: Optional[float] = None
    inr_cost: Optional[float] = None
    margin_percent: Optional[float] = None
    billed_amount_inr: Optional[float] = None
    credit_value_inr: Optional[float] = None
    initiated_by: str
    note: Optional[str] = None
    created_at: datetime


class DeductResultResponse(BaseModel):
    status: Literal["deducted", "already_deducted"]
    agent_id: str
    elevenlabs_conversation_id: str
    credits_used: float
    balance_after: float
    cost_fiat_usd: Optional[float] = None
    inr_cost: Optional[float] = None
    billed_amount_inr: Optional[float] = None
    transaction: CreditTransactionResponse
