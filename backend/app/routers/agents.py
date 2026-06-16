# ============================================================
# routers/agents.py
# Agent management endpoints.
#
# Key changes from old version:
#   - create_agent now accepts admin_custom_prompt instead of system_prompt.
#     The fixed base prompt is merged automatically via prompt_builder.
#   - knowledge_base_id is now accepted and passed to ElevenLabs
#     so the agent has access to the FM knowledge base during calls.
#   - update_agent also uses admin_custom_prompt — re-merges on update.
#   - admin_custom_prompt is stored in DB under system_prompt column
#     so it can be retrieved and re-merged when updating later.
#   - ADDED: agent_type branching — routes to b2c_elevenlabs for
#     service_provider users, complaint path is completely unchanged.
# ============================================================

from fastapi import APIRouter, Depends, HTTPException, Query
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
# B2C service provider agent — isolated, only used when user.agent_type == "service_provider"
from services.b2c_elevenlabs import (
    create_b2c_elevenlabs_agent,
    update_b2c_elevenlabs_agent,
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
        logger.warning(
            f"Ownership check failed | agent_id={agent_id} | "
            f"user_id={user_id} | owner={agent.user_id}"
        )
        raise HTTPException(status_code=403, detail="Access denied. This agent does not belong to you.")
    return agent


# ─── 1. Create Agent ──────────────────────────────────────────────────────────

@router.post("", response_model=AgentResponse)
async def create_agent(body: AgentCreate, db: Session = Depends(get_db)):
    """
    Creates a new FM voice agent.

    Flow:
    1. Validates user exists.
    2. Merges fixed base prompt + admin custom prompt (via prompt_builder).
    3. Creates agent on ElevenLabs with merged prompt + KB attached.
    4. Saves agent record in DB.
       Note: admin_custom_prompt is stored in system_prompt column
             so it can be re-merged when updating the agent later.
    """
    logger.info(f"Creating agent | user_id={body.user_id} | name={body.name}")

    # ── Validate user ─────────────────────────────────────────────────────────
    user = get_user_or_404(body.user_id, db)

    # ── Route to the correct ElevenLabs agent creator based on agent_type ────
    # "service_provider" → B2C service booking agent (isolated path)
    # "complaint" or any other → existing FM complaint agent (unchanged)
    if user.agent_type == "service_provider":
        logger.info(f"[B2C] Routing to B2C agent creation | user_id={body.user_id}")
        elevenlabs_agent_id = await create_b2c_elevenlabs_agent(
            name=body.name,
            admin_custom_prompt=body.admin_custom_prompt,
            voice_id=body.voice_id,
            language=body.language,
            selected_llm=body.selected_llm,
            knowledge_base_ids=body.knowledge_base_ids
        )
    else:
        logger.info(f"[COMPLAINT] Routing to FM complaint agent creation | user_id={body.user_id}")
        # ── Create on ElevenLabs (prompt builder merges inside this call) ─────
        # admin_custom_prompt is passed here — fixed base is merged automatically
        elevenlabs_agent_id = await create_elevenlabs_agent(
            name=body.name,
            admin_custom_prompt=body.admin_custom_prompt,
            voice_id=body.voice_id,
            language=body.language,
            selected_llm=body.selected_llm,
            knowledge_base_ids=body.knowledge_base_ids
        )

    logger.info(f"ElevenLabs agent created | elevenlabs_agent_id={elevenlabs_agent_id}")

    # ── Save to DB ────────────────────────────────────────────────────────────
    # Storing admin_custom_prompt in system_prompt column.
    # We do NOT store the full merged prompt — it is always rebuilt dynamically.
    from services.agent_config import get_agent_config
    agent_config = await get_agent_config()

    agent = Agent(
        user_id=body.user_id,
        elevenlabs_agent_id=elevenlabs_agent_id,
        name=body.name,
        system_prompt=body.admin_custom_prompt,
        voice_id=body.voice_id,
        data_collection_fields=list(agent_config["data_collection_fields"].keys()),
        language=body.language,
        selected_llm=body.selected_llm
    )
    db.add(agent)
    db.commit()
    db.refresh(agent)

    logger.info(
        f"Agent created and saved | agent_id={agent.id} | "
        f"elevenlabs_agent_id={elevenlabs_agent_id} | user_id={body.user_id}"
    )
    return agent


# ─── 2. List All Agents of a User ─────────────────────────────────────────────

@router.get("", response_model=List[AgentResponse])
def list_agents(user_id: UUID, db: Session = Depends(get_db)):
    """Returns all agents belonging to a specific user."""
    logger.info(f"Listing agents | user_id={user_id}")

    get_user_or_404(user_id, db)
    agents = db.query(Agent).filter(Agent.user_id == user_id).order_by(Agent.created_at.desc()).all()

    logger.info(f"Found {len(agents)} agents | user_id={user_id}")
    return agents


# ─── 3. Get Specific Agent ────────────────────────────────────────────────────

@router.get("/{agent_id}", response_model=AgentResponse)
def get_agent(
    agent_id: UUID,
    user_id: UUID = Query(...),
    db: Session = Depends(get_db)
):
    """Returns a single agent by ID, only if it belongs to the requesting user."""
    logger.info(f"Fetching agent | agent_id={agent_id} | user_id={user_id}")

    agent = get_agent_or_403(agent_id, user_id, db)

    logger.info(f"Agent fetched | agent_id={agent_id}")
    return agent


# ─── 4. Update Agent ──────────────────────────────────────────────────────────

@router.patch("/{agent_id}", response_model=AgentResponse)
async def update_agent(
    agent_id: UUID,
    body: AgentUpdate,
    user_id: UUID = Query(...),
    db: Session = Depends(get_db)
):
    """
    Updates an existing agent.

    If admin_custom_prompt is updated:
    - Fixed base prompt is re-merged automatically.
    - ElevenLabs agent is updated with the new merged prompt.

    Only fields provided in the request body are updated.
    Fields not provided remain unchanged.
    """
    logger.info(f"Updating agent | agent_id={agent_id} | user_id={user_id}")
    logger.debug(f"Update fields received: {body.model_dump(exclude_none=True)}")

    agent = get_agent_or_403(agent_id, user_id, db)

    # ── Apply updates to local agent object ───────────────────────────────────
    if body.name is not None:
        agent.name = body.name

    if body.admin_custom_prompt is not None:
        # Store updated admin section in system_prompt column
        agent.system_prompt = body.admin_custom_prompt
        logger.debug("Admin custom prompt updated — will re-merge on ElevenLabs sync")

    if body.voice_id is not None:
        agent.voice_id = body.voice_id

    if body.language is not None:
        agent.language = body.language

    if body.selected_llm is not None:
        agent.selected_llm = body.selected_llm

    if body.data_collection_fields is not None:
        agent.data_collection_fields = body.data_collection_fields

    # ── Sync updated agent to ElevenLabs — branch on owner's agent_type ──────
    owner = db.query(User).filter(User.id == user_id).first()
    if owner and owner.agent_type == "service_provider":
        logger.info(f"[B2C] Routing to B2C agent update | agent_id={agent_id}")
        await update_b2c_elevenlabs_agent(
            elevenlabs_agent_id=agent.elevenlabs_agent_id,
            name=agent.name,
            admin_custom_prompt=agent.system_prompt,
            voice_id=agent.voice_id,
            knowledge_base_ids=body.knowledge_base_ids,
            language=agent.language,
            selected_llm=agent.selected_llm
        )
    else:
        logger.info(f"[COMPLAINT] Routing to FM complaint agent update | agent_id={agent_id}")
        # system_prompt column always holds the admin_custom_prompt.
        # prompt_builder re-merges it with fixed base inside this call.
        await update_elevenlabs_agent(
            elevenlabs_agent_id=agent.elevenlabs_agent_id,
            name=agent.name,
            admin_custom_prompt=agent.system_prompt,
            voice_id=agent.voice_id,
            knowledge_base_ids=body.knowledge_base_ids,
            language=agent.language,
            selected_llm=agent.selected_llm
        )

    db.commit()
    db.refresh(agent)

    logger.info(f"Agent updated successfully | agent_id={agent_id}")
    return agent


# ─── 5. Delete Agent ──────────────────────────────────────────────────────────

@router.delete("/{agent_id}")
async def delete_agent(
    agent_id: UUID,
    user_id: UUID = Query(...),
    db: Session = Depends(get_db)
):
    """Deletes the agent from both ElevenLabs and the local database."""
    logger.info(f"Deleting agent | agent_id={agent_id} | user_id={user_id}")

    agent = get_agent_or_403(agent_id, user_id, db)

    # ── Delete from ElevenLabs first ──────────────────────────────────────────
    await delete_elevenlabs_agent(agent.elevenlabs_agent_id)

    # ── Then delete from DB ───────────────────────────────────────────────────
    db.delete(agent)
    db.commit()

    logger.info(f"Agent deleted successfully | agent_id={agent_id}")
    return {"message": "Agent deleted successfully."}