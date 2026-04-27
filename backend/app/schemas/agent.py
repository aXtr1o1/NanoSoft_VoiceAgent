# ============================================================
# schemas/agent.py
# Pydantic schemas for Agent endpoints.
#
# Key change from old version:
#   - system_prompt replaced with admin_custom_prompt
#     Admin writes only their custom section (company name,
#     buildings, tone). The fixed base prompt is merged
#     automatically by prompt_builder.py before sending to ElevenLabs.
#   - knowledge_base_id added (optional) — ElevenLabs KB doc ID
#     to attach to this agent for RAG (knowledge base lookup).
#
# What is stored in DB (system_prompt column):
#   - We store the admin_custom_prompt in system_prompt column
#     so it can be re-used when updating the agent later.
#   - The FULL merged prompt is never stored — it is always
#     rebuilt dynamically from fixed base + admin custom.
# ============================================================

from pydantic import BaseModel
from uuid import UUID
from datetime import datetime
from typing import List, Optional


class AgentCreate(BaseModel):
    user_id: UUID
    name: str

    # Admin writes only their custom section here.
    # This gets merged with the fixed base prompt before sending to ElevenLabs.
    # Example: company name, buildings, tone instructions.
    admin_custom_prompt: str

    voice_id: str
    language: Optional[str] = None
    selected_llm: Optional[str] = None
    data_collection_fields: List[str] = []

    # Optional: ElevenLabs Knowledge Base document ID.
    # Upload fm_knowledge_base.txt to ElevenLabs dashboard first,
    # then paste the returned document ID here.
    knowledge_base_ids: Optional[List[str]] = []

    # Optional UI customization for the public agent page.
    # If omitted (or use_default is true), the public page uses the default theme.
    ui_theme: Optional[dict] = None


class AgentUpdate(BaseModel):
    name: Optional[str] = None

    # Admin can update their custom section anytime.
    # Fixed base prompt is always re-merged automatically.
    admin_custom_prompt: Optional[str] = None

    voice_id: Optional[str] = None
    language: Optional[str] = None
    selected_llm: Optional[str] = None
    data_collection_fields: Optional[List[str]] = None

    # KB ID can also be updated if admin wants to attach a different KB
    knowledge_base_ids: Optional[List[str]] = None

    # Optional UI customization updates for the public agent page.
    ui_theme: Optional[dict] = None


class AgentResponse(BaseModel):
    id: UUID
    user_id: UUID
    elevenlabs_agent_id: str
    name: str

    # system_prompt column in DB stores the admin_custom_prompt value.
    # Returned as admin_custom_prompt in response for clarity.
    system_prompt: str

    voice_id: str
    language: Optional[str] = None
    selected_llm: Optional[str] = None
    data_collection_fields: List[str]
    ui_theme: Optional[dict] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class AgentPublicResponse(BaseModel):
    """Public-safe agent info for the shared agent URL page."""
    elevenlabs_agent_id: str
    name: str
    ui_theme: Optional[dict] = None

    class Config:
        from_attributes = True