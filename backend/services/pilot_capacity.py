"""Small worker guardrails for the single-process pilot deployment."""
from contextlib import contextmanager
from threading import BoundedSemaphore
from collections.abc import Iterator

from fastapi import HTTPException

_password_lane = BoundedSemaphore(1)
_pdf_lane = BoundedSemaphore(1)


@contextmanager
def password_lane() -> Iterator[None]:
    """Queue one short wait without reducing Argon2's security settings."""
    if not _password_lane.acquire(timeout=3):
        raise HTTPException(503, "Sign-in is busy. Wait a moment and try again.", headers={"Retry-After": "5"})
    try:
        yield
    finally:
        _password_lane.release()


@contextmanager
def pdf_indexing_lane() -> Iterator[None]:
    """One active upload-to-index job per process; reject before saving anything."""
    if not _pdf_lane.acquire(blocking=False):
        raise HTTPException(429, "Another PDF is being indexed. This file was not added. Try again shortly.",
                            headers={"Retry-After": "5"})
    try:
        yield
    finally:
        _pdf_lane.release()
