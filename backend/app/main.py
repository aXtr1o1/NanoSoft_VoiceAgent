# ============================================================
# main.py
# FastAPI application entry point.
# Registers all routers including the new webhook router
# that handles ElevenLabs tool calls during voice conversations.
# ============================================================

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from database import Base, engine
import models
from routers import users, agents, conversations, voices, webhook
from logger import get_logger
from routers import knowledge_base


logger = get_logger("main")

from sqlalchemy import text

# ─── Migrate DB Schema ────────────────────────────────────────────────────────
logger.info("Running schema migrations (if any)...")
with engine.begin() as conn:
    try:
        conn.execute(text("ALTER TABLE tickets ADD COLUMN division VARCHAR;"))
        logger.info("Added 'division' column to tickets table.")
    except Exception:
        pass 
    try:
        conn.execute(text("ALTER TABLE tickets ADD COLUMN nature_of_complaint VARCHAR;"))
        logger.info("Added 'nature_of_complaint' column to tickets table.")
    except Exception:
        pass

# ─── Create all DB tables on startup ──────────────────────────────────────────
logger.info("Creating database tables if not exist...")
Base.metadata.create_all(bind=engine)
logger.info("Database tables ready")

# ─── FastAPI App ───────────────────────────────────────────────────────────────
app = FastAPI(
    title="Nano AI — FM Voice Agent Platform",
    description=(
        "Voice-based AI helpdesk platform for Facility Management. "
        "Powered by ElevenLabs Conversational AI. "
        "Handles calls, ticket creation, and customer management."
    ),
    version="1.0.0",
    root_path="/voiceagent-backend",
    docs_url="/docs",
)

# ─── CORS ──────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],       # Restrict to specific origins in production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Routers ───────────────────────────────────────────────────────────────────

# Existing routers
app.include_router(users.router)
app.include_router(agents.router)
app.include_router(conversations.router)
app.include_router(voices.router)
app.include_router(knowledge_base.router)

# NEW — Webhook router for ElevenLabs tool calls
# These endpoints are called by ElevenLabs during live voice conversations
app.include_router(webhook.router)

logger.info("All routers registered")
logger.info("Webhook endpoints active at /webhook/*")


# ─── Health Check ──────────────────────────────────────────────────────────────
@app.get("/", tags=["Health"])
def root():
    logger.info("Health check hit")
    return {
        "status": "ok",
        "message": "Nano AI — FM Voice Agent Platform is running.",
        "webhook_endpoints": {
            "get_customer":    "POST /webhook/get-customer",
            "create_ticket":   "POST /webhook/create-ticket",
            "get_ticket_status": "POST /webhook/get-ticket-status",
            "chat_bridge":     "POST /webhook/chat"
        }
    }