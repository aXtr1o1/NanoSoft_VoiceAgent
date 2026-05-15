from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query
from sqlalchemy.orm import Session
from uuid import UUID
from typing import List, Optional
import os
import uuid

from database import get_db
from models.knowledge_base import KnowledgeBase
from models.user import User
from schemas.knowledge_base import KnowledgeBaseResponse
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
    user_id: UUID = Form(...),
    name: str = Form(...),
    kb_type: str = Form(...),  # "text", "file", or "url"
    content: Optional[str] = Form(None),  # For text
    file: Optional[UploadFile] = File(None),  # For file upload
    url: Optional[str] = Form(None),  # For URL
    db: Session = Depends(get_db)
):
    """
    Create a knowledge base - either from text or file.
    
    **For TEXT KB:**
    - kb_type = "text"
    - name = your KB name
    - content = your text content
    - file = (leave empty)
    
    **For FILE KB:**
    - kb_type = "file"
    - name = your KB name
    - content = (leave empty)
    - file = upload your PDF/file
    
    **For URL KB:**
    - kb_type = "url"
    - name = your KB name
    - url = the webpage URL to scrape
    """
    logger.info(f"Creating KB | user_id={user_id} | name={name} | type={kb_type}")
    
    # ✅ FIX: Handle empty strings from Swagger UI
    if content is not None and content.strip() == "":
        content = None
    
    # ✅ FIX: Handle when file is sent as empty string
    if file is not None and hasattr(file, 'filename') and file.filename == "":
        file = None
    
    # Validate user
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        logger.warning(f"User not found | user_id={user_id}")
        raise HTTPException(status_code=404, detail="User not found")
    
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
    
    # Save to DB
    kb = KnowledgeBase(
        user_id=user_id,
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
def list_knowledge_bases(user_id: UUID, db: Session = Depends(get_db)):
    """List all KBs for a user"""
    logger.info(f"Listing KBs | user_id={user_id}")
    
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    kbs = db.query(KnowledgeBase).filter(KnowledgeBase.user_id == user_id).order_by(KnowledgeBase.created_at.desc()).all()
    logger.info(f"Found {len(kbs)} KBs | user_id={user_id}")
    return kbs


@router.get("/{kb_id}", response_model=KnowledgeBaseResponse)
def get_knowledge_base(kb_id: UUID, user_id: UUID, db: Session = Depends(get_db)):
    """Get a specific KB"""
    logger.info(f"Fetching KB | kb_id={kb_id} | user_id={user_id}")
    
    kb = db.query(KnowledgeBase).filter(
        KnowledgeBase.id == kb_id,
        KnowledgeBase.user_id == user_id
    ).first()
    
    if not kb:
        logger.warning(f"KB not found | kb_id={kb_id}")
        raise HTTPException(status_code=404, detail="KB not found")
    
@router.patch("/{kb_id}", response_model=KnowledgeBaseResponse)
def rename_knowledge_base(
    kb_id: UUID, 
    user_id: UUID = Query(...), 
    name: str = Form(...), 
    db: Session = Depends(get_db)
):
    """Rename a KB in the local database"""
    logger.info(f"Renaming KB | kb_id={kb_id} | user_id={user_id} | new_name={name}")
    
    kb = db.query(KnowledgeBase).filter(
        KnowledgeBase.id == kb_id,
        KnowledgeBase.user_id == user_id
      ).first()
    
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
    kb_id: UUID, 
    user_id: UUID = Query(...), 
    db: Session = Depends(get_db)
):
    """Delete a KB (from both DB and ElevenLabs)"""
    logger.info(f"Deleting KB | kb_id={kb_id} | user_id={user_id}")
    
    kb = db.query(KnowledgeBase).filter(
        KnowledgeBase.id == kb_id,
        KnowledgeBase.user_id == user_id
    ).first()
    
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