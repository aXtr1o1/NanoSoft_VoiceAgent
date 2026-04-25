# ============================================================
# models/ticket.py
# Added: client_wo_no, nature_of_complaint columns
# ============================================================

import uuid
from sqlalchemy import Column, String, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class Ticket(Base):
    __tablename__ = "tickets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    # Links
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customers.id"), nullable=False, index=True)
    conversation_id = Column(UUID(as_uuid=True), ForeignKey("conversations.id"), nullable=True)

    # Issue Details
    issue_type = Column(String, nullable=False)     # "HVAC", "Electrical", "Plumbing", "Housekeeping"
    priority = Column(String, nullable=False)        # "Emergency", "High", "Normal", "Low"

    # NEW — collected from user during voice call
    nature_of_complaint = Column(String, nullable=True)     # One-line issue description from user
    division = Column(String, nullable=True)                # Auto-filled by RAG

    # Location
    building = Column(String, nullable=True)
    floor = Column(String, nullable=True)
    spot = Column(String, nullable=True)

    # Status
    status = Column(String, default="Open")         # "Open", "In Progress", "Resolved", "Closed"

    # Timestamps
    created_at = Column(DateTime, default=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)

    # Relationships
    customer = relationship("Customer", back_populates="tickets")
    conversation = relationship("Conversation", back_populates="ticket")
    assignment = relationship("TechnicianAssignment", back_populates="ticket", uselist=False)
    notifications = relationship("Notification", back_populates="ticket", cascade="all, delete")