# ============================================================
# services/webhook_service.py
# Updated: create_ticket now saves client_wo_no + nature_of_complaint
#          and calls payload_builder to log the FM payload after creation.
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
from services.payload_builder import build_fm_payload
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
    payload = {k: v for k, v in payload.items() if v is not None}

    logger.info(
        "[CHAT BRIDGE] forwarding | endpoint=%s | username=%s | session_id=%s | query_len=%s",
        endpoint, resolved_name, session_id, len(query_text),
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
    phone = request.phone.strip()
    logger.info(f"Looking up customer | phone={phone}")

    customer = db.query(Customer).filter(Customer.phone == phone).first()

    if customer:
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
    Creates a ticket and logs the FM system payload.
    New fields saved: client_wo_no, nature_of_complaint
    """
    phone = request.customer_phone.strip()
    logger.info(
        f"Creating ticket | phone={phone} | issue={request.issue_type} | "
        f"priority={request.priority} | location={request.building}, {request.floor}, {request.spot} | "
        f"nature_of_complaint={request.nature_of_complaint}"
    )

    # ── Step 1: Find or create the customer ──────────────────────────────────
    customer = db.query(Customer).filter(Customer.phone == phone).first()

    if not customer:
        logger.info(f"Customer not found — creating new record | phone={phone}")
        customer = Customer(
            id=uuid.uuid4(),
            phone=phone,
            name=request.customer_name or None,
            email=request.customer_email or None,
            building=request.building,
            floor=request.floor,
            spot=request.spot,
        )
        db.add(customer)
        db.flush()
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
        conversation_id=request.conversation_id or None,

        # NEW fields
        nature_of_complaint=request.nature_of_complaint or None,
        division=request.division or None,
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)

    logger.info(
        f"Ticket created successfully | ticket_id={ticket.id} | "
        f"priority={request.priority} | issue={request.issue_type}"
    )

    # ── Step 3: Build and LOG the FM payload (no POST yet) ────────────────────
    try:
        fm_payload = build_fm_payload(ticket=ticket, customer=customer)
        logger.info(f"[FM PAYLOAD] Ready to POST | ticket_id={ticket.id}")
        logger.info(f"[FM PAYLOAD] {fm_payload}")
    except Exception as e:
        # Payload build failure must NOT break ticket creation
        logger.error(f"[FM PAYLOAD] Failed to build payload | ticket_id={ticket.id} | error={str(e)}")

    # ── Step 4: Return response to voice agent ────────────────────────────────
    sla = SLA_MESSAGES.get(request.priority, "as soon as possible")
    ticket_id_short = str(ticket.id).split("-")[0].upper()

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
    phone = request.customer_phone.strip()
    logger.info(f"Fetching ticket status | phone={phone}")

    customer = db.query(Customer).filter(Customer.phone == phone).first()

    if not customer:
        logger.warning(f"Customer not found for status check | phone={phone}")
        return GetTicketStatusResponse(
            found=False,
            message="No customer record found for this phone number. No tickets available."
        )

    ticket = (
        db.query(Ticket)
        .filter(
            Ticket.customer_id == customer.id,
            Ticket.status.in_(["Open", "In Progress"])
        )
        .order_by(Ticket.created_at.desc())
        .first()
    )

    if not ticket:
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
async def get_locations_for_user(
    sub_user_id: str,
    fm_url: str,
    fm_auth_token: str,
    fm_userid_header: str,
) -> str:
    """
    Calls the FM complaintSelect API with the given sub_user_id.
    Processes the raw response into a structured location context string
    that can be injected into the ElevenLabs agent as a dynamic variable.
 
    Returns:
        A formatted string listing buildings → floors → spots.
        Returns empty string "" if call fails or no data found.
    """
    logger.info(f"[GET LOCATIONS] Fetching locations | sub_user_id={sub_user_id}")
 
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0)) as client:
            response = await client.post(
                fm_url,
                headers={
                    "x-auth": fm_auth_token,
                    "userid": fm_userid_header,
                    "Content-Type": "application/json",
                    "accept": "*/*",
                },
                json={"UserID": str(sub_user_id)},
            )
 
        if response.status_code != 200:
            logger.error(
                f"[GET LOCATIONS] API error | status={response.status_code} | sub_user_id={sub_user_id}"
            )
            return ""
 
        data = response.json()
        records = data.get("Output", {}).get("data", [])
 
        if not records:
            logger.warning(f"[GET LOCATIONS] No data returned | sub_user_id={sub_user_id}")
            return ""
 
        logger.info(f"[GET LOCATIONS] {len(records)} records received | sub_user_id={sub_user_id}")
        return _build_location_context(records)
 
    except Exception as e:
        logger.error(f"[GET LOCATIONS] Failed | sub_user_id={sub_user_id} | error={str(e)}")
        return ""
 
 
def _build_location_context(records: list) -> str:
    """
    Transforms the raw FM API records into a clean hierarchical
    location string for the voice agent to use as knowledge.
 
    Structure:
        Building Name
          Floor Name
            - Spot Name (Spot Type)
    """
    # Group: buildings → floors → spots
    buildings: dict = {}
 
    for rec in records:
        b_name = rec.get("BuildingName", "").strip()
        f_name = rec.get("FloorName", "").strip()
        s_name = rec.get("SpotName", "").strip()
        s_type = rec.get("SpotTypeName", "").strip()
 
        if not b_name or not f_name or not s_name:
            continue
 
        if b_name not in buildings:
            buildings[b_name] = {}
 
        if f_name not in buildings[b_name]:
            buildings[b_name][f_name] = []
 
        spot_label = f"{s_name} ({s_type})" if s_type else s_name
        if spot_label not in buildings[b_name][f_name]:
            buildings[b_name][f_name].append(spot_label)
 
    if not buildings:
        return ""
 
    # Build formatted string
    lines = ["AVAILABLE LOCATIONS FOR THIS USER:"]
    lines.append("")
 
    for b_idx, (building, floors) in enumerate(buildings.items(), 1):
        lines.append(f"Building {b_idx}: {building}")
        for floor, spots in floors.items():
            lines.append(f"  Floor: {floor}")
            for spot in spots:
                lines.append(f"    - {spot}")
        lines.append("")
 
    context = "\n".join(lines).strip()
    logger.info(f"[GET LOCATIONS] Location context built | buildings={len(buildings)}")
    return context
 