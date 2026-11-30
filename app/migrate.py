"""Bring an existing database up to date with db/migrations/*.sql.

Docker's Postgres only runs db/init/ on a brand-new database. Every file in
db/migrations/ is written so it can be re-run safely (CREATE OR REPLACE,
ADD COLUMN IF NOT EXISTS, ON CONFLICT), so the scheduler simply applies them
all, in order, each time it starts.

    python -m app.migrate
"""
from __future__ import annotations

import logging
from pathlib import Path

from . import db

log = logging.getLogger("migrate")
SQL_DIR = Path(__file__).resolve().parent.parent / "db" / "migrations"
LOCK_ID = 727001  # any constant; stops two processes migrating at once


def run(conn=None) -> int:
    own = conn is None
    conn = conn or db.connect()
    try:
        conn.autocommit = True   # the files manage their own BEGIN/COMMIT
        db.execute(conn, f"SELECT pg_advisory_lock({LOCK_ID})")
        try:
            files = sorted(SQL_DIR.glob("*.sql"))
            for f in files:
                db.execute(conn, f.read_text(encoding="utf-8"))
            log.info("database schema up to date (%d migration files)", len(files))
            return len(files)
        finally:
            db.execute(conn, f"SELECT pg_advisory_unlock({LOCK_ID})")
    finally:
        if own:
            conn.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    run()
