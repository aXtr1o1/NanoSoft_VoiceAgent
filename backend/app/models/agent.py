from datetime import datetime
from sqlalchemy import Column, String, Text, DateTime, ForeignKey, JSON, Boolean
from sqlalchemy.orm import relationship
from database import Base


class Agent(Base):
    __tablename__ = "agents"

    id = Column(String, primary_key=True)
    organization_id = Column(
        String,
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    elevenlabs_agent_id = Column(String, nullable=False, unique=True)

    name = Column(String, nullable=False)
    system_prompt = Column(Text, nullable=False)
    voice_id = Column(String, nullable=False)
    data_collection_fields = Column(JSON, default=list)
    knowledge_base_ids = Column(JSON, default=list)
    language = Column(String, nullable=True)
    selected_llm = Column(String, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    organization = relationship("Organization", back_populates="agents")
    conversations = relationship("Conversation", back_populates="agent", cascade="all, delete-orphan")
