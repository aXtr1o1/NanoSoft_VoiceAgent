from pydantic import BaseModel
from uuid import UUID
from datetime import datetime
from typing import List, Optional


class AgentCreate(BaseModel):
    user_id: UUID
    name: str
    system_prompt: str
    voice_id: str
    data_collection_fields: List[str] = []


class AgentUpdate(BaseModel):
    name: Optional[str] = None
    system_prompt: Optional[str] = None
    voice_id: Optional[str] = None
    data_collection_fields: Optional[List[str]] = None


class AgentResponse(BaseModel):
    id: UUID
    user_id: UUID
    elevenlabs_agent_id: str
    name: str
    system_prompt: str
    voice_id: str
    data_collection_fields: List[str]
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True