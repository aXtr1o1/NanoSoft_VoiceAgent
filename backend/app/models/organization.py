from datetime import datetime
from sqlalchemy import Column, String, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from database import Base


class Organization(Base):
    __tablename__ = "organizations"

    id = Column(String, primary_key=True)
    admin_id = Column(String, ForeignKey("admin.id", ondelete="SET NULL"), nullable=True, index=True)
    name = Column(String, nullable=False)

    # "complaint" -> FM Facility Management complaint voice agent
    # "service_provider" -> B2C consumer service booking voice agent
    agent_type = Column(String, nullable=False, default="complaint")

    # Connection fields
    base_url = Column(String, nullable=True)
    jwt_token = Column(String, nullable=True)
    user_id_header = Column(String, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    admin = relationship("Admin", back_populates="organizations")
    agents = relationship("Agent", back_populates="organization", cascade="all, delete-orphan")
    conversations = relationship("Conversation", back_populates="organization", cascade="all, delete-orphan")
