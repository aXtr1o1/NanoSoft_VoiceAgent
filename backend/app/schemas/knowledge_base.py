# schemas/knowledge_base.py
from pydantic import BaseModel, ConfigDict
from uuid import UUID
from datetime import datetime
from typing import Optional, Any


class KnowledgeBaseCreate(BaseModel):
    name: str
    type: str  # "text" or "file"
    content: Optional[str] = None  # For text uploads


class KnowledgeBaseResponse(BaseModel):
    id: UUID
    name: str
    elevenlabs_kb_id: str
    type: str
    created_at: datetime
    kb_metadata: Optional[Any] = None
    
    model_config = ConfigDict(from_attributes=True)