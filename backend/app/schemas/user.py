# ============================================================
# schemas/user.py
# CHANGES:
#   - Added: base_url, jwt_token, user_id_header to UserCreate and UserResponse
#   - Added: agent_type ("complaint" | "service_provider")
#   - Added: client_id is now optional — auto-generated if not passed
# ============================================================

from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime

class OrganizationCreate(BaseModel):
    name: str
    base_url: Optional[str] = None
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None
    agent_type: Optional[str] = "complaint"
    admin_id: Optional[str] = None


class OrganizationResponse(BaseModel):
    id: str
    admin_id: Optional[str] = None
    name: str
    base_url: Optional[str] = None
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None
    agent_type: Optional[str] = "complaint"
    created_at: datetime
    agent_count: Optional[int] = 0
    active_agent_count: Optional[int] = 0

    class Config:
        from_attributes = True


class OrganizationUpdate(BaseModel):
    """For updating organisation details and FM/B2C credentials."""
    name: Optional[str] = None
    agent_type: Optional[str] = None
    base_url: Optional[str] = None
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None


class VerifyUrlRequest(BaseModel):
    name: Optional[str] = None
    agent_type: str = "complaint"
    base_url: Optional[str] = None
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None


class EndpointCheckItem(BaseModel):
    path: str
    ok: bool
    status_code: Optional[int] = None


class VerifyUrlResponse(BaseModel):
    reachable: bool
    resolved_url: str
    status_code: Optional[int] = None
    message: str
    endpoints: Optional[List[EndpointCheckItem]] = None