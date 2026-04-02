from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy.orm import Session
from uuid import UUID
from typing import List
from database import get_db
from models.agent import Agent
from models.user import User
from schemas.agent import AgentCreate, AgentUpdate, AgentResponse
from services.elevenlabs import (
    create_elevenlabs_agent,
    update_elevenlabs_agent,
    delete_elevenlabs_agent
)
from logger import get_logger

logger = get_logger("routers.agents")

router = APIRouter(prefix="/agents", tags=["Agents"])


# ─── Helper: Validate user exists ─────────────────────────────────────────────

def get_user_or_404(user_id: UUID, db: Session):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        logger.warning(f"User not found | user_id={user_id}")
        raise HTTPException(status_code=404, detail="User not found.")
    return user


# ─── Helper: Validate agent belongs to user ───────────────────────────────────

def get_agent_or_403(agent_id: UUID, user_id: UUID, db: Session):
    agent = db.query(Agent).filter(Agent.id == agent_id).first()
    if not agent:
        logger.warning(f"Agent not found | agent_id={agent_id}")
        raise HTTPException(status_code=404, detail="Agent not found.")
    if agent.user_id != user_id:
        logger.warning(f"Ownership check failed | agent_id={agent_id} | user_id={user_id} | owner={agent.user_id}")
        raise HTTPException(status_code=403, detail="Access denied. This agent does not belong to you.")
    return agent


# ─── 1. Create Agent ──────────────────────────────────────────────────────────

@router.post("", response_model=AgentResponse)
async def create_agent(body: AgentCreate, db: Session = Depends(get_db)):
    logger.info(f"Creating agent | user_id={body.user_id} | name={body.name}")

    get_user_or_404(body.user_id, db)

    elevenlabs_agent_id = await create_elevenlabs_agent(
        name=body.name,
        system_prompt=body.system_prompt,
        voice_id=body.voice_id,
        data_collection_fields=body.data_collection_fields
    )

    agent = Agent(
        user_id=body.user_id,
        elevenlabs_agent_id=elevenlabs_agent_id,
        name=body.name,
        system_prompt=body.system_prompt,
        voice_id=body.voice_id,
        data_collection_fields=body.data_collection_fields
    )
    db.add(agent)
    db.commit()
    db.refresh(agent)

    logger.info(f"Agent created successfully | agent_id={agent.id} | elevenlabs_agent_id={elevenlabs_agent_id} | user_id={body.user_id}")
    return agent


# ─── 2. List All Agents of a User ─────────────────────────────────────────────

@router.get("", response_model=List[AgentResponse])
def list_agents(user_id: UUID, db: Session = Depends(get_db)):
    logger.info(f"Listing agents | user_id={user_id}")

    get_user_or_404(user_id, db)
    agents = db.query(Agent).filter(Agent.user_id == user_id).all()

    logger.info(f"Found {len(agents)} agents | user_id={user_id}")
    return agents


# ─── 3. Get Specific Agent ────────────────────────────────────────────────────

@router.get("/{agent_id}", response_model=AgentResponse)
def get_agent(agent_id: UUID, user_id: UUID, db: Session = Depends(get_db)):
    logger.info(f"Fetching agent | agent_id={agent_id} | user_id={user_id}")

    agent = get_agent_or_403(agent_id, user_id, db)

    logger.info(f"Agent fetched successfully | agent_id={agent_id}")
    return agent


# ─── 4. Update / Customize Agent ─────────────────────────────────────────────

@router.patch("/{agent_id}", response_model=AgentResponse)
async def update_agent(
    agent_id: UUID,
    user_id: UUID,
    body: AgentUpdate,
    db: Session = Depends(get_db)
):
    logger.info(f"Updating agent | agent_id={agent_id} | user_id={user_id}")
    logger.debug(f"Update fields received: {body.model_dump(exclude_none=True)}")

    agent = get_agent_or_403(agent_id, user_id, db)

    if body.name is not None:
        agent.name = body.name
    if body.system_prompt is not None:
        agent.system_prompt = body.system_prompt
    if body.voice_id is not None:
        agent.voice_id = body.voice_id
    if body.data_collection_fields is not None:
        agent.data_collection_fields = body.data_collection_fields

    await update_elevenlabs_agent(
        elevenlabs_agent_id=agent.elevenlabs_agent_id,
        name=agent.name,
        system_prompt=agent.system_prompt,
        voice_id=agent.voice_id,
        data_collection_fields=agent.data_collection_fields
    )

    db.commit()
    db.refresh(agent)

    logger.info(f"Agent updated successfully | agent_id={agent_id}")
    return agent


# ─── 5. Delete Agent ──────────────────────────────────────────────────────────

@router.delete("/{agent_id}")
async def delete_agent(agent_id: UUID, user_id: UUID, db: Session = Depends(get_db)):
    logger.info(f"Deleting agent | agent_id={agent_id} | user_id={user_id}")

    agent = get_agent_or_403(agent_id, user_id, db)

    await delete_elevenlabs_agent(agent.elevenlabs_agent_id)

    db.delete(agent)
    db.commit()

    logger.info(f"Agent deleted successfully | agent_id={agent_id}")
    return {"message": "Agent deleted successfully."}