from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from sqlalchemy.orm import Session
from typing import List, Optional
import os
import uuid

from database import get_db
from models.knowledge_base import KnowledgeBase
from models.admin import Admin
from schemas.knowledge_base import KnowledgeBaseResponse
from utils.id_generator import generate_prefixed_id
from services.knowledge_base_service import (
    create_kb_from_text,
    create_kb_from_file,
    create_kb_from_url,
    delete_kb_from_elevenlabs
)
from logger import get_logger

logger = get_logger("routers.knowledge_base")

router = APIRouter(prefix="/knowledge-bases", tags=["Knowledge Base"])


@router.post("", response_model=KnowledgeBaseResponse)
async def create_knowledge_base(
    admin_id: Optional[str] = Form(None),
    name: str = Form(...),
    kb_type: str = Form(...),  # "text", "file", or "url"
    content: Optional[str] = Form(None),  # For text
    file: Optional[UploadFile] = File(None),  # For file upload
    url: Optional[str] = Form(None),  # For URL
    db: Session = Depends(get_db)
):
    """
    Create a knowledge base under an Admin account - either from text, file, or URL.
    """
    resolved_admin_id = (admin_id or "").strip()
    if not resolved_admin_id:
        first_admin = db.query(Admin).first()
        if not first_admin:
            raise HTTPException(status_code=400, detail="admin_id is required and no admin exists.")
        resolved_admin_id = first_admin.id

    logger.info(f"Creating KB | admin_id={resolved_admin_id} | name={name} | type={kb_type}")

    # Handle empty strings from Swagger UI
    if content is not None and content.strip() == "":
        content = None

    if file is not None and hasattr(file, 'filename') and file.filename == "":
        file = None

    # Validate admin
    admin = db.query(Admin).filter(Admin.id == resolved_admin_id).first()
    if not admin:
        logger.warning(f"Admin not found | admin_id={resolved_admin_id}")
        raise HTTPException(status_code=404, detail="Admin not found")
    
    # Validate kb_type
    if kb_type not in ["text", "file", "url"]:
        raise HTTPException(status_code=400, detail="kb_type must be 'text', 'file', or 'url'")
    
    # Create KB on ElevenLabs
    try:
        if kb_type == "text":
            if not content:
                raise HTTPException(status_code=400, detail="Content required for text KB")
            logger.info(f"Creating text KB | name={name} | content_length={len(content)}")
            kb_id = await create_kb_from_text(name, content)
            kb_metadata = {"text": content}
        
        elif kb_type == "file":
            if not file:
                raise HTTPException(status_code=400, detail="File required for file KB")
            
            logger.info(f"Creating file KB | name={name} | filename={file.filename}")
            
            # Save file temporarily
            temp_dir = "/tmp/kb_uploads"
            os.makedirs(temp_dir, exist_ok=True)
            temp_path = f"{temp_dir}/{uuid.uuid4()}_{file.filename}"
            
            try:
                with open(temp_path, "wb") as f:
                    content_bytes = await file.read()
                    f.write(content_bytes)
                    logger.debug(f"File saved temporarily | path={temp_path} | size={len(content_bytes)} bytes")
                
                kb_id = await create_kb_from_file(name, temp_path)
            finally:
                if os.path.exists(temp_path):
                    os.remove(temp_path)
                    logger.debug(f"Temp file deleted | path={temp_path}")
            kb_metadata = {"filename": file.filename}
        
        elif kb_type == "url":
            if not url:
                raise HTTPException(status_code=400, detail="URL required for url KB")
            logger.info(f"Creating URL KB | name={name} | url={url}")
            kb_id = await create_kb_from_url(name, url)
            kb_metadata = {"url": url}
    
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"KB creation failed | error={str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"KB creation failed: {str(e)}")
    
    # Save to DB under Admin
    kb = KnowledgeBase(
        id=generate_prefixed_id(db, "KB", "knowledge_bases"),
        admin_id=resolved_admin_id,
        name=name,
        elevenlabs_kb_id=kb_id,
        type=kb_type,
        kb_metadata=kb_metadata
    )
    db.add(kb)
    db.commit()
    db.refresh(kb)
    
    logger.info(f"KB saved to DB | kb_id={kb.id} | elevenlabs_kb_id={kb_id}")
    return kb


@router.get("", response_model=List[KnowledgeBaseResponse])
def list_knowledge_bases(
    admin_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """List KBs for an Admin, or all KBs if admin_id is omitted."""
    resolved_admin_id = admin_id
    logger.info(f"Listing KBs | admin_id={resolved_admin_id}")

    if resolved_admin_id is not None:
        admin = db.query(Admin).filter(Admin.id == resolved_admin_id).first()
        if not admin:
            raise HTTPException(status_code=404, detail="Admin not found")
        kbs = db.query(KnowledgeBase).filter(KnowledgeBase.admin_id == resolved_admin_id).order_by(KnowledgeBase.created_at.desc()).all()
    else:
        kbs = db.query(KnowledgeBase).order_by(KnowledgeBase.created_at.desc()).all()

    logger.info(f"Found {len(kbs)} KBs | admin_id={resolved_admin_id}")
    return kbs


@router.get("/{kb_id}", response_model=KnowledgeBaseResponse)
def get_knowledge_base(
    kb_id: str,
    admin_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """Get a specific KB"""
    resolved_admin_id = admin_id
    logger.info(f"Fetching KB | kb_id={kb_id} | admin_id={resolved_admin_id}")

    query = db.query(KnowledgeBase).filter(KnowledgeBase.id == kb_id)
    if resolved_admin_id:
        query = query.filter(KnowledgeBase.admin_id == resolved_admin_id)
    kb = query.first()

    if not kb:
        logger.warning(f"KB not found | kb_id={kb_id}")
        raise HTTPException(status_code=404, detail="KB not found")
    return kb


@router.patch("/{kb_id}", response_model=KnowledgeBaseResponse)
def rename_knowledge_base(
    kb_id: str,
    admin_id: Optional[str] = Query(None),
    name: str = Form(...),
    db: Session = Depends(get_db)
):
    """Rename a KB in the local database"""
    resolved_admin_id = admin_id
    logger.info(f"Renaming KB | kb_id={kb_id} | admin_id={resolved_admin_id} | new_name={name}")

    query = db.query(KnowledgeBase).filter(KnowledgeBase.id == kb_id)
    if resolved_admin_id:
        query = query.filter(KnowledgeBase.admin_id == resolved_admin_id)
    kb = query.first()

    if not kb:
        logger.warning(f"KB not found for rename | kb_id={kb_id}")
        raise HTTPException(status_code=404, detail="KB not found")

    kb.name = name
    db.commit()
    db.refresh(kb)

    logger.info(f"KB renamed successfully | kb_id={kb_id}")
    return kb


@router.delete("/{kb_id}")
async def delete_knowledge_base(
    kb_id: str,
    admin_id: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    """Delete a KB (from both DB and ElevenLabs)"""
    resolved_admin_id = admin_id
    logger.info(f"Deleting KB | kb_id={kb_id} | admin_id={resolved_admin_id}")

    query = db.query(KnowledgeBase).filter(KnowledgeBase.id == kb_id)
    if resolved_admin_id:
        query = query.filter(KnowledgeBase.admin_id == resolved_admin_id)
    kb = query.first()
    
    if not kb:
        logger.warning(f"KB not found for deletion | kb_id={kb_id}")
        raise HTTPException(status_code=404, detail="KB not found")
    
    # Delete from ElevenLabs first
    try:
        await delete_kb_from_elevenlabs(kb.elevenlabs_kb_id)
    except Exception as e:
        logger.error(f"Failed to delete from ElevenLabs | kb_id={kb.elevenlabs_kb_id} | error={str(e)}")
        # Continue anyway - delete from DB
    
    # Then delete from DB
    db.delete(kb)
    db.commit()
    
    logger.info(f"KB deleted successfully | kb_id={kb_id}")
    return {"message": "KB deleted successfully"}