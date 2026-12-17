"""Bounded, synthetic checks: no live services."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import time
import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException

from schemas.auth import LoginRequest, RegisterRequest
from services import embedding_service
from services import pilot_capacity


class PilotCapacityTest(unittest.TestCase):
    def test_second_index_does_not_start_and_error_releases_lock(self):
        with self.assertRaises(RuntimeError):
            with pilot_capacity.pdf_indexing_lane():
                with self.assertRaises(HTTPException) as caught:
                    with pilot_capacity.pdf_indexing_lane():
                        self.fail("busy lane should not admit a second job")
                self.assertEqual(caught.exception.status_code, 429)
                raise RuntimeError("upload failed")
        with pilot_capacity.pdf_indexing_lane():
            pass

    def test_one_cold_constructor_for_multiple_threads(self):
        import functools
        workers = 5
        ready = Barrier(workers)
        dummy = object()
        def slow_constructor():
            time.sleep(0.05)
            return dummy
        load = Mock(wraps=functools.lru_cache(maxsize=1)(slow_constructor))
        def run(_):
            ready.wait()
            return embedding_service._get_model()
        with patch.object(embedding_service, "_load_model", load), ThreadPoolExecutor(max_workers=workers) as pool:
            self.assertEqual(list(pool.map(run, range(workers))), [dummy]*workers)
        self.assertEqual(load._mock_wraps.cache_info().misses, 1)

    def test_password_lane_times_out_cleanly(self):
        with patch.object(pilot_capacity, "_password_lane") as lane:
            lane.acquire.return_value = False
            with self.assertRaises(HTTPException) as caught:
                with pilot_capacity.password_lane():
                    self.fail("busy auth lane should stop here")
            self.assertEqual(caught.exception.status_code, 503)
            self.assertEqual(caught.exception.headers["Retry-After"], "5")
            lane.release.assert_not_called()

    def test_new_registration_policy_does_not_break_existing_short_login(self):
        from pydantic import ValidationError
        with self.assertRaises(ValidationError):
            RegisterRequest(email="student@example.com", password="short")
        self.assertEqual(LoginRequest(email="student@example.com", password="short").password, "short")
