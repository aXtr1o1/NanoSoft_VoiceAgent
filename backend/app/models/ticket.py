from datetime import datetime
from sqlalchemy import Column, String, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from database import Base


class Ticket(Base):
    __tablename__ = "tickets"

    # FM ComplaintNo is the ticket ID (e.g. "AQM-191539-B3D9")
    id = Column(String, primary_key=True)

    # Organization & Agent ownership
    organization_id = Column(
        String,
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    agent_id = Column(
        String,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Link to conversation
    conversation_id = Column(
        String,
        ForeignKey("conversations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Caller details
    caller_name = Column(String, nullable=True)
    caller_phone = Column(String, nullable=True)
    caller_email = Column(String, nullable=True)

    # Location (choice-based, from complaintSelect)
    building = Column(String, nullable=True)
    floor = Column(String, nullable=True)
    spot = Column(String, nullable=True)

    # Issue details
    nature_of_complaint = Column(String, nullable=True)
    issue_type = Column(String, nullable=True)
    complaint_type = Column(String, nullable=True)
    division = Column(String, nullable=True)
    priority = Column(String, nullable=True)

    # Status
    status = Column(String, default="Open")

    # Timestamps
    created_at = Column(DateTime, default=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)

    # Relationships
    organization = relationship("Organization")
    agent = relationship("Agent")
    conversation = relationship("Conversation", back_populates="ticket")
