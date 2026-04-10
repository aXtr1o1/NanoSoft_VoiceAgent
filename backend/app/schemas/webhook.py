# ============================================================
# schemas/webhook.py
# Pydantic schemas for all webhook tool call requests
# and responses from ElevenLabs tool calls.
# ============================================================

from pydantic import BaseModel
from typing import Optional


# ─── get_customer_by_phone ────────────────────────────────────────────────────

class GetCustomerRequest(BaseModel):
    """
    ElevenLabs sends this when the AI calls get_customer_by_phone tool.
    The AI passes the phone number collected from the caller.
    """
    phone: str                          # Phone number spoken by the caller


class GetCustomerResponse(BaseModel):
    """
    Response sent back to ElevenLabs after customer lookup.
    AI uses this to greet the caller and load their context.
    """
    exists: bool                        # True = returning customer, False = new
    customer_id: Optional[str] = None  # UUID of the customer if found
    name: Optional[str] = None         # Customer name if found
    building: Optional[str] = None     # Default building if found
    floor: Optional[str] = None        # Default floor if found
    spot: Optional[str] = None         # Default spot if found
    message: str                        # Human-readable message for the AI to use


# ─── create_ticket ────────────────────────────────────────────────────────────

class CreateTicketRequest(BaseModel):
    """
    ElevenLabs sends this when the AI calls create_ticket tool.
    The AI passes all issue details collected from the conversation.
    """
    customer_phone: str                 # Caller's phone number (used to link ticket)
    issue_type: str                     # HVAC / Electrical / Plumbing / Housekeeping
    priority: str                       # Emergency / High / Normal / Low
    building: str                       # Building name confirmed by caller
    floor: str                          # Floor confirmed by caller
    spot: Optional[str] = None         # Spot or area confirmed by caller


class CreateTicketResponse(BaseModel):
    """
    Response sent back to ElevenLabs after ticket creation.
    AI uses ticket_id to confirm with the caller.
    """
    success: bool                       # True = ticket created successfully
    ticket_id: Optional[str] = None    # UUID of the created ticket
    sla_message: str                    # SLA time message e.g. "within 30 minutes"
    message: str                        # Full confirmation message for the AI to speak


# ─── get_ticket_status ───────────────────────────────────────────────────────

class GetTicketStatusRequest(BaseModel):
    """
    ElevenLabs sends this when the AI calls get_ticket_status tool.
    Used when caller asks about their complaint status.
    """
    customer_phone: str                 # Caller's phone number to find their tickets


class GetTicketStatusResponse(BaseModel):
    """
    Response sent back to ElevenLabs with the latest ticket status.
    AI reads this out to the caller.
    """
    found: bool                         # True = ticket found, False = no tickets
    ticket_id: Optional[str] = None    # Ticket UUID
    issue_type: Optional[str] = None   # HVAC / Electrical etc.
    status: Optional[str] = None       # Open / In Progress / Resolved / Closed
    priority: Optional[str] = None     # Emergency / High / Normal / Low
    created_at: Optional[str] = None   # When the ticket was created
    message: str                        # Full status message for the AI to speak


# ─── chat_tool ────────────────────────────────────────────────────────────────

class ChatToolRequest(BaseModel):
    """Message to forward to external /chat backend."""
    query: str                          # User query/question (primary input)
    message: Optional[str] = None      # Backward-compatible alias for older callers
    username: str                      # Required username/context hint
    user_id: str                       # Required user id/context hint
    session_id: Optional[str] = None   # Optional session identifier


class ChatToolResponse(BaseModel):
    """Response from external /chat backend."""
    success: bool
    response: str                       # Reply to return to AI