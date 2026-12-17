from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from database import get_db
from dependencies import get_current_user
from models.course import Course
from models.document import Document
from models.document_chunk import DocumentChunk
from models.saved_passage import SavedPassage
from models.user import User

router = APIRouter(prefix="/courses/{course_id}/saved-passages", tags=["saved passages"])
MAX_SAVED = 100


class Passage(BaseModel):
    chunk_id: int
    filename: str
    page_number: int | None
    content: str
    saved_at: datetime


def require_course(db: Session, course_id: int, user: User, *, lock: bool = False) -> None:
    q = select(Course.id).where(Course.id == course_id, Course.user_id == user.id)
    if lock:
        q = q.with_for_update()
    if db.scalar(q) is None:
        raise HTTPException(404, "Course not found")


@router.get("", response_model=list[Passage])
def list_passages(course_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    require_course(db, course_id, user)
    result = db.execute(
        select(
            DocumentChunk.id.label("chunk_id"), Document.filename, DocumentChunk.page_number,
            DocumentChunk.content, SavedPassage.created_at.label("saved_at"),
        )
        .select_from(SavedPassage)
        .join(DocumentChunk, SavedPassage.chunk_id == DocumentChunk.id)
        .join(Document, Document.id == DocumentChunk.document_id)
        .where(SavedPassage.course_id == course_id, Document.course_id == course_id)
        .order_by(SavedPassage.created_at.desc(), DocumentChunk.id.desc())
    ).mappings().all()
    return [Passage.model_validate(row) for row in result]


@router.put("/{chunk_id}", status_code=204, response_class=Response)
def save_passage(
    course_id: int, chunk_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    # The course row lock makes check/insert and the per-course cap atomic for concurrent saves.
    require_course(db, course_id, user, lock=True)
    if db.scalar(select(DocumentChunk.id).join(Document).where(
        DocumentChunk.id == chunk_id, Document.course_id == course_id,
    )) is None:
        raise HTTPException(404, "Passage not found")
    if db.get(SavedPassage, (course_id, chunk_id)) is None:
        count = db.scalar(select(func.count()).select_from(SavedPassage).where(SavedPassage.course_id == course_id))
        if count is not None and count >= MAX_SAVED:
            raise HTTPException(409, "Remove an older saved passage before saving another.")
        db.add(SavedPassage(course_id=course_id, chunk_id=chunk_id))
    db.commit()
    return Response(status_code=204)


@router.delete("/{chunk_id}", status_code=204, response_class=Response)
def remove_passage(
    course_id: int, chunk_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    require_course(db, course_id, user, lock=True)
    db.execute(delete(SavedPassage).where(SavedPassage.course_id == course_id, SavedPassage.chunk_id == chunk_id))
    db.commit()
    return Response(status_code=204)
