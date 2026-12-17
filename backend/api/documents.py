import errno
import json
import logging
import os
import stat
import uuid
from pathlib import Path
from services.embedding_service import generate_embedding
from services.pilot_capacity import pdf_indexing_lane
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from pypdf.errors import PdfReadError
from sqlalchemy import delete, select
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
    *,
    lock: bool = False,
) -> Course:
    query = select(Course).where(
        Course.id == course_id,
        Course.user_id == current_user.id,
    )
    course = db.scalar(query.with_for_update() if lock else query)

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

    try:
        with pdf_indexing_lane():
            return _index_uploaded_pdf(course_id, file, db, reviewed_transcripts)
    finally:
        file.file.close()


def _index_uploaded_pdf(
    course_id: int, file: UploadFile, db: Session, reviewed_transcripts: str | None,
) -> Document:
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


@router.get("/{document_id}", response_model=DocumentResponse)
def get_document_metadata(
    course_id: int, document_id: int,
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user),
):
    get_user_course(course_id, current_user, db)
    document = db.scalar(select(Document).where(Document.course_id == course_id, Document.id == document_id))
    if document is None:
        raise HTTPException(404, "This PDF isn’t in the course anymore.")
    return document


def _remove_managed_pdf(file_path: str, course_id: int) -> None:
    """Unlink only a generated filename in a real managed course directory."""
    path = Path(file_path)
    expected = UPLOAD_DIR / str(course_id)
    try:
        canonical = str(uuid.UUID(path.stem, version=4)) + ".pdf"
    except ValueError:
        canonical = ""
    if path.parent not in (expected, expected.absolute()) or path.name != canonical:
        raise HTTPException(409, "This file's storage location needs review before it can be removed.")

    # Directory descriptors confine the operation even if either folder changes
    # while we work. O_NOFOLLOW rejects symlinked directories.
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    try:
        base_fd = os.open(UPLOAD_DIR, flags)
    except FileNotFoundError:
        return  # Original files can disappear when the hosting instance restarts.
    except OSError as exc:
        if exc.errno in (errno.ELOOP, errno.ENOTDIR):
            raise HTTPException(409, "This file's storage location needs review before it can be removed.") from exc
        raise
    try:
        try:
            course_fd = os.open(str(course_id), flags, dir_fd=base_fd)
        except FileNotFoundError:
            return
        except OSError as exc:
            if exc.errno in (errno.ELOOP, errno.ENOTDIR):
                raise HTTPException(409, "This file's storage location needs review before it can be removed.") from exc
            raise
        try:
            info = os.stat(path.name, dir_fd=course_fd, follow_symlinks=False)
            if not stat.S_ISREG(info.st_mode):
                raise HTTPException(409, "This file's storage location needs review before it can be removed.")
            os.unlink(path.name, dir_fd=course_fd)
        except FileNotFoundError:
            return
        finally:
            os.close(course_fd)
    finally:
        os.close(base_fd)


@router.delete("/{document_id}", status_code=204, response_class=Response)
def delete_document(
    course_id: int,
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Keep the same lock order as bookmark writes: first the course, then the document.
    get_user_course(course_id, current_user, db, lock=True)
    belongs_to_course = (Document.id == document_id, Document.course_id == course_id)
    document = db.scalar(select(Document).where(*belongs_to_course).with_for_update())
    if document is None:
        return Response(status_code=204)

    try:
        file_path = document.file_path
        # The database cascades this delete to indexed chunks and their bookmarks.
        # Roll back if disk cleanup fails. A commit failure may leave the original
        # absent but the index intact; a retry tolerates a missing original.
        db.execute(delete(Document).where(*belongs_to_course))
        _remove_managed_pdf(file_path, course_id)
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        logger.exception("Document deletion could not be confirmed (course %s, document %s)", course_id, document_id)
        raise HTTPException(500, "Couldn't confirm removal. Refresh the document list before retrying.") from exc
    return Response(status_code=204)
