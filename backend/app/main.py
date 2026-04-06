import httpx
from fastapi import FastAPI, HTTPException
from models.agent_model import CreateAgentRequest
from typing import List
from config import my_eleven_key

ELEVENLABS_API_KEY =my_eleven_key
ELEVENLABS_BASE_URL = "https://api.elevenlabs.io/v1"

app = FastAPI(title="ElevenLabs Agent Manager")


# ─── 1. Create Agent ──────────────────────────────────────────────────────────

@app.post("/create-agent")
async def create_agent(body: CreateAgentRequest):
    payload = {
    "name": body.agent_name,
    "conversation_config": {
        "agent": {
            "prompt": {
                "prompt": body.system_prompt
            }
        }
    },
    "platform_settings": {
        "data_collection": {
            field: {
                "type": "string",
                "description": f"Extract the {field.replace('_', ' ')} of the user as provided during the conversation"
            }
            for field in body.data_collection_fields
        }
    }
}
    async with httpx.AsyncClient() as client:
        response = await client.post(
            f"{ELEVENLABS_BASE_URL}/convai/agents/create",
            headers={"xi-api-key": ELEVENLABS_API_KEY, "Content-Type": "application/json"},
            json=payload
        )

    if response.status_code != 200:
        raise HTTPException(status_code=response.status_code, detail=response.text)

    data = response.json()
    return {
    "message": "Agent created successfully!",
    "agent_id": data.get("agent_id"),
    "agent_name": body.agent_name,
    "data_collection_fields": body.data_collection_fields
}


# ─── 2. List All Agents ───────────────────────────────────────────────────────

@app.get("/list-agents")
async def list_agents():
    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"{ELEVENLABS_BASE_URL}/convai/agents",
            headers={"xi-api-key": ELEVENLABS_API_KEY}
        )

    if response.status_code != 200:
        raise HTTPException(status_code=response.status_code, detail=response.text)

    data = response.json()
    agents = data.get("agents", [])

    return {
        "total_agents": len(agents),
        "agents": [
            {
                "agent_id": agent.get("agent_id"),
                "name": agent.get("name"),
                "created_at": agent.get("created_at")
            }
            for agent in agents
        ]
    }


# ─── 3. Get Specific Agent by ID ─────────────────────────────────────────────

@app.get("/get-agent/{agent_id}")
async def get_agent(agent_id: str):
    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"{ELEVENLABS_BASE_URL}/convai/agents/{agent_id}",
            headers={"xi-api-key": ELEVENLABS_API_KEY}
        )

    if response.status_code == 404:
        raise HTTPException(status_code=404, detail=f"Agent '{agent_id}' not found.")

    if response.status_code != 200:
        raise HTTPException(status_code=response.status_code, detail=response.text)

    data = response.json()
    return {
        "agent_id": data.get("agent_id"),
        "name": data.get("name"),
        "system_prompt": data.get("conversation_config", {})
                              .get("agent", {})
                              .get("prompt", {})
                              .get("prompt", "N/A"),
        "created_at": data.get("created_at"),
        "full_details": data
    }
