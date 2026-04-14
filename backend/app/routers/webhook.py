# ============================================================
# routers/webhook.py
# ============================================================

from fastapi import APIRouter, Depends, HTTPException, Request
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
)
async def webhook_get_customer(
    request: GetCustomerRequest,
    db: Session = Depends(get_db)
):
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
    "/create-ticket",
    response_model=CreateTicketResponse,
)
async def webhook_create_ticket(
    request: CreateTicketRequest,
    db: Session = Depends(get_db)
):
    logger.info(
        f"[TOOL CALL] create_ticket | phone={request.customer_phone} | "
        f"issue={request.issue_type} | priority={request.priority}"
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
    "/get-ticket-status",
    response_model=GetTicketStatusResponse,
)
async def webhook_get_ticket_status(
    request: GetTicketStatusRequest,
    db: Session = Depends(get_db)
):
    logger.info(f"[TOOL CALL] get_ticket_status | phone={request.customer_phone}")
    try:
        result = get_ticket_status(request, db)
        logger.info(f"[TOOL RESULT] found={result.found} | status={result.status}")
        return result
    except Exception as e:
        logger.error(f"[TOOL ERROR] get_ticket_status failed | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch ticket status: {str(e)}")


# ─── Tool 4: Chat Bridge (Query → Ask-AI backend) ─────────────────────────────

@router.post(
    "/chat",
    response_model=ChatToolResponse,
)
async def webhook_chat_bridge(body: ChatToolRequest, http_request: Request):
    """
    ElevenLabs AI calls this when the caller asks a knowledge/query question.
    Forwards to Ask-AI backend and returns the answer.
    """

    def first_non_empty(*values):
        for value in values:
            if value is None:
                continue
            text = str(value).strip()
            if text and text not in {'""', "''"}:
                return text
        return None

    headers = http_request.headers

    # Resolve identity from body first, then headers as fallback
    hdr_client_name = first_non_empty(
        headers.get("client_name"),
        headers.get("client-name"),
        headers.get("username"),
    )
    hdr_client_id = first_non_empty(
        headers.get("client_id"),
        headers.get("client-id"),
        headers.get("user_id"),
    )

    resolved_client_name = first_non_empty(body.client_name, hdr_client_name)
    resolved_client_id   = first_non_empty(body.client_id,   hdr_client_id)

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
        normalized_request.client_id   or "unknown",
        normalized_request.session_id  or "new",
        (normalized_request.query or normalized_request.message or "")[:120],
    )

    try:
        result = await run_chat_bridge(normalized_request)
        logger.info(f"[TOOL RESULT] success={result.success}")
        return result
    except Exception as e:
        logger.error(f"[TOOL ERROR] chat_bridge failed: {e}")
        raise HTTPException(status_code=500, detail=f"Chat bridge failed: {str(e)}")