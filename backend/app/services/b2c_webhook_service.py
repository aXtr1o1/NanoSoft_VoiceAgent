# ============================================================
# services/b2c_webhook_service.py
# NEW: Service layer for the B2C Service Provider agent.
#
# DESIGN: The B2C API base URL is NOT hardcoded — it comes from
# the tenant's users.base_url field in the DB. This is passed in
# at call time by the router, which resolves the user from user_id.
#
# Calls the B2C API at {user.base_url}/FPC15S3/ to retrieve:
#   1. Main services      (BTCMainServiceID)
#   2. Sub services       (BTCSubServiceID)
#   3. Sub-sub services   (SSUBSERVICELIST)
#
# Save flow (Phase 2):
#   4. save_booking → FP1517S2 (validate) → FP1517S1 (save) → FP1538S1 (SS details)
# ============================================================

import httpx
from datetime import datetime
from config import B2C_TIMEOUT_SECONDS
from schemas.b2c_webhook import (
    GetMainServicesResponse,
    GetSubServicesResponse,
    GetSubSubServicesResponse,
    SaveBookingRequest,
    SaveBookingResponse,
    MainServiceItem,
    SubServiceItem,
    SubSubServiceItem,
)
from logger import get_logger

logger = get_logger("services.b2c_webhook")

B2C_TIMEOUT = httpx.Timeout(B2C_TIMEOUT_SECONDS)


def _b2c_endpoint(base_url: str) -> str:
    """Builds the FPC15S3 endpoint URL from the tenant's base_url."""
    return f"{base_url.rstrip('/')}/FPC15S3/"


# ─── 1. Get Main Services ─────────────────────────────────────────────────────

async def get_main_services(b2c_url: str) -> GetMainServicesResponse:
    """
    Fetches all active main service categories from the tenant's B2C system.

    b2c_url: comes from user.base_url in the DB — not hardcoded.

    B2C API body:
        {"data": {"p11": 1, "p12": 50, "p13": "BTCMainServiceID"}}
    """
    endpoint = _b2c_endpoint(b2c_url)
    logger.info(f"[B2C] Fetching main services | endpoint={endpoint}")

    payload = {
        "data": {
            "p11": 1,
            "p12": 50,
            "p13": "BTCMainServiceID"
        }
    }

    try:
        logger.info(f"[B2C PAYLOAD] get_main_services | url={endpoint} | payload={payload}")
        async with httpx.AsyncClient(timeout=B2C_TIMEOUT) as client:
            response = await client.post(endpoint, json=payload)

        logger.info(f"[B2C] get_main_services | status={response.status_code}")

        if response.status_code != 200:
            logger.error(f"[B2C] get_main_services failed | status={response.status_code}")
            return GetMainServicesResponse(
                success=False,
                message=f"Service catalog unavailable (HTTP {response.status_code}). Please try again shortly."
            )

        raw = response.json()
        records = raw.get("Output", {}).get("data", []) or raw.get("data", [])

        if not records:
            logger.warning("[B2C] get_main_services returned no records")
            return GetMainServicesResponse(
                success=False,
                message="No service categories found in the system right now."
            )

        items = []
        for rec in records:
            service_id = rec.get("BTCMainServiceIDPK")
            name = (rec.get("BTCMainServServiceName") or "").strip()
            code = (rec.get("BTCMainServServiceCode") or "").strip()
            week_off = (rec.get("WeekOff") or "").strip()
            if service_id and name:
                items.append(MainServiceItem(
                    id=service_id,
                    name=name,
                    code=code,
                    week_off=week_off or None
                ))

        logger.info(f"[B2C] get_main_services | parsed {len(items)} services")

        names = [item.name for item in items]
        if len(names) == 1:
            summary = f"We currently offer one service category: {names[0]}."
        else:
            summary = f"We offer {len(names)} service categories: {', '.join(names[:-1])}, and {names[-1]}."
        return GetMainServicesResponse(
            success=True,
            services=items,
            summary=summary,
            message=summary
        )

    except httpx.RequestError as e:
        logger.error(f"[B2C] get_main_services request error | error={str(e)}")
        return GetMainServicesResponse(
            success=False,
            message="Unable to reach the service system. Please try again in a moment."
        )


# ─── 2. Get Sub Services ──────────────────────────────────────────────────────

async def get_sub_services(
    b2c_url: str,
    main_service_id: int,
    main_service_name: str = ""
) -> GetSubServicesResponse:
    """
    Fetches sub services under a given main service.
    b2c_url: from user.base_url in DB.

    B2C API body:
        {"data": {"p1": <main_id>, "p11": 1, "p12": 50, "p13": "BTCSubServiceID"}}
    """
    endpoint = _b2c_endpoint(b2c_url)
    logger.info(f"[B2C] Fetching sub services | endpoint={endpoint} | main_id={main_service_id}")

    payload = {
        "data": {
            "p1": main_service_id,
            "p11": 1,
            "p12": 50,
            "p13": "BTCSubServiceID"
        }
    }

    try:
        logger.info(f"[B2C PAYLOAD] get_sub_services | url={endpoint} | payload={payload}")
        async with httpx.AsyncClient(timeout=B2C_TIMEOUT) as client:
            response = await client.post(endpoint, json=payload)

        logger.info(f"[B2C] get_sub_services | status={response.status_code}")

        if response.status_code != 200:
            return GetSubServicesResponse(
                success=False,
                main_service_id=main_service_id,
                main_service_name=main_service_name,
                message=f"Could not fetch sub services (HTTP {response.status_code})."
            )

        raw = response.json()
        records = raw.get("Output", {}).get("data", []) or raw.get("data", [])

        if not records:
            # When there are no sub-services, the main service is the final choice.
            summary_msg = (
                f"[SYSTEM: {main_service_name or 'This category'} has no further sub-options. "
                "The caller's current selection is the final service. "
                "Do NOT say there are 0 options. Immediately ask the caller how many units they want serviced.]"
            )
            return GetSubServicesResponse(
                success=True, # Valid path
                main_service_id=main_service_id,
                main_service_name=main_service_name,
                services=[],
                summary=summary_msg,
                message=summary_msg
            )

        items = []
        for rec in records:
            sub_id = rec.get("BTCSubServiceIDPK")
            name = (rec.get("BTCSubServiceSubservice") or "").strip()
            fixed_fee = rec.get("BTCSubFixedFee")
            if sub_id and name:
                items.append(SubServiceItem(id=sub_id, name=name, fixed_fee=fixed_fee))

        logger.info(f"[B2C] get_sub_services | parsed {len(items)} items")

        label = main_service_name or "that category"
        names = [item.name for item in items]
        if len(names) == 1:
            summary = f"Under {label}, we have: {names[0]}."
        elif len(names) <= 5:
            summary = f"Under {label}, we offer: {', '.join(names[:-1])}, and {names[-1]}."
        else:
            summary = f"Under {label}, we have {len(names)} options including {', '.join(names[:4])}, and more."

        return GetSubServicesResponse(
            success=True,
            main_service_id=main_service_id,
            main_service_name=main_service_name,
            services=items,
            summary=summary,
            message=summary
        )

    except httpx.RequestError as e:
        logger.error(f"[B2C] get_sub_services request error | error={str(e)}")
        return GetSubServicesResponse(
            success=False,
            main_service_id=main_service_id,
            main_service_name=main_service_name,
            message="Unable to reach the service system. Please try again."
        )


# ─── 3. Get Sub-Sub Services ──────────────────────────────────────────────────

async def get_sub_sub_services(
    b2c_url: str,
    main_service_id: int,
    sub_service_id: int,
    sub_service_name: str = ""
) -> GetSubSubServicesResponse:
    """
    Fetches specific service items (with price range).
    b2c_url: from user.base_url in DB.

    B2C API body:
        {"data": {"p1": <main_id>, "p2": <sub_id>, "p11": 1, "p12": 50, "p13": "SSUBSERVICELIST"}}
    """
    endpoint = _b2c_endpoint(b2c_url)
    logger.info(
        f"[B2C] Fetching sub-sub services | endpoint={endpoint} | "
        f"main_id={main_service_id} | sub_id={sub_service_id}"
    )

    payload = {
        "data": {
            "p1": main_service_id,
            "p2": sub_service_id,
            "p11": 1,
            "p12": 50,
            "p13": "SSUBSERVICELIST"
        }
    }

    try:
        logger.info(f"[B2C PAYLOAD] get_sub_sub_services | url={endpoint} | payload={payload}")
        async with httpx.AsyncClient(timeout=B2C_TIMEOUT) as client:
            response = await client.post(endpoint, json=payload)

        logger.info(f"[B2C] get_sub_sub_services | status={response.status_code}")

        if response.status_code != 200:
            return GetSubSubServicesResponse(
                success=False,
                main_service_id=main_service_id,
                sub_service_id=sub_service_id,
                sub_service_name=sub_service_name,
                message=f"Could not fetch service details (HTTP {response.status_code})."
            )

        raw = response.json()
        records = raw.get("Output", {}).get("data", []) or raw.get("data", [])

        if not records:
            # When there are no sub-sub-services, the sub-service is the final choice.
            # We pass this instruction cleanly to the LLM via the summary field.
            summary_msg = (
                f"[SYSTEM: {sub_service_name or 'This service'} has no further sub-options. "
                "The caller's current selection is the final service. "
                "Do NOT say there are 0 options. Immediately ask the caller how many units they want serviced.]"
            )
            return GetSubSubServicesResponse(
                success=True, # It's a valid path, just no further options
                main_service_id=main_service_id,
                sub_service_id=sub_service_id,
                sub_service_name=sub_service_name,
                services=[],
                summary=summary_msg,
                message=summary_msg
            )

        items = []
        for rec in records:
            ss_id = rec.get("BTCSSServiceIDPK")
            name = (rec.get("BTCSSServiceName") or "").strip()
            code = (rec.get("BTCSSServiceCode") or "").strip()
            min_price = rec.get("BTCSSEstminprice")
            max_price = rec.get("BTCSSEstmaxprice")
            if ss_id and name:
                items.append(SubSubServiceItem(
                    id=ss_id,
                    name=name,
                    code=code or None,
                    min_price=min_price,
                    max_price=max_price,
                    main_service_id=main_service_id,
                    sub_service_id=sub_service_id
                ))

        logger.info(f"[B2C] get_sub_sub_services | parsed {len(items)} items")

        label = sub_service_name or "that service"
        if len(items) == 1:
            item = items[0]
            price_str = _format_price(item.min_price, item.max_price)
            summary = f"For {label}, we offer {item.name}{price_str}."
        else:
            parts = [f"{item.name}{_format_price(item.min_price, item.max_price)}" for item in items]
            summary = f"For {label}, the available services are: {'; '.join(parts)}."

        return GetSubSubServicesResponse(
            success=True,
            main_service_id=main_service_id,
            sub_service_id=sub_service_id,
            sub_service_name=sub_service_name,
            services=items,
            summary=summary,
            message=summary
        )

    except httpx.RequestError as e:
        logger.error(f"[B2C] get_sub_sub_services request error | error={str(e)}")
        return GetSubSubServicesResponse(
            success=False,
            main_service_id=main_service_id,
            sub_service_id=sub_service_id,
            sub_service_name=sub_service_name,
            message="Unable to reach the service system. Please try again."
        )


# ─── Helper ───────────────────────────────────────────────────────────────────

def _format_price(min_price, max_price) -> str:
    if min_price is not None and max_price is not None and (min_price > 0 or max_price > 0):
        if min_price == max_price:
            return f" at AED {min_price:.0f}"
        return f" at AED {min_price:.0f} to {max_price:.0f}"
    return ""


def _parse_time_range(scheduled_time: str, scheduled_date: str):
    """
    Parses a time range like '01 PM to 03 PM' or '09 AM to 11 AM' into
    two datetime strings for p13 (start) and p14 (end).

    Handles formats:
      '01 PM to 03 PM'  → ('2026-06-14 13:00:00', '2026-06-14 15:00:00')
      '09AM to 11AM'    → ('2026-06-14 09:00:00', '2026-06-14 11:00:00')

    Falls back to 00:00:00 / 23:59:00 if the string cannot be parsed.
    """
    import re
    try:
        # Normalize: insert space between digit and AM/PM if missing
        normalized = re.sub(r'(\d+)\s*(AM|PM)', r'\1 \2', scheduled_time.upper().strip())
        match = re.match(r'(\d{1,2})\s*(AM|PM)\s+TO\s+(\d{1,2})\s*(AM|PM)', normalized)
        if match:
            sh, sa, eh, ea = match.groups()
            start_dt = datetime.strptime(f"{int(sh):02d}:00 {sa}", "%I:%M %p")
            end_dt   = datetime.strptime(f"{int(eh):02d}:00 {ea}", "%I:%M %p")
            return (
                f"{scheduled_date} {start_dt.strftime('%H:%M:%S')}",
                f"{scheduled_date} {end_dt.strftime('%H:%M:%S')}"
            )
    except Exception as e:
        logger.warning(f"[B2C] Could not parse time range '{scheduled_time}': {e}")
    return f"{scheduled_date} 00:00:00", f"{scheduled_date} 23:59:00"


# ─── 4. Save Booking ──────────────────────────────────────────────────────────

async def save_booking(
    b2c_url: str,
    req: SaveBookingRequest,
) -> SaveBookingResponse:
    """
    3-step save flow:
      1. FP1517S2 — Validate. If alert returned, stop and return alert message.
      2. FP1517S1 — Save Track Request. Returns the new Track Request ID.
      3. FP1538S1 — Save SS Details (only when sub_sub_service_id is present).
    Returns SR No on success, or a validation message if the date/time is invalid.
    """
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    # Parse the time range into start/end datetimes for p13/p14
    p13, p14 = _parse_time_range(req.scheduled_time, req.scheduled_date)

    # Build the common payload used by both FP1517S2 and FP1517S1
    # p1=0 always for new bookings
    save_payload = {
        "data": [{
            "p1":  0,
            "p2":  "",
            "p3":  req.comments or "",
            "p4":  str(req.quantity or ""),
            "p5":  req.scheduled_date,
            "p6":  req.scheduled_time,
            "p7":  1,
            "p8":  0,
            "p9":  0,
            "p10": 0,
            "p11": False,
            "p12": "",
            "p13": p13,   # start datetime parsed from scheduled_time
            "p14": p14,   # end datetime parsed from scheduled_time
            "p15": False,

            "p16": None,
            "p17": 0,
            "p18": req.main_service_id,
            "p19": req.sub_service_id or 0,
            "p20": 1,
            "p21": 7,
            "p22": 0,
            "p23": 0,
            "p24": 0,
            "p25": 0,
            "p26": 0,
            "p27": True,
            "p28": False,
            "p29": "1",
            "p30": now_str,
            "p31": "1",
            "p32": now_str,
        }]
    }

    validate_url = f"{b2c_url.rstrip('/')}/FP1517S2/"
    save_url     = f"{b2c_url.rstrip('/')}/FP1517S1/"
    ss_url       = f"{b2c_url.rstrip('/')}/FP1538S1/"

    async with httpx.AsyncClient(timeout=B2C_TIMEOUT) as client:

        # ── Step 1: Validate ─────────────────────────────────────────────────
        logger.info(f"[B2C PAYLOAD] validate_booking | url={validate_url} | payload={save_payload}")
        try:
            val_resp = await client.post(validate_url, json=save_payload)
            if val_resp.status_code == 200:
                val_data = val_resp.json()
                # FP1517S2 returns a top-level list: [{"status": {...}, "Data": [{...}]}]
                # Handle both list and {"value": [...]} formats defensively
                entries = val_data if isinstance(val_data, list) else (val_data.get("value") or [])
                for entry in entries:
                    alerts = entry.get("Data") or []
                    # Data may be a list of alert dicts
                    if isinstance(alerts, dict):
                        alerts = [alerts]
                    for alert in alerts:
                        if alert.get("IsAlert") == 1:
                            msg = alert.get("AlertMessage", "Validation failed. Please choose a different date or time.")
                            logger.warning(f"[B2C] Validation alert | message={msg}")
                            return SaveBookingResponse(
                                success=False,
                                validation_failed=True,
                                message=msg
                            )
            logger.info("[B2C] Validation passed")
        except Exception as e:
            # Validation API call failed — log and continue to save
            logger.warning(f"[B2C] Validation API failed, proceeding to save | error={e}")

        # ── Step 2: Save Track Request ────────────────────────────────────────
        logger.info(f"[B2C PAYLOAD] save_track_request | url={save_url} | payload={save_payload}")
        try:
            save_resp = await client.post(save_url, json=save_payload)
        except Exception as e:
            logger.error(f"[B2C] Save API request failed | error={e}")
            return SaveBookingResponse(
                success=False,
                message="Unable to save the booking right now. Please try again."
            )

        if save_resp.status_code != 200:
            logger.error(f"[B2C] Save failed | status={save_resp.status_code} | body={save_resp.text[:200]}")
            return SaveBookingResponse(
                success=False,
                message=f"Booking save failed (HTTP {save_resp.status_code}). Please try again."
            )

        save_data = save_resp.json()
        logger.debug(f"[B2C] FP1517S1 response | {str(save_data)[:300]}")

        # Extract Track Request ID from response.
        # FP1517S1 returns a top-level list: [{"status": {...}, "Data": {"IDPK": 142}}]
        # Handle both list and {"value": [...]} formats defensively.
        track_request_id = None
        sr_no = None
        entries = save_data if isinstance(save_data, list) else (save_data.get("value") or [])
        for entry in entries:
            data_obj = entry.get("Data") or entry.get("data") or {}
            # Data may be a dict {"IDPK": 142} or a list [{...}]
            if isinstance(data_obj, dict):
                recs = [data_obj]
            else:
                recs = data_obj
            for rec in recs:
                track_request_id = track_request_id or rec.get("IDPK") or rec.get("BTCTrackIDPK") or rec.get("BTCTrackReqIDPK")
                sr_no = sr_no or rec.get("BTCTrackCode") or rec.get("BTCTrackReqCode")

        logger.info(f"[B2C] Track request saved | track_id={track_request_id} | sr_no={sr_no}")

        # ── Step 3: Fetch SR No from FPC15S3 using track_request_id ──────────
        # FPC15S3 with p13=SERVICEID returns the human-readable SR number.
        # Response: {"Output": {"data": [{"ServiceID": "SR-11025"}]}}
        if track_request_id and not sr_no:
            sr_fetch_url = f"{b2c_url.rstrip('/')}/FPC15S3/"
            sr_payload = {"data": {"p1": track_request_id, "p13": "SERVICEID"}}
            try:
                logger.info(f"[B2C PAYLOAD] fetch_sr_no | url={sr_fetch_url} | payload={sr_payload}")
                sr_resp = await client.post(sr_fetch_url, json=sr_payload)
                if sr_resp.status_code == 200:
                    sr_data = sr_resp.json()
                    sr_records = (sr_data.get("Output") or {}).get("data") or []
                    if sr_records:
                        sr_no = sr_records[0].get("ServiceID")
                        logger.info(f"[B2C] SR No fetched | sr_no={sr_no}")
                    else:
                        logger.warning("[B2C] SR No fetch returned empty data")
                else:
                    logger.warning(f"[B2C] SR No fetch failed | status={sr_resp.status_code}")
            except Exception as e:
                logger.warning(f"[B2C] SR No fetch error | error={e}")

        # ── Step 3: Save SS Details (only if sub_sub_service exists) ─────────
        if req.sub_sub_service_id and track_request_id:
            logger.info(
                f"[B2C] Saving SS details | endpoint={ss_url} | "
                f"track_id={track_request_id} | ss_id={req.sub_sub_service_id}"
            )
            ss_payload = {
                "data": [{
                    "p1":  0,
                    "p2":  None,
                    "p3":  req.sub_sub_service_name or "",
                    "p4":  None,
                    "p5":  None,
                    "p6":  req.quantity or 1,   # int — quantity; must NOT be a string
                    "p7":  None,
                    "p8":  None,
                    "p9":  None,
                    "p10": 0,
                    "p11": 0,
                    "p12": 0,
                    "p13": 0,
                    "p14": 0,
                    "p15": 0,
                    "p16": None,
                    "p17": None,
                    "p18": None,
                    "p19": None,
                    "p20": True,
                    "p21": False,
                    "p22": False,
                    "p23": "",
                    "p24": track_request_id,        # Track Request ID from FP1517S1
                    "p25": req.main_service_id,      # Main Service ID
                    "p26": req.sub_service_id or 0,  # Sub Service ID
                    "p27": req.sub_sub_service_id,   # Sub-Sub Service ID
                    "p28": True,
                    "p29": False,
                    "p30": "1",
                    "p31": now_str,
                    "p32": "1",
                    "p33": now_str,
                }]
            }
            try:
                logger.info(f"[B2C PAYLOAD] save_ss_details | url={ss_url} | payload={ss_payload}")
                ss_resp = await client.post(ss_url, json=ss_payload)
                logger.info(f"[B2C] FP1538S1 response | status={ss_resp.status_code}")
            except Exception as e:
                logger.warning(f"[B2C] SS Details save failed (non-critical) | error={e}")
        else:
            logger.info("[B2C] No sub_sub_service_id — skipping FP1538S1")

    # Return SR No to the agent
    confirmation_msg = (
        f"Booking confirmed! Your service request number is {sr_no}. "
        "Our team will contact you shortly to confirm the schedule."
        if sr_no else
        "Booking confirmed! Our team will contact you shortly to confirm the schedule."
    )
    return SaveBookingResponse(
        success=True,
        sr_no=sr_no,
        track_request_id=track_request_id,
        message=confirmation_msg
    )
