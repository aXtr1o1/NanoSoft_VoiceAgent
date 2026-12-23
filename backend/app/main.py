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
from routers import users, agents, conversations, voices, webhook, agent_themes, admin, credits, analytics
from logger import get_logger
from routers import knowledge_base
from routers import b2c_webhook
import logging


# ─── Silencing Polling Logs ──────────────────────────────────────────────────
class PollingLogFilter(logging.Filter):
    """Filter out frequent polling logs to keep the terminal clean."""
    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.getMessage()
        # Silence end-signal polling and health checks if they are too noisy
        if "/webhook/end-signal" in msg:
            return False
        return True

# Apply the filter to the uvicorn access logger
logging.getLogger("uvicorn.access").addFilter(PollingLogFilter())


logger = get_logger("main")

# ─── Create all DB tables on startup ──────────────────────────────────────────
logger.info("Creating database tables if not exist...")
try:
    Base.metadata.create_all(bind=engine)
    logger.info("Database tables ready")
except Exception as e:
    logger.error(f"Error creating tables: {e}")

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
app.include_router(admin.router)
app.include_router(agents.router)
app.include_router(agent_themes.router)
app.include_router(conversations.router)
app.include_router(voices.router)
app.include_router(knowledge_base.router)
app.include_router(credits.router)
app.include_router(analytics.router)

# NEW — Webhook router for ElevenLabs tool calls
# These endpoints are called by ElevenLabs during live voice conversations
app.include_router(webhook.router)

# NEW — B2C Webhook router for Service Provider agent tool calls
# Completely isolated from the complaint agent webhook
app.include_router(b2c_webhook.router)

logger.info("All routers registered")
logger.info("Webhook endpoints active at /webhook/*")
logger.info("B2C Webhook endpoints active at /b2c-webhook/*")


# ─── Health Check ──────────────────────────────────────────────────────────────
@app.get("/", tags=["Health"])
def root():
    logger.info("Health check hit")
    return {
        "status": "ok",
        "message": "Nano AI — FM Voice Agent Platform is running.",
        "complaint_agent_endpoints": {
            "create_ticket":     "POST /webhook/create-ticket",
            "get_ticket_status": "POST /webhook/get-ticket-status",
            "chat_bridge":       "POST /webhook/chat",
            "get_locations":     "POST /webhook/get-locations"
        },
        "service_provider_agent_endpoints": {
            "get_main_services":     "POST /b2c-webhook/get-main-services",
            "get_sub_services":      "POST /b2c-webhook/get-sub-services",
            "get_sub_sub_services":  "POST /b2c-webhook/get-sub-sub-services",
        }
    }
