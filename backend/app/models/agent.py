import uuid
from sqlalchemy import Column, String, Text, DateTime, ForeignKey, JSON
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class Agent(Base):
    __tablename__ = "agents"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    elevenlabs_agent_id = Column(String, nullable=False, unique=True)

    name = Column(String, nullable=False)
    system_prompt = Column(Text, nullable=False)
    voice_id = Column(String, nullable=False)               # ElevenLabs voice_id
    data_collection_fields = Column(JSON, default=list)    # ["name", "email", "phone"]
    language = Column(String, nullable=True)
    selected_llm = Column(String, nullable=True)

    # Optional UI customization for the public agent page.
    # Stored as JSON so frontend can evolve without DB migrations.
    ui_theme = Column(JSON, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    user = relationship("User", back_populates="agents")
    conversations = relationship("Conversation", back_populates="agent", cascade="all, delete") 