"""Version 2 helpers: keyless FRED download, month maths, recession bands, peaks.

Run:  python -m unittest discover -s tests -v
"""
import datetime as dt
import os
import sys
import unittest
from decimal import Decimal
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app import fred, web  # noqa: E402
from app.web import add_months, median, month_range, window_stats  # noqa: E402

D = dt.date


class Resp:
    def __init__(self, status, text=""):
        self.status_code, self.text = status, text


class Session:
    def __init__(self, *responses):
        self.responses, self.calls = list(responses), 0

    def get(self, *a, **k):
        self.calls += 1
        return self.responses.pop(0)


class FredCsvTests(unittest.TestCase):
    def test_parse_both_missing_value_styles(self):
        text = "observation_date,DGS10\n2024-01-02,3.95\n2024-01-01,.\n2024-01-03,\n2024-01-04,4.01\n"
        self.assertEqual(fred.parse_csv(text),
                         [(D(2024, 1, 2), Decimal("3.95")), (D(2024, 1, 4), Decimal("4.01"))])

    def test_old_header_name(self):
        self.assertEqual(fred.parse_csv("DATE,UNRATE\n2000-01-01,4.0\n"), [(D(2000, 1, 1), Decimal("4.0"))])

    def test_rejects_html(self):
        with self.assertRaises(fred.FredError):
            fred.parse_csv("<html><body>blocked</body></html>")

    @mock.patch("app.fred.time.sleep")
    def test_retry_then_success_and_start_filter(self, _sleep):
        s = Session(Resp(503), Resp(200, "observation_date,X\n1999-12-01,1\n2000-01-01,2\n"))
        rows = fred.fetch_observations_csv("X", D(2000, 1, 1), session=s)
        self.assertEqual(rows, [(D(2000, 1, 1), Decimal("2"))])
        self.assertEqual(s.calls, 2)

    def test_fetch_without_key_uses_csv(self):
        with mock.patch("app.fred.fetch_observations_csv", return_value=[]) as csv, \
             mock.patch("app.fred.fetch_observations") as api:
            fred.fetch("X", D(2000, 1, 1), "")
            csv.assert_called_once()
            api.assert_not_called()


class MonthTests(unittest.TestCase):
    def test_add_months_crosses_years(self):
        self.assertEqual(add_months(D(2008, 11, 1), 3), D(2009, 2, 1))
        self.assertEqual(add_months(D(2009, 1, 1), -47), D(2005, 2, 1))

    def test_month_range(self):
        r = month_range(D(2006, 1, 1), D(2009, 12, 1))
        self.assertEqual((len(r), r[0], r[-1]), (48, D(2006, 1, 1), D(2009, 12, 1)))

    def test_median(self):
        self.assertEqual(median([3, 1, 2]), 2)
        self.assertEqual(median([4, 1, 2, 3]), 2.5)
        self.assertIsNone(median([]))

    def test_window_stats(self):
        pts = [(D(2007, 6, 1), 1), (D(2008, 12, 1), 6), (D(2009, 6, 1), 2), (D(2010, 1, 1), 9)]
        w = window_stats(pts, D(2007, 7, 1), D(2009, 12, 31))
        self.assertEqual((w["max"], w["max_date"], w["min"]), (6.0, D(2008, 12, 1), 2.0))
        self.assertIsNone(window_stats(pts, D(2020, 1, 1), D(2020, 12, 31)))


class RecessionTests(unittest.TestCase):
    def test_bands(self):
        months = month_range(D(2007, 11, 1), D(2009, 8, 1))
        rows = [{"obs_date": m, "value": Decimal(1 if D(2008, 1, 1) <= m <= D(2009, 6, 1) else 0)}
                for m in months]
        with mock.patch("app.web.db.query", return_value=rows):
            self.assertEqual(web.recession_bands(None), [[D(2008, 1, 1), D(2009, 6, 30)]])

    def test_open_band_runs_to_end_of_last_month(self):
        rows = [{"obs_date": D(2020, 3, 1), "value": 1}, {"obs_date": D(2020, 4, 1), "value": 1}]
        with mock.patch("app.web.db.query", return_value=rows):
            self.assertEqual(web.recession_bands(None), [[D(2020, 3, 1), D(2020, 4, 30)]])


if __name__ == "__main__":
    unittest.main()
