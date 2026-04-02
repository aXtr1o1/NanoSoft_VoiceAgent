from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from uuid import UUID
from database import get_db
from models.user import User
from schemas.user import UserCreate, UserResponse
from logger import get_logger

logger = get_logger("routers.users")

router = APIRouter(prefix="/users", tags=["Users"])


# ─── Register User ────────────────────────────────────────────────────────────

@router.post("/register", response_model=UserResponse)
def register_user(body: UserCreate, db: Session = Depends(get_db)):
    logger.info(f"Registering new user | email={body.email}")

    existing = db.query(User).filter(User.email == body.email).first()
    if existing:
        logger.warning(f"Registration failed — email already exists | email={body.email}")
        raise HTTPException(status_code=400, detail="Email already registered.")

    user = User(email=body.email, name=body.name)
    db.add(user)
    db.commit()
    db.refresh(user)

    logger.info(f"User registered successfully | user_id={user.id} | email={user.email}")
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