import logging
import os
import re

from openai import APIError

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from database import get_db
from dependencies import get_current_user
from models.course import Course
from models.document import Document
from models.document_chunk import DocumentChunk
from models.user import User
from schemas.tutor import TutorRequest, TutorResponse, TutorSource
from services.embedding_service import generate_embedding
from services.generation_budget import reserve_generation
from services.llm_service import INSUFFICIENT_EVIDENCE, TutorAnswerUnavailable, generate_tutor_answer
from services.retrieval import passes_tutor_gate, rerank, resolve_search_query

router = APIRouter(
    prefix="/courses/{course_id}",
    tags=["tutor"],
)

MAX_CONTEXT_CHUNKS = 5
logger = logging.getLogger(__name__)


def no_evidence(message: str) -> TutorResponse:
    return TutorResponse(outcome="no_evidence", answer=message, sources=[])


def excerpt_fallback(sources: list[TutorSource], reason: str = "I couldn’t provide a reliable explanation right now.") -> TutorResponse:
    shown = sources[:3]
    links = " ".join(f"[{source.citation}]" for source in shown)
    return TutorResponse(
        outcome="excerpts_only",
        answer=(
            f"{reason} These are the closest passages I found, not a verified answer. "
            f"Open them to check the notes, or try again. {links}"
        ),
        sources=shown,
    )


@router.post(
    "/tutor",
    response_model=TutorResponse,
)
def ask_tutor(
    course_id: int,
    data: TutorRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _answer_course_question(course_id, data, db, current_user)


@router.post("/documents/{document_id}/tutor", response_model=TutorResponse)
def ask_pdf_tutor(
    course_id: int,
    document_id: int,
    data: TutorRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _answer_course_question(course_id, data, db, current_user, document_id=document_id)


def _answer_course_question(
    course_id: int, data: TutorRequest, db: Session, current_user: User, *, document_id: int | None = None
) -> TutorResponse:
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

    filters = [Document.course_id == course_id, DocumentChunk.embedding.is_not(None)]
    if document_id is not None:
        found = db.scalar(select(Document.id).where(Document.id == document_id, Document.course_id == course_id))
        if found is None:
            raise HTTPException(404, "This PDF isn’t in the course anymore.")
        filters.append(Document.id == document_id)

    search_query = resolve_search_query(
        data.question, [(message.role, message.content) for message in data.history]
    )
    try:
        query_embedding = generate_embedding(search_query)
    except Exception as exc:
        logger.error("Tutor retrieval unavailable: %s", type(exc).__name__)
        raise HTTPException(503, "Search is temporarily unavailable. Your notes are still saved. Please try again.") from exc

    distance = DocumentChunk.embedding.cosine_distance(query_embedding)

    results = db.execute(
        select(
            DocumentChunk,
            Document.filename,
            distance.label("distance"),
        )
        .join(
            Document,
            DocumentChunk.document_id == Document.id,
        )
        .where(*filters)
        .order_by(distance)
        .limit(data.limit)
    ).all()

    if not results:
        if document_id is not None:
            return no_evidence("This PDF doesn’t have any searchable text. Check it in Materials or try all course notes.")
        return no_evidence("There are no searchable notes in this course yet. Add a PDF in Materials, then try again.")

    relevant_results = []

    for chunk, filename, distance_value in results:
        similarity = 1.0 - float(distance_value)

        if passes_tutor_gate(similarity):
            relevant_results.append(
                (chunk, filename, similarity)
            )

    if os.getenv("TUTOR_RERANK", "").lower() == "true":
        relevant_results = rerank(search_query, relevant_results, lambda item: item[0].content)

    relevant_results = relevant_results[:MAX_CONTEXT_CHUNKS]

    if not relevant_results:
        if document_id is not None:
            return no_evidence("I didn’t find enough evidence in this PDF. Try a narrower question or switch to all course notes.")
        return no_evidence(
            "I couldn't find enough relevant information in your uploaded course materials. "
            "Try a more specific question or add the page that covers it."
        )

    context_parts = []
    sources = []

    for citation, (chunk, filename, similarity) in enumerate(relevant_results, 1):
        page_label = (
            f"Page {chunk.page_number}"
            if chunk.page_number is not None
            else "Unknown page"
        )

        context_parts.append(
            f"[{citation}] [Source: {filename}, {page_label}]\n"
            f"{chunk.content}"
        )

        sources.append(
            TutorSource(
                chunk_id=chunk.id,
                document_id=chunk.document_id,
                filename=filename,
                page_number=chunk.page_number,
                content=chunk.content,
                similarity=similarity,
                citation=citation,
            )
        )

    context = "\n\n---\n\n".join(context_parts)

    history = [
        {
            "role": message.role,
            "content": message.content,
        }
        for message in data.history
    ]

    try:
        if not reserve_generation(db, current_user.id):
            return excerpt_fallback(sources, "The daily limit for AI explanations was reached.")
    except SQLAlchemyError as exc:
        db.rollback()
        logger.warning("Could not reserve tutor generation: %s", type(exc).__name__)
        return excerpt_fallback(sources)

    try:
        answer = generate_tutor_answer(
            question=data.question,
            context=context,
            history=history,
        )
    except (APIError, TutorAnswerUnavailable) as exc:
        logger.warning("Tutor generation unavailable: %s", type(exc).__name__)
        return excerpt_fallback(sources)

    if answer.strip() == INSUFFICIENT_EVIDENCE:
        return no_evidence(
            "I found related passages, but they don't answer this question. "
            "Try narrowing the question or adding the relevant notes."
        )

    cited = set(re.findall(r"\[(\d+)\]", answer))
    available = {str(source.citation) for source in sources}
    if not cited or not cited <= available:
        logger.info("Tutor answer withheld due to missing or invalid citation references")
        return excerpt_fallback(sources)

    return TutorResponse(answer=answer, sources=sources)
