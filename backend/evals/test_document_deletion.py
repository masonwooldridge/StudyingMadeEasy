"""Deletion checks with real SQLAlchemy transactions and SQLite FK enforcement."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.orm import Session, sessionmaker

with patch.dict(os.environ, {"DATABASE_URL": "sqlite://", "JWT_SECRET_KEY": "test-only-not-a-real-key"}):
    from api import documents
    from database import Base, get_db
    from dependencies import get_current_user
    from models import Course, Document, DocumentChunk, User


class DocumentDeletionTest(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        self.upload_dir = self.path / "uploads"
        self.upload_dir.mkdir()
        folder_setting = patch.object(documents, "UPLOAD_DIR", self.upload_dir)
        folder_setting.start()
        self.addCleanup(folder_setting.stop)
        self.engine = create_engine(f"sqlite:///{self.path / 'test.db'}", hide_parameters=True)
        self.addCleanup(self.engine.dispose)

        @event.listens_for(self.engine, "connect")
        def enable_foreign_keys(connection, _):
            connection.execute("PRAGMA foreign_keys = ON")

        Base.metadata.create_all(self.engine, tables=[
            User.__table__, Course.__table__, Document.__table__, DocumentChunk.__table__,
        ])
        with self.engine.begin() as conn:
            conn.execute(text("""CREATE TABLE saved_passages (
                course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
                chunk_id INTEGER NOT NULL REFERENCES document_chunks(id) ON DELETE CASCADE,
                PRIMARY KEY (course_id, chunk_id))"""))
        self.Session = sessionmaker(self.engine)
        with self.Session.begin() as db:
            db.add_all(User(id=i, email=f"user{i}@example.test", hashed_password="mock") for i in (1, 2))
            db.flush()
            db.add_all(Course(id=i, name=f"Course {i}", user_id=u) for i, u in [(1, 1), (2, 2), (3, 1)])
        self.current_user = 1

        app = FastAPI()
        app.include_router(documents.router)

        def database_override():
            with self.Session() as db:
                yield db

        app.dependency_overrides[get_db] = database_override
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=self.current_user)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def add_document(self, course, *, file_path=None):
        parent = self.upload_dir / str(course)
        parent.mkdir(exist_ok=True)
        path = file_path or parent / f"{uuid4()}.pdf"
        if file_path is None:
            path.write_bytes(b"fake PDF for deletion test")
        with self.Session.begin() as db:
            document = Document(filename="notes.pdf", file_path=str(path), course_id=course)
            db.add(document)
            db.flush()
            chunk = DocumentChunk(document_id=document.id, chunk_index=0, page_number=1, content="study notes")
            db.add(chunk)
            db.flush()
            db.execute(text("INSERT INTO saved_passages (course_id, chunk_id) VALUES (:course, :chunk)"),
                       {"course": course, "chunk": chunk.id})
            return document.id, chunk.id, path

    def delete(self, course, doc):
        return self.client.delete(f"/courses/{course}/documents/{doc}")

    def assert_record(self, doc, chunk, expected):
        with self.Session() as db:
            self.assertEqual(db.get(Document, doc) is not None, expected)
            self.assertEqual(db.get(DocumentChunk, chunk) is not None, expected)
            self.assertEqual(bool(db.scalar(text("SELECT COUNT(*) FROM saved_passages WHERE chunk_id = :chunk"),
                                            {"chunk": chunk})), expected)

    def test_owned_document_cascades_file_chunks_and_bookmarks_but_not_other_pdfs(self):
        doc, chunk, path = self.add_document(1)
        other, other_chunk, other_path = self.add_document(1)
        response = self.delete(1, doc)
        self.assertEqual(response.status_code, 204, response.text)
        self.assertEqual(response.content, b"")
        self.assertFalse(path.exists())
        self.assert_record(doc, chunk, False)
        self.assertEqual(self.client.get("/courses/1/documents").json()[0]["id"], other)
        self.assertTrue(other_path.exists())
        self.assert_record(other, other_chunk, True)
        self.assertEqual(self.delete(1, doc).status_code, 204)

    def test_wrong_course_does_not_expose_or_delete_foreign_document(self):
        foreign, chunk, path = self.add_document(2)
        same_user_other_course, other_chunk, other_path = self.add_document(3)
        self.assertEqual(self.delete(2, foreign).status_code, 404)
        self.assertEqual(self.delete(1, foreign).status_code, 204)
        self.assertEqual(self.delete(1, same_user_other_course).status_code, 204)
        self.assertTrue(path.exists())
        self.assertTrue(other_path.exists())
        self.assert_record(foreign, chunk, True)
        self.assert_record(same_user_other_course, other_chunk, True)

    def test_missing_original_still_removes_index_and_bookmarks(self):
        doc, chunk, path = self.add_document(1)
        path.unlink()
        path.parent.rmdir()
        self.assertEqual(self.delete(1, doc).status_code, 204)
        self.assert_record(doc, chunk, False)

    def test_outside_path_is_never_unlinked(self):
        outside = self.path / f"{uuid4()}.pdf"
        outside.write_text("do not delete")
        doc, chunk, _ = self.add_document(1, file_path=outside)
        self.assertEqual(self.delete(1, doc).status_code, 409)
        self.assertEqual(outside.read_text(), "do not delete")
        self.assert_record(doc, chunk, True)

    def test_symlinked_file_is_not_followed_or_unlinked(self):
        doc, chunk, path = self.add_document(1)
        path.unlink()
        outside = self.path / "outside.pdf"
        outside.write_text("do not delete")
        path.symlink_to(outside)
        self.assertEqual(self.delete(1, doc).status_code, 409)
        self.assertTrue(path.is_symlink())
        self.assertEqual(outside.read_text(), "do not delete")
        self.assert_record(doc, chunk, True)

    def test_symlinked_course_directory_is_not_followed(self):
        doc, chunk, path = self.add_document(1)
        outside = self.path / "outside"
        path.parent.rename(outside)
        path.parent.symlink_to(outside, target_is_directory=True)
        self.assertEqual(self.delete(1, doc).status_code, 409)
        self.assertTrue((outside / path.name).exists())
        self.assert_record(doc, chunk, True)

    def test_unlink_failure_rolls_back_index_and_reports_unconfirmed(self):
        doc, chunk, path = self.add_document(1)
        with patch.object(documents, "_remove_managed_pdf", side_effect=PermissionError("read only")):
            with self.assertLogs(documents.logger, level="ERROR"):
                response = self.delete(1, doc)
        self.assertEqual(response.status_code, 500)
        self.assertIn("Refresh", response.json()["detail"])
        self.assertTrue(path.exists())
        self.assert_record(doc, chunk, True)

    def test_commit_failure_can_retry_without_original(self):
        doc, chunk, path = self.add_document(1)
        with patch.object(Session, "commit", side_effect=RuntimeError("commit disconnected")):
            with self.assertLogs(documents.logger, level="ERROR"):
                response = self.delete(1, doc)
        self.assertEqual(response.status_code, 500)
        self.assertFalse(path.exists())
        self.assert_record(doc, chunk, True)
        self.assertEqual(self.delete(1, doc).status_code, 204)
        self.assert_record(doc, chunk, False)
