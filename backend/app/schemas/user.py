# ============================================================
# schemas/user.py
# CHANGES:
#   - Added: base_url, jwt_token, user_id_header to UserCreate and UserResponse
# ============================================================

from pydantic import BaseModel
from typing import Optional
from uuid import UUID
from datetime import datetime


class UserCreate(BaseModel):
    client_id: str
    name: str
    base_url: Optional[str] = None
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None


class UserResponse(BaseModel):
    id: UUID
    client_id: str
    name: str
    base_url: Optional[str] = None
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class UserUpdate(BaseModel):
    """For updating FM credentials after registration."""
    base_url: Optional[str] = None
    jwt_token: Optional[str] = None
    user_id_header: Optional[str] = None