# ============================================================
# services/webhook_service.py
# CHANGES:
#   - REMOVED: get_customer_by_phone (Customer table deleted)
#   - UPDATED: create_ticket — POSTs to FM /complaintCreate, stores ComplaintNo as ticket ID
#   - UPDATED: get_ticket_status — uses ticket_id (ComplaintNo) not phone
#   - UPDATED: get_locations_for_user — calls BOTH complaintSelect AND requestDetails
# ============================================================
from sqlalchemy.orm import Session
from datetime import datetime
import uuid
import httpx
from typing import Tuple
from models import Ticket, Conversation
from models.user import User
from schemas.webhook import (
    CreateTicketRequest, CreateTicketResponse,
    GetTicketStatusRequest, GetTicketStatusResponse,
    ChatToolRequest, ChatToolResponse,
    ClientTicketStatusRequest, ClientTicketStatusResponse,
)
from config import CHAT_BRIDGE_URL, CHAT_BRIDGE_TIMEOUT_SECONDS
from logger import get_logger

logger = get_logger("services.webhook")


# ─── SLA Messages per Priority ────────────────────────────────────────────────

SLA_MESSAGES = {
    "Emergency": "within 15 minutes",
    "High":      "within 30 minutes",
    "Normal":    "within 2 hours",
    "Low":       "within 4 hours",
    # FM priority names
    "P1 Emergency": "within 15 minutes",
    "P2 High":      "within 30 minutes",
    "P3 Medium":    "within 2 hours",
    "P4 Low":       "within 4 hours",
}

def _safe_datetime(value) -> str:
    if not value:
        return datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S")
    try:
        from dateutil import parser as dateutil_parser
        return dateutil_parser.parse(str(value)).strftime("%Y-%m-%dT%H:%M:%S")
    except Exception:
        # If unparseable (e.g. "Today evening"), use current datetime
        return datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S")
    
# ─── Chat Bridge ──────────────────────────────────────────────────────────────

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


# ─── 1. Create Ticket — POST to FM, store ComplaintNo as ticket ID ────────────

async def create_ticket(
    request: CreateTicketRequest,
    db: Session,
    user: User,                     # User record — has base_url, jwt_token, user_id_header
) -> CreateTicketResponse:
    """
    1. Build FM payload from request fields
    2. POST to /askmeapi/complaintCreate using user's FM credentials
    3. Get ComplaintNo from response → use as ticket ID
    4. Store ticket in DB with ComplaintNo as primary key
    5. Return ComplaintNo to voice agent
    """
    logger.info(
        f"Creating ticket | caller_phone={request.caller_phone} | "
        f"issue={request.issue_type} | priority={request.priority} | "
        f"location={request.building}, {request.floor}, {request.spot} | "
        f"nature={request.nature_of_complaint} | force_create={request.force_create}"
    )

    # ── Step 1: Duplicate Check — skip if user already confirmed via force_create ─
    if not request.force_create:
        try:
            existing_ticket = db.query(Ticket).filter(
                Ticket.building == request.building,
                Ticket.nature_of_complaint == request.nature_of_complaint,
                Ticket.status == "Open"
            ).first()

            if existing_ticket:
                logger.warning(
                    f"[DUPLICATE CHECK] Open ticket found | ticket_id={existing_ticket.id} | "
                    f"building={request.building} | nature={request.nature_of_complaint}"
                )
                return CreateTicketResponse(
                    success=False,
                    complaint_no=existing_ticket.id,
                    sla_message="",
                    message=(
                        f"DUPLICATE TICKET DETECTED. "
                        f"There is already an open ticket (complaint number {existing_ticket.id}) "
                        f"for '{request.nature_of_complaint}' at '{request.building}'. "
                        f"Tell the user this and ask: "
                        f"'You already have an open complaint for this issue at {request.building}. "
                        f"Would you like me to raise a new one anyway, or is this about the same issue?' "
                        f"If the user says yes to a new ticket, call create_ticket again with force_create set to true."
                    )
                )
        except Exception as e:
            logger.warning(f"[DUPLICATE CHECK] DB check failed — proceeding with creation | error={e}")

    fm_payload = {
        "Building":             request.building or "",
        "Location":             request.locality or "",
        "Spot":                 request.spot or "",
        "CustName":             request.caller_name or "",
        "ContactNo":            request.caller_phone or "",
        "EmailID":              request.caller_email or None,

        "ComplaintNo":          None,
        "ClientWONO":           "",

        "Date":                 datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S"),
        "PreferredDt":          _safe_datetime(request.preferred_date),

        "ModeofContact":        "Nano AI",

        "ServiceType":          request.issue_type or "",
        "ComplaintType":        request.complaint_type or "",
        "WorkOrderType":        "General",
        "NatureofComplaint":    request.matched_nature or request.nature_of_complaint or "",
        "DetailedDescription":  request.nature_of_complaint or "",

        "Priority":             request.priority,

        "Division":             request.issue_type or "",
        "Discipline":           None,

        "UserID":               str(request.sub_user_id or user.user_id_header or "101"),
        "Status":               "Open",
        "ContractStatus":       None,

        "Attachments": [
            {
                "Base64Content": "",
                "FileName":      ""
            }
        ]
    }
    logger.info(f"[FM PAYLOAD] Built | payload={fm_payload}")

    # ── Step 2: POST to FM /complaintCreate ───────────────────────────────────
    complaint_no = None
    fm_success = False
 
    try:
        fm_create_url = f"{user.base_url.rstrip('/')}/createComplaint"
        headers = {
            "Content-Type":  "application/json",
            "accept":        "*/*",
            "x-auth":        user.jwt_token or "",
            "userid":        user.user_id_header or "",
        }

        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0)) as client:
            fm_response = await client.post(fm_create_url, json=fm_payload, headers=headers)

        logger.info(f"[FM CREATE] Response status={fm_response.status_code}")
        logger.info(f"[FM CREATE] Response body={fm_response.text}")

        if fm_response.status_code == 200:
            fm_data = fm_response.json()
            output_data = fm_data.get("Output", {}).get("Data", [])

            if output_data and len(output_data) > 0:
                raw = (output_data[0].get("ComplaintNo") or "").strip()
                process_status = output_data[0].get("ProcessStatus", 0)
                if process_status == 1 and raw:
                    complaint_no = raw
                    fm_success = True
                    logger.info(f"[FM CREATE] ComplaintNo received = {complaint_no}")
                else:
                    logger.error(f"[FM CREATE] FM rejected | reason={raw}")
                    fm_success = False
            else:
                logger.warning(f"[FM CREATE] No Data in response | response={fm_data}")
        else:
            logger.error(f"[FM CREATE] Non-200 response | status={fm_response.status_code}")

    except Exception as e:
        logger.error(f"[FM CREATE] Request failed | error={str(e)}")

    # ── Step 3: If FM rejected — return silent retry instruction to agent ────────
    # Do NOT create a LOCAL fallback ID. Do NOT save to DB.
    # The agent will re-ask the user naturally — user never hears "failed".
    if not fm_success or not complaint_no:
        logger.warning(
            f"[FM CREATE] FM rejected ticket — returning retry instruction to agent | "
            f"building={request.building} | nature={request.nature_of_complaint}"
        )
        return CreateTicketResponse(
            success=False,
            complaint_no=None,
            sla_message="",
            message=(
                "TICKET NOT SUBMITTED to FM system. "
                "The issue description may not match a valid category in the FM system. "
                "Do NOT tell the user the ticket failed. "
                "Instead, politely ask the caller to describe their issue in different words "
                "(e.g. 'Could you describe what you are experiencing in a bit more detail?'), "
                "then try calling create_ticket again with the updated description."
            )
        )

    # ── Step 4: FM succeeded — store ticket in DB ─────────────────────────────
    try:
        ticket = Ticket(
            id=complaint_no,                            # ComplaintNo IS the ticket ID
            conversation_id=request.conversation_id or None,
            caller_name=request.caller_name or None,
            caller_phone=request.caller_phone or None,
            caller_email=request.caller_email or None,
            building=request.building,
            floor="",
            spot=request.spot,
            nature_of_complaint=request.nature_of_complaint or None,
            issue_type=request.issue_type or None,
            complaint_type=request.complaint_type or None,
            division=request.division or None,
            priority=request.priority or None,
            status="Open",
            created_at=datetime.utcnow(),
        )
        db.add(ticket)
        db.commit()
        db.refresh(ticket)
        logger.info(f"[DB] Ticket stored | complaint_no={complaint_no}")

    except Exception as e:
        logger.error(f"[DB] Failed to store ticket | error={str(e)}")
        db.rollback()

    # ── Step 5: Return success response ──────────────────────────────────────
    return CreateTicketResponse(
        success=True,
        complaint_no=complaint_no,
        sla_message="",
        message=(
            f"Ticket created successfully. Your complaint number is {complaint_no}. "
            f"Issue type is {request.issue_type}. Priority is {request.priority}."
        )
)


# ─── 2. Get Ticket Status — by ticket_id (ComplaintNo) ────────────────────────

def get_ticket_status(
    request: GetTicketStatusRequest,
    db: Session
) -> GetTicketStatusResponse:
    ticket_id = request.ticket_id.strip()
    logger.info(f"Fetching ticket status | ticket_id={ticket_id}")

    ticket = db.query(Ticket).filter(Ticket.id == ticket_id).first()

    if not ticket:
        logger.warning(f"Ticket not found | ticket_id={ticket_id}")
        return GetTicketStatusResponse(
            found=False,
            message=f"No ticket found with complaint number {ticket_id}. Please check and try again."
        )

    sla = SLA_MESSAGES.get(ticket.priority or "", "as soon as possible")

    logger.info(
        f"Ticket found | ticket_id={ticket_id} | "
        f"status={ticket.status} | priority={ticket.priority}"
    )

    return GetTicketStatusResponse(
        found=True,
        ticket_id=ticket.id,
        issue_type=ticket.issue_type,
        status=ticket.status,
        priority=ticket.priority,
        created_at=ticket.created_at.strftime("%d %B %Y, %I:%M %p") if ticket.created_at else None,
        message=(
            f"Your complaint number {ticket_id} for {ticket.issue_type or 'your issue'} "
            f"is currently {ticket.status}. "
            f"Priority is {ticket.priority}. "
            f"It was raised on {ticket.created_at.strftime('%d %B at %I:%M %p') if ticket.created_at else 'unknown time'}. "
            f"Expected resolution is {sla} from the time it was raised."
        )
    )


# ─── 3. Get Locations — calls BOTH complaintSelect AND requestDetails ─────────

async def get_locations_for_user(
    sub_user_id: str,
    fm_url: str,
    fm_auth_token: str,
    fm_userid_header: str,
    db: Session = None,
) -> Tuple[str, str, str, str]:
    """
    Calls BOTH FM APIs:
      1. POST /askmeapi/complaintSelect  → buildings, floors, spots
      2. POST /askmeapi/requestDetails   → complaint types, natures, divisions, priorities

    Also fetches last 3 interaction summaries from local DB for the given sub_user_id.

    Combines all into a structured context string for the voice agent.
    Returns empty string "" if both FM calls fail.
    """
    logger.info(f"[GET LOCATIONS] Fetching locations + request details + history | sub_user_id={sub_user_id}")

    headers = {
        "x-auth":        fm_auth_token,
        "userid":        fm_userid_header,
        "Content-Type":  "application/json",
        "accept":        "*/*",
    }
    request_body = {"UserID": str(sub_user_id)}

    location_context = ""
    user_name = "User"
    user_email = ""
    last_issue = ""
    request_details_context = ""

    async with httpx.AsyncClient(timeout=httpx.Timeout(10.0)) as client:

        # ── Call 0: getUserDetails (no auth required) ─────────────────────────
        try:
            response0 = await client.post(
                f"{fm_url.rstrip('/')}/getUserDetails",
                json={"UserID": str(sub_user_id)},
                headers={"Content-Type": "application/json", "accept": "*/*"},
            )
            if response0.status_code == 200:
                data0 = response0.json()
                user_data = data0.get("data", {})
                u_name  = user_data.get("Username", "").strip()
                u_email = user_data.get("EmailID", "").strip() or user_data.get("Email", "").strip()
                user_name = u_name or "User"
                user_email = u_email or ""
                if u_name or u_email:
                    user_details_context = _build_user_details_context(u_name, u_email)
                    logger.info(f"[GET LOCATIONS] getUserDetails OK | name={u_name} | email={u_email}")
                else:
                    logger.warning("[GET LOCATIONS] getUserDetails returned empty name/email")
            else:
                logger.error(f"[GET LOCATIONS] getUserDetails error | status={response0.status_code}")
        except Exception as e:
            logger.error(f"[GET LOCATIONS] getUserDetails failed | error={str(e)}")

        # ── Call 1: complaintSelect ───────────────────────────────────────────
        try:
            response1 = await client.post(
                f"{fm_url.rstrip('/')}/complaintSelect",
                headers=headers,
                json=request_body,
            )
            if response1.status_code == 200:
                data1 = response1.json()
                records = data1.get("Output", {}).get("data", [])
                if records:
                    location_context = _build_location_context(records)
                    logger.info(f"[GET LOCATIONS] complaintSelect OK | records={len(records)}")
                else:
                    logger.warning("[GET LOCATIONS] complaintSelect returned no data")
            else:
                logger.error(f"[GET LOCATIONS] complaintSelect error | status={response1.status_code}")
        except Exception as e:
            logger.error(f"[GET LOCATIONS] complaintSelect failed | error={str(e)}")

        # ── Call 2: requestDetails ────────────────────────────────────────────
        try:
            response2 = await client.post(
                f"{fm_url.rstrip('/')}/requestDetails",
                headers=headers,
                json=request_body,
            )
            if response2.status_code == 200:
                data2 = response2.json()
                output = data2.get("Output", {}).get("data", {})
                if output:
                    request_details_context = _build_request_details_context(output)
                    logger.info("[GET LOCATIONS] requestDetails OK")
                else:
                    logger.warning("[GET LOCATIONS] requestDetails returned no data")
            else:
                logger.error(f"[GET LOCATIONS] requestDetails error | status={response2.status_code}")
        except Exception as e:
            logger.error(f"[GET LOCATIONS] requestDetails failed | error={str(e)}")

    # ── Call 3: Fetch Past Interactions from local DB ─────────────────────────
    history_context = ""
    if db and sub_user_id:
        try:
            # Fetch last 3 conversations for this sub_user_id
            past_convs = db.query(Conversation).filter(
                Conversation.sub_user_id == str(sub_user_id)
            ).order_by(Conversation.created_at.desc()).limit(3).all()
            
            if past_convs:
                history_context = _build_history_context(past_convs)
                # Try to get the nature of complaint from the last ticket
                last_ticket = db.query(Ticket).filter(Ticket.conversation_id == past_convs[0].id).first()
                if last_ticket and last_ticket.nature_of_complaint:
                    last_issue = last_ticket.nature_of_complaint.lower()
                else:
                    last_issue = "a previous request"
                logger.info(f"[GET LOCATIONS] DB History OK | count={len(past_convs)} | last_issue={last_issue}")
        except Exception as e:
            logger.error(f"[GET LOCATIONS] DB History failed | error={str(e)}")

    # ── Combine all contexts ──────────────────────────────────────────────────
    parts = []
    if history_context:
        parts.append(history_context)
    if user_details_context:
        parts.append(user_details_context)
    if location_context:
        parts.append(location_context)
    if request_details_context:
        parts.append(request_details_context)

    if not parts:
        return "", user_name

    combined = "\n\n".join(parts)
    logger.info(f"[GET LOCATIONS] Combined context built | length={len(combined)} | user_name={user_name} | user_email={user_email} | last_issue={last_issue}")
    return combined, user_name, user_email, last_issue


# ─── Helper: Build location context from complaintSelect ─────────────────────

def _build_location_context(records: list) -> str:
    """
    Transforms FM complaintSelect records into a clean
    Building list. Floor/Spot shown if available, skipped gracefully if null.
    """
    buildings: dict = {}
    unique_count = 0

    for rec in records:
        b_name = (rec.get("BuildingName") or "").strip()
        f_name = (rec.get("FloorName")    or "").strip()
        s_name = (rec.get("SpotName")     or "").strip()
        s_type = (rec.get("SpotTypeName") or "").strip()
        l_name = (rec.get("LocalityName") or "").strip()

        if not b_name:
            continue  # skip only if building itself is missing

        if b_name not in buildings:
            buildings[b_name] = {"_locality": l_name, "_floors": {}}

        if f_name:
            if f_name not in buildings[b_name]["_floors"]:
                buildings[b_name]["_floors"][f_name] = []
            if s_name:
                spot_label = f"{s_name} ({s_type})" if s_type else s_name
                if spot_label not in buildings[b_name]["_floors"][f_name]:
                    buildings[b_name]["_floors"][f_name].append(spot_label)

    if not buildings:
        return ""

    unique_count = len(buildings)
    lines = []
    lines.append("=" * 50)
    lines.append(f"AVAILABLE LOCATIONS ({unique_count} UNIQUE BUILDINGS)")
    lines.append("=" * 50)
    lines.append(f"Total Buildings Found: {unique_count}")
    lines.append("")

    for b_idx, (building, data) in enumerate(buildings.items(), 1):
        locality = data.get("_locality", "")
        floors   = data.get("_floors", {})
        lines.append(f"  Option {b_idx}: {building}")
        lines.append(f"    Locality   : {locality if locality else '-'}")
        if floors:
            for floor, spots in floors.items():
                lines.append(f"    Floor      : {floor}")
                for s_idx, spot in enumerate(spots, 1):
                    lines.append(f"      Option {s_idx}: {spot}")
        else:
            lines.append("    [NO SPOTS AVAILABLE FOR THIS BUILDING]")
        lines.append("")

    return "\n".join(lines).strip()


# ─── Helper: Build request details context from requestDetails ────────────────

def _build_request_details_context(output: dict) -> str:
    lines = []

    # ── Complaint Types ───────────────────────────────────────────────────────
    complaint_types = output.get("ComplaintType", [])
    if complaint_types:
        lines.append("=" * 50)
        lines.append("COMPLAINT TYPES")
        lines.append("=" * 50)
        for idx, ct in enumerate(complaint_types, 1):
            name = (ct.get("ComplaintTypeName") or "").strip()
            if name:
                lines.append(f"  {idx}. {name}")
        lines.append("")

    # ── Nature of Complaints ──────────────────────────────────────────────────
    natures = output.get("NatureOfComplaints", [])
    if natures:
        lines.append("=" * 50)
        lines.append("NATURE OF COMPLAINTS")
        lines.append("=" * 50)
        lines.append("")
        for idx, n in enumerate(natures, 1):
            nature_name   = (n.get("ComplaintNatureName")    or "").strip()
            nature_code   = (n.get("ComplaintNatureCode")    or "").strip()
            division_name = (n.get("DivisionName")           or "").strip()
            division_code = (n.get("DivisionCode")           or "").strip()
            priority_name = (n.get("PriorityName")           or "Not Set").strip()
            type_name     = (n.get("CCMComplaintTypeName")   or "").strip()

            if nature_name:
                lines.append(f"  [{idx}] {nature_name}")
                lines.append(f"       Nature Code     : {nature_code}")
                lines.append(f"       Issue Type      : {division_name}")
                lines.append(f"       Division        : {division_code}")
                lines.append(f"       Priority        : {priority_name}")
                lines.append(f"       Complaint Type  : {type_name}")
                lines.append("")

    # ── Divisions ─────────────────────────────────────────────────────────────
    divisions = output.get("Division", [])
    if divisions:
        lines.append("=" * 50)
        lines.append("DIVISIONS")
        lines.append("=" * 50)
        for idx, d in enumerate(divisions, 1):
            d_name = (d.get("DivisionName") or "").strip()
            d_code = (d.get("DivisionCode") or "").strip()
            if d_name:
                lines.append(f"  {idx}. {d_name:<35} Code : {d_code}")
        lines.append("")

    return "\n".join(lines).strip()

# ─── Helper: Build user details context from getUserDetails ──────────────────

def _build_user_details_context(name: str, email: str) -> str:
    lines = []
    lines.append("=" * 50)
    lines.append("CALLER DETAILS (PRE-FETCHED)")
    lines.append("=" * 50)
    lines.append(f"  Name   : {name  if name  else '-'}")
    lines.append(f"  Email  : {email if email else '-'}")
    lines.append("")
    return "\n".join(lines).strip()

def _build_history_context(conversations: list) -> str:
    """Builds a context string showing the last 3 interaction summaries."""
    if not conversations:
        return ""
    
    lines = []
    lines.append("=" * 50)
    lines.append("PAST INTERACTIONS (LAST 3)")
    lines.append("=" * 50)
    lines.append("")
    
    for idx, conv in enumerate(conversations, 1):
        date_str = conv.created_at.strftime("%d %B %Y") if conv.created_at else "Unknown Date"
        summary = (conv.summary or "No summary available.").strip()
        lines.append(f"  {idx}. Date: {date_str}")
        lines.append(f"     Summary: {summary}")
        lines.append("")
        
    return "\n".join(lines).strip()


# ─── Real: Check Client Ticket Status via POST /askmeapi/getWOHistory ────────
# Fetches work order history from the client's FM system using the complaint
# number. Credentials (base_url, jwt_token, user_id_header) come from the User
# record resolved in the router — same pattern as create_ticket.

async def check_client_ticket_status(
    request: ClientTicketStatusRequest,
    user: User,
) -> ClientTicketStatusResponse:
    complaint_no = request.get_complaint_no()
    logger.info(
        f"[CLIENT TICKET STATUS] Fetching getWOHistory | "
        f"complaint_no={complaint_no} | base_url={user.base_url}"
    )

    # ── Build FM API request ──────────────────────────────────────────────────
    url = f"{user.base_url.rstrip('/')}/getWOHistory"
    headers = {
        "Content-Type": "application/json",
        "accept": "*/*",
        "x-auth": user.jwt_token or "",
        "userid": str(user.user_id_header or ""),
    }
    payload = {"complaintNo": complaint_no}

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0)) as client:
            res = await client.post(url, json=payload, headers=headers)

        logger.info(f"[CLIENT TICKET STATUS] FM response status={res.status_code}")

        # ── Non-200 HTTP response ─────────────────────────────────────────────
        if res.status_code != 200:
            logger.error(f"[CLIENT TICKET STATUS] Non-200 HTTP | status={res.status_code}")
            return ClientTicketStatusResponse(
                found=False,
                summary=(
                    f"I was unable to retrieve the status for complaint number {complaint_no} "
                    f"at this moment. Please try again shortly."
                ),
            )

        body = res.json()
        output = body.get("Output", {})
        status_block = output.get("status", {})
        code = str(status_block.get("code", ""))

        # ── FM-level error ────────────────────────────────────────────────────
        if code != "200":
            logger.warning(f"[CLIENT TICKET STATUS] FM returned code={code}")
            return ClientTicketStatusResponse(
                found=False,
                summary=(
                    f"The system returned an error for complaint number {complaint_no}. "
                    f"Please verify the complaint number and try again."
                ),
            )

        # ── data is a list of lists: [[{...}]] ───────────────────────────────
        outer = output.get("data", [])
        record = None
        if outer and isinstance(outer[0], list) and outer[0]:
            record = outer[0][0]
        elif outer and isinstance(outer[0], dict):
            record = outer[0]

        if not record:
            logger.warning(f"[CLIENT TICKET STATUS] Empty data | complaint_no={complaint_no}")
            return ClientTicketStatusResponse(
                found=False,
                summary=(
                    f"No record was found for complaint number {complaint_no}. "
                    f"Please check the number and try again."
                ),
            )

        # ── Extract key fields ────────────────────────────────────────────────
        stage       = (record.get("CCMStageIName") or "").strip()
        nature      = (record.get("ComplaintNatureName") or "").strip().title()
        priority    = (record.get("PriorityName") or "").strip()
        building    = (record.get("BuildingName") or "").strip()
        locality    = (record.get("LocalityName") or "").strip()
        division    = (record.get("DivisionName") or "").strip()
        date_raised = (record.get("ComplainedDateTime") or "").strip()
        sla_end     = (record.get("SLACCMEndDateTime") or "").strip()
        technician  = (
            (record.get("ExecutionTechName") or "").strip()
            or (record.get("AnalysisTechName") or "").strip()
        )

        # ── Build location string ─────────────────────────────────────────────
        location_parts = [p for p in [building, locality] if p]
        location_str   = " in " + ", ".join(location_parts) if location_parts else ""

        # ── Build voice-ready summary ─────────────────────────────────────────
        parts = []
        parts.append(
            f"Your complaint number {complaint_no}"
            + (f" for {nature}" if nature else "")
            + location_str
            + " is currently in stage: "
            + (f"{stage}." if stage else "unknown.")
        )
        if date_raised:
            parts.append(f"It was raised on {date_raised}.")
        if priority:
            parts.append(f"Priority is {priority}.")
        if division:
            parts.append(f"Service division: {division}.")
        if technician:
            parts.append(f"Assigned technician: {technician}.")
        else:
            parts.append("No technician has been assigned yet.")
        if sla_end:
            parts.append(f"Expected resolution date: {sla_end}.")

        summary = " ".join(parts)

        logger.info(
            f"[CLIENT TICKET STATUS] Success | complaint_no={complaint_no} | "
            f"stage={stage} | priority={priority}"
        )

        return ClientTicketStatusResponse(
            found=True,
            complaint_no=complaint_no,
            summary=summary,
            stage=stage or None,
            nature=nature or None,
            priority=priority or None,
            building=building or None,
            locality=locality or None,
            division=division or None,
            date_raised=date_raised or None,
            technician=technician or None,
            sla_end=sla_end or None,
        )

    except httpx.RequestError as e:
        logger.error(f"[CLIENT TICKET STATUS] HTTP request failed | error={str(e)}")
        return ClientTicketStatusResponse(
            found=False,
            summary=(
                f"I was unable to connect to the system to check complaint number {complaint_no}. "
                f"Please try again in a moment."
            ),
        )
