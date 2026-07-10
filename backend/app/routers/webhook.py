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
    ChatToolRequest, ChatToolResponse,
    GetLocationsRequest,
    SetListingStateRequest, SetListingStateResponse,
    ClientTicketStatusRequest, ClientTicketStatusResponse,
)
from services.webhook_service import get_locations_for_user
from services.webhook_service import (
    create_ticket,
    run_chat_bridge,
    check_client_ticket_status,
)
from logger import get_logger

logger = get_logger("routers.webhook")
end_call_signals = {}
listing_signals = {}
active_sessions = {}

router = APIRouter(
    prefix="/webhook",
    tags=["Webhook — ElevenLabs Tool Calls"]
)

# ─── In-memory store for end call signals ─────────────────────────────────────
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
        logger.warning(f"[VALIDATION FAILED] Missing fields: {missing} — guiding agent to collect missing info")
        
        # Build guiding instructions based on what is missing
        guidance = []
        if "nature_of_complaint" in missing or "matched_nature" in missing:
            guidance.append("Ask the caller to describe the issue they are facing (Step 1).")
        elif "building" in missing or "locality" in missing:
            guidance.append("Ask the caller for the building name they are calling from (Step 2).")
        else:
            if "caller_name" in missing:
                guidance.append("Confirm the caller's name by saying: 'Just to confirm, your name is [Name] and email is [Email]. Is that correct?' (Step 3).")
            if "caller_phone" in missing:
                guidance.append("Ask the caller for their phone number (Step 4).")

        guidance_text = " ".join(guidance)

        return CreateTicketResponse(
            success=False,
            complaint_no=None,
            sla_message="",
            message=(
                f"TICKET NOT CREATED YET. Missing information: {', '.join(missing)}. "
                f"You called create_ticket prematurely. "
                f"Do NOT reset the conversation, DO NOT say you need to start over, and DO NOT apologize or say you failed. "
                f"Simply keep the conversation natural and collect the remaining details. "
                f"Instruction: {guidance_text}"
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


# ─── Tool 2: Get Ticket Status — calls client's FM /getWOHistory endpoint ─────

@router.post(
    "/get-ticket-status",
    response_model=ClientTicketStatusResponse,
    summary="Fetch work order history from client's FM system by complaint number",
)
async def webhook_get_ticket_status(
    request: ClientTicketStatusRequest,
    http_request: Request,
    db: Session = Depends(get_db),
):
    """
    Accepts complaint_no (or ticket_id) and fetches the work order history
    from the client's FM system via POST /askmeapi/getWOHistory.

    Request body:  { "ticket_id": "<complaint number>" }
    Returns:       found, summary (voice-ready sentence), and individual fields.

    Credentials (base_url, jwt_token, userid) are resolved from the User
    record in the DB — same pattern as /create-ticket.
    """
    complaint_no = request.get_complaint_no()
    logger.info(f"[TOOL CALL] get_ticket_status | complaint_no={complaint_no}")

    # ── Resolve User from header (user_id sent by ElevenLabs as dynamic variable) ──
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
        logger.warning(f"[TOOL] User not found by header — trying fallback (complaint agent) | header={user_id_header}")
        user = db.query(User).filter(User.agent_type == "complaint").first()

    if not user:
        logger.error("[TOOL] No user found in DB — cannot fetch FM credentials")
        raise HTTPException(status_code=404, detail="User not found. Cannot fetch ticket status.")

    if not user.base_url or not user.jwt_token:
        logger.error(f"[TOOL] User has no FM credentials | user_id={user.id}")
        raise HTTPException(status_code=400, detail="FM credentials not configured for this user.")

    try:
        result = await check_client_ticket_status(request, user)
        logger.info(
            f"[TOOL RESULT] get_ticket_status | "
            f"complaint_no={complaint_no} | found={result.found}"
        )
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
    logger.info(f"[IDENTITY] Incoming headers: { {k: v for k, v in headers.items()} }")
    logger.info(f"[IDENTITY] Incoming body fields: user_id={body.user_id} | userId={body.userId} | user_name={body.user_name} | userName={body.userName}")
    search_id = headers.get("user_id") or body.user_id or body.userId
    logger.info(f"[IDENTITY] Resolved search_id='{search_id}' | source={'header' if headers.get('user_id') else 'body' if (body.user_id or body.userId) else 'NONE — will fallback'}")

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
        if not resolved_user_id or str(resolved_user_id) == "1" or str(resolved_user_id).lower() == "none":
            logger.debug("Enforcing guest user_id='1' for 8001 compatibility.")
            resolved_user_id = "1"
        if not resolved_name or resolved_name.lower() == "guest" or resolved_name.lower() == "none":
            resolved_name = "poc"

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
async def webhook_get_locations(request: GetLocationsRequest, db: Session = Depends(get_db)):
    """
    Called by the frontend BEFORE starting an ElevenLabs session.

    Flow:
      1. Frontend passes sub_user_id from URL param.
      2. Calls POST /askmeapi/complaintSelect → buildings, floors, spots
      3. Calls POST /askmeapi/requestDetails → complaint types, natures, divisions
      4. Fetches last 3 interaction summaries from local DB.
      5. Returns combined context string as dynamic variable for the agent.

    If sub_user_id is missing or both API calls fail → returns empty location_context
    so the agent falls back to asking the caller for location freely.
    """
    logger.info(f"[TOOL CALL] get_locations | sub_user_id={request.sub_user_id}")

    if not request.sub_user_id or not request.sub_user_id.strip():
        logger.warning("[GET LOCATIONS] sub_user_id is empty — returning empty context")
        return {"location_context": ""}

    try:
        location_context, user_name, user_email, last_issue = await get_locations_for_user(
            sub_user_id=request.sub_user_id.strip(),
            fm_url=request.fm_url,
            fm_auth_token=request.fm_auth_token,
            fm_userid_header=request.fm_userid_header,
            db=db
        )
        logger.info(
            f"[TOOL RESULT] get_locations | sub_user_id={request.sub_user_id} | "
            f"context_length={len(location_context)} | user_name={user_name} | user_email={user_email} | last_issue={last_issue}"
        )
        return {
            "location_context": location_context,
            "user_name": user_name,
            "user_email": user_email,
            "last_issue": last_issue
        }

    except Exception as e:
        logger.error(f"[TOOL ERROR] get_locations failed | sub_user_id={request.sub_user_id} | error={str(e)}")
        return {"location_context": "", "user_name": "User", "user_email": "", "last_issue": ""}
    
# ─── Tool 5: End Conversation ─────────────────────────────────────────────────

@router.post(
    "/register-session",
    tags=["Webhook — ElevenLabs Tool Calls"],
)
async def register_session(http_request: Request):
    """
    Called by the frontend right after onConnect fires.
    Stores user_id → conversation_id so end_conversation can find it.
    """
    try:
        body = await http_request.json()
    except Exception:
        body = {}
    user_id = body.get("user_id", "")
    conversation_id = body.get("conversation_id", "")
    if user_id and conversation_id:
        active_sessions[user_id] = conversation_id
        logger.info(f"[SESSION] Registered | user_id={user_id} | conversation_id={conversation_id}")
    return {"ok": True}


@router.post(
    "/end-conversation",
    tags=["Webhook — ElevenLabs Tool Calls"],
)
async def webhook_end_conversation(http_request: Request):
    """
    Called by the ElevenLabs agent when it detects end-of-conversation intent.
    Stores a signal so the frontend can poll and cut the WebSocket call cleanly.
    end_call=True is also returned for Twilio/SIP compatibility.
    """
    try:
        body = await http_request.json()
    except Exception:
        body = {}

    reason = body.get("reason", "unknown")
    conversation_id = body.get("conversation_id", "")
    user_id = body.get("user_id", "")

    # ✅ Fallback: resolve conversation_id from active_sessions using user_id
    if not conversation_id and user_id:
        conversation_id = active_sessions.get(user_id, "")
        if conversation_id:
            logger.info(f"[END SIGNAL] Resolved via user_id | user_id={user_id} | conversation_id={conversation_id}")

    logger.info(
        f"[TOOL CALL] end_conversation | "
        f"reason={reason} | conversation_id={conversation_id}"
    )

    if conversation_id:
        end_call_signals[conversation_id] = True
        logger.info(f"[END SIGNAL] Stored | conversation_id={conversation_id}")
    else:
        logger.warning("[END SIGNAL] No conversation_id received — frontend poll will not fire")

    return {
        "result": "Thank you for calling. Have a great day! Goodbye.",
        "end_call": True
    }


# ─── Poll Endpoint: Frontend checks this every second ─────────────────────────

@router.get(
    "/end-signal/{conversation_id}",
    tags=["Webhook — ElevenLabs Tool Calls"],
)
async def get_end_signal(conversation_id: str):
    """
    Frontend polls this every 1 second during an active call.
    Returns should_end=True once when agent has triggered end_conversation.
    Signal is cleared after first read so it only fires once.
    """
    should_end = end_call_signals.pop(conversation_id, False)
    if should_end:
        logger.info(f"[END SIGNAL] Consumed by frontend | conversation_id={conversation_id}")
    return {"should_end": should_end}

@router.post(
    "/set-listing-state",
    response_model=SetListingStateResponse,
    tags=["Webhook — ElevenLabs Tool Calls"],
)
async def webhook_set_listing_state(request: SetListingStateRequest):
    """
    Called by the agent before listing buildings.
    If is_listing is true, it sleeps for 1 second to provide a natural pause.
    """
    import asyncio
    
    conv_id = request.conversation_id
    if not conv_id and request.user_id:
        conv_id = active_sessions.get(request.user_id, "")
        
    logger.info(f"[TOOL CALL] set_listing_state | is_listing={request.is_listing} | conversation_id={conv_id}")
    
    if request.is_listing:
        logger.info("[TOOL] Pausing for 2.0 seconds...")
        if conv_id:
            listing_signals[conv_id] = True
        await asyncio.sleep(2.0)
    else:
        if conv_id:
            listing_signals[conv_id] = False
    
    return SetListingStateResponse(
        success=True,
        message="Listing state updated."
    )

@router.get("/listing-signal/{conversation_id}", tags=["Webhook — Frontend Polling"])
async def get_listing_signal(conversation_id: str):
    """
    Called by the frontend to see if the agent is currently listing buildings.
    """
    is_listing = listing_signals.get(conversation_id, False)
    # Optional: clear it after read if it's a one-shot signal, 
    # but here we keep it until set to False by the tool or session ends.
    return {"is_listing": is_listing}