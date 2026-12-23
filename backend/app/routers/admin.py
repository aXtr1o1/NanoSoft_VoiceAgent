from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from schemas.admin import AdminAuthResponse, AdminCreate, AdminLogin, AdminResponse
from services.admin_service import authenticate_admin, create_admin

router = APIRouter(prefix="/admin", tags=["Admin"])


@router.post("/register", response_model=AdminResponse)
def register_admin(body: AdminCreate, db: Session = Depends(get_db)):
    """Create an admin account with a hashed password."""
    return create_admin(db, body)


@router.post("/login", response_model=AdminAuthResponse)
def login_admin(body: AdminLogin, db: Session = Depends(get_db)):
    """Authenticate an admin using admin_name and password."""
    admin = authenticate_admin(db, body)
    return AdminAuthResponse(
        authenticated=True,
        message="Admin authenticated successfully.",
        admin=admin,
    )
