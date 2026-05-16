import uuid
from sqlalchemy import Column, String, Integer, DateTime, ForeignKey, Text
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    agent_id = Column(UUID(as_uuid=True), ForeignKey("agents.id"), nullable=False)
    elevenlabs_conversation_id = Column(String, nullable=False, unique=True)
    sub_user_id = Column(String, nullable=True, index=True)

    duration_seconds = Column(Integer, default=0)
    started_at = Column(DateTime, nullable=True)
    ended_at = Column(DateTime, nullable=True)
    status = Column(String, default="completed")       # completed | failed

    transcript = Column(JSONB, default=list)           # full chat history as JSON
    summary = Column(Text, nullable=True)              # ElevenLabs summary

    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    user = relationship("User", back_populates="conversations")
    agent = relationship("Agent", back_populates="conversations")
    data_collection = relationship("DataCollectionResult", back_populates="conversation", cascade="all, delete")
    ticket = relationship("Ticket", back_populates="conversation", uselist=False)