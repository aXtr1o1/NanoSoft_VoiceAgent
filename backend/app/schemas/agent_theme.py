from datetime import datetime
from typing import Any, Dict, Optional
from uuid import UUID

from pydantic import BaseModel


class AgentThemeUpsert(BaseModel):
    user_id: UUID
    elevenlabs_agent_id: str
    theme: Dict[str, Any]


class AgentThemeResponse(BaseModel):
    id: UUID
    user_id: UUID
    elevenlabs_agent_id: str
    theme: Dict[str, Any]
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class AgentThemePublicResponse(BaseModel):
    elevenlabs_agent_id: str
    theme: Optional[Dict[str, Any]] = None
