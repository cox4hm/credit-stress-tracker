"""Unit tests that need no database or network.

Run:  python -m unittest discover -s tests -v
"""
import datetime as dt
import os
import sys
import unittest
from decimal import Decimal
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app import fred, scheduler  # noqa: E402
from app.db import to_json  # noqa: E402
from app.web import stress_label  # noqa: E402


class FakeResponse:
    def __init__(self, status, payload=None, text=""):
        self.status_code = status
        self._payload = payload or {}
        self.text = text

    def json(self):
        return self._payload


class FakeSession:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = 0

    def get(self, *_args, **_kwargs):
        self.calls += 1
        return self.responses.pop(0)


class FredTests(unittest.TestCase):
    def test_parse_skips_missing_values_and_sorts(self):
        payload = {"observations": [
            {"date": "2024-01-03", "value": "3.10"},
            {"date": "2024-01-01", "value": "."},      # holiday
            {"date": "2024-01-02", "value": "3.05"},
        ]}
        rows = fred.parse_observations(payload)
        self.assertEqual(rows, [(dt.date(2024, 1, 2), Decimal("3.05")),
                                (dt.date(2024, 1, 3), Decimal("3.10"))])

    def test_missing_key_raises(self):
        with self.assertRaises(fred.FredError):
            fred.fetch_observations("DGS10", dt.date(2024, 1, 1), api_key="")

    @mock.patch("app.fred.time.sleep")
    def test_retries_on_server_error_then_succeeds(self, _sleep):
        ok = FakeResponse(200, {"observations": [{"date": "2024-01-02", "value": "1"}]})
        session = FakeSession([FakeResponse(503), ok])
        rows = fred.fetch_observations("DGS10", dt.date(2024, 1, 1), "k", session=session)
        self.assertEqual(session.calls, 2)
        self.assertEqual(len(rows), 1)

    def test_bad_request_is_not_retried(self):
        session = FakeSession([FakeResponse(400, {"error_message": "Bad series id"})])
        with self.assertRaises(fred.FredError) as ctx:
            fred.fetch_observations("NOPE", dt.date(2024, 1, 1), "k", session=session)
        self.assertEqual(session.calls, 1)
        self.assertIn("Bad series id", str(ctx.exception))


class SchedulerTests(unittest.TestCase):
    def test_later_today(self):
        now = dt.datetime(2026, 11, 17, 7, 0)
        self.assertEqual(scheduler.seconds_until("08:15", now), 75 * 60)

    def test_already_passed_rolls_to_tomorrow(self):
        now = dt.datetime(2026, 11, 17, 9, 0)
        self.assertEqual(scheduler.seconds_until("08:15", now), (23 * 60 + 15) * 60)


class HelperTests(unittest.TestCase):
    def test_stress_labels(self):
        self.assertEqual(stress_label(None), "No data")
        self.assertEqual(stress_label(12), "Calm")
        self.assertEqual(stress_label(40), "Elevated")
        self.assertEqual(stress_label(65), "High")
        self.assertEqual(stress_label(93), "Severe")

    def test_to_json(self):
        out = to_json({"d": dt.date(2008, 9, 15), "v": Decimal("11.5"), "l": [Decimal("1")]})
        self.assertEqual(out, {"d": "2008-09-15", "v": 11.5, "l": [1.0]})


if __name__ == "__main__":
    unittest.main()
