from datetime import datetime
from sqlalchemy import Column, String, DateTime
from sqlalchemy.orm import relationship
from database import Base


class Admin(Base):
    """SQLAlchemy model for the admin table."""

    __tablename__ = "admin"

    id = Column(String, primary_key=True)
    admin_name = Column(String, unique=True, nullable=False, index=True)
    password = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    organizations = relationship("Organization", back_populates="admin")
    knowledge_bases = relationship("KnowledgeBase", back_populates="admin", cascade="all, delete-orphan")
