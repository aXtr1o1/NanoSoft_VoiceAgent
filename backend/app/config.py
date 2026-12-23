import os
from pathlib import Path
from dotenv import load_dotenv
from urllib.parse import quote_plus
load_dotenv(Path(__file__).resolve().parents[1] / ".env")

PG_HOST = os.getenv("PG_HOST", "localhost")
PG_PORT = os.getenv("PG_PORT", "5432")
PG_DATABASE = os.getenv("PG_DATABASE", "elevenlabs_db")
PG_USER = os.getenv("PG_USER", "postgres")
PG_PASSWORD = os.getenv("PG_PASSWORD", "")

ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY", "")
ELEVENLABS_BASE_URL = "https://api.elevenlabs.io/v1"
ELEVENLABS_TIMEOUT_SECONDS = float(os.getenv("ELEVENLABS_TIMEOUT_SECONDS", "20"))
ELEVENLABS_CONNECT_TIMEOUT_SECONDS = float(os.getenv("ELEVENLABS_CONNECT_TIMEOUT_SECONDS", "8"))
ELEVENLABS_MAX_RETRIES = int(os.getenv("ELEVENLABS_MAX_RETRIES", "1"))

DATABASE_URL = f"postgresql://{PG_USER}:{quote_plus(PG_PASSWORD)}@{PG_HOST}:{PG_PORT}/{PG_DATABASE}"


# ── Nano AI additions ──────────────────────────────────────────────────────────
BACKEND_URL = os.getenv("BACKEND_URL", "http://localhost:8000")
SMARTFM_BASE_URL_TEMPLATE = (os.getenv("SMARTFM_BASE_URL_TEMPLATE") or "").strip()
SMARTFM_LOGIN_USERNAME = (os.getenv("SMARTFM_LOGIN_USERNAME") or "").strip()
SMARTFM_LOGIN_PASSWORD = (os.getenv("SMARTFM_LOGIN_PASSWORD") or "").strip()

# Chat backend bridge — point to external /chat HTTP endpoint
# IMPORTANT: This is a SEPARATE backend on a different port, NOT the main BACKEND_URL
# Default assumes port 8001 locally, but override with CHAT_BRIDGE_URL env var for production/ngrok
CHAT_BRIDGE_URL = os.getenv("CHAT_BRIDGE_URL", "http://localhost:8001/chat")
CHAT_BRIDGE_TIMEOUT_SECONDS = float(os.getenv("CHAT_BRIDGE_TIMEOUT_SECONDS", "25"))

# ── B2C Service Provider Agent — timeout only ─────────────────────────────────
# The B2C API base URL is NOT hardcoded here.
# Each service_provider tenant stores their own B2C URL in users.base_url
# (the same field complaint users use for their FM URL).
# This enables true multi-tenant: different tenants can point to different B2C APIs.
B2C_TIMEOUT_SECONDS = float(os.getenv("B2C_TIMEOUT_SECONDS", "30"))

# ── Credit Billing Configuration (loaded strictly from .env) ─────────────────
def _parse_optional_float(env_name: str):
    raw = (os.getenv(env_name) or "").strip()
    if not raw:
        return None
    return float(raw)

USD_TO_INR_RATE = _parse_optional_float("USD_TO_INR_RATE")
CREDIT_MARGIN_PERCENT = _parse_optional_float("CREDIT_MARGIN_PERCENT")
CREDIT_VALUE_INR = _parse_optional_float("CREDIT_VALUE_INR")