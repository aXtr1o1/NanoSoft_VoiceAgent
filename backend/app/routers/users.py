# ============================================================
# routers/users.py
# CHANGES:
#   - UPDATED: register_user — saves base_url, jwt_token, user_id_header
#   - ADDED: PUT /{user_id}/credentials — update FM credentials after registration
# ============================================================

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from uuid import UUID
from database import get_db
from models.user import User
from schemas.user import UserCreate, UserResponse, UserUpdate
from logger import get_logger

logger = get_logger("routers.users")

router = APIRouter(prefix="/users", tags=["Users"])


# ─── Register User ────────────────────────────────────────────────────────────

@router.post("/register", response_model=UserResponse)
def register_user(body: UserCreate, db: Session = Depends(get_db)):
    logger.info(f"Registering new user | client_id={body.client_id}")

    existing = db.query(User).filter(User.client_id == body.client_id).first()
    if existing:
        logger.warning(f"Registration failed — client_id already exists | client_id={body.client_id}")
        raise HTTPException(status_code=400, detail="Client ID already registered.")

    # ── UPDATED: save FM credentials at registration ──────────────────────────
    user = User(
        client_id=body.client_id,
        name=body.name,
        base_url=body.base_url or None,
        jwt_token=body.jwt_token or None,
        user_id_header=body.user_id_header or None,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    logger.info(f"User registered successfully | user_id={user.id} | client_id={user.client_id}")
    return user


# ─── Login Verification ───────────────────────────────────────────────────────

@router.get("/login_verification", response_model=UserResponse)
def login_verification(username: str = None, db: Session = Depends(get_db)):
    logger.info(f"Login verification | username={username}")
    if not username:
        logger.warning("Username query missing in login_verification")
        raise HTTPException(status_code=400, detail="username query parameter required")

    user = db.query(User).filter(User.name == username).first()
    if not user:
        logger.warning(f"User not found in login_verification | username={username}")
        raise HTTPException(status_code=404, detail="User not found.")

    logger.info(f"User found in login_verification | user_id={user.id} | username={username}")
    return user


# ─── Get User Profile ─────────────────────────────────────────────────────────

@router.get("/{user_id}", response_model=UserResponse)
def get_user(user_id: UUID, db: Session = Depends(get_db)):
    logger.info(f"Fetching user | user_id={user_id}")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        logger.warning(f"User not found | user_id={user_id}")
        raise HTTPException(status_code=404, detail="User not found.")

    logger.info(f"User fetched successfully | user_id={user_id}")
    return user


# ─── NEW: Update FM Credentials ───────────────────────────────────────────────

@router.put("/{user_id}/credentials", response_model=UserResponse)
def update_credentials(user_id: UUID, body: UserUpdate, db: Session = Depends(get_db)):
    """Update FM system credentials for an existing user."""
    logger.info(f"Updating FM credentials | user_id={user_id}")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        logger.warning(f"User not found | user_id={user_id}")
        raise HTTPException(status_code=404, detail="User not found.")

    if body.base_url is not None:
        user.base_url = body.base_url
    if body.jwt_token is not None:
        user.jwt_token = body.jwt_token
    if body.user_id_header is not None:
        user.user_id_header = body.user_id_header

    db.commit()
    db.refresh(user)

    logger.info(f"FM credentials updated | user_id={user_id}")
    return user