"""Tiny scheduler for the Docker setup: brings the database schema up to
date, loads data on start-up, then runs the loader once a day.
"""
from __future__ import annotations

import datetime as dt
import logging
import time

from . import config, db, loader, migrate

log = logging.getLogger("scheduler")


def seconds_until(hhmm: str, now: dt.datetime | None = None) -> float:
    now = now or dt.datetime.now()
    hour, minute = (int(x) for x in hhmm.split(":"))
    target = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if target <= now:
        target += dt.timedelta(days=1)
    return (target - now).total_seconds()


def run_once(source: str) -> None:
    try:
        conn = db.connect()
        try:
            loader.run(conn, trigger_source=source)
        finally:
            conn.close()
    except Exception:
        log.exception("loader run failed")


def main() -> None:
    logging.basicConfig(level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    # Wait for Postgres to accept connections (container start-up order).
    for _ in range(30):
        try:
            db.connect().close()
            break
        except Exception:
            time.sleep(2)

    try:
        migrate.run()        # new indicators, views and columns for this version
    except Exception:
        log.exception("schema update failed")

    log.info("initial load on start-up")
    run_once("docker")
    while True:
        wait = seconds_until(config.SCHEDULE_AT)
        log.info("next run at %s (in %.0f min)", config.SCHEDULE_AT, wait / 60)
        time.sleep(wait)
        run_once("docker")


if __name__ == "__main__":
    main()
