from pydantic import BaseModel
from uuid import UUID
from datetime import datetime
from typing import List, Optional, Any


class ConversationSave(BaseModel):
    user_id: UUID
    agent_id: str                       # your internal agent ID
    elevenlabs_conversation_id: str
    sub_user_id: Optional[str] = None


class DataCollectionResponse(BaseModel):
    field_name: str
    field_value: Optional[str]

    class Config:
        from_attributes = True


class ConversationResponse(BaseModel):
    id: UUID
    user_id: UUID
    agent_id: UUID
    elevenlabs_conversation_id: str
    sub_user_id: Optional[str] = None
    duration_seconds: int
    started_at: Optional[datetime]
    ended_at: Optional[datetime]
    status: str
    transcript: List[Any] = []            # full chat history as JSON
    summary: Optional[str] = None         # ElevenLabs summary
    created_at: datetime

    class Config:
        from_attributes = True


class ConversationDetailResponse(ConversationResponse):
    data_collection: List[DataCollectionResponse] = []