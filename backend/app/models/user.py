# ============================================================
# models/user.py
# CHANGES:
#   - Added: base_url, jwt_token, user_id_header fields
# ============================================================

import uuid
from sqlalchemy import Column, String, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_id = Column(String, unique=True, nullable=False, index=True)
    name = Column(String, nullable=False)

    # ── NEW: FM system connection fields ─────────────────────────────────────
    base_url = Column(String, nullable=True)          # e.g. "https://fm.example.com"
    jwt_token = Column(String, nullable=True)         # JWT for FM API auth
    user_id_header = Column(String, nullable=True)    # userId header value e.g. "101"

    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    agents = relationship("Agent", back_populates="user", cascade="all, delete")
    conversations = relationship("Conversation", back_populates="user", cascade="all, delete")
    knowledge_bases = relationship("KnowledgeBase", back_populates="user", cascade="all, delete")