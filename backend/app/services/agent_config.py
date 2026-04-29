# services/agent_config.py
# Fixed data collection fields for ElevenLabs agents.
# TODO: Replace get_agent_config() body with an API call when config endpoint is ready:
#   response = await httpx.AsyncClient().get("https://your-config-endpoint/agent-config")
#   return response.json()

FIXED_DATA_COLLECTION_FIELDS = {
    "customer_name":       "Full name of the caller",
    "customer_phone":      "Phone number of the caller",
    "building_name":       "Building name where the issue is located",
    "floor_name":          "Floor name or number where the issue is located",
    "spot_name":           "Specific room, cabin, or area where the issue is located",
    "nature_of_complaint": "One-line description of the issue as described by the caller",
}
async def get_agent_config() -> dict:
    return {
        "data_collection_fields": FIXED_DATA_COLLECTION_FIELDS,
        # Future: "knowledge_base": [...]
    }