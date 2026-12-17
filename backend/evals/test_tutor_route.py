"""HTTP route smoke test using dependency overrides. Never calls OpenAI or DB."""
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

with patch.dict(os.environ, {"DATABASE_URL": "sqlite://", "OPENAI_API_KEY": "not-a-real-key",
                             "JWT_SECRET_KEY": "test-only-not-a-real-key"}):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from api import tutor
    from database import get_db
    from dependencies import get_current_user


class TutorRouteTest(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(tutor.router)
        self.db = Mock()
        self.db.scalar.return_value = object()
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=11)
        self.client = TestClient(app)
        self.first = SimpleNamespace(document_id=1, page_number=1, content="search trees")
        self.second = SimpleNamespace(document_id=2, page_number=3, content="bitmap index")

    def test_optional_rerank_changes_source_order(self):
        self.db.execute.return_value.all.return_value = [
            (self.first, "trees.pdf", 0.4), (self.second, "bitmap.pdf", 0.5)]
        with patch.object(tutor, "generate_embedding", return_value=[0.1] * 384),              patch.object(tutor, "generate_tutor_answer", return_value="Answer") as answer:
            for flag, file in [("false", "trees.pdf"), ("true", "bitmap.pdf")]:
                with patch.dict(os.environ, {"TUTOR_RERANK": flag}):
                    resp = self.client.post("/courses/1/tutor", json={"question": "bitmap index"})
                self.assertEqual(resp.status_code, 200)
                self.assertEqual(resp.json()["sources"][0]["filename"], file)
                self.assertEqual(resp.json()["sources"][0]["citation"], 1)
                self.assertTrue(answer.call_args.kwargs["context"].startswith(f"[1] [Source: {file},"))

    def test_referential_follow_up_embeds_recent_user_topic_not_generated_text(self):
        self.db.execute.return_value.all.return_value = [(self.second, "bitmap.pdf", 0.3)]
        with patch.object(tutor, "generate_embedding", return_value=[0.1] * 384) as embed, patch.object(
            tutor, "generate_tutor_answer", return_value="Answer [1]"
        ) as answer:
            response = self.client.post("/courses/1/tutor", json={
                "question": "Why does it work?",
                "history": [{"role": "user", "content": "What is a bitmap index?"},
                            {"role": "assistant", "content": "Unreliable prior guess."}]
            })
        self.assertEqual(response.status_code, 200)
        embed.assert_called_once_with("What is a bitmap index?\nFollow-up: Why does it work?")
        self.assertEqual(answer.call_args.kwargs["question"], "Why does it work?")

    def test_standalone_question_ignores_previous_topic_for_retrieval(self):
        self.assertEqual(tutor.resolve_search_query("Explain hash joins.", [
            ("user", "What is a bitmap index?")
        ]), "Explain hash joins.")

    def test_bad_limits_and_roles_are_rejected_before_retrieval(self):
        for data in [{"question": "indexing", "limit": 10000},
                     {"question": "indexing", "limit": 0},
                     {"question": "   "},
                     {"question": "indexing", "history": [{"role": "system", "content": "abc"}]}]:
            self.assertEqual(self.client.post("/courses/1/tutor", json=data).status_code, 422)
        self.db.execute.assert_not_called()

    def test_another_users_course_cannot_retrieve(self):
        self.db.scalar.return_value = None
        self.assertEqual(self.client.post("/courses/1/tutor", json={"question": "indexing"}).status_code, 404)
        self.db.execute.assert_not_called()

    def test_rejected_candidate_cannot_reenter(self):
        self.db.execute.return_value.all.return_value = [(self.second, "bitmap.pdf", 0.7)]
        with patch.dict(os.environ, {"TUTOR_RERANK": "true"}),              patch.object(tutor, "generate_embedding", return_value=[0.1] * 384),              patch.object(tutor, "generate_tutor_answer") as answer:
            resp = self.client.post("/courses/1/tutor", json={"question": "bitmap index"})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["sources"], [])
        answer.assert_not_called()


if __name__ == "__main__":
    unittest.main()
