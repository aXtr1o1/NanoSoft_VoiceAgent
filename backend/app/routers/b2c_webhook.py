# ============================================================
# routers/b2c_webhook.py
# NEW: Webhook endpoints for the B2C Service Provider voice agent.
#
# DESIGN: Each endpoint receives user_id (dynamic variable from ElevenLabs),
# looks up the tenant's User record, reads user.base_url as the B2C API URL,
# and passes it to the service layer. No hardcoded URLs.
#
# Prefix: /b2c-webhook
# Completely isolated from /webhook (complaint agent).
#
# Phase 1 endpoints:
#   POST /b2c-webhook/get-main-services
#   POST /b2c-webhook/get-sub-services
#   POST /b2c-webhook/get-sub-sub-services
#
# Phase 2 (save endpoints) — added once save flow is confirmed.
# ============================================================

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import get_db
from models.organization import Organization as User
from schemas.b2c_webhook import (
    GetMainServicesRequest, GetMainServicesResponse,
    GetSubServicesRequest, GetSubServicesResponse,
    GetSubSubServicesRequest, GetSubSubServicesResponse,
    SaveBookingRequest, SaveBookingResponse,
)
from services.b2c_webhook_service import (
    get_main_services,
    get_sub_services,
    get_sub_sub_services,
    save_booking,
)
from logger import get_logger

logger = get_logger("routers.b2c_webhook")

router = APIRouter(
    prefix="/b2c-webhook",
    tags=["B2C Webhook — Service Provider Agent Tool Calls"]
)


def _resolve_b2c_url(user_id: str | None, db: Session) -> str:
    """
    Looks up the tenant's B2C API base URL from the DB.

    The user.base_url field stores the B2C API endpoint for service_provider
    tenants (same field that complaint users use for their FM URL).

    Raises 400 if user_id missing, 404 if user not found,
    422 if base_url not configured for this tenant.
    """
    if not user_id:
        logger.warning("[B2C] Tool call received with no user_id")
        raise HTTPException(status_code=400, detail="user_id is required for B2C tool calls.")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        logger.warning(f"[B2C] User not found | user_id={user_id}")
        raise HTTPException(status_code=404, detail=f"User not found: {user_id}")

    if not user.base_url:
        logger.error(
            f"[B2C] Tenant has no base_url configured | user_id={user_id} | org_name={user.name}"
        )
        raise HTTPException(
            status_code=422,
            detail=(
                f"Service provider tenant '{user.name or user.id}' has no B2C API URL configured. "
                "Set base_url when registering the user."
            )
        )

    logger.debug(f"[B2C] Resolved B2C URL | user_id={user_id} | base_url={user.base_url}")
    return user.base_url


# ─── Tool 1: Get Main Services ────────────────────────────────────────────────

@router.post(
    "/get-main-services",
    response_model=GetMainServicesResponse,
    summary="Fetch all main service categories (called at call start)",
)
async def b2c_get_main_services(
    request: GetMainServicesRequest,
    db: Session = Depends(get_db)
):
    """
    Called by the B2C voice agent as its very first action when a call connects.

    Resolves the tenant's B2C API URL from user.base_url in the DB,
    then calls FPC15S3 to get all main service categories.
    Returns a clean list + spoken summary for the agent's opening introduction.
    """
    logger.info(
        f"[B2C TOOL] get_main_services | user_id={request.user_id} | "
        f"conversation_id={request.conversation_id}"
    )

    b2c_url = _resolve_b2c_url(request.user_id, db)

    try:
        result = await get_main_services(
            b2c_url=b2c_url,
            attempt=request.attempt or 1
        )
        logger.info(
            f"[B2C TOOL RESULT] get_main_services | "
            f"success={result.success} | count={len(result.services)} | attempt={request.attempt}"
        )
        return result
    except Exception as e:
        logger.error(f"[B2C TOOL ERROR] get_main_services | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch main services: {str(e)}")


# ─── Tool 2: Get Sub Services ─────────────────────────────────────────────────

@router.post(
    "/get-sub-services",
    response_model=GetSubServicesResponse,
    summary="Fetch sub services under the selected main service",
)
async def b2c_get_sub_services(
    request: GetSubServicesRequest,
    db: Session = Depends(get_db)
):
    """
    Called by the B2C voice agent after the caller selects a main service.

    Resolves tenant's B2C URL from DB, then fetches sub services from FPC15S3.
    """
    logger.info(
        f"[B2C TOOL] get_sub_services | main_id={request.main_service_id} | "
        f"name={request.main_service_name} | user_id={request.user_id}"
    )

    b2c_url = _resolve_b2c_url(request.user_id, db)

    try:
        result = await get_sub_services(
            b2c_url=b2c_url,
            main_service_id=request.main_service_id,
            main_service_name=request.main_service_name or "",
            attempt=request.attempt or 1
        )
        logger.info(
            f"[B2C TOOL RESULT] get_sub_services | "
            f"success={result.success} | count={len(result.services)} | attempt={request.attempt}"
        )
        return result
    except Exception as e:
        logger.error(f"[B2C TOOL ERROR] get_sub_services | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch sub services: {str(e)}")


# ─── Tool 3: Get Sub-Sub Services ─────────────────────────────────────────────

@router.post(
    "/get-sub-sub-services",
    response_model=GetSubSubServicesResponse,
    summary="Fetch specific service items with price range",
)
async def b2c_get_sub_sub_services(
    request: GetSubSubServicesRequest,
    db: Session = Depends(get_db)
):
    """
    Called by the B2C voice agent after the caller selects a sub service.

    Resolves tenant's B2C URL from DB, then fetches specific service items
    (with price ranges) from FPC15S3 using SSUBSERVICELIST type.
    """
    logger.info(
        f"[B2C TOOL] get_sub_sub_services | "
        f"main_id={request.main_service_id} | sub_id={request.sub_service_id} | "
        f"sub_name={request.sub_service_name} | user_id={request.user_id}"
    )

    b2c_url = _resolve_b2c_url(request.user_id, db)

    try:
        result = await get_sub_sub_services(
            b2c_url=b2c_url,
            main_service_id=request.main_service_id,
            sub_service_id=request.sub_service_id,
            sub_service_name=request.sub_service_name or "",
            attempt=request.attempt or 1
        )
        logger.info(
            f"[B2C TOOL RESULT] get_sub_sub_services | "
            f"success={result.success} | count={len(result.services)} | attempt={request.attempt}"
        )
        return result
    except Exception as e:
        logger.error(f"[B2C TOOL ERROR] get_sub_sub_services | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch sub-sub services: {str(e)}")


# ─── Tool 4: Save Booking ─────────────────────────────────────────────────────

@router.post(
    "/save-booking",
    response_model=SaveBookingResponse,
    summary="Save a confirmed booking (validate → save → SS details)",
)
async def b2c_save_booking(
    request: SaveBookingRequest,
    db: Session = Depends(get_db)
):
    """
    Called by the B2C voice agent after the caller verbally confirms the booking.

    Runs a 3-step chain:
      1. FP1517S2 — Validate date/time. If alert returned, returns it for the
         agent to relay to the caller (e.g. "Friday is a week-off").
      2. FP1517S1 — Saves the Track Request. Returns Track Request ID + SR No.
      3. FP1538S1 — Saves Sub-Sub Service details (only if sub_sub_service_id present).

    Returns:
      - success=True + sr_no + message (agent reads SR No to caller)
      - success=False + validation_failed=True + message (agent asks for new date/time)
    """
    logger.info(
        f"[B2C TOOL] save_booking | user_id={request.user_id} | "
        f"main_id={request.main_service_id} | sub_id={request.sub_service_id} | "
        f"ss_id={request.sub_sub_service_id} | date={request.scheduled_date} | "
        f"time={request.scheduled_time}"
    )

    b2c_url = _resolve_b2c_url(request.user_id, db)

    try:
        result = await save_booking(
            b2c_url=b2c_url,
            req=request,
            attempt=request.attempt or 1
        )
        logger.info(
            f"[B2C TOOL RESULT] save_booking | success={result.success} | "
            f"validation_failed={result.validation_failed} | sr_no={result.sr_no} | attempt={request.attempt}"
        )
        return result
    except Exception as e:
        logger.error(f"[B2C TOOL ERROR] save_booking | error={str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to save booking: {str(e)}")
