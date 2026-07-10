# ============================================================
# schemas/webhook.py
# CHANGES:
#   - REMOVED: GetCustomerRequest, GetCustomerResponse (Customer table deleted)
#   - UPDATED: CreateTicketRequest — caller details direct, no customer_id
#   - UPDATED: CreateTicketResponse — returns ComplaintNo from FM
#   - UPDATED: GetTicketStatusRequest — uses ticket_id (ComplaintNo) not phone
#   - ADDED: RequestDetailsResponse for /askmeapi/requestDetails data
# ============================================================

from pydantic import BaseModel
from typing import Optional, List


# ─── create_ticket ────────────────────────────────────────────────────────────

class CreateTicketRequest(BaseModel):
    # User identity — auto-filled from dynamic variable {{user_id}}
    user_id: Optional[str] = None
    sub_user_id: Optional[str] = None

    # Caller details — collected directly from caller during voice call
    caller_name: str
    caller_phone: str
    caller_email: Optional[str] = None
    preferred_date: Optional[str] = None
    # Conversation link
    conversation_id: Optional[str] = None

    # Location — choice-based from complaintSelect
    building: str
    locality: str
    floor: Optional[str] = ""
    spot: Optional[str] = ""

    # Issue details — RAG matched from requestDetails
    nature_of_complaint: str                     # Caller's free text description
    matched_nature: str                          # EXACT FM ComplaintNatureName from RAG
    nature_code: Optional[str] = None            # EXACT FM ComplaintNatureCode from RAG
    issue_type: Optional[str] = None              # DivisionName from RAG match
    complaint_type: Optional[str] = None          # CCMComplaintTypeName from RAG match
    division: Optional[str] = None                # DivisionCode from RAG match
    priority: Optional[str] = None                # PriorityName from RAG match

    # Duplicate override — set True if user confirmed they want a new ticket despite existing open one
    force_create: Optional[bool] = False


class CreateTicketResponse(BaseModel):
    success: bool
    complaint_no: Optional[str] = None            # ComplaintNo from FM response (ticket ID)
    sla_message: str
    message: str


# ─── get_ticket_status — now uses ticket_id (ComplaintNo) not phone ──────────

class GetTicketStatusRequest(BaseModel):
    ticket_id: str                                 # ComplaintNo e.g. "AQM-191539-B3D9"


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


# ─── get_locations — request schema ──────────────────────────────────────────

class GetLocationsRequest(BaseModel):
    sub_user_id: str
    fm_url: str
    fm_auth_token: str
    fm_userid_header: str


# ─── requestDetails response structures ──────────────────────────────────────

class ComplaintTypeItem(BaseModel):
    id: int
    code: str
    name: str


class NatureOfComplaintItem(BaseModel):
    id: int
    code: str
    name: str
    division_id: int
    division_code: str
    division_name: str
    priority_id: Optional[int] = None
    priority_name: Optional[str] = None
    complaint_type_id: int
    complaint_type_name: str


class RequestDetailsResponse(BaseModel):
    complaint_types: List[ComplaintTypeItem]
    natures_of_complaint: List[NatureOfComplaintItem]

# ─── set_listing_state ────────────────────────────────────────────────────────

class SetListingStateRequest(BaseModel):
    is_listing: bool
    conversation_id: Optional[str] = None
    user_id: Optional[str] = None

class SetListingStateResponse(BaseModel):
    success: bool
    message: str


# ─── client_ticket_status — real call to /askmeapi/getWOHistory ──────────────

class ClientTicketStatusRequest(BaseModel):
    # Accepts both field names — agent may send either
    ticket_id: Optional[str] = None        # legacy field name (agent was already using this)
    complaint_no: Optional[str] = None     # new field name for direct use
    # Optional: user_id passed from agent dynamic variable for credential lookup
    user_id: Optional[str] = None

    def get_complaint_no(self) -> str:
        """Returns whichever complaint number field was provided."""
        return (self.complaint_no or self.ticket_id or "").strip()


class ClientTicketStatusResponse(BaseModel):
    found: bool
    complaint_no: Optional[str] = None
    # Voice-ready summary — agent reads this directly to the caller
    summary: str
    # Individual fields for any structured use
    stage: Optional[str] = None
    nature: Optional[str] = None
    priority: Optional[str] = None
    building: Optional[str] = None
    locality: Optional[str] = None
    division: Optional[str] = None
    date_raised: Optional[str] = None
    technician: Optional[str] = None
    sla_end: Optional[str] = None
