from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

Content = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=6000)]


class TutorMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: Content


class TutorRequest(BaseModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    history: list[TutorMessage] = Field(default_factory=list, max_length=10)
    limit: int = Field(default=8, ge=1, le=20)


class TutorSource(BaseModel):
    chunk_id: int | None = None
    document_id: int
    filename: str
    page_number: int | None
    content: str
    similarity: float
    citation: int | None = None


class TutorResponse(BaseModel):
    outcome: Literal["answer", "no_evidence", "excerpts_only"] = "answer"
    answer: str
    sources: list[TutorSource]
