# ============================================================
# routers/users.py
# CHANGES:
#   - UPDATED: register_user — saves base_url, jwt_token, user_id_header
#   - ADDED: PUT /{user_id}/credentials — update FM credentials after registration
# ============================================================

import asyncio
import json
import re
from typing import List, Optional
from urllib.parse import urlparse
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from config import SMARTFM_BASE_URL_TEMPLATE, SMARTFM_LOGIN_PASSWORD, SMARTFM_LOGIN_USERNAME
from database import get_db
from external_endpoints import COMPLAINT_ENDPOINTS, build_b2c_url, build_complaint_url
from models.organization import Organization
from models.agent import Agent
from schemas.user import OrganizationCreate, OrganizationResponse, OrganizationUpdate, VerifyUrlRequest, VerifyUrlResponse
from utils.id_generator import generate_prefixed_id
from logger import get_logger

logger = get_logger("routers.organizations")

router = APIRouter(prefix="/organizations", tags=["Organizations"])


def resolve_org_base_url(name: Optional[str], agent_type: Optional[str], base_url: Optional[str]) -> Optional[str]:
    if base_url and base_url.strip():
        return base_url.strip().rstrip("/")
    if (agent_type or "complaint") == "complaint" and name and name.strip():
        if not SMARTFM_BASE_URL_TEMPLATE:
            return None
        slug = name.strip().lower().replace(" ", "")
        return SMARTFM_BASE_URL_TEMPLATE.format(user_name=slug).rstrip("/")
    return None


def serialize_org(org: Organization, db: Session) -> dict:
    agents = db.query(Agent).filter(Agent.organization_id == org.id).all()
    return {
        "id": org.id,
        "admin_id": org.admin_id,
        "name": org.name,
        "base_url": org.base_url,
        "jwt_token": org.jwt_token,
        "user_id_header": org.user_id_header,
        "agent_type": org.agent_type or "complaint",
        "created_at": org.created_at,
        "agent_count": len(agents),
        "active_agent_count": sum(1 for a in agents if getattr(a, "is_active", True)),
    }


# ─── List All Organisations ───────────────────────────────────────────────────

@router.get("", response_model=List[OrganizationResponse])
def list_organizations(
    search: Optional[str] = Query(None),
    agent_type: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """List all organisations for the Admin Console."""
    query = db.query(Organization)
    if agent_type and agent_type != "all":
        query = query.filter(Organization.agent_type == agent_type)
    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        query = query.filter(
            (Organization.name.ilike(term))
            | (Organization.id.ilike(term))
            | (Organization.base_url.ilike(term))
        )
    orgs = query.order_by(Organization.created_at.desc()).all()
    return [serialize_org(o, db) for o in orgs]


async def fetch_smartfm_credentials(base_url: str) -> tuple[str, Optional[str]]:
    """
    Authenticate against SmartFM POST /login to fetch JWT token and userId.
    Returns ("Bearer <token>", "<userId>").
    """
    login_url = build_complaint_url(base_url, "login")
    if not SMARTFM_LOGIN_USERNAME or not SMARTFM_LOGIN_PASSWORD:
        logger.error("[SMARTFM LOGIN] Missing SMARTFM_LOGIN_USERNAME or SMARTFM_LOGIN_PASSWORD in .env")
        raise HTTPException(
            status_code=500,
            detail="SmartFM login credentials are not configured in .env.",
        )

    logger.info(f"[SMARTFM LOGIN] Requesting token | url={login_url} | username={SMARTFM_LOGIN_USERNAME}")
    payload = {
        "username": SMARTFM_LOGIN_USERNAME,
        "password": SMARTFM_LOGIN_PASSWORD,
    }
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
        res = await client.post(login_url, json=payload)

    if res.status_code >= 400:
        logger.error(f"[SMARTFM LOGIN] Failed | url={login_url} | status={res.status_code}")
        raise HTTPException(
            status_code=502,
            detail=f"SmartFM login failed at {login_url} (HTTP {res.status_code}).",
        )

    data = res.json()
    raw_token = (data.get("token") or "").strip()
    if not raw_token:
        logger.error(f"[SMARTFM LOGIN] Missing token in response | url={login_url}")
        raise HTTPException(
            status_code=502,
            detail=f"SmartFM login at {login_url} did not return a token.",
        )

    jwt_token = raw_token if raw_token.lower().startswith("bearer ") else f"Bearer {raw_token}"
    user_id = str(data["userId"]) if data.get("userId") is not None else None
    logger.info(f"[SMARTFM LOGIN] Success | url={login_url} | userId={user_id} | token_received=True")
    return jwt_token, user_id


async def discover_smartfm_endpoints(base_url: str) -> tuple[bool, list[str], list[str], str]:
    """
    Fetch {base_url}-docs/swagger-ui-init.js, extract swaggerDoc.paths,
    and verify all required COMPLAINT_ENDPOINTS are registered.
    Returns (all_ok, available_paths, missing_paths, message).
    """
    docs_init_url = f"{base_url.rstrip('/')}-docs/swagger-ui-init.js"
    logger.info(f"[SWAGGER DISCOVERY] Fetching endpoints | url={docs_init_url}")

    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
            res = await client.get(docs_init_url)
    except httpx.TimeoutException as exc:
        logger.warning(f"[SWAGGER DISCOVERY] Timeout | url={docs_init_url} | error={exc}")
        return (
            False,
            [],
            list(COMPLAINT_ENDPOINTS.values()),
            "Connection timed out while checking this domain. Please try again.",
        )
    except httpx.ConnectError as exc:
        logger.warning(f"[SWAGGER DISCOVERY] Connect failed | url={docs_init_url} | error={exc}")
        return (
            False,
            [],
            list(COMPLAINT_ENDPOINTS.values()),
            "Domain not found or unreachable. Please check the organisation name and try again.",
        )
    except httpx.RequestError as exc:
        logger.warning(f"[SWAGGER DISCOVERY] Request failed | url={docs_init_url} | error={exc}")
        return (
            False,
            [],
            list(COMPLAINT_ENDPOINTS.values()),
            "Unable to connect to this domain. Please check the URL and try again.",
        )

    match = re.search(r'"swaggerDoc"\s*:\s*\{', res.text)
    if match:
        try:
            swagger_doc, _ = json.JSONDecoder().raw_decode(res.text, match.end() - 1)
        except json.JSONDecodeError as exc:
            logger.warning(f"[SWAGGER DISCOVERY] Invalid swaggerDoc JSON | error={exc}")
            return (
                False,
                [],
                list(COMPLAINT_ENDPOINTS.values()),
                "Unable to parse registered endpoints from Swagger documentation.",
            )
    else:
        logger.warning(f"[SWAGGER DISCOVERY] swaggerDoc not found | url={docs_init_url}")
        return (
            False,
            [],
            list(COMPLAINT_ENDPOINTS.values()),
            f"Unable to fetch registered endpoints from {docs_init_url}.",
        )

    available_paths = list((swagger_doc.get("paths") or {}).keys())
    available_set = set(available_paths)
    base_path = urlparse(base_url).path.rstrip("/")

    missing: list[str] = []
    for ep_path in COMPLAINT_ENDPOINTS.values():
        full_path = f"{base_path}{ep_path}" if base_path else ep_path
        if full_path not in available_set and ep_path not in available_set:
            missing.append(ep_path)

    logger.info(
        f"[SWAGGER DISCOVERY] Result | url={base_url} | total_paths={len(available_paths)} | missing={missing}"
    )

    if missing:
        err_msg = (
            f"Endpoint not registered in this domain: {missing[0]}. Please create it first."
            if len(missing) == 1
            else f"These endpoints are not registered in this domain: {', '.join(missing)}. Please create these endpoints first."
        )
        return False, available_paths, missing, err_msg

    return True, available_paths, [], "All required complaint endpoints are registered."


# ─── Verify Organisation URL ──────────────────────────────────────────────────

@router.post("/verify-url", response_model=VerifyUrlResponse)
async def verify_organisation_url(body: VerifyUrlRequest):
    """Test whether an organisation's FM (via Swagger discovery + /login) or Service Provider base URL is reachable."""
    resolved_url = resolve_org_base_url(body.name, body.agent_type, body.base_url)
    if not resolved_url:
        return VerifyUrlResponse(
            reachable=False,
            resolved_url="",
            status_code=None,
            message="Provide a base_url or configure SMARTFM_BASE_URL_TEMPLATE.",
        )

    if (body.agent_type or "complaint") == "complaint":
        all_ok, _, missing, disc_msg = await discover_smartfm_endpoints(resolved_url)
        if not all_ok:
            return VerifyUrlResponse(
                reachable=False,
                resolved_url=resolved_url,
                status_code=404 if missing else None,
                message=disc_msg,
            )

        try:
            _, user_id = await fetch_smartfm_credentials(resolved_url)
            return VerifyUrlResponse(
                reachable=True,
                resolved_url=resolved_url,
                status_code=200,
                message=f"Connected & all complaint endpoints verified (userId: {user_id})",
            )
        except HTTPException as exc:
            return VerifyUrlResponse(
                reachable=False,
                resolved_url=resolved_url,
                status_code=exc.status_code,
                message=str(exc.detail),
            )
        except httpx.RequestError as exc:
            return VerifyUrlResponse(
                reachable=False,
                resolved_url=resolved_url,
                status_code=None,
                message=f"Connection failed: {str(exc)}",
            )

    probe_url = build_b2c_url(resolved_url, "get_main_service")
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
            res = await client.get(probe_url)
            if res.status_code == 404 or res.status_code == 405:
                res = await client.get(resolved_url)

        reachable = res.status_code < 500
        msg = (
            f"Reachable (HTTP {res.status_code})"
            if reachable
            else f"Server returned HTTP {res.status_code}"
        )
        return VerifyUrlResponse(
            reachable=reachable,
            resolved_url=resolved_url,
            status_code=res.status_code,
            message=msg,
        )
    except httpx.RequestError as exc:
        logger.warning(f"URL verification failed | url={resolved_url} | error={exc}")
        return VerifyUrlResponse(
            reachable=False,
            resolved_url=resolved_url,
            status_code=None,
            message=f"Connection failed: {str(exc)}",
        )


# ─── Register User ────────────────────────────────────────────────────────────

@router.post("/register", response_model=OrganizationResponse)
async def register_organization(body: OrganizationCreate, db: Session = Depends(get_db)):
    """Register a new client organization (complaint FM or service_provider B2C)."""
    logger.info(f"Registering new organization | name={body.name} | agent_type={body.agent_type}")

    org_type = body.agent_type or "complaint"
    resolved_url = resolve_org_base_url(body.name, org_type, body.base_url)

    if org_type == "complaint":
        if not resolved_url:
            raise HTTPException(
                status_code=400,
                detail="Provide a base_url or configure SMARTFM_BASE_URL_TEMPLATE.",
            )
        all_ok, _, _, disc_msg = await discover_smartfm_endpoints(resolved_url)
        if not all_ok:
            raise HTTPException(status_code=400, detail=disc_msg)

    jwt_token = body.jwt_token or None
    user_id_header = body.user_id_header or None

    if org_type == "complaint" and resolved_url and (not jwt_token or not user_id_header):
        try:
            fetched_jwt, fetched_user_id = await fetch_smartfm_credentials(resolved_url)
            jwt_token = jwt_token or fetched_jwt
            user_id_header = user_id_header or fetched_user_id
            logger.info(f"[REGISTER] Auto-fetched SmartFM credentials | org={body.name} | user_id_header={user_id_header}")
        except httpx.RequestError as exc:
            logger.error(f"[REGISTER] SmartFM login unreachable | url={resolved_url} | error={exc}")
            raise HTTPException(
                status_code=502,
                detail=f"Unable to reach SmartFM login at {resolved_url}: {str(exc)}",
            )

    org = Organization(
        id=generate_prefixed_id(db, "ORG", "organizations"),
        admin_id=body.admin_id,
        name=body.name,
        base_url=resolved_url,
        jwt_token=jwt_token,
        user_id_header=user_id_header,
        agent_type=org_type,
    )
    db.add(org)
    db.commit()
    db.refresh(org)

    logger.info(f"Organisation registered successfully | org_id={org.id} | name={org.name} | agent_type={org.agent_type}")
    return serialize_org(org, db)



# ─── Login Verification ───────────────────────────────────────────────────────

@router.get("/{organization_id}", response_model=OrganizationResponse)
def get_organization(organization_id: str, db: Session = Depends(get_db)):
    logger.info(f"Fetching organisation | org_id={organization_id}")

    org = db.query(Organization).filter(Organization.id == organization_id).first()
    if not org:
        logger.warning(f"Organisation not found | org_id={organization_id}")
        raise HTTPException(status_code=404, detail="Organisation not found.")

    logger.info(f"Organisation fetched successfully | org_id={organization_id}")
    return serialize_org(org, db)


# ─── Update Organisation Details ──────────────────────────────────────────────

@router.patch("/{organization_id}", response_model=OrganizationResponse)
async def update_organisation(organization_id: str, body: OrganizationUpdate, db: Session = Depends(get_db)):
    """Update an organisation's name, type, URL, or credentials."""
    org = db.query(Organization).filter(Organization.id == organization_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found.")

    if body.name is not None and body.name.strip():
        org.name = body.name.strip()
    if body.agent_type is not None:
        org.agent_type = body.agent_type
    if body.base_url is not None:
        org.base_url = resolve_org_base_url(org.name, org.agent_type, body.base_url)
    if body.jwt_token is not None:
        org.jwt_token = body.jwt_token
    if body.user_id_header is not None:
        org.user_id_header = body.user_id_header

    if (org.agent_type or "complaint") == "complaint" and org.base_url and (body.base_url is not None or body.agent_type is not None):
        all_ok, _, _, disc_msg = await discover_smartfm_endpoints(org.base_url)
        if not all_ok:
            raise HTTPException(status_code=400, detail=disc_msg)

    db.commit()
    db.refresh(org)
    return serialize_org(org, db)


@router.delete("/{organization_id}")
def delete_organisation(organization_id: str, db: Session = Depends(get_db)):
    """Delete an organisation and its local records."""
    org = db.query(Organization).filter(Organization.id == organization_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organisation not found.")
    db.delete(org)
    db.commit()
    return {"message": "Organisation deleted successfully."}


# ─── Update FM Credentials ────────────────────────────────────────────────────

@router.put("/{organization_id}/credentials", response_model=OrganizationResponse)
def update_credentials(organization_id: str, body: OrganizationUpdate, db: Session = Depends(get_db)):
    """Update FM system credentials for an existing organisation."""
    logger.info(f"Updating FM credentials | org_id={organization_id}")

    org = db.query(Organization).filter(Organization.id == organization_id).first()
    if not org:
        logger.warning(f"Organisation not found | org_id={organization_id}")
        raise HTTPException(status_code=404, detail="Organisation not found.")

    if body.base_url is not None:
        org.base_url = body.base_url
    if body.jwt_token is not None:
        org.jwt_token = body.jwt_token
    if body.user_id_header is not None:
        org.user_id_header = body.user_id_header

    db.commit()
    db.refresh(org)

    logger.info(f"FM credentials updated | org_id={organization_id}")
    return serialize_org(org, db)