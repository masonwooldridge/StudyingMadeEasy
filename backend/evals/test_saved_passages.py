"""Exercise the course-scoped bookmarks and their real SQL joins."""
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

with patch.dict(os.environ, {"DATABASE_URL": "sqlite://", "JWT_SECRET_KEY": "bookmark-test-only-key"}):
    from api import saved_passages
    from database import Base, get_db
    from dependencies import get_current_user
    from models.course import Course
    from models.document import Document
    from models.document_chunk import DocumentChunk
    from models.user import User


class SavedPassageTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(self.engine.dispose)
        Base.metadata.create_all(self.engine)
        with Session(self.engine) as db:
            db.add_all([User(id=1, email="qa-a@example.com", hashed_password="test"),
                        User(id=2, email="qa-b@example.com", hashed_password="test")])
            db.flush()
            db.add_all([Course(id=1, name="One", user_id=1), Course(id=2, name="Two", user_id=2),
                        Course(id=3, name="Three", user_id=1)])
            db.flush()
            db.add_all([Document(id=1, filename="a.pdf", file_path="a.pdf", course_id=1),
                        Document(id=2, filename="b.pdf", file_path="b.pdf", course_id=2),
                        Document(id=3, filename="c.pdf", file_path="c.pdf", course_id=3)])
            db.flush()
            for n in (1, 2, 3):
                db.add(DocumentChunk(id=n, document_id=n, content=f"Excerpt {n}", page_number=5+n, chunk_index=0))
            db.commit()
        self.user_id = 1
        def local_db():
            with Session(self.engine) as db:
                yield db
        app = FastAPI()
        app.include_router(saved_passages.router)
        app.dependency_overrides[get_db] = local_db
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=self.user_id)
        self.client = TestClient(app)

    def test_save_reopen_repeat_and_remove_exact_page(self):
        path = "/courses/1/saved-passages"
        self.assertEqual(self.client.get(path).json(), [])
        self.assertEqual(self.client.put(path + "/1").status_code, 204)
        self.assertEqual(self.client.put(path + "/1").status_code, 204)
        items = self.client.get(path).json()
        self.assertEqual(len(items), 1)
        self.assertEqual((items[0]["filename"], items[0]["page_number"], items[0]["content"]),
                         ("a.pdf", 6, "Excerpt 1"))
        self.assertEqual(self.client.delete(path + "/1").status_code, 204)
        self.assertEqual(self.client.delete(path + "/1").status_code, 204)
        self.assertEqual(self.client.get(path).json(), [])

    def test_different_account_and_different_course_are_blocked(self):
        for method in ("get", "put", "delete"):
            path = "/courses/2/saved-passages" + ("" if method == "get" else "/2")
            self.assertEqual(getattr(self.client, method)(path).status_code, 404)
        self.assertEqual(self.client.put("/courses/1/saved-passages/2").status_code, 404)
        self.assertEqual(self.client.put("/courses/1/saved-passages/3").status_code, 404)
        self.assertEqual(self.client.get("/courses/1/saved-passages").json(), [])

    def test_full_course_does_not_block_unbookmarking(self):
        with patch.object(saved_passages, "MAX_SAVED", 0):
            self.assertEqual(self.client.put("/courses/1/saved-passages/1").status_code, 409)
        self.assertEqual(self.client.get("/courses/1/saved-passages").json(), [])
