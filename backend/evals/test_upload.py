"""HTTP upload regressions with a mock DB/embedding service and real PDF parsing."""
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject

with patch.dict(os.environ, {"DATABASE_URL": "sqlite://", "JWT_SECRET_KEY": "test-only-not-a-real-key"}):
    from api import documents
    from database import get_db
    from dependencies import get_current_user
    from models import DocumentChunk


class UploadRouteTest(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name)
        staging = patch.object(documents, "UPLOAD_DIR", self.path / "uploads")
        staging.start()
        self.addCleanup(staging.stop)
        app = FastAPI()
        app.include_router(documents.router)
        self.db = Mock()
        self.db.scalar.return_value = object()
        def assign_fields():
            from datetime import datetime, timezone
            record = self.db.add.call_args.args[0]
            record.id = 7
            record.created_at = datetime.now(timezone.utc)
        self.db.flush.side_effect = assign_fields
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=2)
        self.client = TestClient(app)
        self.fixture = Path(__file__).resolve().parents[2] / "docs" / "graph-search-sample.pdf"

    def upload(self, content, media="application/pdf", filename="notes.pdf", transcripts=None):
        return self.client.post("/courses/1/documents", files={"file": (filename, content, media)},
                                data={"reviewed_transcripts": json.dumps(transcripts)} if transcripts is not None else {})

    def mixed_pdf(self):
        writer = PdfWriter()
        writer.add_page(PdfReader(self.fixture).pages[0])
        vector_page = writer.add_blank_page(width=200, height=200)
        strokes = DecodedStreamObject()
        strokes.set_data(b"10 10 m 30 30 l S")
        vector_page[NameObject("/Contents")] = writer._add_object(strokes)
        buffer = io.BytesIO()
        writer.write(buffer)
        return buffer.getvalue()

    def test_mixed_pdf_does_not_hide_unreadable_page(self):
        response = self.upload(self.mixed_pdf())
        self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(response.json()["detail"]["pages"], [2])
        self.assert_no_partial_upload()

    def test_mixed_pdf_review_retains_page_and_adds_provenance_label(self):
        with patch.object(documents, "generate_embedding", return_value=[0.0] * 384):
            response = self.upload(self.mixed_pdf(), transcripts={"2": "BFS uses a first in first out queue."})
        self.assertEqual(response.status_code, 201, response.text)
        chunks = [call.args[0] for call in self.db.add.call_args_list if isinstance(call.args[0], DocumentChunk)]
        self.assertEqual({c.page_number for c in chunks}, {1, 2})
        self.assertTrue(next(c for c in chunks if c.page_number == 2).content.startswith("[Reviewed transcription]"))

    def test_transcript_cannot_replace_original_text_or_guess_missing_pages(self):
        for payload in ({"1": "Not the original text from page one."}, {"2": "?"}, {"2": 1}, {}):
            request = self.upload(self.mixed_pdf(), transcripts=payload)
            self.assertEqual(request.status_code, 422, request.text)
            self.assert_no_partial_upload()

    def assert_no_partial_upload(self):
        self.db.commit.assert_not_called()
        self.assertEqual(list(self.path.glob("uploads/*/*.pdf")), [])

    def test_malformed_pdf_is_rejected(self):
        self.assertEqual(self.upload(b"not a pdf").status_code, 422)
        self.assert_no_partial_upload()

    def test_scan_without_text_is_rejected(self):
        writer = PdfWriter()
        writer.add_blank_page(width=200, height=200)
        path = self.path / "scan.pdf"
        writer.write(path)
        response = self.upload(path.read_bytes())
        self.assertEqual(response.status_code, 422)
        self.assertIn("OCR", response.json()["detail"])
        self.assert_no_partial_upload()

    def test_size_limit_removes_partial_file(self):
        with patch.object(documents, "MAX_UPLOAD_BYTES", 10):
            self.assertEqual(self.upload(self.fixture.read_bytes()).status_code, 413)
        self.assert_no_partial_upload()

    def test_embedding_failure_rolls_back_without_phantom_pdf(self):
        with patch.object(documents, "generate_embedding", side_effect=RuntimeError("offline")):
            with self.assertLogs(documents.logger, level="ERROR"):
                self.assertEqual(self.upload(self.fixture.read_bytes()).status_code, 500)
        self.db.rollback.assert_called_once()
        self.assert_no_partial_upload()

    def test_valid_pdf_stores_real_pages_in_one_commit(self):
        with patch.object(documents, "generate_embedding", return_value=[0.0] * 384):
            response = self.upload(self.fixture.read_bytes())
        self.assertEqual(response.status_code, 201, response.text)
        self.db.commit.assert_called_once()
        chunks = [c.args[0] for c in self.db.add.call_args_list if isinstance(c.args[0], DocumentChunk)]
        self.assertEqual({chunk.page_number for chunk in chunks}, {1, 2})
        self.assertTrue(all(chunk.document_id == 7 for chunk in chunks))
        self.assertEqual(len(list(self.path.glob("uploads/*/*.pdf"))), 1)

    def test_another_users_course_cannot_receive_uploads(self):
        self.db.scalar.return_value = None
        self.assertEqual(self.upload(self.fixture.read_bytes()).status_code, 404)
        self.assert_no_partial_upload()
