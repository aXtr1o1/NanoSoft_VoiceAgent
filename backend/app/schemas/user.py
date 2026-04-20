from pydantic import BaseModel, EmailStr
from uuid import UUID
from datetime import datetime


class UserCreate(BaseModel):
    client_id: str
    name: str


class UserResponse(BaseModel):
    id: UUID
    client_id: str
    name: str
    created_at: datetime

    class Config:
        from_attributes = True