# ============================================================
# services/b2c_elevenlabs.py
# NEW: ElevenLabs agent creation for the B2C Service Provider agent.
#
# Parallel to services/elevenlabs.py but completely isolated.
# Uses:
#   - service_provider_prompt.txt  (model-based, not rule-based)
#   - B2C_TOOLS                    (get_main_services, get_sub_services,
#                                   get_sub_sub_services, end_conversation)
#
# The existing elevenlabs.py is NOT touched.
# ============================================================

from pathlib import Path
from typing import List, Optional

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
from logger import get_logger

logger = get_logger("services.b2c_elevenlabs")

HEADERS = {
    "xi-api-key": ELEVENLABS_API_KEY,
    "Content-Type": "application/json"
}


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


# ─── Load Service Provider Prompt ─────────────────────────────────────────────

def _load_service_provider_prompt() -> str:
    """Loads the model-based service provider system prompt from file."""
    prompt_path = Path(__file__).resolve().parents[1] / "prompts" / "service_provider_prompt.txt"
    try:
        with open(prompt_path, "r", encoding="utf-8") as f:
            return f.read()
    except FileNotFoundError:
        logger.error(f"[B2C] service_provider_prompt.txt not found at {prompt_path}")
        raise HTTPException(status_code=500, detail="Service provider prompt file not found.")


def _build_b2c_prompt(admin_custom_prompt: str = "", agent_name: str = "") -> str:
    """
    Merges the base service provider prompt with optional admin customization.
    Replaces placeholders:
      - {{agent_name}}                  → actual agent name
      - [ADMIN_CUSTOM_PROMPT_PLACEHOLDER] → admin additions
      - {{current_date}}                → today's date in YYYY-MM-DD
      - {{current_day}}                 → today's day name (e.g. Thursday)
    Also injects a date context block so the model can resolve relative dates
    like "tomorrow", "next Friday", "this weekend" into actual YYYY-MM-DD values.
    """
    from datetime import datetime as _dt
    today = _dt.now()
    today_date_str = today.strftime("%Y-%m-%d")          # e.g. "2026-06-12"
    today_day_str  = today.strftime("%A")                # e.g. "Friday"
    today_display  = today.strftime("%B %d, %Y")         # e.g. "June 12, 2026"

    base = _load_service_provider_prompt()

    # Inject date context so the model knows what "today", "tomorrow", "next Friday" mean.
    # This is appended just before ADMIN NOTES so it's always present.
    date_context = (
        f"================================================================\n"
        f"DATE CONTEXT\n"
        f"================================================================\n"
        f"\n"
        f"Today is {{{{today_day}}}}, {{{{today_date}}}}.\n"
        f"\n"
        f"Use this to resolve what the caller means by 'tomorrow', 'next Friday',\n"
        f"'this weekend', or any relative date. When passing scheduled_date to\n"
        f"save_booking, always convert to YYYY-MM-DD format.\n"
        f"\n"
    )
    base = base.replace(
        "================================================================\nADMIN NOTES",
        date_context + "================================================================\nADMIN NOTES"
    )

    # Replace agent name placeholder
    if agent_name:
        base = base.replace("{{agent_name}}", agent_name)

    # Inject admin custom prompt
    if admin_custom_prompt and admin_custom_prompt.strip():
        base = base.replace("[ADMIN_CUSTOM_PROMPT_PLACEHOLDER]", admin_custom_prompt.strip())
    else:
        base = base.replace("[ADMIN_CUSTOM_PROMPT_PLACEHOLDER]", "(No additional instructions)")

    return base


# ─── B2C Tool Definitions ─────────────────────────────────────────────────────
# ElevenLabs requires every field to have description / dynamic_variable /
# is_system_provided / constant_value — otherwise returns 422.

B2C_TOOLS = [
    {
        "name": "get_main_services",
        "description": (
            "CALL THIS IMMEDIATELY WHEN THE CALL CONNECTS — before saying anything to the caller. "
            "This fetches the live list of all available service categories. "
            "Use the returned service names to introduce yourself and the available services. "
            "Do NOT wait for the caller to ask — call this tool as your very first action. "
            "If the tool returns a [SYSTEM:] instruction, follow it exactly."
        ),
        "url": f"{BACKEND_URL}/b2c-webhook/get-main-services",
        "schema": {
            "type": "object",
            "properties": {
                "user_id": {
                    "type": "string",
                    "dynamic_variable": "user_id"
                },
                "conversation_id": {
                    "type": "string",
                    "dynamic_variable": "conversation_id"
                },
                "attempt": {
                    "type": "integer",
                    "description": (
                        "The current attempt number. Pass 1 on the first call. "
                        "If the tool returns a [SYSTEM:] retry instruction, increment this by 1 "
                        "and call the tool again with attempt=2, then attempt=3 if needed. "
                        "Never exceed 3."
                    )
                }
            },
            "required": []
        },
        "response_timeout_secs": 60,
        "disable_input_during_tool_call": True   # Hard-mutes mic for entire API fetch duration
    },
    {
        "name": "get_sub_services",
        "description": (
            "Fetch sub services under the main service the caller selected. "
            "Call this after the caller picks or clearly indicates a main service category. "
            "Pass the EXACT numeric id of the selected main service from the previous JSON response. NEVER guess. "
            "If the tool returns a [SYSTEM:] retry instruction, follow it exactly."
        ),
        "url": f"{BACKEND_URL}/b2c-webhook/get-sub-services",
        "schema": {
            "type": "object",
            "properties": {
                "main_service_id": {
                    "type": "integer",
                    "description": "The numeric ID (BTCMainServiceIDPK) of the main service the caller selected."
                },
                "main_service_name": {
                    "type": "string",
                    "description": "The name of the selected main service, for context."
                },
                "user_id": {
                    "type": "string",
                    "dynamic_variable": "user_id"
                },
                "conversation_id": {
                    "type": "string",
                    "dynamic_variable": "conversation_id"
                },
                "attempt": {
                    "type": "integer",
                    "description": (
                        "The current attempt number. Pass 1 on the first call. "
                        "If the tool returns a [SYSTEM:] retry instruction, increment this by 1 "
                        "and call the tool again with attempt=2, then attempt=3 if needed. "
                        "Never exceed 3."
                    )
                }
            },
            "required": ["main_service_id"]
        },
        "response_timeout_secs": 60,
        "disable_input_during_tool_call": True   # Hard-mutes mic for entire API fetch duration
    },
    {
        "name": "get_sub_sub_services",
        "description": (
            "Fetch specific service items (with price range) under the selected sub service. "
            "MANDATORY: You MUST call this immediately after the caller picks a sub service. "
            "Never assume a sub service is the final level. Always call this tool to check. "
            "Pass the EXACT main_service_id and sub_service_id from the previous JSON responses. NEVER guess. "
            "If the tool returns a [SYSTEM:] retry instruction, follow it exactly."
        ),
        "url": f"{BACKEND_URL}/b2c-webhook/get-sub-sub-services",
        "schema": {
            "type": "object",
            "properties": {
                "main_service_id": {
                    "type": "integer",
                    "description": "The numeric ID of the main service (from get_main_services result)."
                },
                "sub_service_id": {
                    "type": "integer",
                    "description": "The numeric ID (BTCSubServiceIDPK) of the sub service the caller selected."
                },
                "sub_service_name": {
                    "type": "string",
                    "description": "The name of the selected sub service, for context."
                },
                "user_id": {
                    "type": "string",
                    "dynamic_variable": "user_id"
                },
                "conversation_id": {
                    "type": "string",
                    "dynamic_variable": "conversation_id"
                },
                "attempt": {
                    "type": "integer",
                    "description": (
                        "The current attempt number. Pass 1 on the first call. "
                        "If the tool returns a [SYSTEM:] retry instruction, increment this by 1 "
                        "and call the tool again with attempt=2, then attempt=3 if needed. "
                        "Never exceed 3."
                    )
                }
            },
            "required": ["main_service_id", "sub_service_id"]
        },
        "response_timeout_secs": 60,
        "disable_input_during_tool_call": True   # Hard-mutes mic for entire API fetch duration
    },
    {
        "name": "save_booking",
        "description": (
            "Save the confirmed booking to the system. "
            "Call this ONLY after the caller has confirmed their booking details. "
            "Pass all collected IDs, the scheduled date (YYYY-MM-DD format), "
            "the scheduled time (e.g. '09 AM to 11 AM'), caller name, and phone. "
            "The tool returns either a service request number on success, "
            "a validation message (e.g. day is a week-off — ask the caller for a new date), "
            "or a [SYSTEM:] retry instruction if the booking system is temporarily busy. "
            "If you receive a [SYSTEM:] instruction, follow it exactly — speak warmly, then retry."
        ),
        "url": f"{BACKEND_URL}/b2c-webhook/save-booking",
        "schema": {
            "type": "object",
            "properties": {
                "main_service_id": {
                    "type": "integer",
                    "description": "Numeric ID of the selected main service (from get_main_services result)."
                },
                "main_service_name": {
                    "type": "string",
                    "description": "Name of the selected main service."
                },
                "sub_service_id": {
                    "type": "integer",
                    "description": "Numeric ID of the selected sub service (from get_sub_services result). 0 if none."
                },
                "sub_service_name": {
                    "type": "string",
                    "description": "Name of the selected sub service."
                },
                "sub_sub_service_id": {
                    "type": "integer",
                    "description": "Numeric ID of the selected specific service item (from get_sub_sub_services result). 0 if none."
                },
                "sub_sub_service_name": {
                    "type": "string",
                    "description": "Name of the selected specific service item."
                },
                "quantity": {
                    "type": "integer",
                    "description": "Number of service units the caller wants."
                },
                "caller_name": {
                    "type": "string",
                    "description": "Full name of the caller."
                },
                "caller_phone": {
                    "type": "string",
                    "description": "Phone number of the caller."
                },
                "scheduled_date": {
                    "type": "string",
                    "description": "Preferred date in YYYY-MM-DD format (e.g. '2026-06-14')."
                },
                "scheduled_time": {
                    "type": "string",
                    "description": "Preferred time range (e.g. '09 AM to 11 AM' or '01 PM to 03 PM')."
                },
                "comments": {
                    "type": "string",
                    "description": "Any additional remarks or comments from the caller."
                },
                "user_id": {
                    "type": "string",
                    "dynamic_variable": "user_id"
                },
                "conversation_id": {
                    "type": "string",
                    "dynamic_variable": "conversation_id"
                },
                "attempt": {
                    "type": "integer",
                    "description": (
                        "The current attempt number. Pass 1 on the first call. "
                        "If the tool returns a [SYSTEM:] retry instruction, speak warmly first, "
                        "then call save_booking again with ALL the same parameters but attempt=2, "
                        "then attempt=3 if needed. Never exceed 3."
                    )
                }
            },
            "required": ["main_service_id", "scheduled_date", "scheduled_time"]
        },
        "response_timeout_secs": 90,   # save_booking chains 4 API calls; extra time for retry warmup speech
        "disable_input_during_tool_call": True   # Hard-mutes mic for entire save chain duration
    },
    {
        "name": "end_conversation",
        "description": (
            "End the call cleanly. Call this when the caller is done — "
            "when they say goodbye, thank you that's all, nothing else, or any clear closing intent."
        ),
        "url": f"{BACKEND_URL}/webhook/end-conversation",   # Reuses existing endpoint
        "schema": {
            "type": "object",
            "properties": {
                "reason": {
                    "type": "string",
                    "description": "Brief reason for ending the call."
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
    }
]

# ─── Data Collection Fields for B2C Agent ─────────────────────────────────────
# ElevenLabs platform-level data_collection captures these during the conversation.

B2C_DATA_COLLECTION_FIELDS = {
    "MainServiceID":      "Numeric ID of the selected main service category",
    "MainServiceName":    "Name of the selected main service category",
    "SubServiceID":       "Numeric ID of the selected sub service",
    "SubServiceName":     "Name of the selected sub service",
    "SubSubServiceID":    "Numeric ID of the selected specific service item",
    "SubSubServiceName":  "Name of the selected specific service item",
    "Quantity":           "Number of service units the caller wants",
    "CallerName":         "Full name of the caller if provided",
    "CallerPhone":        "Phone number of the caller if provided",
    "ScheduledDate":      "Preferred date or time for the service visit if mentioned",
    "ServiceRequestNumber": "The generated Service Request Number (SR No) given to the caller at the end of a successful booking."
}


# ─── Create a Single B2C Tool on ElevenLabs ───────────────────────────────────

async def create_b2c_elevenlabs_tool(
    name: str,
    description: str,
    url: str,
    schema: dict,
    response_timeout_secs: int = 20,
    disable_input_during_tool_call: bool = True
) -> str:
    """Creates a single webhook tool on ElevenLabs. Returns tool_id.
    
    disable_input_during_tool_call: When True, ElevenLabs hard-mutes the user's
    microphone for the ENTIRE duration of the tool call — not just while the agent
    is speaking. This is the primary mechanism that prevents caller interference
    during backend API fetches.
    """
    logger.info(f"[B2C] Creating ElevenLabs tool | name={name} | mic_muted={disable_input_during_tool_call}")

    payload = {
        "tool_config": {
            "type": "webhook",
            "name": name,
            "description": description,
            "response_timeout_secs": response_timeout_secs,
            "disable_input_during_tool_call": disable_input_during_tool_call,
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

    logger.debug(f"[B2C] Tool create response | status={response.status_code} | body={response.text[:300]}")

    if response.status_code not in [200, 201]:
        logger.error(f"[B2C] Failed to create tool | name={name} | response={response.text}")
        raise HTTPException(
            status_code=response.status_code,
            detail=f"B2C Tool creation failed: {response.text}"
        )

    tool_id = response.json().get("id") or response.json().get("tool_id")
    logger.info(f"[B2C] Tool created | name={name} | tool_id={tool_id}")
    return tool_id


# ─── Create All B2C Tools ─────────────────────────────────────────────────────

async def create_all_b2c_tools() -> list:
    """Creates all B2C tools on ElevenLabs. Returns list of tool_ids."""
    tool_ids = []
    for tool in B2C_TOOLS:
        try:
            tool_id = await create_b2c_elevenlabs_tool(
                name=tool["name"],
                description=tool["description"],
                url=tool["url"],
                schema=tool["schema"],
                response_timeout_secs=tool.get("response_timeout_secs", 20),
                disable_input_during_tool_call=tool.get("disable_input_during_tool_call", True)
            )
            tool_ids.append(tool_id)
            logger.info(f"[B2C] Tool ready | name={tool['name']} | tool_id={tool_id}")
        except Exception as e:
            logger.error(f"[B2C] Tool creation failed | name={tool['name']} | error={e}")

    logger.info(f"[B2C] Tools created | {len(tool_ids)}/{len(B2C_TOOLS)} | ids={tool_ids}")
    return tool_ids


# ─── Create B2C Agent on ElevenLabs ──────────────────────────────────────────

async def create_b2c_elevenlabs_agent(
    name: str,
    admin_custom_prompt: str,
    voice_id: str,
    knowledge_base_ids: List[str] = [],
    language: Optional[str] = None,
    selected_llm: Optional[str] = None,
) -> str:
    """
    Creates a new B2C Service Provider voice agent on ElevenLabs.

    Steps:
    1. Build merged service provider prompt (model-based).
    2. Create all B2C tools and collect their IDs.
    3. Build agent payload with merged prompt + tool IDs.
    4. Create agent on ElevenLabs, return agent_id.
    """
    logger.info(f"[B2C] Creating ElevenLabs agent | name={name} | voice_id={voice_id}")

    # ── Step 1: Build merged prompt ───────────────────────────────────────────
    merged_prompt = _build_b2c_prompt(admin_custom_prompt=admin_custom_prompt, agent_name=name)
    logger.debug(f"[B2C] Merged prompt length: {len(merged_prompt)} chars")

    # ── Step 2: Create all tools ──────────────────────────────────────────────
    tool_ids = await create_all_b2c_tools()
    if not tool_ids:
        logger.warning("[B2C] No tools were created — agent will have no tool access")

    # ── Step 3: Build payload ─────────────────────────────────────────────────
    payload = {
        "name": name,
        "conversation_config": {
            "agent": {
                "prompt": {
                    "prompt": merged_prompt,
                    "llm": selected_llm or "gemini-2.5-flash",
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
                # Brief first_message — greets the caller immediately on connect.
                # The LLM then calls get_main_services AFTER the user responds,
                # avoiding any silent startup delay while the tool loads.
                "first_message": f"Hi there! I'm {name}. I'm here to help you find and book the right service. Would you like to hear our available services, or do you already have a specific service in mind?",
                "language": language or "en",
                "dynamic_variables": {
                    "dynamic_variable_placeholders": {
                        "client_name": "",
                        "client_id": "",
                        "user_id": "",
                        "sub_user_id": "",
                        "conversation_id": "",
                        "agent_name": "",
                    }
                }
            },
            "tts": {
                "voice_id": voice_id,
                "model_id": "eleven_flash_v2" if (language or "en") == "en" else "eleven_flash_v2_5"
            },
            "turn": {
                # tool_call_timeout must exceed the slowest endpoint (observed: 14-15s).
                # Set to 90s to safely cover all 4 chained save_booking API calls + retries.
                "turn_timeout": 20,
                "silence_end_call_timeout": 90,
                "tool_call_timeout": 90
            }
        },
        "platform_settings": {
            "data_collection": {
                field: {
                    "type": "string",
                    "description": description
                }
                for field, description in B2C_DATA_COLLECTION_FIELDS.items()
            }
        }
    }

    logger.debug(f"[B2C] Tool IDs attached to agent: {tool_ids}")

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

    logger.debug(f"[B2C] ElevenLabs create agent | status={response.status_code}")

    if response.status_code != 200:
        logger.error(
            f"[B2C] Failed to create agent | "
            f"status={response.status_code} | response={response.text}"
        )
        raise HTTPException(
            status_code=response.status_code,
            detail=f"ElevenLabs error (B2C agent): {response.text}"
        )

    agent_id = response.json().get("agent_id")
    logger.info(f"[B2C] Agent created successfully | elevenlabs_agent_id={agent_id}")
    return agent_id


# ─── Update B2C Agent on ElevenLabs ──────────────────────────────────────────

async def update_b2c_elevenlabs_agent(
    elevenlabs_agent_id: str,
    name: str,
    admin_custom_prompt: str,
    voice_id: str,
    knowledge_base_ids: List[str] = [],
    language: Optional[str] = None,
    selected_llm: Optional[str] = None,
):
    """Updates an existing B2C ElevenLabs agent. Re-merges prompt and re-creates tools."""
    logger.info(f"[B2C] Updating ElevenLabs agent | elevenlabs_agent_id={elevenlabs_agent_id}")

    merged_prompt = _build_b2c_prompt(admin_custom_prompt=admin_custom_prompt, agent_name=name)
    tool_ids = await create_all_b2c_tools()

    payload = {
        "name": name,
        "conversation_config": {
            "agent": {
                "prompt": {
                    "prompt": merged_prompt,
                    "llm": selected_llm or "gemini-2.5-flash",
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
                # Brief first_message to immediately greet the caller on connect.
                "first_message": f"Hi there! I'm {name}. I'm here to help you find and book the right service. Would you like to hear our available services, or do you already have a specific service in mind?",
                "language": language or "en",
                "dynamic_variables": {
                    "dynamic_variable_placeholders": {
                        "client_name": "",
                        "client_id": "",
                        "user_id": "",
                        "sub_user_id": "",
                        "conversation_id": "",
                        "agent_name": "",
                    }
                }
            },
            "tts": {
                "voice_id": voice_id,
                "model_id": "eleven_flash_v2" if (language or "en") == "en" else "eleven_flash_v2_5"
            },
            "turn": {
                # tool_call_timeout must exceed the slowest endpoint (observed: 14-15s).
                # Set to 90s to safely cover all 4 chained save_booking API calls + retries.
                "turn_timeout": 20,
                "silence_end_call_timeout": 90,
                "tool_call_timeout": 90
            }
        },
        "platform_settings": {
            "data_collection": {
                field: {
                    "type": "string",
                    "description": description
                }
                for field, description in B2C_DATA_COLLECTION_FIELDS.items()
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
        logger.error(f"[B2C] Failed to update agent | status={response.status_code} | response={response.text}")
        raise HTTPException(
            status_code=response.status_code,
            detail=f"ElevenLabs error (B2C update): {response.text}"
        )

    logger.info(f"[B2C] Agent updated successfully | elevenlabs_agent_id={elevenlabs_agent_id}")
