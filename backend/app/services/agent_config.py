# services/agent_config.py
# Fixed data collection fields for ElevenLabs agents.
# TODO: Replace get_agent_config() body with an API call when config endpoint is ready:
#   response = await httpx.AsyncClient().get("https://your-config-endpoint/agent-config")
#   return response.json()

FIXED_DATA_COLLECTION_FIELDS = {
    "Building":           "Building name where the issue is located",
    "Location":           "Exact locality or location within the building",
    "Spot":               "Specific room, cabin, or area where the issue is located",
    "CustName":           "Full name of the caller",
    "ContactNo":          "Phone number of the caller",
    "EmailID":            "Email address of the caller if provided",
    "ComplaintNo":        "Complaint or ticket number if available",
    "ClientWONO":         "Client work order number if available",
    "Date":               "Date and time the complaint was raised",
    "PreferredDt":        "Preferred date and time for visit as spoken by caller",
    "ModeofContact":      "Mode of contact used by the caller",
    "ServiceType":        "Type of service or issue reported",
    "ComplaintType":      "Type of complaint raised",
    "WorkOrderType":      "Type of work order",
    "NatureofComplaint":  "Nature of the complaint as matched from knowledge base",
    "DetailedDescription":"Detailed description of the issue as spoken by caller",
    "Priority":           "Priority level of the complaint",
    "Division":           "Division responsible for handling the complaint",
    "Discipline":         "Discipline under which the complaint falls",
    "UserID":             "User ID of the agent handling the complaint",
    "Status":             "Current status of the complaint",
    "ContractStatus":     "Contract status related to the complaint",
}

async def get_agent_config() -> dict:
    return {
        "data_collection_fields": FIXED_DATA_COLLECTION_FIELDS,
        # Future: "knowledge_base": [...]
    }