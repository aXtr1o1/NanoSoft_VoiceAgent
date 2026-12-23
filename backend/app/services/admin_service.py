import hashlib
import hmac
import secrets
from fastapi import HTTPException
from sqlalchemy.orm import Session

from models.admin import Admin
from schemas.admin import AdminCreate, AdminLogin
from utils.id_generator import generate_prefixed_id
from logger import get_logger

logger = get_logger("services.admin")


def hash_password(password: str) -> str:
    """Hash a plain-text password using scrypt with a random 16-byte salt."""
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
    )
    return f"{salt}${derived.hex()}"


def verify_password(plain_password: str, stored_hash: str) -> bool:
    """Verify a plain-text password against a stored 'salt$hash' string."""
    try:
        salt, expected_hex = stored_hash.split("$", 1)
    except ValueError:
        return False

    derived = hashlib.scrypt(
        plain_password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
    )
    return hmac.compare_digest(derived.hex(), expected_hex)


def create_admin(db: Session, body: AdminCreate) -> Admin:
    """Create a new admin user with a hashed password."""
    admin_name = body.admin_name.strip()
    if not admin_name or not body.password:
        raise HTTPException(status_code=400, detail="admin_name and password are required.")

    existing = db.query(Admin).filter(Admin.admin_name == admin_name).first()
    if existing:
        logger.warning(f"Admin registration failed — already exists | admin_name={admin_name}")
        raise HTTPException(status_code=400, detail="Admin username already exists.")

    admin = Admin(
        id=generate_prefixed_id(db, "ADM", "admin"),
        admin_name=admin_name,
        password=hash_password(body.password),
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)

    logger.info(f"Admin created | id={admin.id} | admin_name={admin.admin_name}")
    return admin


def authenticate_admin(db: Session, body: AdminLogin) -> Admin:
    """Authenticate an admin by verifying admin_name and hashed password."""
    admin_name = body.admin_name.strip()
    admin = db.query(Admin).filter(Admin.admin_name == admin_name).first()

    if not admin or not verify_password(body.password, admin.password):
        logger.warning(f"Admin authentication failed | admin_name={admin_name}")
        raise HTTPException(status_code=401, detail="Invalid admin username or password.")

    logger.info(f"Admin authenticated | id={admin.id} | admin_name={admin.admin_name}")
    return admin
