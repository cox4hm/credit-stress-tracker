"""Thin database helpers around psycopg2.

All SQL in this project uses parameter placeholders (%s) — never string
formatting — so user input can't cause SQL injection.
"""
from __future__ import annotations

import datetime as dt
from decimal import Decimal

import psycopg2
import psycopg2.extras

from . import config


def connect(dsn: str | None = None):
    """Open a new connection. Caller is responsible for closing it."""
    return psycopg2.connect(dsn or config.DATABASE_URL)


def query(conn, sql: str, params=None) -> list[dict]:
    """Run a SELECT (or RETURNING) statement and return rows as dicts."""
    with conn.cursor() as cur:
        cur.execute(sql, params)
        if cur.description is None:
            return []
        cols = [c[0] for c in cur.description]
        return [dict(zip(cols, row)) for row in cur.fetchall()]


def query_one(conn, sql: str, params=None) -> dict | None:
    rows = query(conn, sql, params)
    return rows[0] if rows else None


def execute(conn, sql: str, params=None) -> int:
    """Run a statement that returns no rows; returns the affected row count."""
    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.rowcount


def execute_values(conn, sql: str, rows, page_size: int = 1000) -> list:
    """Multi-row INSERT helper (one round-trip per page instead of per row)."""
    with conn.cursor() as cur:
        return psycopg2.extras.execute_values(
            cur, sql, rows, page_size=page_size, fetch=True
        )


def to_json(value):
    """Convert DB types (Decimal, date) into JSON-friendly values, recursively."""
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (dt.date, dt.datetime)):
        return value.isoformat()
    if isinstance(value, dict):
        return {k: to_json(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_json(v) for v in value]
    return value
