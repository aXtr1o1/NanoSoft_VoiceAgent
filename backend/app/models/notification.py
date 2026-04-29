import uuid
from sqlalchemy import Column, String, Text, DateTime, Boolean, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base

class Notification(Base):
    __tablename__ = "notifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    # Link
    ticket_id = Column(UUID(as_uuid=True), ForeignKey("tickets.id"), nullable=False, index=True)

    # Recipient
    recipient_type = Column(String, nullable=False)   # "Customer"
    recipient_id = Column(UUID(as_uuid=True), nullable=False)

    # Notification Details
    channel = Column(String, nullable=False)          # "SMS", "Email", "WhatsApp"
    message = Column(Text, nullable=False)

    # Status
    delivery_status = Column(String, default="Sent")  # "Sent", "Delivered", "Failed"
    is_escalation = Column(Boolean, default=False)
    sent_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    ticket = relationship("Ticket", back_populates="notifications")