# ============================================================
# routers/webhook.py
# CHANGES:
#   - REMOVED: /get-customer endpoint (Customer table deleted)
#   - UPDATED: /create-ticket — now async, fetches User for FM credentials
#   - UPDATED: /get-ticket-status — uses ticket_id not phone
# ============================================================

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from uuid import UUID

from database import get_db
from models.user import User
from schemas.webhook import (
    CreateTicketRequest, CreateTicketResponse,
    GetTicketStatusRequest, GetTicketStatusResponse,
    ChatToolRequest, ChatToolResponse,
    GetLocationsRequest,
)
from services.webhook_service import get_locations_for_user
from services.webhook_service import (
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


# ─── Tool 1: Create Ticket ────────────────────────────────────────────────────

@router.post(
    "/create-ticket",
    response_model=CreateTicketResponse,
)
async def webhook_create_ticket(
    request: CreateTicketRequest,
    http_request: Request,
    db: Session = Depends(get_db)
):
    logger.info(
    f"[TOOL CALL] create_ticket | caller_phone={request.caller_phone} | "
    f"issue={request.issue_type} | priority={request.priority}"
)
    logger.info(f"[MODEL INPUT] Full request from model: {request.dict()}")

    # ── Mandatory Field Validation — reject if agent skipped steps ────────────
    missing = []
    if not request.caller_phone or str(request.caller_phone).strip() == "":
        missing.append("caller_phone")
    if not request.caller_name or str(request.caller_name).strip() == "":
        missing.append("caller_name")
    if not request.building or str(request.building).strip() == "":
        missing.append("building")
    if not request.locality or str(request.locality).strip() == "":
        missing.append("locality")
    if not request.nature_of_complaint or str(request.nature_of_complaint).strip() == "":
        missing.append("nature_of_complaint")
    if not request.matched_nature or str(request.matched_nature).strip() == "":
        missing.append("matched_nature")

    if missing:
        logger.warning(f"[VALIDATION FAILED] Missing fields: {missing} — forcing model to re-collect")
        return CreateTicketResponse(
            success=False,
            complaint_no=None,
            sla_message="",
            message=(
                f"Ticket creation blocked. Missing fields: {', '.join(missing)}. "
                f"You MUST restart the collection process and complete ALL of these steps verbally with the caller before trying again: "
                f"STEP 1 — Ask the caller to describe the issue in one line. "
                f"STEP 2 — Read ALL building names from location_context one by one and ask which building the caller is calling from. Wait for verbal confirmation. "
                f"STEP 3 — If spots are listed under the confirmed building, ask for spot. Otherwise skip. "
                f"STEP 4 — Confirm caller name and email verbally. Say: just to confirm your name is [name] and email is [email], is that correct? Wait for yes. "
                f"STEP 5 — Ask: may I have your phone number so I can raise the ticket? Wait for caller to speak the number. "
                f"STEP 6 — Ask: when would you prefer our team to visit? "
                f"STEP 7 — Read full summary aloud and ask: shall I go ahead? Wait for verbal yes. "
                f"STEP 8 — Only after verbal yes, call create_ticket again with all fields filled. "
                f"Do NOT skip any step. Do NOT assume any value. Every field must be spoken by the caller in this call."
            )
        )

    # ── Resolve User from header (user_id header sent by ElevenLabs) ──────────

    # ── Resolve User from header (user_id header sent by ElevenLabs) ──────────
    user_id_header = (
        http_request.headers.get("user_id") or
        http_request.headers.get("x-user-id") or
        request.user_id or
        None
    )
    user = None

    if user_id_header:
        try:
            user_uuid = UUID(user_id_header)
            user = db.query(User).filter(User.id == user_uuid).first()
        except Exception:
            user = db.query(User).filter(User.client_id == user_id_header).first()

    if not user:
        logger.warning(f"[TOOL ERROR] User not found by id — trying fallback | user_id_header={user_id_header}")
        user = db.query(User).first()

    if not user:
        logger.error(f"[TOOL ERROR] No user found at all in DB")
        raise HTTPException(status_code=404, detail="User not found. Cannot create ticket without FM credentials.")

    if not user.base_url or not user.jwt_token:
        logger.error(f"[TOOL ERROR] User has no FM credentials | user_id={user.id}")
        raise HTTPException(status_code=400, detail="FM credentials not configured for this user.")

    try:
        result = await create_ticket(request, db, user)
        logger.info(f"[TOOL RESULT] ticket_created={result.success} | complaint_no={result.complaint_no}")
        return result
    except Exception as e:
        logger.error(f"[TOOL ERROR] create_ticket failed | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to create ticket: {str(e)}")


# ─── Tool 2: Get Ticket Status — by ticket_id (ComplaintNo) ──────────────────

@router.post(
    "/get-ticket-status",
    response_model=GetTicketStatusResponse,
)
async def webhook_get_ticket_status(
    request: GetTicketStatusRequest,
    db: Session = Depends(get_db)
):
    logger.info(f"[TOOL CALL] get_ticket_status | ticket_id={request.ticket_id}")
    try:
        result = get_ticket_status(request, db)
        logger.info(f"[TOOL RESULT] found={result.found} | status={result.status}")
        return result
    except Exception as e:
        logger.error(f"[TOOL ERROR] get_ticket_status failed | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch ticket status: {str(e)}")


# ─── Tool 3: Chat Bridge (Query → Ask-AI backend) ─────────────────────────────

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

    logger.debug(f"FULL INCOMING BODY: {body.dict()}")

    headers = http_request.headers
    search_id = headers.get("user_id") or body.user_id or body.userId
    logger.debug(f"DEBUG: Search key for database: {search_id}")

    resolved_user_id = None
    resolved_name = None
    found_in_db = False

    if search_id:
        user = None
        try:
            user_uuid = UUID(search_id)
            user = db.query(User).filter(User.id == user_uuid).first()
        except Exception:
            user = None

        if not user:
            user = db.query(User).filter(User.client_id == str(search_id)).first()

        if user:
            resolved_user_id = user.client_id
            resolved_name = user.name
            found_in_db = True
            logger.debug(f"DB Identity Found | name={resolved_name} | client_id={resolved_user_id}")

    if not resolved_user_id:
        resolved_user_id = body.user_id or body.userId
    if not resolved_name:
        resolved_name = body.user_name or body.userName or body.username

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


# ─── Tool 4: Get Locations (complaintSelect + requestDetails) ─────────────────

@router.post(
    "/get-locations",
    summary="Fetch FM locations and complaint details for a given sub_user_id",
    tags=["Webhook — ElevenLabs Tool Calls"],
)
async def webhook_get_locations(request: GetLocationsRequest):
    """
    Called by the frontend BEFORE starting an ElevenLabs session.

    Flow:
      1. Frontend passes sub_user_id from URL param.
      2. Calls POST /askmeapi/complaintSelect → buildings, floors, spots
      3. Calls POST /askmeapi/requestDetails → complaint types, natures, divisions
      4. Returns combined context string as dynamic variable for the agent.

    If sub_user_id is missing or both API calls fail → returns empty location_context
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