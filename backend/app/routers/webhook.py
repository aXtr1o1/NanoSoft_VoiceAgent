# ============================================================
# routers/webhook.py
# ============================================================

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from uuid import UUID

from database import get_db
from models.user import User
from schemas.webhook import (
    GetCustomerRequest, GetCustomerResponse,
    CreateTicketRequest, CreateTicketResponse,
    GetTicketStatusRequest, GetTicketStatusResponse,
    ChatToolRequest, ChatToolResponse,GetLocationsRequest
)
from services.webhook_service import get_locations_for_user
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
async def webhook_chat_bridge(body: ChatToolRequest, http_request: Request, db: Session = Depends(get_db)):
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

    # Log the full incoming body to see what ElevenLabs is actually sending
    logger.debug(f"FULL INCOMING BODY: {body.dict()}")

    headers = http_request.headers

    # 1. Fetch search key from header, fallback to body user_id for DB lookup
    search_id = headers.get("user_id") or body.user_id or body.userId
    logger.debug(f"DEBUG: Search key for database: {search_id}")

    resolved_user_id = None
    resolved_name = None

    found_in_db = False
    # 2. Database lookup using the found search_id
    if search_id:
        user = None
        try:
            # Try UUID lookup first
            user_uuid = UUID(search_id)
            user = db.query(User).filter(User.id == user_uuid).first()
        except Exception:
            user = None

        if not user:
            # Fallback to client_id lookup
            user = db.query(User).filter(User.client_id == str(search_id)).first()

        if user:
            # 3. Fetch validated information from database
            resolved_user_id = user.client_id
            resolved_name = user.name
            found_in_db = True
            logger.debug(f"DB Identity Found | name={resolved_name} | client_id={resolved_user_id}")

    # Fallback to body values ONLY if header/DB lookup failed
    if not resolved_user_id:
        resolved_user_id = body.user_id or body.userId
    if not resolved_name:
        resolved_name = body.user_name or body.userName or body.username

    # If the user was NOT found in the DB, and we only have legacy fallbacks (guest/1),
    # then we clean it for 8001 compatibility.
    if not found_in_db:
        if str(resolved_user_id) == "1" or (resolved_name and resolved_name.lower() == "guest"):
            logger.debug("Cleaning unknown legacy identity for 8001 compatibility.")
            resolved_user_id = None
            resolved_name = "Guest"

    normalized_request = ChatToolRequest(
        query=body.query or body.message,
        user_name=resolved_name or "Guest",
        user_id=resolved_user_id,
        session_id=body.session_id or f"gen-{UUID(int=0).hex[:12]}",
        client_id=resolved_user_id,
        client_name=resolved_name or "Guest"
    )

    logger.info(
        "[TOOL CALL] chat_bridge | user_id=%s | user_name=%s | client_name=%s | session_id=%s | query=%s",
        normalized_request.user_id  or "unknown",
        normalized_request.user_name or "unknown",
        normalized_request.client_name or "none",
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
# ─── Tool 5: Get Locations for User (sub_user_id) ─────────────────────────────
 
@router.post(
    "/get-locations",
    summary="Fetch and structure FM locations for a given sub_user_id",
    tags=["Webhook — ElevenLabs Tool Calls"],
)
async def webhook_get_locations(request: GetLocationsRequest):
    """
    Called by the frontend BEFORE starting an ElevenLabs session.
 
    Flow:
      1. Frontend passes sub_user_id from URL param.
      2. This endpoint calls the FM complaintSelect API.
      3. Processes raw data into a structured location context string.
      4. Returns it to the frontend to inject as a dynamic variable.
 
    If sub_user_id is missing or API fails → returns empty location_context
    so the agent falls back to asking the caller for location freely.
    """
    logger.info(f"[TOOL CALL] get_locations | sub_user_id={request.sub_user_id}")
 
    if not request.sub_user_id or not request.sub_user_id.strip():
        logger.warning("[GET LOCATIONS] sub_user_id is empty — returning empty context")
        return {"location_context": ""} 
    try:
        location_context = await get_locations_for_user(
        sub_user_id=request.sub_user_id.strip(),
        fm_url=request.fm_url,
        fm_auth_token=request.fm_auth_token,
        fm_userid_header=request.fm_userid_header,
    )
        logger.info(
            f"[TOOL RESULT] get_locations | sub_user_id={request.sub_user_id} | "
            f"context_length={len(location_context)}"
        )
        return {"location_context": location_context}
 
    except Exception as e:
        logger.error(f"[TOOL ERROR] get_locations failed | sub_user_id={request.sub_user_id} | error={str(e)}")
        return {"location_context": ""}
 