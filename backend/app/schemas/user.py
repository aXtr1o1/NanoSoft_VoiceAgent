# ============================================================
# schemas/user.py
# CHANGES:
#   - Added: base_url, jwt_token, user_id_header to UserCreate and UserResponse
#   - Added: agent_type ("complaint" | "service_provider")
#   - Added: client_id is now optional — auto-generated if not passed
# ============================================================

from pydantic import BaseModel, Field
from typing import Optional
from uuid import UUID, uuid4
from datetime import datetime

class UserCreate(BaseModel):
    # client_id is optional — auto-generated as a short UUID if not provided.
    # Complaint users typically pass their FM client ID.
    # Service provider users can omit this and get one auto-assigned.
    client_id: Optional[str] = None

    name: str

    # base_url has DUAL PURPOSE depending on agent_type:
    #   "complaint"        → FM system URL  e.g. "https://fm.example.com"
    #   "service_provider" → B2C API URL    e.g. "http://213.136.72.226:6047"
    base_url: Optional[str] = None

    # complaint agent only — leave null for service_provider tenants
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None

    # Determines which voice agent is created for this tenant
    # "complaint"        = FM facility complaint agent (default, backward-compatible)
    # "service_provider" = B2C consumer service booking agent
    agent_type: Optional[str] = "complaint"



class UserResponse(BaseModel):
    id: UUID
    client_id: str
    name: str
    base_url: Optional[str] = None
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None
    agent_type: Optional[str] = "complaint"
    created_at: datetime

    class Config:
        from_attributes = True


class UserUpdate(BaseModel):
    """For updating FM credentials after registration."""
    base_url: Optional[str] = None
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None