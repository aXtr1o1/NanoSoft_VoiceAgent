import uuid
from sqlalchemy import Column, String, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from database import Base


class DataCollectionResult(Base):
    __tablename__ = "data_collection_results"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    conversation_id = Column(UUID(as_uuid=True), ForeignKey("conversations.id"), nullable=False, index=True)

    field_name = Column(String, nullable=False)     # e.g. "email"
    field_value = Column(String, nullable=True)     # e.g. "john@example.com"

    # Relationship
    conversation = relationship("Conversation", back_populates="data_collection")