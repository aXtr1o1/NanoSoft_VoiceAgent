# ============================================================
# services/prompt_builder.py
# Handles merging of the Fixed Base Prompt with the Admin
# Custom Prompt before sending to ElevenLabs agent creation.
#
# Fixed Base Prompt  → always attached, never changes per agent
# Admin Custom Prompt → per company: name, buildings, tone etc.
# Merged Prompt      → what actually gets sent to ElevenLabs
# ============================================================

import os
from logger import get_logger

logger = get_logger("services.prompt_builder")

# Path to the fixed base prompt file
FIXED_PROMPT_PATH = os.path.join(
    os.path.dirname(__file__), "..", "prompts", "fixed_base_prompt.txt"
)

# Placeholder in fixed prompt where admin section gets injected
ADMIN_PLACEHOLDER = "[ADMIN_CUSTOM_PROMPT_PLACEHOLDER]"


def load_fixed_base_prompt() -> str:
    """
    Loads the fixed base prompt from the txt file.
    This is the core FM AI behavior — always attached to every agent.
    """
    try:
        with open(FIXED_PROMPT_PATH, "r", encoding="utf-8") as f:
            content = f.read()
        logger.info("Fixed base prompt loaded successfully")
        return content
    except FileNotFoundError:
        logger.error(f"Fixed base prompt file not found at: {FIXED_PROMPT_PATH}")
        raise FileNotFoundError(
            f"Fixed base prompt not found. Expected at: {FIXED_PROMPT_PATH}"
        )


def build_merged_prompt(admin_custom_prompt: str, agent_name: str = "Nano AI") -> str:
    """
    Merges the fixed base prompt with the admin's custom prompt.

    Args:
        admin_custom_prompt: The custom section written by the admin.
                             Contains company name, buildings, tone etc.
        agent_name: The name of the agent to inject into the prompt.

    Returns:
        The full merged system prompt to send to ElevenLabs.

    How it works:
        1. Load the fixed base prompt.
        2. Replace [ADMIN_CUSTOM_PROMPT_PLACEHOLDER] with the admin's custom content.
        3. Replace {{agent_name}} with the actual agent name.
    """
    logger.info(f"Building merged system prompt for agent: {agent_name}")

    # Load the fixed base
    fixed_prompt = load_fixed_base_prompt()

    # Check placeholder exists in the fixed prompt
    if ADMIN_PLACEHOLDER not in fixed_prompt:
        logger.warning(
            "Placeholder not found in fixed prompt — "
            "appending admin prompt at the end instead"
        )
        merged = f"{fixed_prompt}\n\n{admin_custom_prompt}"
    else:
        # Replace placeholder with admin content
        merged = fixed_prompt.replace(ADMIN_PLACEHOLDER, admin_custom_prompt)

    # Inject agent name
    merged = merged.replace("{{agent_name}}", agent_name)

    logger.info(
        f"Merged prompt built successfully | "
        f"total_length={len(merged)} chars"
    )

    return merged