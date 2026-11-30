"""Daily loader: pulls every active FRED series into Postgres.

Usage
    python -m app.loader                       # normal daily run
    python -m app.loader --backfill 2000-01-01 # (re)load full history
    python -m app.loader --series DGS10        # just one series
    python -m app.loader --source systemd      # label the run in load_runs

Each series is loaded in its own transaction, so one failing series
doesn't throw away the others. Every run is recorded in `load_runs`.
"""
from __future__ import annotations

import argparse
import datetime as dt
import logging
import sys

from . import config, db, fred

log = logging.getLogger("loader")

UPSERT_SQL = """
    INSERT INTO observations (series_id, obs_date, value, load_run_id)
    VALUES %s
    ON CONFLICT (series_id, obs_date) DO UPDATE
        SET value       = EXCLUDED.value,
            load_run_id = EXCLUDED.load_run_id,
            loaded_at   = now()
        WHERE observations.value IS DISTINCT FROM EXCLUDED.value
    RETURNING 1
"""


def start_date_for(conn, series_id: int, backfill: dt.date | None) -> dt.date:
    """Where to start downloading this series.

    * an explicit --backfill date wins;
    * a series that has never been pulled back to BACKFILL_START gets its
      full history (e.g. after BACKFILL_START moved from 2007 to 2000);
    * otherwise re-pull the last N days so FRED revisions are picked up.
    """
    if backfill:
        return backfill
    full = dt.date.fromisoformat(config.BACKFILL_START)
    row = db.query_one(
        conn,
        """SELECT s.backfilled_from,
                  (SELECT max(obs_date) FROM observations WHERE series_id = s.id) AS last
             FROM series s WHERE s.id = %s""",
        (series_id,),
    )
    if not row or not row["last"]:
        return full
    done_from = row["backfilled_from"]
    if done_from is None or done_from > full:
        return full
    return row["last"] - dt.timedelta(days=config.REVISION_WINDOW_DAYS)


def mark_backfilled(conn, series_id: int, start: dt.date) -> None:
    db.execute(
        conn,
        """UPDATE series SET backfilled_from = %s
            WHERE id = %s AND (backfilled_from IS NULL OR backfilled_from > %s)""",
        (start, series_id, start),
    )


def refresh_stress_view(conn) -> None:
    """Rebuild the composite score and the heat map from the new data."""
    for view in ("mv_stress_history", "mv_heatmap"):
        db.execute(conn, f"REFRESH MATERIALIZED VIEW CONCURRENTLY {view}")
        conn.commit()


def run(
    conn,
    backfill: dt.date | None = None,
    only: list[str] | None = None,
    trigger_source: str = "manual",
    fetch=fred.fetch,
    api_key: str | None = None,
) -> dict:
    """Load all active FRED series. Returns a summary dict."""
    api_key = config.FRED_API_KEY if api_key is None else api_key
    if not api_key:
        log.info("no FRED_API_KEY set: using FRED's public CSV downloads")

    run_row = db.query_one(
        conn,
        "INSERT INTO load_runs (trigger_source) VALUES (%s) RETURNING id",
        (trigger_source,),
    )
    conn.commit()
    run_id = run_row["id"]

    sql = "SELECT id, code FROM series WHERE source = 'FRED' AND is_active"
    params: tuple = ()
    if only:
        sql += " AND code = ANY(%s)"
        params = (list(only),)
    series_list = db.query(conn, sql + " ORDER BY code", params)

    attempted = failed = upserted = 0
    errors: list[str] = []

    for s in series_list:
        attempted += 1
        try:
            start = start_date_for(conn, s["id"], backfill)
            rows = fetch(s["code"], start, api_key)
            changed = 0
            if rows:
                values = [(s["id"], d, v, run_id) for d, v in rows]
                changed = len(db.execute_values(conn, UPSERT_SQL, values))
            if start <= dt.date.fromisoformat(config.BACKFILL_START):
                mark_backfilled(conn, s["id"], start)
            conn.commit()
            upserted += changed
            log.info("%-14s from %s: %5d fetched, %5d new/changed",
                     s["code"], start, len(rows), changed)
        except Exception as exc:  # keep going with the other series
            conn.rollback()
            failed += 1
            errors.append(f"{s['code']}: {exc}")
            log.error("%s failed: %s", s["code"], exc)

    try:
        refresh_stress_view(conn)
    except Exception as exc:
        conn.rollback()
        errors.append(f"refresh materialized views: {exc}")
        log.error("view refresh failed: %s", exc)

    if failed == 0 and not errors:
        status = "success"
    elif failed < attempted:
        status = "partial"
    else:
        status = "failed"

    db.execute(
        conn,
        """UPDATE load_runs
              SET finished_at = now(), status = %s, series_attempted = %s,
                  series_failed = %s, rows_upserted = %s, message = %s
            WHERE id = %s""",
        (status, attempted, failed, upserted, "\n".join(errors) or None, run_id),
    )
    conn.commit()

    summary = {"run_id": run_id, "status": status, "attempted": attempted,
               "failed": failed, "rows_upserted": upserted, "errors": errors}
    log.info("run %s finished: %s", run_id, summary)
    return summary


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Load FRED data into Postgres")
    parser.add_argument("--backfill", type=dt.date.fromisoformat, metavar="YYYY-MM-DD",
                        help="reload every series starting from this date")
    parser.add_argument("--series", action="append", metavar="CODE",
                        help="only load this series (repeatable)")
    parser.add_argument("--source", default="manual",
                        help="label stored in load_runs.trigger_source")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    conn = db.connect()
    try:
        summary = run(conn, backfill=args.backfill, only=args.series,
                      trigger_source=args.source)
    finally:
        conn.close()
    return 0 if summary["status"] == "success" else 1


if __name__ == "__main__":
    sys.exit(main())
