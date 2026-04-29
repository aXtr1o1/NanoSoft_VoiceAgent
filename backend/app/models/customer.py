import uuid
from sqlalchemy import Column, String, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base

class Customer(Base):
    __tablename__ = "customers"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    
    # Identity
    phone = Column(String, unique=True, nullable=False, index=True)  # unique - main identifier
    name = Column(String, nullable=True)
    email = Column(String, nullable=True)

    # Default Location
    building = Column(String, nullable=True)
    floor = Column(String, nullable=True)
    spot = Column(String, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    tickets = relationship("Ticket", back_populates="customer", cascade="all, delete")