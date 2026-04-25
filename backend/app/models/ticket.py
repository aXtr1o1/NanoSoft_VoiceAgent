# ============================================================
# models/ticket.py
# CHANGES:
#   - id is now String (stores ComplaintNo from FM, not UUID)
#   - Removed: customer_id ForeignKey (Customer table deleted)
#   - Added: caller_name, caller_phone, caller_email (collected from caller directly)
#   - Added: complaint_type (auto-filled from NatureOfComplaint RAG match)
#   - Removed: division (now comes from requestDetails via RAG match)
#   - Kept: nature_of_complaint, division, building, floor, spot, status, issue_type, priority
# ============================================================

from sqlalchemy import Column, String, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class Ticket(Base):
    __tablename__ = "tickets"

    # ── FM ComplaintNo is the ticket ID (e.g. "AQM-191539-B3D9") ─────────────
    id = Column(String, primary_key=True)   # ComplaintNo from FM response

    # ── Link to conversation ──────────────────────────────────────────────────
    conversation_id = Column(UUID(as_uuid=True), ForeignKey("conversations.id"), nullable=True)

    # ── Caller details (collected directly from caller, no Customer table) ────
    caller_name = Column(String, nullable=True)
    caller_phone = Column(String, nullable=True)
    caller_email = Column(String, nullable=True)

    # ── Location (choice-based, from complaintSelect) ─────────────────────────
    building = Column(String, nullable=True)
    floor = Column(String, nullable=True)
    spot = Column(String, nullable=True)

    # ── Issue details ─────────────────────────────────────────────────────────
    nature_of_complaint = Column(String, nullable=True)   # RAG matched ComplaintNatureName
    issue_type = Column(String, nullable=True)            # DivisionName from RAG match
    complaint_type = Column(String, nullable=True)        # CCMComplaintTypeName from RAG match
    division = Column(String, nullable=True)              # DivisionCode from RAG match
    priority = Column(String, nullable=True)              # PriorityName from RAG match

    # ── Status ────────────────────────────────────────────────────────────────
    status = Column(String, default="Open")

    # ── Timestamps ────────────────────────────────────────────────────────────
    created_at = Column(DateTime, default=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)

    # ── Relationships ─────────────────────────────────────────────────────────
    conversation = relationship("Conversation", back_populates="ticket")
    