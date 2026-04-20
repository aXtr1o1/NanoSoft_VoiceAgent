# ============================================================
# services/webhook_service.py
# Business logic for all webhook tool calls from ElevenLabs.
# ElevenLabs calls these when the AI needs to:
#   1. Fetch or create a customer by phone number
#   2. Create a ticket for the reported issue
#   3. Get the latest ticket status for the caller
# ============================================================

from sqlalchemy.orm import Session
from datetime import datetime
import uuid
import httpx

from models import Customer, Ticket, Conversation
from schemas.webhook import (
    GetCustomerRequest, GetCustomerResponse,
    CreateTicketRequest, CreateTicketResponse,
    GetTicketStatusRequest, GetTicketStatusResponse,
    ChatToolRequest, ChatToolResponse,
)
from config import CHAT_BRIDGE_URL, CHAT_BRIDGE_TIMEOUT_SECONDS
# CHAT_BRIDGE_URL must be the HTTP POST /chat endpoint of Ask-AI
# Example: http://localhost:8000/chat   or   https://xxxx.ngrok.io/chat
from logger import get_logger

logger = get_logger("services.webhook")


# ─── SLA Messages per Priority ────────────────────────────────────────────────

SLA_MESSAGES = {
    "Emergency": "within 15 minutes",
    "High":      "within 30 minutes",
    "Normal":    "within 2 hours",
    "Low":       "within 4 hours",
}


async def run_chat_bridge(request: ChatToolRequest) -> ChatToolResponse:
    """Forward chat request to external /chat backend via HTTP POST."""
    def first_non_empty(*values):
        for value in values:
            if value is None:
                continue
            text = str(value).strip()
            if text and text not in {'""', "''"}:
                return text
        return None

    endpoint = CHAT_BRIDGE_URL.strip()
    if endpoint.startswith("ws://") or endpoint.startswith("wss://"):
        logger.error("CHAT_BRIDGE_URL must be HTTP/HTTPS for webhook tools")
        return ChatToolResponse(
            success=False,
            response="Chat backend is WebSocket-only. Please expose an HTTP POST /chat endpoint."
        )

    # Send both naming conventions to support different upstream schemas.
    # Some backends expect message/session_id, others expect query/userName/sessionId.
    query_text = (request.query or request.message or "").strip()
    if not query_text:
        return ChatToolResponse(success=False, response="query is required")

    resolved_user_id = first_non_empty(request.user_id)
    resolved_name = first_non_empty(request.user_name, request.username)

    session_id = request.session_id or f"elv-{uuid.uuid4().hex[:12]}"
    payload = {
        "query":       query_text,
        "user_name":   resolved_name,
        "userName":    resolved_name,
        "user_id":     str(resolved_user_id) if resolved_user_id else None,
        "userId":      str(resolved_user_id) if resolved_user_id else None,
        "session_id":  session_id,
        "sessionId":   session_id,
        "client_name": request.client_name,
        "client_id":   request.client_id,
    }

    # Remove keys with None values so the payload contains exactly the requested fields.
    payload = {k: v for k, v in payload.items() if v is not None}

    logger.info(
        "[CHAT BRIDGE] forwarding | endpoint=%s | username=%s | session_id=%s | query_len=%s",
        endpoint,
        resolved_name,
        session_id,
        len(query_text),
    )

    try:
        timeout = httpx.Timeout(CHAT_BRIDGE_TIMEOUT_SECONDS)
        async with httpx.AsyncClient(timeout=timeout) as client:
            res = await client.post(endpoint, json=payload)

        if res.status_code >= 400:
            logger.error(f"[CHAT BRIDGE] upstream error {res.status_code}")
            return ChatToolResponse(success=False, response=f"Backend error: {res.status_code}")

        data = res.json() if "application/json" in res.headers.get("content-type", "") else {}
        reply = data.get("response") or data.get("reply") or data.get("message") or res.text[:1000]

        logger.info("[CHAT BRIDGE] success")
        return ChatToolResponse(success=True, response=reply or "No response.")

    except httpx.RequestError as e:
        logger.error(f"[CHAT BRIDGE] request failed: {e}")
        return ChatToolResponse(success=False, response="Unable to reach chat backend.")


# ─── 1. Get or Register Customer by Phone ─────────────────────────────────────

def get_customer_by_phone(
    request: GetCustomerRequest,
    db: Session
) -> GetCustomerResponse:
    """
    Called when ElevenLabs AI collects the caller's phone number.
    Looks up the customer in DB.
    - If found: returns their details so AI can greet by name and load location.
    - If not found: returns exists=False so AI knows to collect their details.
    """
    phone = request.phone.strip()
    logger.info(f"Looking up customer | phone={phone}")

    customer = db.query(Customer).filter(Customer.phone == phone).first()

    if customer:
        # ← NEW: backfill name if it was missing
        if not customer.name and request.name:
            customer.name = request.name
            db.commit()
        logger.info(f"Returning customer found | customer_id={customer.id} | name={customer.name}")
        return GetCustomerResponse(
            exists=True,
            customer_id=str(customer.id),
            name=customer.name,
            building=customer.building,
            floor=customer.floor,
            spot=customer.spot,
            message=(
                f"Customer found. Name is {customer.name}. "
                f"Default location is {customer.building or 'not set'}, "
                f"{customer.floor or 'not set'}, {customer.spot or 'not set'}."
            )
        )
    else:
        logger.info(f"New customer — not found in DB | phone={phone}")
        return GetCustomerResponse(
            exists=False,
            message="Customer not found. This is a new caller. Please collect their name and location."
        )


# ─── 2. Create Ticket ─────────────────────────────────────────────────────────

def create_ticket(
    request: CreateTicketRequest,
    db: Session
) -> CreateTicketResponse:
    """
    Called when ElevenLabs AI has collected all issue details and is ready
    to raise a service ticket. Looks up the customer by phone, then creates
    the ticket linked to that customer.

    If customer does not exist yet (new caller who gave details in conversation),
    creates the customer record first, then creates the ticket.
    """
    phone = request.customer_phone.strip()
    logger.info(
        f"Creating ticket | phone={phone} | issue={request.issue_type} | "
        f"priority={request.priority} | location={request.building}, {request.floor}, {request.spot}"
    )

    # ── Step 1: Find or create the customer ──────────────────────────────────
    customer = db.query(Customer).filter(Customer.phone == phone).first()

    if not customer:
        # New customer — AI should have collected name + location before this
        # We create a minimal record here; name will be updated if provided
        logger.info(f"Customer not found during ticket creation — creating new record | phone={phone}")
        customer = Customer(
            id=uuid.uuid4(),
            phone=phone,
            name=request.customer_name or None,    # ← NEW
            email=request.customer_email or None,  # ← NEW
            building=request.building,
            floor=request.floor,
            spot=request.spot,
        )
        db.add(customer)
        db.flush()  # Get the ID without committing yet
        logger.info(f"New customer record created | customer_id={customer.id}")

    # ── Step 2: Create the ticket ─────────────────────────────────────────────
    ticket = Ticket(
        id=uuid.uuid4(),
        customer_id=customer.id,
        issue_type=request.issue_type,
        priority=request.priority,
        building=request.building,
        floor=request.floor,
        spot=request.spot,
        status="Open",
        created_at=datetime.utcnow(),
        conversation_id=request.conversation_id or None,  # ← NEW
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)

    sla = SLA_MESSAGES.get(request.priority, "as soon as possible")
    ticket_id_short = str(ticket.id).split("-")[0].upper()  # Short readable ID e.g. "A1B2C3D4"

    logger.info(
        f"Ticket created successfully | ticket_id={ticket.id} | "
        f"priority={request.priority} | issue={request.issue_type}"
    )

    return CreateTicketResponse(
        success=True,
        ticket_id=str(ticket.id),
        sla_message=sla,
        message=(
            f"Ticket created successfully. Ticket ID is {ticket_id_short}. "
            f"Issue type is {request.issue_type}. Priority is {request.priority}. "
            f"Our team will respond {sla}."
        )
    )


# ─── 3. Get Ticket Status ──────────────────────────────────────────────────────

def get_ticket_status(
    request: GetTicketStatusRequest,
    db: Session
) -> GetTicketStatusResponse:
    """
    Called when the caller asks about the status of their complaint.
    Looks up the most recent open or in-progress ticket for the customer.
    Returns status details for the AI to read out to the caller.
    """
    phone = request.customer_phone.strip()
    logger.info(f"Fetching ticket status | phone={phone}")

    # ── Find the customer first ───────────────────────────────────────────────
    customer = db.query(Customer).filter(Customer.phone == phone).first()

    if not customer:
        logger.warning(f"Customer not found for status check | phone={phone}")
        return GetTicketStatusResponse(
            found=False,
            message="No customer record found for this phone number. No tickets available."
        )

    # ── Find their most recent active ticket ──────────────────────────────────
    ticket = (
        db.query(Ticket)
        .filter(
            Ticket.customer_id == customer.id,
            Ticket.status.in_(["Open", "In Progress"])  # Only active tickets
        )
        .order_by(Ticket.created_at.desc())             # Most recent first
        .first()
    )

    if not ticket:
        # Check if they have any resolved tickets
        resolved_ticket = (
            db.query(Ticket)
            .filter(Ticket.customer_id == customer.id)
            .order_by(Ticket.created_at.desc())
            .first()
        )
        if resolved_ticket:
            logger.info(f"No active tickets — most recent is resolved | customer_id={customer.id}")
            return GetTicketStatusResponse(
                found=True,
                ticket_id=str(resolved_ticket.id),
                issue_type=resolved_ticket.issue_type,
                status=resolved_ticket.status,
                priority=resolved_ticket.priority,
                created_at=resolved_ticket.created_at.strftime("%d %B %Y, %I:%M %p"),
                message=(
                    f"Your most recent ticket for {resolved_ticket.issue_type} "
                    f"has been {resolved_ticket.status.lower()}. "
                    f"No active complaints at the moment."
                )
            )
        else:
            logger.info(f"No tickets found at all | customer_id={customer.id}")
            return GetTicketStatusResponse(
                found=False,
                message="No tickets found for your account. You have not raised any complaints yet."
            )

    # ── Active ticket found — return its status ───────────────────────────────
    ticket_id_short = str(ticket.id).split("-")[0].upper()
    sla = SLA_MESSAGES.get(ticket.priority, "as soon as possible")

    logger.info(
        f"Active ticket found | ticket_id={ticket.id} | "
        f"status={ticket.status} | priority={ticket.priority}"
    )

    return GetTicketStatusResponse(
        found=True,
        ticket_id=str(ticket.id),
        issue_type=ticket.issue_type,
        status=ticket.status,
        priority=ticket.priority,
        created_at=ticket.created_at.strftime("%d %B %Y, %I:%M %p"),
        message=(
            f"Your ticket number {ticket_id_short} for {ticket.issue_type} issue "
            f"is currently {ticket.status}. "
            f"Priority is {ticket.priority}. "
            f"It was raised on {ticket.created_at.strftime('%d %B at %I:%M %p')}. "
            f"Expected resolution is {sla} from the time it was raised."
        )
    )