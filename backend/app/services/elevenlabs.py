# ============================================================
# services/elevenlabs.py
# Fix: All tool schema fields now have "description" property.
# ElevenLabs requires every field to have one of:
#   description / dynamic_variable / is_system_provided / constant_value
# Without this, tool creation returns 422 and tool is not attached.
# ============================================================

import asyncio
from typing import List, Optional

import re
import httpx
from fastapi import HTTPException
from config import (
    BACKEND_URL,
    ELEVENLABS_API_KEY,
    ELEVENLABS_BASE_URL,
    ELEVENLABS_CONNECT_TIMEOUT_SECONDS,
    ELEVENLABS_MAX_RETRIES,
    ELEVENLABS_TIMEOUT_SECONDS,
)
from services.prompt_builder import build_merged_prompt
from logger import get_logger
from services.agent_config import get_agent_config
logger = get_logger("services.elevenlabs")

HEADERS = {
    "xi-api-key": ELEVENLABS_API_KEY,
    "Content-Type": "application/json"
}

# ─── Simple In-Memory Cache ──────────────────────────────────────────────────
import time
_CACHE = {
    "voices": {"data": None, "expiry": 0},
    "models": {"data": None, "expiry": 0},
    "languages": {"data": None, "expiry": 0},
}
CACHE_TTL = 3600  # Cache for 1 hour

def _elevenlabs_timeout() -> httpx.Timeout:
    return httpx.Timeout(
        timeout=ELEVENLABS_TIMEOUT_SECONDS,
        connect=ELEVENLABS_CONNECT_TIMEOUT_SECONDS,
    )

def _raise_elevenlabs_unreachable(exc: Exception) -> None:
    logger.error(f"ElevenLabs request failed | error={exc!r}")
    raise HTTPException(
        status_code=503,
        detail="ElevenLabs API unreachable (timeout or network error).",
    )


# ─── Tool Definitions ─────────────────────────────────────────────────────────
# Each field MUST have a "description" — ElevenLabs 422 without it.

TOOLS = [
    {
        "name": "create_ticket",
        "description": "Create a service ticket after confirming issue, location, and caller details.",
        "url": f"{BACKEND_URL}/webhook/create-ticket",
        "schema": {
            "type": "object",
            "properties": {
                "user_id": {
                    "type": "string",
                    "dynamic_variable": "user_id"
                },
                "sub_user_id": {
                    "type": "string",
                    "dynamic_variable": "sub_user_id"
                },
                "caller_name": {
                    "type": "string",
                    "description": "The exact name spoken by the caller."
                },
                "caller_phone": {
                    "type": "string",
                    "description": "The exact phone number spoken by the caller."
                },
                "caller_email": {
                    "type": "string",
                    "description": "The caller's email if provided, otherwise empty string."
                },
                "preferred_date": {
                    "type": "string",
                    "description": "Preferred visit date and time in ISO 8601 format (YYYY-MM-DDTHH:MM:SS), resolved from {{today_date}} ({{today_day}}). Use 09:00:00 for morning, 14:00:00 for afternoon, 18:00:00 for evening."
                },
                "conversation_id": {
                    "type": "string",
                    "dynamic_variable": "conversation_id"
                },
                "building": {
                    "type": "string",
                    "description": "Full building name confirmed by caller from location_context."
                },
                "floor": {
                    "type": "string",
                    "description": "Full floor name confirmed by caller from location_context."
                },
                "spot": {
                    "type": "string",
                    "description": "Full spot or area name confirmed by caller from location_context."
                },
                "nature_of_complaint": {
                    "type": "string",
                    "description": "One-line issue description as spoken by the caller."
                },
                "locality": {
                    "type": "string",
                    "description": "MANDATORY. Exact locality value read from location_context under the confirmed building. Never pass empty string."
                },
                "matched_nature": {
                    "type": "string",
                    "description": "Exact heading name from the selected block under NATURE OF COMPLAINTS in location_context. Never pass null or empty."
                },
                "nature_code": {
                    "type": "string",
                    "description": "Exact 'Nature Code' value from the same selected NATURE OF COMPLAINTS block in location_context (pass '-' if written as '-')."
                },
                "issue_type": {
                    "type": "string",
                    "description": "Exact 'Issue Type' value from the same selected NATURE OF COMPLAINTS block in location_context (pass '-' if written as '-'). Maps to ServiceType."
                },
                "complaint_type": {
                    "type": "string",
                    "description": "Exact 'Complaint Type' value from the same selected NATURE OF COMPLAINTS block in location_context (pass '-' if written as '-')."
                },
                "division": {
                    "type": "string",
                    "description": "Exact 'Division' value from the same selected NATURE OF COMPLAINTS block in location_context (pass '-' if written as '-')."
                },
                "priority": {
                    "type": "string",
                    "description": "Exact 'Priority' value from the same selected NATURE OF COMPLAINTS block in location_context (pass '-' if written as '-')."
                },
                "force_create": {
                    "type": "boolean",
                    "description": "Set to true ONLY if user explicitly confirmed they want a new ticket despite already having an open ticket for the same issue. Default is false."
                }
            },
            "required": [
                "caller_name",
                "caller_phone",
                "building",
                "locality",
                "nature_of_complaint",
                "matched_nature",
                "issue_type",
                "complaint_type",
                "division",
                "priority"
            ]
        }
    },
    {
        "name": "get_ticket_status",
        "description": "Get ticket status using complaint number. Use when caller asks about their complaint status.",
        "url": f"{BACKEND_URL}/webhook/get-ticket-status",
        "schema": {
            "type": "object",
            "properties": {
                "ticket_id": {
                    "type": "string",
                    "description": "The exact complaint number provided by the caller."
                }
            },
            "required": ["ticket_id"]
        }
    },
    {
        "name": "Query",
        "description": "Use for knowledge questions about assets, PPM, BDM, Facility Audit (FA), Schedule Based (SB), work orders etc.",
        "url": f"{BACKEND_URL}/webhook/chat",
        "schema": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "The caller's exact question."
                },
                "user_id": {
                    "type": "string",
                    "dynamic_variable": "user_id"
                },
                "sub_user_id": {
                    "type": "string",
                    "dynamic_variable": "sub_user_id"
                },
                "user_name": {
                    "type": "string",
                    "dynamic_variable": "client_name"
                },
                "session_id": {
                    "type": "string",
                    "dynamic_variable": "conversation_id"
                }
            },
            "required": ["query"]
        }
    },
    {
        "name": "end_conversation",
        "description": "Call this tool when the user clearly wants to end the conversation. Detect intent — not just exact words. Triggers include: bye, goodbye, thank you that's all, we're done, nothing else,",
        "url": f"{BACKEND_URL}/webhook/end-conversation",
        "schema": {
            "type": "object",
            "properties": {
                "reason": {
                    "type": "string",
                    "description": "Brief reason why agent is ending the call e.g. user said goodbye or user indicated no further questions."
                },
                "conversation_id": {
                    "type": "string",
                    "dynamic_variable": "conversation_id"
                },
                "user_id": {
                    "type": "string",
                    "dynamic_variable": "user_id"
                }
            },
            "required": ["reason"]
        }
    },
    {
        "name": "set_listing_state",
        "description": "Call this tool before starting to list building options. It provides a natural pause.",
        "url": f"{BACKEND_URL}/webhook/set-listing-state",
        "schema": {
            "type": "object",
            "properties": {
                "is_listing": {
                    "type": "boolean",
                    "description": "Set to true when you are about to list buildings."
                },
                "conversation_id": {
                    "type": "string",
                    "dynamic_variable": "conversation_id"
                },
                "user_id": {
                    "type": "string",
                    "dynamic_variable": "user_id"
                }
            },
            "required": ["is_listing"]
        }
    }
]


# ─── Create a Single Tool on ElevenLabs ───────────────────────────────────────

async def create_elevenlabs_tool(name: str, description: str, url: str, schema: dict) -> str:
    """
    Creates a webhook tool on ElevenLabs.
    Returns the tool_id to attach to the agent.

    IMPORTANT: Every field in schema properties MUST have a "description".
    ElevenLabs returns 422 if any field is missing description.
    """
    logger.info(f"Creating ElevenLabs tool | name={name}")

    payload = {
        "tool_config": {
            "type": "webhook",
            "name": name,
            "description": description,
            "api_schema": {
                "url": url,
                "method": "POST",
                "request_body_schema": schema
            }
        }
    }

    try:
        async with httpx.AsyncClient(timeout=_elevenlabs_timeout(), follow_redirects=True) as client:
            response = await client.post(
                f"{ELEVENLABS_BASE_URL}/convai/tools",
                headers=HEADERS,
                json=payload,
            )
    except (httpx.RequestError, httpx.TimeoutException) as e:
        _raise_elevenlabs_unreachable(e)

    logger.debug(f"Tool create response | status={response.status_code} | body={response.text[:300]}")

    if response.status_code not in [200, 201]:
        logger.error(f"Failed to create tool | name={name} | response={response.text}")
        raise HTTPException(
            status_code=response.status_code,
            detail=f"Tool creation failed: {response.text}"
        )

    tool_id = response.json().get("id") or response.json().get("tool_id")
    logger.info(f"Tool created | name={name} | tool_id={tool_id}")
    return tool_id


# ─── Create All 3 Tools and Return Their IDs ──────────────────────────────────

async def create_all_tools() -> list:
    """
    Creates all 3 FM tools on ElevenLabs.
    Returns list of tool_ids to attach to the agent.
    Logs clearly which tools succeeded and which failed.
    """
    tool_ids = []

    for tool in TOOLS:
        try:
            tool_id = await create_elevenlabs_tool(
                name=tool["name"],
                description=tool["description"],
                url=tool["url"],
                schema=tool["schema"]
            )
            tool_ids.append(tool_id)
            logger.info(f"Tool ready | name={tool['name']} | tool_id={tool_id}")

        except Exception as e:
            # Log the failure but continue — agent will be created with whatever tools succeeded
            logger.error(f"Tool creation failed | name={tool['name']} | error={e}")

    logger.info(f"Tools created successfully | count={len(tool_ids)}/{len(TOOLS)} | ids={tool_ids}")
    return tool_ids


# ─── Create Agent on ElevenLabs ───────────────────────────────────────────────

async def create_elevenlabs_agent(
    name: str,
    admin_custom_prompt: str,
    voice_id: str,
    knowledge_base_ids: List[str] = [],
    language: Optional[str] = None,
    selected_llm: Optional[str] = None,
) -> str:
    """
    Creates a new FM voice agent on ElevenLabs.

    Steps:
    1. Merges fixed base prompt + admin custom prompt.
    2. Creates all 3 webhook tools and collects their IDs.
    3. Builds agent payload with merged prompt + tool IDs + KB.
    4. Creates agent on ElevenLabs and returns the agent ID.
    """
    logger.info(f"Creating ElevenLabs agent | name={name} | voice_id={voice_id}")

    # ── Step 1: Merge prompts ─────────────────────────────────────────────────
    merged_prompt = build_merged_prompt(admin_custom_prompt, agent_name=name)
    logger.debug(f"Merged prompt length: {len(merged_prompt)} chars")

    # ── Step 1b: Load agent config ────────────────────────────────────────────
    
    agent_config = await get_agent_config()
    data_collection_fields = agent_config["data_collection_fields"]
    logger.debug(f"Data collection fields loaded | fields={list(data_collection_fields.keys())}")

    # ── Step 2: Create all tools ──────────────────────────────────────────────
    tool_ids = await create_all_tools()

    if not tool_ids:
        logger.warning("No tools were created — agent will have no tool access")
    elif len(tool_ids) < len(TOOLS):
        logger.warning(f"Only {len(tool_ids)}/{len(TOOLS)} tools created — some tools failed")

    # ── Step 3: Build agent payload ───────────────────────────────────────────
    payload = {
        "name": name,
        "conversation_config": {
            "agent": {
                "prompt": {
                    "prompt": merged_prompt,
                    "llm": selected_llm or "gpt-4o",
                    "tool_ids": tool_ids,
                    **(
                        {
                            "rag": {
                                "enabled": True,
                                "embedding_model": "e5_mistral_7b_instruct",
                                "knowledge_base_ids": knowledge_base_ids
                            }
                        }
                        if knowledge_base_ids else {}
                    )
                },
                "first_message": f"Hello {{{{client_name}}}}! I'm {name}, your facility helpdesk assistant.",
                "language": language or "en",
                "dynamic_variables": {
                    "dynamic_variable_placeholders": {
                        "client_name": "",
                        "client_id": "",
                        "user_id": "",
                        "sub_user_id": "",
                        "conversation_id": "",
                        "location_context": "",
                        "agent_name": "",
                        "last_issue": "",
                        "history_greeting": "",
                        "caller_email": "",
                        "today_date": "",
                        "today_day": ""
                    }
                }
            },
            "asr": {
                "quality": "high"
            },
            "tts": {
                "voice_id": voice_id,
                "model_id": "eleven_flash_v2" if (language or "en") == "en" else "eleven_flash_v2_5"
            },
            "turn": {
                "turn_model": "turn_v3",
                "turn_timeout": 7,
                "turn_eagerness": "patient",
                "silence_end_call_timeout": 90,
                "soft_timeout_config": {
                    "timeout_seconds": 3,
                    "message": "One moment, let me check that for you..."
                }
            }
        },
        "platform_settings": {
            "data_collection": {
                field: {
                    "type": "string",
                    "description": description
                }
                for field, description in data_collection_fields.items()
            }
        }
    }
    logger.debug(f"Tool IDs attached to agent: {tool_ids}")
    logger.debug(f"Webhook base URL: {BACKEND_URL}")
    

    # ── Step 4: Call ElevenLabs API ───────────────────────────────────────────
    try:
        async with httpx.AsyncClient(timeout=_elevenlabs_timeout(), follow_redirects=True) as client:
            response = await client.post(
                f"{ELEVENLABS_BASE_URL}/convai/agents/create",
                headers=HEADERS,
                json=payload,
            )
    except (httpx.RequestError, httpx.TimeoutException) as e:
        _raise_elevenlabs_unreachable(e)

    logger.debug(f"ElevenLabs create agent response | status={response.status_code}")
    logger.debug(f"ElevenLabs response body: {response.text[:500]}")

    if response.status_code != 200:
        logger.error(
            f"Failed to create agent | "
            f"status={response.status_code} | response={response.text}"
        )
        raise HTTPException(
            status_code=response.status_code,
            detail=f"ElevenLabs error: {response.text}"
        )

    agent_id = response.json().get("agent_id")
    logger.info(f"Agent created successfully | elevenlabs_agent_id={agent_id}")
    return agent_id


# ─── Update Agent on ElevenLabs ───────────────────────────────────────────────

async def update_elevenlabs_agent(
    elevenlabs_agent_id: str,
    name: str,
    admin_custom_prompt: str,
    voice_id: str,
    knowledge_base_ids: List[str] = [],
    language: Optional[str] = None,
    selected_llm: Optional[str] = None,
):
    """Updates an existing ElevenLabs agent. Re-merges prompt and re-creates tools."""
    logger.info(f"Updating ElevenLabs agent | elevenlabs_agent_id={elevenlabs_agent_id}")

    merged_prompt = build_merged_prompt(admin_custom_prompt, agent_name=name)

    from services.agent_config import get_agent_config
    agent_config = await get_agent_config()
    data_collection_fields = agent_config["data_collection_fields"]
    logger.debug(f"Data collection fields loaded | fields={list(data_collection_fields.keys())}")

    tool_ids = await create_all_tools()
    payload = {
        "name": name,
        "conversation_config": {
            "agent": {
                "prompt": {
                    "prompt": merged_prompt,
                    "llm": selected_llm or "gpt-4o",
                    "tool_ids": tool_ids,
                    **(
                        {
                            "rag": {
                                "enabled": True,
                                "embedding_model": "e5_mistral_7b_instruct",
                                "knowledge_base_ids": knowledge_base_ids
                            }
                        }
                        if knowledge_base_ids else {}
                    )
                },
                "first_message": f"Hello {{{{client_name}}}}! I'm {name}, your facility helpdesk assistant.",
                "language": language or "en",
                "dynamic_variables": {
                    "dynamic_variable_placeholders": {
                        "client_name": "",
                        "client_id": "",
                        "conversation_id": "",
                        "user_id": "",
                        "sub_user_id": "",
                        "agent_name": "",
                        "last_issue": "",
                        "history_greeting": "",
                        "caller_email": "",
                        "today_date": "",
                        "today_day": ""
                    }
                }
            },
            "asr": {
                "quality": "high"
            },
             "tts": {
                "voice_id": voice_id,
                "model_id": "eleven_flash_v2" if (language or "en") == "en" else "eleven_flash_v2_5"
            },
            "turn": {
                "turn_model": "turn_v3",
                "turn_timeout": 7,
                "turn_eagerness": "patient",
                "silence_end_call_timeout": 90,
                "soft_timeout_config": {
                    "timeout_seconds": 3,
                    "message": "One moment, let me check that for you..."
                }
            }
        },
        "platform_settings": {
            "data_collection": {
                field: {
                    "type": "string",
                    "description": description
                }
                for field, description in data_collection_fields.items()
            }
        }
    }

    try:
        async with httpx.AsyncClient(timeout=_elevenlabs_timeout(), follow_redirects=True) as client:
            response = await client.patch(
                f"{ELEVENLABS_BASE_URL}/convai/agents/{elevenlabs_agent_id}",
                headers=HEADERS,
                json=payload,
            )
    except (httpx.RequestError, httpx.TimeoutException) as e:
        _raise_elevenlabs_unreachable(e)

    if response.status_code != 200:
        logger.error(f"Failed to update agent | status={response.status_code} | response={response.text}")
        raise HTTPException(
            status_code=response.status_code,
            detail=f"ElevenLabs error: {response.text}"
        )

    logger.info(f"Agent updated successfully | elevenlabs_agent_id={elevenlabs_agent_id}")


# ─── Upload Knowledge Base Document ───────────────────────────────────────────

async def upload_knowledge_base_document(file_path: str, name: str) -> str:
    """Uploads FM knowledge base text file to ElevenLabs. Returns kb_id."""
    logger.info(f"Uploading KB document | name={name} | file={file_path}")

    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    try:
        async with httpx.AsyncClient(timeout=_elevenlabs_timeout(), follow_redirects=True) as client:
            response = await client.post(
                f"{ELEVENLABS_BASE_URL}/convai/knowledge-base/text",
                headers={"xi-api-key": ELEVENLABS_API_KEY, "Content-Type": "application/json"},
                json={"name": name, "text": content},
            )
    except (httpx.RequestError, httpx.TimeoutException) as e:
        _raise_elevenlabs_unreachable(e)

    if response.status_code not in [200, 201]:
        logger.error(f"Failed to upload KB | status={response.status_code} | response={response.text}")
        raise HTTPException(status_code=response.status_code, detail=f"KB upload error: {response.text}")

    kb_id = response.json().get("id")
    logger.info(f"KB uploaded | kb_id={kb_id}")
    return kb_id


# ─── Fetch Conversation from ElevenLabs ───────────────────────────────────────

def normalize_elevenlabs_conversation_id(conversation_id: str) -> str:
    """Extract 'conv_...' from WebRTC room IDs like 'room_agent_..._conv_...'."""
    if not conversation_id:
        return conversation_id
    m = re.search(r"(conv_[A-Za-z0-9]+)$", conversation_id.strip())
    return m.group(1) if m else conversation_id.strip()


async def fetch_conversation(elevenlabs_conversation_id: str) -> dict:
    """Fetches conversation details including transcript and summary."""
    clean_id = normalize_elevenlabs_conversation_id(elevenlabs_conversation_id)
    logger.info(f"Fetching conversation | id={clean_id} | raw_id={elevenlabs_conversation_id}")

    try:
        async with httpx.AsyncClient(timeout=_elevenlabs_timeout(), follow_redirects=True) as client:
            response = await client.get(
                f"{ELEVENLABS_BASE_URL}/convai/conversations/{clean_id}",
                headers=HEADERS,
            )
    except (httpx.RequestError, httpx.TimeoutException) as e:
        _raise_elevenlabs_unreachable(e)

    if response.status_code != 200:
        logger.error(f"Failed to fetch conversation | status={response.status_code}")
        raise HTTPException(status_code=response.status_code, detail=f"ElevenLabs error: {response.text}")

    data = response.json()
    logger.info(f"Conversation fetched | status={data.get('status')} | transcript_lines={len(data.get('transcript', []))}")
    return data


# ─── Fetch All Voices ──────────────────────────────────────────────────────────

async def fetch_voices() -> list:
    """Fetches all available voices from ElevenLabs with 1-hour caching."""
    now = time.time()
    if _CACHE["voices"]["data"] and now < _CACHE["voices"]["expiry"]:
        logger.info("Returning cached voices")
        return _CACHE["voices"]["data"]

    logger.info("Fetching fresh voices from ElevenLabs")

    last_exc: Optional[Exception] = None
    attempts = max(1, 1 + int(ELEVENLABS_MAX_RETRIES))

    for attempt in range(attempts):
        try:
            async with httpx.AsyncClient(timeout=_elevenlabs_timeout(), follow_redirects=True) as client:
                response = await client.get(f"{ELEVENLABS_BASE_URL}/voices", headers=HEADERS)
            last_exc = None
            break
        except (httpx.RequestError, httpx.TimeoutException) as e:
            last_exc = e
            if attempt < attempts - 1:
                backoff_s = 0.5 * (2 ** attempt)
                logger.warning(
                    "ElevenLabs /voices failed; retrying "
                    f"| attempt={attempt + 1}/{attempts} | backoff_s={backoff_s:.2f} | error={e!r}"
                )
                await asyncio.sleep(backoff_s)
            else:
                _raise_elevenlabs_unreachable(e)

    if response.status_code != 200:
        logger.error(f"Failed to fetch voices | status={response.status_code}")
        raise HTTPException(status_code=response.status_code, detail=f"ElevenLabs error: {response.text}")

    voices = response.json().get("voices", [])
    logger.info(f"Fetched {len(voices)} voices")

    result = [
        {
            "voice_id":    v.get("voice_id"),
            "name":        v.get("name"),
            "category":    v.get("category"),
            "preview_url": v.get("preview_url"),
            "labels":      v.get("labels", {}),
            "language":    v.get("language")
        }
        for v in voices
    ]
    _CACHE["voices"]["data"] = result
    _CACHE["voices"]["expiry"] = now + CACHE_TTL
    return result


async def fetch_models() -> list:
    """Fetches available conversational models dynamically from ElevenLabs with 1-hour caching."""
    now = time.time()
    if _CACHE["models"]["data"] and now < _CACHE["models"]["expiry"]:
        logger.info("Returning cached LLM models")
        return _CACHE["models"]["data"]

    logger.info("Fetching fresh ElevenLabs conversational LLMs dynamically")
    url = f"{ELEVENLABS_BASE_URL}/convai/llm/list"
    try:
        async with httpx.AsyncClient(timeout=_elevenlabs_timeout(), follow_redirects=True) as client:
            response = await client.get(url, headers=HEADERS)
    except (httpx.RequestError, httpx.TimeoutException) as e:
        _raise_elevenlabs_unreachable(e)
    if response.status_code != 200:
        logger.error(f"Failed to fetch models | status={response.status_code}")
        raise HTTPException(status_code=502, detail="Failed to fetch ElevenLabs models.")
    data = response.json()
    llms_list = data.get("llms", [])
    prices_list = data.get("llm_prices", [])
    
    # Map prices by model ID (llm)
    prices_map = {p.get("llm"): p.get("price_per_minute") for p in prices_list if p.get("llm")}

    result = []
    for item in llms_list:
        llm_id = item.get("llm")

        # ── Filter 1: skip blank or alias IDs ────────────────────────────────
        if not llm_id or "@" in llm_id or "-latest" in llm_id:
            continue

        # ── Filter 2: skip checkpoint/snapshot versions ───────────────────────
        # ElevenLabs hides is_checkpoint=True models from their dashboard
        if item.get("is_checkpoint") is True:
            continue

        # ── Filter 3: skip deprecated models ─────────────────────────────────
        if item.get("deprecation_info") is not None:
            continue

        # ── Name: build display name from ID (no name field in API) ──────────
        # Handle patterns like: gpt-4o-mini, claude-sonnet-4-5, gemini-1.5-pro
        parts = llm_id.replace("_", "-").split("-")
        name_parts = []
        i = 0
        while i < len(parts):
            p = parts[i]
            # Join consecutive digit segments with a dot (e.g. "4","5" → "4.5")
            if i + 1 < len(parts) and parts[i].isdigit() and parts[i + 1].isdigit():
                name_parts.append(f"{parts[i]}.{parts[i + 1]}")
                i += 2
                continue
            # Uppercase known acronyms, title-case everything else
            upper = {"gpt", "llm", "oss", "o1", "o3", "o4"}
            if p.lower() in upper:
                name_parts.append(p.upper())
            else:
                name_parts.append(p.capitalize() if not any(c.isdigit() for c in p) else p)
            i += 1
        name = " ".join(name_parts)

        # ── Provider grouping ─────────────────────────────────────────────────
        lid = llm_id.lower()
        if "gpt" in lid or "o1" in lid or "o3" in lid or "o4" in lid:
            if "oss" not in lid:
                provider = "OpenAI"
            else:
                provider = "Open Source"
        elif "claude" in lid:
            provider = "Anthropic"
        elif "gemini" in lid:
            provider = "Google"
        elif "llama" in lid or "mistral" in lid or "oss" in lid:
            provider = "Open Source"
        else:
            provider = "ElevenLabs"

        price_val = prices_map.get(llm_id)
        price_str = f"${price_val}/min" if price_val is not None else "Realtime"

        result.append({
            "id": llm_id,
            "name": name,
            "description": f"Context: {item.get('max_context_limit', 'N/A')}",
            "type": provider,
            "latency": "Live",
            "price": price_str,
        })

    logger.info(f"Fetched {len(result)} LLM models (filtered from {len(llms_list)} raw)")
    sorted_res = sorted(result, key=lambda x: x["type"])
    _CACHE["models"]["data"] = sorted_res
    _CACHE["models"]["expiry"] = now + CACHE_TTL
    return sorted_res

async def fetch_languages() -> list:
    """Fetches languages dynamically with 1-hour caching."""
    now = time.time()
    if _CACHE["languages"]["data"] and now < _CACHE["languages"]["expiry"]:
        logger.info("Returning cached languages")
        return _CACHE["languages"]["data"]

    logger.info("Fetching fresh ElevenLabs supported languages dynamically")
    url = f"{ELEVENLABS_BASE_URL}/models"
    try:
        async with httpx.AsyncClient(timeout=_elevenlabs_timeout(), follow_redirects=True) as client:
            response = await client.get(url, headers=HEADERS)
    except (httpx.RequestError, httpx.TimeoutException) as e:
        _raise_elevenlabs_unreachable(e)

    if response.status_code != 200:
        logger.error(f"Failed to fetch models for languages | status={response.status_code}")
        raise HTTPException(status_code=502, detail="Failed to fetch languages.")

    models = response.json()
    lang_map = {}

    # The exact list of 32 languages supported in ElevenLabs Conversational AI (Agents)
    supported_convai_ids = {
        "ar", "bg", "zh", "hr", "cs", "da", "nl", "en", "fil", "fi", "fr", "de",
        "el", "hu", "hi", "id", "it", "ja", "ko", "ms", "no", "pl", "pt", "ro",
        "ru", "sk", "es", "sv", "ta", "tr", "uk", "vi"
    }

    for model in models:
        # We only care about multilingual models that underpin the agent platform
        if "multilingual" not in model.get("model_id", "").lower():
            continue

        for ml in (model.get("languages") or []):
            lang_id = ml.get("language_id")
            lang_name = ml.get("name")
            if lang_id in supported_convai_ids and lang_name:
                # Store or update name (preferring names already in map to avoid duplicates)
                if lang_id not in lang_map:
                    lang_map[lang_id] = lang_name

    result = [{"language": lid, "name": lname} for lid, lname in lang_map.items()]

    # Sort alphabetical
    sorted_list = sorted(result, key=lambda x: x["name"])

    # Pinned English to Index 0
    english = [l for l in sorted_list if l["language"] == "en"]
    others = [l for l in sorted_list if l["language"] != "en"]
    
    final_list = english + others
    logger.info(f"Filtered to {len(final_list)} Conversational AI languages")
    
    _CACHE["languages"]["data"] = final_list
    _CACHE["languages"]["expiry"] = now + CACHE_TTL
    return final_list



# ─── Delete Agent ─────────────────────────────────────────────────────────────

async def delete_elevenlabs_agent(elevenlabs_agent_id: str):
    """Deletes an agent from ElevenLabs."""
    logger.info(f"Deleting ElevenLabs agent | elevenlabs_agent_id={elevenlabs_agent_id}")

    try:
        async with httpx.AsyncClient(timeout=_elevenlabs_timeout(), follow_redirects=True) as client:
            response = await client.delete(
                f"{ELEVENLABS_BASE_URL}/convai/agents/{elevenlabs_agent_id}",
                headers=HEADERS,
            )
    except (httpx.RequestError, httpx.TimeoutException) as e:
        _raise_elevenlabs_unreachable(e)

    if response.status_code == 404:
        logger.warning(f"Agent not found on ElevenLabs, skipping upstream delete | elevenlabs_agent_id={elevenlabs_agent_id}")
        return

    if response.status_code not in [200, 204]:
        logger.error(f"Failed to delete agent | status={response.status_code}")
        raise HTTPException(status_code=response.status_code, detail=f"ElevenLabs error: {response.text}")

    logger.info(f"Agent deleted | elevenlabs_agent_id={elevenlabs_agent_id}")