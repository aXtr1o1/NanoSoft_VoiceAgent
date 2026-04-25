# ============================================================
# services/payload_builder.py
# Builds the external FM system payload after ticket creation.
# Logs the payload only — no POST yet.
# ============================================================

from datetime import datetime
from models import Ticket, Customer
from logger import get_logger

logger = get_logger("services.payload_builder")


# ─── Priority Mapping ─────────────────────────────────────────────────────────

PRIORITY_MAP = {
    "Emergency": "118140001",
    "High":      "118140002",
    "Normal":    "118140003",
    "Low":       "118140004",
}


# ─── Complaint Type Logic ─────────────────────────────────────────────────────

def get_complaint_type(issue_type: str, nature: str) -> str:
    corrective_keywords = [
        "not working", "not cooling", "failure", "failed", "broken",
        "leaking", "leakage", "outage", "no power", "no water",
        "stopped", "vibration", "noisy", "smoke", "burning", "blocked",
        "overflow", "tripped", "sparks", "offline", "not functioning",
        "not starting", "crack", "cracked", "dripping", "dead"
    ]
    service_request_types = ["Housekeeping", "Environmental"]

    if issue_type in service_request_types:
        return "Service Request"

    nature_lower = (nature or "").lower()
    if any(keyword in nature_lower for keyword in corrective_keywords):
        return "Corrective Maintenance"

    return "Service Request"


# ─── Work Order Type Logic ────────────────────────────────────────────────────

def get_work_order_type(issue_type: str) -> str:
    return "General"


# ─── Build Payload ────────────────────────────────────────────────────────────

def build_fm_payload(ticket: Ticket, customer: Customer) -> dict:
    """
    Field sources:
    Building, Location, Spot     ← customer record (by userID) or ticket
    CustName, ContactNo, EmailID ← customer record
    ComplaintNo                  ← null (external system assigns)
    ClientWONO                   ← null
    Date                         ← current timestamp
    ModeofContact                ← "Nano AI" hardcoded
    ServiceType                  ← ticket.issue_type (RAG decided)
    ComplaintType                ← auto-decided from nature of complaint
    WorkOrderType                ← auto-decided from issue type
    NatureofComplaint            ← ticket.nature_of_complaint (from user)
    DetailedDescription          ← ticket.nature_of_complaint (same)
    Priority                     ← mapped numeric code
    Division                     ← ticket.division (RAG decided)
    Status                       ← "Open" hardcoded
    ContractStatus               ← null (ignored)
    PreferredDt                  ← "0001-01-01T00:00:00"
    Attachments                  ← empty always
    """

    created_date = (
        ticket.created_at.strftime("%Y-%m-%dT%H:%M:%S")
        if ticket.created_at
        else datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S")
    )

    complaint_type = get_complaint_type(
        ticket.issue_type or "",
        ticket.nature_of_complaint or ""
    )
    work_order_type = get_work_order_type(ticket.issue_type or "")

    payload = {
        # ── Customer / Location ───────────────────────────────────────────────
        "Building":             customer.building or ticket.building or "",
        "Location":             customer.building or ticket.building or "",
        "Spot":                 customer.spot or ticket.spot or "",
        "CustName":             customer.name or "",
        "ContactNo":            customer.phone or None,
        "EmailID":              customer.email or None,

        # ── Complaint Identifiers ─────────────────────────────────────────────
        "ComplaintNo":          None,
        "ClientWONO":           None,

        # ── Timestamps ────────────────────────────────────────────────────────
        "Date":                 created_date,
        "PreferredDt":          "0001-01-01T00:00:00",

        # ── Mode ──────────────────────────────────────────────────────────────
        "ModeofContact":        "Nano AI",

        # ── Issue Classification (RAG decided) ────────────────────────────────
        "ServiceType":          ticket.issue_type or "",
        "ComplaintType":        complaint_type,
        "WorkOrderType":        work_order_type,
        "NatureofComplaint":    ticket.nature_of_complaint or "",
        "DetailedDescription":  ticket.nature_of_complaint or "",

        # ── Priority ──────────────────────────────────────────────────────────
        "Priority":             PRIORITY_MAP.get(ticket.priority, "118140004"),

        # ── Division (RAG decided) ────────────────────────────────────────────
        "Division":             ticket.division or "",
        "Discipline":           None,

        # ── Status ────────────────────────────────────────────────────────────
        "Status":               "Open",
        "ContractStatus":       None,

        # ── Attachments ───────────────────────────────────────────────────────
        "Attachments": [
            {
                "Base64Content": "",
                "FileName":      ""
            }
        ]
    }

    logger.info(
        f"[PAYLOAD BUILDER] Payload built | ticket_id={ticket.id} | "
        f"customer={customer.name} | priority={ticket.priority} | "
        f"service_type={ticket.issue_type} | complaint_type={complaint_type} | "
        f"division={ticket.division}"
    )
    logger.info(f"[PAYLOAD BUILDER] Full payload: {payload}")

    return payload