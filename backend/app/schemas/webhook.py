# ============================================================
# schemas/webhook.py
# Added: client_wo_no, nature_of_complaint to CreateTicketRequest
# ============================================================

from pydantic import BaseModel
from typing import Optional


# ─── get_customer_by_phone ────────────────────────────────────────────────────

class GetCustomerRequest(BaseModel):
    phone: str
    name: Optional[str] = None


class GetCustomerResponse(BaseModel):
    exists: bool
    customer_id: Optional[str] = None
    name: Optional[str] = None
    building: Optional[str] = None
    floor: Optional[str] = None
    spot: Optional[str] = None
    message: str


# ─── create_ticket ────────────────────────────────────────────────────────────

class CreateTicketRequest(BaseModel):
    customer_phone: str
    customer_name: Optional[str] = None
    customer_email: Optional[str] = None
    conversation_id: Optional[str] = None
    issue_type: str
    priority: str
    building: str
    floor: str
    spot: str

    # NEW — collected from user during voice call
    nature_of_complaint: Optional[str] = None   # One-line issue description from user
    division: Optional[str] = None              # Auto-filled by RAG

class CreateTicketResponse(BaseModel):
    success: bool
    ticket_id: Optional[str] = None
    sla_message: str
    message: str


# ─── get_ticket_status ───────────────────────────────────────────────────────

class GetTicketStatusRequest(BaseModel):
    customer_phone: str


class GetTicketStatusResponse(BaseModel):
    found: bool
    ticket_id: Optional[str] = None
    issue_type: Optional[str] = None
    status: Optional[str] = None
    priority: Optional[str] = None
    created_at: Optional[str] = None
    message: str


# ─── chat_tool ────────────────────────────────────────────────────────────────

class ChatToolRequest(BaseModel):
    query: Optional[str] = None
    message: Optional[str] = None
    user_name: Optional[str] = None
    userName: Optional[str] = None
    username: Optional[str] = None
    user_id: Optional[str] = None
    userId: Optional[str] = None
    session_id: Optional[str] = None
    sessionId: Optional[str] = None
    client_name: Optional[str] = None
    client_id: Optional[str] = None


class ChatToolResponse(BaseModel):
    success: bool
    response: str

class GetLocationsRequest(BaseModel):
    sub_user_id: str
    fm_url: str
    fm_auth_token: str
    fm_userid_header: str
