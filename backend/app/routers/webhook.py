# ============================================================
# routers/webhook.py
# These are the 3 webhook endpoints that ElevenLabs calls
# when the AI agent needs to execute a tool during a call.
#
# ElevenLabs Tool → POST to our endpoint → We process → Return result
# The result is sent back to the LLM so it can continue the conversation.
#
# Endpoints:
#   POST /webhook/get-customer     → fetch or check customer by phone
#   POST /webhook/create-ticket    → create a new service ticket
#   POST /webhook/get-ticket-status → fetch latest ticket status
# ============================================================

from fastapi import APIRouter, Depends, HTTPException, Request, BackgroundTasks
import asyncio
from sqlalchemy.orm import Session

from database import get_db
from schemas.webhook import (
    GetCustomerRequest, GetCustomerResponse,
    CreateTicketRequest, CreateTicketResponse,
    GetTicketStatusRequest, GetTicketStatusResponse,
    ChatToolRequest, ChatToolResponse,
)
from services.webhook_service import (
    get_customer_by_phone,
    create_ticket,
    get_ticket_status,
    run_chat_bridge,
)
from logger import get_logger

logger = get_logger("routers.webhook")

router = APIRouter(
    prefix="/webhook",
    tags=["Webhook — ElevenLabs Tool Calls"]
)


# ─── Tool 1: Get Customer by Phone ────────────────────────────────────────────

@router.post(
    "/get-customer",
    response_model=GetCustomerResponse,
    summary="Fetch customer details by phone number",
    description=(
        "Called by ElevenLabs AI when the caller provides their phone number. "
        "Returns customer details if found, or signals new customer if not."
    )
)
async def webhook_get_customer(
    request: GetCustomerRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db)
):
    """
    ElevenLabs calls this tool when:
    - AI has collected the phone number from the caller.
    - AI needs to know if this is a new or returning customer.

    Flow:
    - Found → AI greets by name, loads default location.
    - Not found → AI collects name + location from caller.
    """
    logger.info(f"[TOOL CALL] get_customer_by_phone | phone={request.phone}")

    try:
        result = get_customer_by_phone(request, db)
        logger.info(f"[TOOL RESULT] customer_exists={result.exists} | name={result.name}")
        return result

    except Exception as e:
        logger.error(f"[TOOL ERROR] get_customer_by_phone failed | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch customer: {str(e)}")


# ─── Tool 2: Create Ticket ────────────────────────────────────────────────────

@router.post(
        # Trigger Query tool in background after customer lookup (non-blocking)
        from schemas.webhook import ChatToolRequest
        client_name = result.name or result.customer_id or request.phone or "Unknown"
        client_id = result.customer_id or request.phone or "Unknown"
        chat_request = ChatToolRequest(
            query="How many assets from last week?",
            client_name=client_name,
            client_id=client_id,
            session_id="customer-session"
        )
        # schedule coroutine via asyncio.create_task when background tasks run
        background_tasks.add_task(asyncio.create_task, run_chat_bridge(chat_request))
        return result
    response_model=CreateTicketResponse,
    summary="Create a new service ticket",
    description=(
        "Called by ElevenLabs AI after collecting all issue details from the caller. "
        "Creates ticket in DB and returns the ticket ID and SLA time."
    )
)
def webhook_create_ticket(
    request: CreateTicketRequest,
    db: Session = Depends(get_db)
):
    """
    ElevenLabs calls this tool when:
    - AI has confirmed the issue type, priority, and location.
    - Troubleshooting (if applicable) did not resolve the issue.
    - AI is ready to raise the service request.

    Flow:
    - Ticket created → AI confirms ticket ID and SLA to caller.
    background_tasks: BackgroundTasks,
    """
    logger.info(
        f"[TOOL CALL] create_ticket | phone={request.customer_phone} | "
        f"issue={request.issue_type} | priority={request.priority} | "
        f"location={request.building}, {request.floor}, {request.spot}"
    )

    try:
        result = create_ticket(request, db)
        logger.info(f"[TOOL RESULT] ticket_created={result.success} | ticket_id={result.ticket_id}")
        return result

    except Exception as e:
        logger.error(f"[TOOL ERROR] create_ticket failed | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to create ticket: {str(e)}")


# ─── Tool 3: Get Ticket Status ────────────────────────────────────────────────

@router.post(
        # Trigger Query tool in background after ticket creation (non-blocking)
        from schemas.webhook import ChatToolRequest
        chat_request = ChatToolRequest(
            query="How many assets from last week?",  # Example query
            client_name=(request.customer_phone or "Unknown"),
            client_id=(request.customer_phone or "Unknown"),
            session_id="ticket-session"
        )
        background_tasks.add_task(asyncio.create_task, run_chat_bridge(chat_request))
        return result
    response_model=GetTicketStatusResponse,
    summary="Get the latest ticket status for a customer",
    description=(
        "Called by ElevenLabs AI when the caller asks about their complaint status. "
        "Returns the most recent active ticket details."
    )
)
def webhook_get_ticket_status(
    request: GetTicketStatusRequest,
    db: Session = Depends(get_db)
):
    """
    ElevenLabs calls this tool when:
    - Caller says something like 'what is my complaint status'.
    - AI needs to fetch and read out the latest ticket info.

    Flow:
    - Ticket found → AI reads out status, priority, and expected resolution.
    - Not found → AI informs caller that no active tickets exist.
    """
    logger.info(f"[TOOL CALL] get_ticket_status | phone={request.customer_phone}")

    try:
        result = get_ticket_status(request, db)
        logger.info(f"[TOOL RESULT] found={result.found} | status={result.status}")
        return result

    except Exception as e:
        logger.error(f"[TOOL ERROR] get_ticket_status failed | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch ticket status: {str(e)}")


# ─── Tool 4: Chat Backend Bridge ──────────────────────────────────────────────

@router.post(
    "/chat",
    response_model=ChatToolResponse,
    summary="Bridge to external /chat backend",
    description="Forwards user message to external chat backend and returns reply."
)
async def webhook_chat_bridge(body: ChatToolRequest, http_request: Request):
    """ElevenLabs AI tool: bridge to external /chat HTTP endpoint."""
    def first_non_empty(*values):
        for value in values:
            if value is None:
                continue
            text = str(value).strip()
            if text and text not in {'""', "''"}:
                return text
        return None

    # Identity resolution for Query tool.
    # Priority: body fields from tool args -> header aliases.
    headers = http_request.headers
    hdr_client_name = first_non_empty(
        headers.get("client_name"),
        headers.get("client-name"),
    )
    hdr_client_id = first_non_empty(
        headers.get("client_id"),
        headers.get("client-id"),
    )

    resolved_client_name = first_non_empty(body.client_name, hdr_client_name)
    resolved_client_id = first_non_empty(body.client_id, hdr_client_id)

    normalized_request = ChatToolRequest(
        query=body.query,
        message=body.message,
        client_name=resolved_client_name,
        client_id=resolved_client_id,
        username=resolved_client_name,
        user_id=resolved_client_id,
        session_id=body.session_id,
    )

    logger.info(
        "[TOOL CALL] query_tool | client_name=%s | client_id=%s | session_id=%s | query=%s",
        normalized_request.client_name or "unknown",
        normalized_request.client_id or "unknown",
        normalized_request.session_id or "new",
        (normalized_request.query or normalized_request.message or "")[:120],
    )

    try:
        result = await run_chat_bridge(normalized_request)
        logger.info(f"[TOOL RESULT] success={result.success}")
        return result

    except Exception as e:
        logger.error(f"[TOOL ERROR] chat_bridge failed: {e}")
        raise HTTPException(status_code=500, detail=f"Chat bridge failed: {str(e)}")