from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from logger import get_logger
from models.agent import Agent
from models.agent_theme import AgentTheme
from schemas.agent_theme import AgentThemePublicResponse, AgentThemeResponse, AgentThemeUpsert

logger = get_logger("routers.agent_themes")

router = APIRouter(prefix="/agent-themes", tags=["Agent Themes"])


@router.post("", response_model=AgentThemeResponse)
def upsert_agent_theme(body: AgentThemeUpsert, db: Session = Depends(get_db)):
    """
    Stores UI theme for an agent in OUR DB (not in ElevenLabs).
    Upserts by elevenlabs_agent_id.
    """
    # Ensure the agent exists and belongs to the user trying to write the theme
    agent = (
        db.query(Agent)
        .filter(Agent.elevenlabs_agent_id == body.elevenlabs_agent_id, Agent.user_id == body.user_id)
        .first()
    )
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found for user.")

    existing = db.query(AgentTheme).filter(AgentTheme.elevenlabs_agent_id == body.elevenlabs_agent_id).first()
    if existing:
        existing.theme = body.theme
        db.commit()
        db.refresh(existing)
        return existing

    theme_row = AgentTheme(
        user_id=body.user_id,
        elevenlabs_agent_id=body.elevenlabs_agent_id,
        theme=body.theme,
    )
    db.add(theme_row)
    db.commit()
    db.refresh(theme_row)
    return theme_row


@router.get("/public/{elevenlabs_agent_id}", response_model=AgentThemePublicResponse)
def get_public_agent_theme(elevenlabs_agent_id: str, db: Session = Depends(get_db)):
    row = db.query(AgentTheme).filter(AgentTheme.elevenlabs_agent_id == elevenlabs_agent_id).first()
    return AgentThemePublicResponse(elevenlabs_agent_id=elevenlabs_agent_id, theme=(row.theme if row else None))


@router.get("/{elevenlabs_agent_id}", response_model=AgentThemeResponse)
def get_agent_theme(
    elevenlabs_agent_id: str,
    user_id: str = Query(...),
    db: Session = Depends(get_db),
):
    row = (
        db.query(AgentTheme)
        .filter(AgentTheme.elevenlabs_agent_id == elevenlabs_agent_id, AgentTheme.user_id == user_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Theme not found.")
    return row
