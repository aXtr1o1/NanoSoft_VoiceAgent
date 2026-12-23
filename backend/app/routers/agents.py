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
from typing import List, Optional

from database import get_db
from models.agent import Agent
from models.organization import Organization
from schemas.agent import AgentCreate, AgentUpdate, AgentResponse
from utils.id_generator import generate_prefixed_id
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

def get_org_or_404(organization_id: str, db: Session) -> Organization:
    org = db.query(Organization).filter(Organization.id == organization_id).first()
    if not org:
        logger.warning(f"Organisation not found | organization_id={organization_id}")
        raise HTTPException(status_code=404, detail="Organisation not found.")
    return org


def get_agent_or_403(agent_id: str, organization_id: str, db: Session) -> Agent:
    agent = db.query(Agent).filter(Agent.id == agent_id).first()
    if not agent:
        logger.warning(f"Agent not found | agent_id={agent_id}")
        raise HTTPException(status_code=404, detail="Agent not found.")
    if agent.organization_id != organization_id:
        logger.warning(
            f"Ownership check failed | agent_id={agent_id} | "
            f"organization_id={organization_id} | owner={agent.organization_id}"
        )
        raise HTTPException(status_code=403, detail="Access denied. This agent does not belong to this organisation.")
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
    org_id = body.organization_id
    if not org_id:
        raise HTTPException(status_code=400, detail="organization_id is required.")

    logger.info(f"Creating agent | organization_id={org_id} | name={body.name}")

    # ── Validate organisation ─────────────────────────────────────────────────
    org = get_org_or_404(org_id, db)

    if org.agent_type == "service_provider":
        logger.info(f"[B2C] Routing to B2C agent creation | organization_id={org_id}")
        elevenlabs_agent_id = await create_b2c_elevenlabs_agent(
            name=body.name,
            admin_custom_prompt=body.admin_custom_prompt,
            voice_id=body.voice_id,
            language=body.language,
            selected_llm=body.selected_llm,
            knowledge_base_ids=body.knowledge_base_ids
        )
    else:
        logger.info(f"[COMPLAINT] Routing to FM complaint agent creation | organization_id={org_id}")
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
        id=generate_prefixed_id(db, "AGT", "agents"),
        organization_id=org_id,
        elevenlabs_agent_id=elevenlabs_agent_id,
        name=body.name,
        system_prompt=body.admin_custom_prompt,
        voice_id=body.voice_id,
        data_collection_fields=list(agent_config["data_collection_fields"].keys()),
        knowledge_base_ids=body.knowledge_base_ids or [],
        language=body.language,
        selected_llm=body.selected_llm,
        is_active=True,
    )
    db.add(agent)
    db.commit()
    db.refresh(agent)

    logger.info(
        f"Agent created and saved | agent_id={agent.id} | "
        f"elevenlabs_agent_id={elevenlabs_agent_id} | organization_id={org_id}"
    )
    return _serialize_agent(agent, org)


def _serialize_agent(agent: Agent, owner: Optional[Organization]) -> dict:
    return {
        "id": agent.id,
        "organization_id": agent.organization_id,
        "elevenlabs_agent_id": agent.elevenlabs_agent_id,
        "name": agent.name,
        "system_prompt": agent.system_prompt,
        "voice_id": agent.voice_id,
        "language": agent.language,
        "selected_llm": agent.selected_llm,
        "data_collection_fields": agent.data_collection_fields or [],
        "knowledge_base_ids": getattr(agent, "knowledge_base_ids", None) or [],
        "is_active": getattr(agent, "is_active", True) if getattr(agent, "is_active", None) is not None else True,
        "organisation_name": owner.name if owner else None,
        "agent_type": (owner.agent_type or "complaint") if owner else None,
        "created_at": agent.created_at,
        "updated_at": agent.updated_at,
    }


# ─── 2. List Agents (All or by Organisation) ──────────────────────────────────

@router.get("", response_model=List[AgentResponse])
def list_agents(
    organization_id: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    is_active: Optional[bool] = Query(None),
    db: Session = Depends(get_db),
):
    """Returns agents for a specific organisation, or all agents if organization_id is omitted."""
    org_id = organization_id
    logger.info(f"Listing agents | organization_id={org_id} | search={search}")

    query = db.query(Agent, Organization).join(Organization, Agent.organization_id == Organization.id)
    if org_id is not None:
        get_org_or_404(org_id, db)
        query = query.filter(Agent.organization_id == org_id)
    if is_active is not None:
        query = query.filter(Agent.is_active == is_active)
    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        query = query.filter(
            (Agent.name.ilike(term))
            | (Agent.elevenlabs_agent_id.ilike(term))
            | (Organization.name.ilike(term))
        )

    rows = query.order_by(Agent.created_at.desc()).all()
    logger.info(f"Found {len(rows)} agents | organization_id={org_id}")
    return [_serialize_agent(agent, owner) for agent, owner in rows]


# ─── 3. Get Specific Agent ────────────────────────────────────────────────────

@router.get("/{agent_id}", response_model=AgentResponse)
def get_agent(
    agent_id: str,
    organization_id: str = Query(...),
    db: Session = Depends(get_db)
):
    """Returns a single agent by ID, only if it belongs to the requesting organisation."""
    org_id = organization_id
    logger.info(f"Fetching agent | agent_id={agent_id} | organization_id={org_id}")

    agent = get_agent_or_403(agent_id, org_id, db)
    owner = db.query(Organization).filter(Organization.id == agent.organization_id).first()

    logger.info(f"Agent fetched | agent_id={agent_id}")
    return _serialize_agent(agent, owner)


# ─── 4. Update Agent ──────────────────────────────────────────────────────────

@router.patch("/{agent_id}", response_model=AgentResponse)
async def update_agent(
    agent_id: str,
    body: AgentUpdate,
    organization_id: str = Query(...),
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
    org_id = organization_id
    logger.info(f"Updating agent | agent_id={agent_id} | organization_id={org_id}")
    logger.debug(f"Update fields received: {body.model_dump(exclude_none=True)}")

    agent = get_agent_or_403(agent_id, org_id, db)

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

    if body.knowledge_base_ids is not None:
        agent.knowledge_base_ids = body.knowledge_base_ids

    if body.is_active is not None:
        agent.is_active = body.is_active

    # ── Sync updated agent to ElevenLabs — branch on owner's agent_type ──────
    owner = db.query(Organization).filter(Organization.id == org_id).first()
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
    return _serialize_agent(agent, owner)


@router.patch("/{agent_id}/status", response_model=AgentResponse)
def toggle_agent_status(
    agent_id: str,
    is_active: bool = Query(...),
    db: Session = Depends(get_db),
):
    """Toggle an agent active/paused from the Admin Console."""
    agent = db.query(Agent).filter(Agent.id == agent_id).first()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found.")
    agent.is_active = is_active
    db.commit()
    db.refresh(agent)
    owner = db.query(Organization).filter(Organization.id == agent.organization_id).first()
    return _serialize_agent(agent, owner)


# ─── 5. Delete Agent ──────────────────────────────────────────────────────────

@router.delete("/{agent_id}")
async def delete_agent(
    agent_id: str,
    organization_id: str = Query(...),
    db: Session = Depends(get_db)
):
    """Deletes the agent from both ElevenLabs and the local database."""
    org_id = organization_id
    logger.info(f"Deleting agent | agent_id={agent_id} | organization_id={org_id}")

    agent = get_agent_or_403(agent_id, org_id, db)

    # ── Delete from ElevenLabs first ──────────────────────────────────────────
    await delete_elevenlabs_agent(agent.elevenlabs_agent_id)

    # ── Then delete from DB ───────────────────────────────────────────────────
    db.delete(agent)
    db.commit()

    logger.info(f"Agent deleted successfully | agent_id={agent_id}")
    return {"message": "Agent deleted successfully."}