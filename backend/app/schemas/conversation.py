from pydantic import BaseModel
from datetime import datetime
from typing import List, Optional, Any


class ConversationSave(BaseModel):
    organization_id: str
    agent_id: str                       # your internal agent ID
    elevenlabs_conversation_id: str
    sub_user_id: Optional[str] = None


class DataCollectionResponse(BaseModel):
    field_name: str
    field_value: Optional[str]

    class Config:
        from_attributes = True


class ConversationResponse(BaseModel):
    id: str
    organization_id: str
    agent_id: str
    agent_name: Optional[str] = None
    elevenlabs_conversation_id: str
    sub_user_id: Optional[str] = None
    duration_seconds: int
    started_at: Optional[datetime]
    ended_at: Optional[datetime]
    status: str
    transcript: List[Any] = []            # full chat history as JSON
    summary: Optional[str] = None         # ElevenLabs summary
    data_collection_count: int = 0
    credits_used: Optional[float] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ConversationDetailResponse(ConversationResponse):
    data_collection: List[DataCollectionResponse] = []
    cost_fiat_usd: Optional[float] = None
    usd_to_inr_rate: Optional[float] = None
    inr_cost: Optional[float] = None
    margin_percent: Optional[float] = None
    billed_amount_inr: Optional[float] = None
    credit_value_inr: Optional[float] = None