from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, String, Text
from sqlalchemy.orm import relationship
from database import Base


class AgentCredit(Base):
    __tablename__ = "agent_credits"

    id = Column(String, primary_key=True)
    organization_id = Column(
        String,
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    agent_id = Column(
        String,
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )

    allocated = Column(Float, nullable=False, default=0.0)
    consumed = Column(Float, nullable=False, default=0.0)
    remaining = Column(Float, nullable=False, default=0.0)
    low_threshold_pct = Column(Float, nullable=False, default=20.0)
    block_on_zero = Column(Boolean, nullable=False, default=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    organization = relationship("Organization")
    agent = relationship("Agent")
    transactions = relationship(
        "CreditTransaction",
        back_populates="credit_account",
        cascade="all, delete-orphan",
    )


class CreditTransaction(Base):
    __tablename__ = "credit_transactions"

    id = Column(String, primary_key=True)
    organization_id = Column(
        String,
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    agent_id = Column(
        String,
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    credit_account_id = Column(
        String,
        ForeignKey("agent_credits.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    conversation_id = Column(
        String,
        ForeignKey("conversations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    elevenlabs_conversation_id = Column(String, nullable=True, unique=True, index=True)

    tx_type = Column(String, nullable=False)  # "allocation" | "consumption" | "adjustment"
    amount = Column(Float, nullable=False)
    balance_after = Column(Float, nullable=False)

    # Billing audit snapshot (populated for consumption entries)
    cost_fiat_usd = Column(Float, nullable=True)
    usd_to_inr_rate = Column(Float, nullable=True)
    inr_cost = Column(Float, nullable=True)
    margin_percent = Column(Float, nullable=True)
    billed_amount_inr = Column(Float, nullable=True)
    credit_value_inr = Column(Float, nullable=True)

    initiated_by = Column(String, nullable=False)
    note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)

    credit_account = relationship("AgentCredit", back_populates="transactions")
    organization = relationship("Organization")
    agent = relationship("Agent")
    conversation = relationship("Conversation")
