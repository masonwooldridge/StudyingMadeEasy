"""Verify the provider boundary without an account or paid calls."""
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from services import llm_service


class TutorProviderBoundary(unittest.TestCase):
    def test_partial_or_empty_response_is_not_used(self):
        fake = Mock()
        for state, text in [("incomplete", "Partial answer [1]"), ("completed", " "), ("failed", "bad")]:
            fake.responses.create.return_value = SimpleNamespace(status=state, output_text=text)
            with self.subTest(state=state), patch.object(llm_service, "get_client", return_value=fake):
                with self.assertRaises(llm_service.TutorAnswerUnavailable):
                    llm_service.generate_tutor_answer("Question", "Excerpt", [])

    def test_normal_generation_does_not_request_storage(self):
        fake = Mock()
        fake.responses.create.return_value = SimpleNamespace(status="completed", output_text="Complete answer [1]")
        with patch.object(llm_service, "get_client", return_value=fake):
            self.assertEqual(llm_service.generate_tutor_answer("Question", "Excerpt", []), "Complete answer [1]")
        self.assertFalse(fake.responses.create.call_args.kwargs["store"])

    def test_missing_key_removes_generation_without_preventing_module_load(self):
        llm_service.get_client.cache_clear()
        self.addCleanup(llm_service.get_client.cache_clear)
        with patch.dict(os.environ, {"OPENAI_API_KEY": ""}):
            with self.assertRaises(llm_service.TutorAnswerUnavailable):
                llm_service.get_client()
