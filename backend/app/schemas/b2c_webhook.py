# ============================================================
# schemas/b2c_webhook.py
# NEW: Pydantic schemas for the B2C Service Provider agent tools.
#
# Tools covered:
#   - get_main_services    → list of main service categories
#   - get_sub_services     → list of sub services under a main service
#   - get_sub_sub_services → list of specific service items under sub service
#
# Save tools (BTCTrackRequestRegistry_Save, BTCTrackSSDetails_Save,
# BTCPromoDetails_Save, Get_SR_No) are out of scope for this phase.
# ============================================================

from pydantic import BaseModel
from typing import Optional, List


# ─── Shared item types ────────────────────────────────────────────────────────

class MainServiceItem(BaseModel):
    """A single main service category from BTCMainServiceID response."""
    id: int                       # BTCMainServiceIDPK
    name: str                     # BTCMainServServiceName  e.g. "Home Appliances"
    code: str                     # BTCMainServServiceCode  e.g. "HA"
    week_off: Optional[str] = None  # WeekOff               e.g. "Friday"


class SubServiceItem(BaseModel):
    """A single sub service under a main service from BTCSubServiceID response."""
    id: int                       # BTCSubServiceIDPK
    name: str                     # BTCSubServiceSubservice e.g. "Washing Machine"
    fixed_fee: Optional[float] = None  # BTCSubFixedFee


class SubSubServiceItem(BaseModel):
    """A specific service item with price range from SSUBSERVICELIST response."""
    id: int                       # BTCSSServiceIDPK
    name: str                     # BTCSSServiceName        e.g. "Repair"
    code: Optional[str] = None    # BTCSSServiceCode
    min_price: Optional[float] = None   # BTCSSEstminprice
    max_price: Optional[float] = None   # BTCSSEstmaxprice
    main_service_id: Optional[int] = None
    sub_service_id: Optional[int] = None


# ─── get_main_services ────────────────────────────────────────────────────────

class GetMainServicesRequest(BaseModel):
    """
    Called by ElevenLabs agent at the start of the conversation.
    No parameters needed — fetches all active main services.
    Dynamic variables (user_id, conversation_id) passed for identity tracking.
    attempt: incremented by the model on each retry (1=first call, 2=second, 3=third).
    """
    user_id: Optional[str] = None
    conversation_id: Optional[str] = None
    attempt: Optional[int] = 1  # 1-based retry counter passed by the model on retries


class GetMainServicesResponse(BaseModel):
    success: bool
    services: List[MainServiceItem] = []
    # Human-readable summary for the agent to read aloud
    summary: str = ""
    message: str = ""


# ─── get_sub_services ─────────────────────────────────────────────────────────

class GetSubServicesRequest(BaseModel):
    """
    Called after user selects a main service.
    Agent passes the selected main_service_id.
    attempt: incremented by the model on each retry (1=first call, 2=second, 3=third).
    """
    main_service_id: int          # BTCMainServiceIDPK selected by caller
    main_service_name: Optional[str] = None  # For logging/context
    user_id: Optional[str] = None
    conversation_id: Optional[str] = None
    attempt: Optional[int] = 1  # 1-based retry counter passed by the model on retries


class GetSubServicesResponse(BaseModel):
    success: bool
    main_service_id: int
    main_service_name: Optional[str] = None
    services: List[SubServiceItem] = []
    summary: str = ""
    message: str = ""


# ─── get_sub_sub_services ─────────────────────────────────────────────────────

class GetSubSubServicesRequest(BaseModel):
    """
    Called after user selects a sub service.
    Agent passes both main_service_id and sub_service_id.
    attempt: incremented by the model on each retry (1=first call, 2=second, 3=third).
    """
    main_service_id: int          # BTCMainServiceIDPK
    sub_service_id: int           # BTCSubServiceIDPK selected by caller
    sub_service_name: Optional[str] = None   # For logging/context
    user_id: Optional[str] = None
    conversation_id: Optional[str] = None
    attempt: Optional[int] = 1  # 1-based retry counter passed by the model on retries


# ─── get_sub_sub_services ─────────────────────────────────────────────────────

class GetSubSubServicesRequest(BaseModel):
    """
    Called after user selects a sub service.
    Agent passes both main_service_id and sub_service_id.
    attempt: incremented by the model on each retry (1=first call, 2=second, 3=third).
    """
    main_service_id: int          # BTCMainServiceIDPK
    sub_service_id: int           # BTCSubServiceIDPK selected by caller
    sub_service_name: Optional[str] = None   # For logging/context
    user_id: Optional[str] = None
    conversation_id: Optional[str] = None
    attempt: Optional[int] = 1  # 1-based retry counter passed by the model on retries


class GetSubSubServicesResponse(BaseModel):
    success: bool
    main_service_id: int
    sub_service_id: int
    sub_service_name: Optional[str] = None
    services: List[SubSubServiceItem] = []
    summary: str = ""
    message: str = ""


# ─── save_booking ──────────────────────────────────────────────────────────────

class SaveBookingRequest(BaseModel):
    """
    Called by the agent after the caller confirms the booking summary.

    The agent collects these fields during the conversation and passes them
    when the caller confirms. The backend then:
      1. Validates via FP1517S2
      2. Saves via FP1517S1  → gets Track Request ID
      3. If sub_sub_service_id present → saves SS details via FP1538S1
      4. Returns the SR No to the agent to read aloud to the caller.

    scheduled_date: YYYY-MM-DD  (e.g. "2026-06-14")
    scheduled_time: time range  (e.g. "09 AM to 11 AM")
    attempt: 1-based retry counter (1=first call, 2=second, 3=third).
    """
    main_service_id: int
    main_service_name: Optional[str] = None
    sub_service_id: Optional[int] = None
    sub_service_name: Optional[str] = None
    sub_sub_service_id: Optional[int] = None
    sub_sub_service_name: Optional[str] = None
    quantity: Optional[int] = None
    caller_name: Optional[str] = None
    caller_phone: Optional[str] = None
    scheduled_date: str           # YYYY-MM-DD — mandatory
    scheduled_time: str           # e.g. "09 AM to 11 AM" — mandatory
    comments: Optional[str] = None
    user_id: Optional[str] = None
    conversation_id: Optional[str] = None
    attempt: Optional[int] = 1   # 1-based retry counter passed by the model on retries


class SaveBookingResponse(BaseModel):
    success: bool
    # sr_no is the Service Request Number to read aloud to the caller
    sr_no: Optional[str] = None
    track_request_id: Optional[int] = None
    # message contains either the SR No confirmation or a validation alert
    message: str = ""
    # If validation failed, this flag tells the agent a new date/time is needed
    validation_failed: bool = False
