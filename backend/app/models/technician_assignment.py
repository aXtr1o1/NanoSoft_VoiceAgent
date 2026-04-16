import uuid
from sqlalchemy import Column, String, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base

class TechnicianAssignment(Base):
    __tablename__ = "technician_assignments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    # Links
    ticket_id = Column(UUID(as_uuid=True), ForeignKey("tickets.id"), nullable=False, index=True)
    technician_id = Column(UUID(as_uuid=True), ForeignKey("technicians.id"), nullable=False, index=True)

    # Assignment Details
    assigned_at = Column(DateTime, default=datetime.utcnow)
    eta = Column(String, nullable=True)           # "15 mins", "30 mins"
    completed_at = Column(DateTime, nullable=True)

    # Status
    status = Column(String, default="Assigned")   # "Assigned", "Ongoing", "Completed"

    # Relationships
    ticket = relationship("Ticket", back_populates="assignment")
    technician = relationship("Technician", back_populates="assignments")