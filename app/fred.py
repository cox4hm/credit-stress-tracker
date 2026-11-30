"""Downloads data from FRED (Federal Reserve Bank of St. Louis).

Two ways in:
  * the FRED API, when FRED_API_KEY is set (free key:
    https://fred.stlouisfed.org/docs/api/api_key.html), and
  * the public CSV download behind every chart on fred.stlouisfed.org,
    which needs no key. `fetch()` picks one.
"""
from __future__ import annotations

import datetime as dt
import time
from decimal import Decimal, InvalidOperation

import requests

FRED_URL = "https://api.stlouisfed.org/fred/series/observations"
CSV_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv"
USER_AGENT = "credit-stress-tracker/2 (student project; github.com/cox4hm)"


class FredError(RuntimeError):
    pass


def parse_observations(payload: dict) -> list[tuple[dt.date, Decimal]]:
    """Turn FRED's JSON into sorted (date, value) pairs.

    FRED marks missing values (e.g. market holidays) with ".", which we skip.
    """
    out = []
    for obs in payload.get("observations", []):
        raw = obs.get("value", ".")
        if raw in (".", "", None):
            continue
        try:
            value = Decimal(raw)
        except InvalidOperation:
            continue
        out.append((dt.date.fromisoformat(obs["date"]), value))
    out.sort(key=lambda r: r[0])
    return out


def fetch_observations(
    series_id: str,
    start: dt.date,
    api_key: str,
    session: requests.Session | None = None,
    retries: int = 3,
    timeout: float = 30.0,
) -> list[tuple[dt.date, Decimal]]:
    """Download observations for one series from `start` to today."""
    if not api_key:
        raise FredError("FRED_API_KEY is not set (see .env.example)")

    params = {
        "series_id": series_id,
        "api_key": api_key,
        "file_type": "json",
        "observation_start": start.isoformat(),
    }
    http = session or requests.Session()

    last_error = None
    for attempt in range(1, retries + 1):
        try:
            resp = http.get(FRED_URL, params=params, timeout=timeout)
        except requests.RequestException as exc:
            # Only the exception type: the full message can contain the URL,
            # which includes the API key.
            last_error = f"network error ({type(exc).__name__})"
        else:
            if resp.status_code == 200:
                return parse_observations(resp.json())
            # 429 = rate limited, 5xx = FRED-side problem -> retry
            if resp.status_code == 429 or resp.status_code >= 500:
                last_error = f"HTTP {resp.status_code}"
            else:
                # 400 etc.: bad series id or key — retrying won't help
                try:
                    msg = resp.json().get("error_message", resp.text)
                except ValueError:
                    msg = resp.text
                raise FredError(f"{series_id}: HTTP {resp.status_code}: {msg[:200]}")
        if attempt < retries:
            time.sleep(2 ** attempt)  # 2s, 4s, ...

    raise FredError(f"{series_id}: gave up after {retries} attempts ({last_error})")


def parse_csv(text: str) -> list[tuple[dt.date, Decimal]]:
    """Parse fredgraph.csv: a header row, then `date,value` rows.

    Missing values are "." (older files) or empty (newer files).
    """
    out = []
    lines = text.strip().splitlines()
    if not lines or "," not in lines[0]:
        raise FredError("unexpected CSV from FRED (no header row)")
    for line in lines[1:]:
        parts = line.strip().split(",")
        if len(parts) < 2:
            continue
        raw = parts[1].strip()
        if raw in (".", ""):
            continue
        try:
            out.append((dt.date.fromisoformat(parts[0].strip()), Decimal(raw)))
        except (ValueError, InvalidOperation):
            continue
    out.sort(key=lambda r: r[0])
    return out


def fetch_observations_csv(
    series_id: str,
    start: dt.date,
    session: requests.Session | None = None,
    retries: int = 3,
    timeout: float = 60.0,
) -> list[tuple[dt.date, Decimal]]:
    """Keyless download of one series from `start` to today."""
    http = session or requests.Session()
    params = {"id": series_id, "cosd": start.isoformat()}
    last_error = None
    for attempt in range(1, retries + 1):
        try:
            resp = http.get(CSV_URL, params=params, timeout=timeout,
                            headers={"User-Agent": USER_AGENT})
        except requests.RequestException as exc:
            last_error = f"network error ({type(exc).__name__})"
        else:
            if resp.status_code == 200:
                rows = parse_csv(resp.text)
                return [r for r in rows if r[0] >= start]
            if resp.status_code == 429 or resp.status_code >= 500:
                last_error = f"HTTP {resp.status_code}"
            else:
                raise FredError(f"{series_id}: HTTP {resp.status_code} from the FRED CSV download")
        if attempt < retries:
            time.sleep(2 ** attempt)
    raise FredError(f"{series_id}: gave up after {retries} attempts ({last_error})")


def fetch(series_id: str, start: dt.date, api_key: str = "") -> list[tuple[dt.date, Decimal]]:
    """Use the API when there's a key, otherwise the public CSV download."""
    if api_key:
        return fetch_observations(series_id, start, api_key)
    return fetch_observations_csv(series_id, start)
