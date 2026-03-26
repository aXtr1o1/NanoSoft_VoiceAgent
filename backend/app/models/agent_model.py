from pydantic import BaseModel
from typing import List
class CreateAgentRequest(BaseModel):
    agent_name: str
    system_prompt: str
    data_collection_fields: List[str] = []