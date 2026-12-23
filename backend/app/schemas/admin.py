from datetime import datetime
from pydantic import BaseModel, Field


class AdminCreate(BaseModel):
    """Request body for creating a new admin account."""
    admin_name: str = Field(..., min_length=1, description="Unique admin username")
    password: str = Field(..., min_length=1, description="Plain-text password (hashed before storing)")


class AdminLogin(BaseModel):
    """Request body for authenticating an admin."""
    admin_name: str = Field(..., min_length=1, description="Admin username")
    password: str = Field(..., min_length=1, description="Admin password")


class AdminResponse(BaseModel):
    """Admin details returned by API (never exposes password)."""
    id: str
    admin_name: str
    created_at: datetime

    class Config:
        from_attributes = True


class AdminAuthResponse(BaseModel):
    """Response returned after successful admin authentication."""
    authenticated: bool
    message: str
    admin: AdminResponse
