from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from database import Base, engine
import models
from routers import users, agents, conversations, voices
from logger import get_logger

logger = get_logger("main")

# ─── Create all tables on startup ─────────────────────────────────────────────
logger.info("Creating database tables if not exist...")
Base.metadata.create_all(bind=engine)
logger.info("Database tables ready ✅")

# ─── FastAPI App ──────────────────────────────────────────────────────────────
app = FastAPI(
    title="ElevenLabs Voice Agent Platform",
    description="Multi-user voice agent platform powered by ElevenLabs",
    version="1.0.0"
)

# ─── CORS ─────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Routers ──────────────────────────────────────────────────────────────────
app.include_router(users.router)
app.include_router(agents.router)
app.include_router(conversations.router)
app.include_router(voices.router)

logger.info("All routers registered ✅")


# ─── Health Check ─────────────────────────────────────────────────────────────
@app.get("/", tags=["Health"])
def root():
    logger.info("Health check hit")
    return {"status": "ok", "message": "ElevenLabs Voice Agent Platform is running."}