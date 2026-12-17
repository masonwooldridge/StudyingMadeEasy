import json
import logging
import uuid
from pathlib import Path
from services.embedding_service import generate_embedding
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pypdf.errors import PdfReadError
from sqlalchemy import select
from sqlalchemy.orm import Session

from database import get_db
from dependencies import get_current_user
from models.course import Course
from models.document import Document
from models.user import User
from schemas.document import DocumentResponse

from models.document_chunk import DocumentChunk
from services.document_processor import extract_pdf_pages, chunk_text

router = APIRouter(
    prefix="/courses/{course_id}/documents",
    tags=["documents"],
)

UPLOAD_DIR = Path("uploads")
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_PDF_PAGES = 250
MAX_CHUNKS = 2_500
MAX_MANUAL_PAGES = 12
MAX_TRANSCRIPT_LENGTH = 5_000
TRANSCRIPT_PREFIX = "[Reviewed transcription]\n"
logger = logging.getLogger(__name__)


def get_user_course(
    course_id: int,
    current_user: User,
    db: Session,
) -> Course:
    course = db.scalar(
        select(Course).where(
            Course.id == course_id,
            Course.user_id == current_user.id,
        )
    )

    if not course:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found",
        )

    return course


@router.post(
    "",
    response_model=DocumentResponse,
    status_code=status.HTTP_201_CREATED,
)
def upload_document(
    course_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    reviewed_transcripts: str | None = Form(default=None),
):
    get_user_course(course_id, current_user, db)

    if file.content_type != "application/pdf":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF files are supported",
        )

    original_filename = Path(file.filename or "document.pdf").name

    course_directory = UPLOAD_DIR / str(course_id)
    course_directory.mkdir(parents=True, exist_ok=True)

    stored_filename = f"{uuid.uuid4()}.pdf"
    file_path = course_directory / stored_filename

    try:
        with file_path.open("xb") as buffer:
            size = 0
            while block := file.file.read(1024 * 1024):
                size += len(block)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(413, "PDFs must be 20 MB or smaller.")
                buffer.write(block)

        scanned_pages: list[int] = []
        try:
            pages = extract_pdf_pages(str(file_path), max_pages=MAX_PDF_PAGES, scanned_pages=scanned_pages)
        except PdfReadError as exc:
            raise HTTPException(422, str(exc) if exc.args and exc.args[0] in {
                "Unlock the PDF before uploading it.",
                f"PDFs must have {MAX_PDF_PAGES} pages or fewer.",
            } else "This PDF could not be read. Try opening and saving a fresh copy.") from exc
        if scanned_pages and reviewed_transcripts is None:
            raise HTTPException(422, {
                "code": "scan_pages_need_text",
                "message": "These pages have little or no selectable text. Nothing was uploaded.",
                "pages": scanned_pages,
                "can_paste": len(scanned_pages) <= MAX_MANUAL_PAGES,
            })
        if reviewed_transcripts is not None:
            if len(reviewed_transcripts) > MAX_MANUAL_PAGES * (MAX_TRANSCRIPT_LENGTH * 6 + 50):
                raise HTTPException(422, "Reviewed text is too long.")
            try:
                reviewed = json.loads(reviewed_transcripts)
            except ValueError as exc:
                raise HTTPException(422, "The reviewed text must be keyed by PDF page number.") from exc
            if (not scanned_pages or len(scanned_pages) > MAX_MANUAL_PAGES
                    or not isinstance(reviewed, dict)
                    or set(reviewed) != {str(page) for page in scanned_pages}):
                raise HTTPException(422, "Provide a transcript for each flagged page only.")
            for page in scanned_pages:
                raw = reviewed[str(page)]
                if not isinstance(raw, str) or not 15 <= len(raw.strip()) <= MAX_TRANSCRIPT_LENGTH:
                    raise HTTPException(422, f"Page {page}: enter 15 to 5,000 characters of reviewed text.")
                pages.append({"page_number": page, "text": raw.strip(), "transcribed": True})

        chunks = [(page["page_number"], chunk, page.get("transcribed", False))
                  for page in sorted(pages, key=lambda page: page["page_number"])
                  for chunk in chunk_text(page["text"])]
        if not chunks:
            raise HTTPException(422, "No selectable text found. Run OCR on the PDF before uploading it.")
        if len(chunks) > MAX_CHUNKS:
            raise HTTPException(422, "This PDF contains too much text. Split it before uploading.")

        document = Document(filename=original_filename, file_path=str(file_path), course_id=course_id)
        db.add(document)
        db.flush()
        for index, (page, chunk, transcribed) in enumerate(chunks):
            db.add(DocumentChunk(
                document_id=document.id,
                content=TRANSCRIPT_PREFIX + chunk if transcribed else chunk,
                page_number=page,
                chunk_index=index,
                embedding=generate_embedding(chunk),
            ))
        db.commit()
    except Exception as exc:
        db.rollback()
        file_path.unlink(missing_ok=True)
        if isinstance(exc, HTTPException):
            raise
        logger.exception("Document indexing failed (course %s)", course_id)
        raise HTTPException(500, "Couldn't index the PDF. Nothing was added; please try again.") from exc
    finally:
        file.file.close()


    return document


@router.get(
    "",
    response_model=list[DocumentResponse],
)
def get_documents(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    get_user_course(course_id, current_user, db)

    documents = db.scalars(
        select(Document)
        .where(Document.course_id == course_id)
        .order_by(Document.created_at.desc())
    ).all()

    return list(documents)
