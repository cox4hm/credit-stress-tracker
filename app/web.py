"""Flask web app: JSON API + dashboard + admin page.

Run locally:   flask --app "app.web:create_app()" run --port 8000
Production:    gunicorn "app.web:create_app()"
"""
from __future__ import annotations

import datetime as dt
import hmac
import re
from decimal import Decimal, InvalidOperation

from flask import (Flask, abort, flash, g, jsonify, redirect, render_template,
                   request, url_for)

from werkzeug.middleware.proxy_fix import ProxyFix

from . import config, db

DEFAULT_START = "2007-01-01"
STORY_CODES = ["CSUSHPINSA", "FEDFUNDS", "DRSFRMACBS", "STLFSI4", "VIXCLS", "BAA10Y", "UNRATE"]
CODE_RE = re.compile(r"^[A-Z0-9_]{2,20}$")


def stress_label(score: float | None) -> str:
    if score is None:
        return "No data"
    if score >= 80:
        return "Severe"
    if score >= 60:
        return "High"
    if score >= 40:
        return "Elevated"
    return "Calm"


def parse_start(raw: str | None) -> dt.date:
    try:
        return dt.date.fromisoformat(raw or DEFAULT_START)
    except ValueError:
        abort(400, "start must be YYYY-MM-DD")


def add_months(d: dt.date, n: int) -> dt.date:
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    return dt.date(y, m + 1, 1)


def month_range(first: dt.date, last: dt.date) -> list[dt.date]:
    out, d = [], dt.date(first.year, first.month, 1)
    while d <= last:
        out.append(d)
        d = add_months(d, 1)
    return out


def median(values):
    vals = sorted(float(v) for v in values if v is not None)
    if not vals:
        return None
    mid = len(vals) // 2
    return vals[mid] if len(vals) % 2 else (vals[mid - 1] + vals[mid]) / 2


def window_stats(points, start: dt.date, end: dt.date) -> dict | None:
    """Highest and lowest reading (and when) between two dates."""
    inside = [(d, float(v)) for d, v in points if start <= d <= end and v is not None]
    if not inside:
        return None
    hi = max(inside, key=lambda p: p[1])
    lo = min(inside, key=lambda p: p[1])
    return {"max": hi[1], "max_date": hi[0], "min": lo[1], "min_date": lo[0]}


def recession_bands(conn) -> list[list]:
    """NBER recession months (USREC = 1) collapsed into [first month, last day] ranges."""
    rows = db.query(
        conn, """SELECT o.obs_date, o.value FROM observations o
                   JOIN series s ON s.id = o.series_id
                  WHERE s.code = 'USREC' ORDER BY o.obs_date""")
    bands, start, prev = [], None, None
    for r in rows:
        on = float(r["value"]) >= 0.5
        if on and start is None:
            start = r["obs_date"]
        if not on and start is not None:
            bands.append([start, r["obs_date"] - dt.timedelta(days=1)])
            start = None
        prev = r["obs_date"]
    if start is not None and prev is not None:
        bands.append([start, add_months(prev, 1) - dt.timedelta(days=1)])
    return bands


# What each indicator adds to the composite score on a given day. Same method as
# mv_stress_history (03_views.sql): rank against the series' whole history, carry the latest
# reading forward, drop stale ones, weighted average. Splitting the average by series shows
# where the score's points come from.
DRIVERS_SQL = """
WITH scored AS (
    SELECT id, code, name, coalesce(heat_label, name) AS label, coalesce(heat_group, category) AS grp,
           stress_direction, stress_weight,
           CASE frequency WHEN 'daily' THEN 10 WHEN 'weekly' THEN 21 WHEN 'monthly' THEN 75
                          WHEN 'quarterly' THEN 200 END AS max_age_days
    FROM series WHERE is_active AND stress_direction <> 0 AND stress_weight > 0
),
ranked AS (
    SELECT o.series_id, o.obs_date,
           (CASE WHEN sc.stress_direction = 1 THEN percent_rank() OVER w
                 ELSE 1 - percent_rank() OVER w END)::numeric AS pct
    FROM observations o JOIN scored sc ON sc.id = o.series_id
    WINDOW w AS (PARTITION BY o.series_id ORDER BY o.value)
),
asof AS (
    SELECT d.day, sc.*, r.pct, r.obs_date AS src_date
    FROM unnest(%s::date[]) AS d(day)
    CROSS JOIN scored sc
    JOIN LATERAL (SELECT pct, obs_date FROM ranked
                   WHERE series_id = sc.id AND obs_date <= d.day
                   ORDER BY obs_date DESC LIMIT 1) r ON true
    WHERE d.day - r.obs_date <= sc.max_age_days
)
SELECT day, code, name, label, grp, stress_weight AS weight, src_date, round(100 * pct, 1) AS pct,
       round(100 * pct * stress_weight / sum(stress_weight) OVER (PARTITION BY day), 2) AS points
FROM asof ORDER BY day, points DESC
"""

PEAKS = [("2008 financial crisis", dt.date(2007, 7, 1), dt.date(2009, 12, 31)),
         ("2020 pandemic shock", dt.date(2020, 2, 1), dt.date(2020, 12, 31)),
         ("2022 rate hikes", dt.date(2022, 1, 1), dt.date(2023, 12, 31))]


def drivers(conn) -> dict:
    latest = db.query_one(conn, "SELECT obs_date, stress_score FROM mv_stress_history ORDER BY obs_date DESC LIMIT 1")
    if not latest:
        return {"date": None, "components": []}
    day = latest["obs_date"]
    before = day - dt.timedelta(days=30)
    rows = db.query(conn, DRIVERS_SQL, ([before, day],))
    now = [r for r in rows if r["day"] == day]
    then = {r["code"]: r for r in rows if r["day"] == before}
    comps = []
    for r in now:
        p = then.get(r["code"])
        comps.append({
            "code": r["code"], "name": r["name"], "label": r["label"], "group": r["grp"],
            "weight": r["weight"], "as_of": r["src_date"], "pct": r["pct"], "points": r["points"],
            "max_points": round(100 * float(r["weight"]) / sum(float(x["weight"]) for x in now), 2),
            "points_30d_ago": p["points"] if p else None,
        })
    peaks = []
    for name, a, b in PEAKS:
        pk = db.query_one(conn, """SELECT obs_date, stress_score FROM mv_stress_history
                                   WHERE obs_date BETWEEN %s AND %s ORDER BY stress_score DESC, obs_date LIMIT 1""", (a, b))
        if pk:
            peaks.append({"name": name, "date": pk["obs_date"], "score": pk["stress_score"]})
    hist = db.query_one(conn, """SELECT min(obs_date) AS first, count(*) AS days, avg(stress_score) AS avg,
                                        count(*) FILTER (WHERE stress_score <= %s) AS at_or_below
                                   FROM mv_stress_history""", (latest["stress_score"],))
    prior = db.query_one(conn, "SELECT obs_date, stress_score FROM mv_stress_history WHERE obs_date <= %s "
                               "ORDER BY obs_date DESC LIMIT 1", (before,))
    return {
        "date": day, "score": latest["stress_score"], "label": stress_label(float(latest["stress_score"])),
        "prior_date": prior["obs_date"] if prior else None, "prior_score": prior["stress_score"] if prior else None,
        "components": comps, "peaks": peaks,
        "history": {"first": hist["first"], "days": hist["days"], "average": hist["avg"],
                    "share_at_or_below": (hist["at_or_below"] / hist["days"]) if hist["days"] else None},
    }


def create_app(connect=None) -> Flask:
    """App factory. `connect` can be swapped out in tests."""
    app = Flask(__name__)
    app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)   # behind Caddy: keep https in links

    @app.context_processor
    def footer_links():
        return {"portfolio_url": config.PORTFOLIO_URL, "source_url": config.SOURCE_URL}
    app.config["SECRET_KEY"] = config.SECRET_KEY
    connect = connect or db.connect

    def conn():
        if "db" not in g:
            g.db = connect()
        return g.db

    @app.teardown_appcontext
    def close_db(_exc):
        c = g.pop("db", None)
        if c is not None:
            c.close()

    # ------------------------------------------------------------------ pages
    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/health")
    def health():
        db.query(conn(), "SELECT 1 AS ok")
        return {"status": "ok"}

    # -------------------------------------------------------------------- API
    @app.get("/api/summary")
    def api_summary():
        c = conn()
        latest = db.query(c, "SELECT * FROM v_latest WHERE category <> 'context' "
                             "ORDER BY category, code")
        stress = db.query_one(
            c, "SELECT obs_date, stress_score, components FROM mv_stress_history "
               "ORDER BY obs_date DESC LIMIT 1")
        prior = None
        if stress:
            prior = db.query_one(
                c, "SELECT obs_date, stress_score FROM mv_stress_history "
                   "WHERE obs_date <= %s ORDER BY obs_date DESC LIMIT 1",
                (stress["obs_date"] - dt.timedelta(days=30),))
        last_run = db.query_one(
            c, "SELECT id, started_at, finished_at, status, rows_upserted, series_failed "
               "FROM load_runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1")
        score = float(stress["stress_score"]) if stress else None
        return jsonify(db.to_json({
            "stress": {
                "date": stress["obs_date"] if stress else None,
                "score": score,
                "label": stress_label(score),
                "components": stress["components"] if stress else 0,
                "score_30d_ago": prior["stress_score"] if prior else None,
            },
            "latest": latest,
            "last_run": last_run,
        }))

    @app.get("/api/series")
    def api_series():
        codes = [x for x in request.args.get("codes", "").split(",") if x]
        if not codes or len(codes) > 12:
            abort(400, "pass 1-12 series codes, e.g. ?codes=DGS10,T10Y2Y")
        start = parse_start(request.args.get("start"))
        rows = db.query(
            conn(),
            """SELECT s.code, o.obs_date, o.value
                 FROM observations o
                 JOIN series s ON s.id = o.series_id
                WHERE s.code = ANY(%s) AND o.obs_date >= %s
                ORDER BY s.code, o.obs_date""",
            (codes, start))
        out: dict[str, list] = {c: [] for c in codes}
        for r in rows:
            out[r["code"]].append([r["obs_date"], r["value"]])
        return jsonify(db.to_json(out))

    @app.get("/api/stress")
    def api_stress():
        start = parse_start(request.args.get("start"))
        rows = db.query(
            conn(),
            "SELECT obs_date, stress_score FROM mv_stress_history "
            "WHERE obs_date >= %s ORDER BY obs_date", (start,))
        return jsonify(db.to_json([[r["obs_date"], r["stress_score"]] for r in rows]))

    @app.get("/api/drivers")
    def api_drivers():
        return jsonify(db.to_json(drivers(conn())))

    @app.get("/api/dispersion")
    def api_dispersion():
        start = parse_start(request.args.get("start"))
        rows = db.query(
            conn(),
            "SELECT obs_date, dispersion FROM v_dispersion "
            "WHERE obs_date >= %s ORDER BY obs_date", (start,))
        return jsonify(db.to_json([[r["obs_date"], r["dispersion"]] for r in rows]))

    @app.get("/api/then-vs-now")
    def api_then_vs_now():
        rows = db.query(conn(), "SELECT * FROM v_then_vs_now ORDER BY pct_of_crisis DESC NULLS LAST")
        return jsonify(db.to_json(rows))

    @app.get("/api/alerts")
    def api_alerts():
        limit = min(max(request.args.get("limit", 25, type=int), 1), 200)
        rows = db.query(
            conn(),
            """SELECT a.obs_date, s.code, s.name, a.value, a.level, a.previous_level
                 FROM alerts a JOIN series s ON s.id = a.series_id
                ORDER BY a.obs_date DESC, a.id DESC
                LIMIT %s""", (limit,))
        return jsonify(db.to_json(rows))

    @app.get("/api/events")
    def api_events():
        rows = db.query(
            conn(),
            "SELECT event_date, title, category, description, source_url "
            "FROM events ORDER BY event_date")
        return jsonify(db.to_json(rows))


    # ------------------------------------------------------- v2: the big picture
    @app.get("/indicator/<code>")
    def indicator_page(code):
        if not CODE_RE.match(code):
            abort(404)
        s = db.query_one(conn(), "SELECT code, name FROM series WHERE code = %s", (code,))
        if not s:
            abort(404)
        return render_template("indicator.html", code=s["code"], name=s["name"])

    @app.get("/api/recessions")
    def api_recessions():
        return jsonify(db.to_json(recession_bands(conn())))

    @app.get("/api/heatmap")
    def api_heatmap():
        c = conn()
        rows = db.query(
            c, """SELECT code, name, heat_row, heat_group, heat_label, heat_transform, unit
                    FROM series WHERE is_active AND heat_row IS NOT NULL ORDER BY heat_row""")
        cells = db.query(
            c, """SELECT s.code, h.month, h.tvalue, h.heat
                    FROM mv_heatmap h JOIN series s ON s.id = h.series_id
                   ORDER BY h.month""")
        if not cells:
            return jsonify({"months": [], "rows": []})
        first, last = cells[0]["month"], cells[-1]["month"]
        months = month_range(first, last)
        index = {m: i for i, m in enumerate(months)}
        out = []
        for r in rows:
            out.append({
                "code": r["code"], "name": r["name"], "label": r["heat_label"] or r["name"],
                "group": r["heat_group"], "measure": r["heat_transform"],
                "unit": "percent" if r["heat_transform"] == "yoy_pct" else r["unit"],
                "heat": [None] * len(months), "value": [None] * len(months),
            })
        by_code = {r["code"]: r for r in out}
        for cell in cells:
            row = by_code.get(cell["code"])
            if row is None:
                continue
            i = index[cell["month"]]
            row["heat"][i] = cell["heat"]
            row["value"][i] = cell["tvalue"]
        return jsonify(db.to_json({"months": [m.isoformat()[:7] for m in months], "rows": out}))

    @app.get("/api/movers")
    def api_movers():
        rows = db.query(conn(), "SELECT * FROM v_movers ORDER BY stress_rank DESC NULLS LAST")
        return jsonify(db.to_json(rows))

    @app.get("/api/overlay")
    def api_overlay():
        """2006-2009 next to the latest four years, month by month, for each heat-map indicator."""
        c = conn()
        rows = db.query(
            c, """SELECT s.code, s.heat_label, s.name, s.unit, s.heat_transform, s.heat_direction,
                         m.month, m.tvalue
                    FROM v_monthly m JOIN series s ON s.id = m.series_id
                   WHERE s.is_active AND s.heat_row IS NOT NULL AND m.tvalue IS NOT NULL
                   ORDER BY s.heat_row, m.month""")
        then_months = month_range(dt.date(2006, 1, 1), dt.date(2009, 12, 1))
        series: dict[str, dict] = {}
        for r in rows:
            s = series.setdefault(r["code"], {
                "code": r["code"], "label": r["heat_label"] or r["name"], "name": r["name"],
                "unit": "percent" if r["heat_transform"] == "yoy_pct" else r["unit"],
                "measure": r["heat_transform"], "direction": r["heat_direction"], "values": {},
            })
            s["values"][r["month"]] = r["tvalue"]
        out = []
        for s in series.values():
            vals = s.pop("values")
            last = max(vals)
            now_months = month_range(add_months(last, -47), last)
            s["then"] = [vals.get(m) for m in then_months]
            s["now"] = [vals.get(m) for m in now_months]
            s["now_start"], s["now_end"] = now_months[0], now_months[-1]
            s["then_start"], s["then_end"] = then_months[0], then_months[-1]
            out.append(s)
        return jsonify(db.to_json(out))

    @app.get("/api/story")
    def api_story():
        c = conn()
        rows = db.query(
            c, """SELECT s.code, m.month, m.tvalue
                    FROM v_monthly m JOIN series s ON s.id = m.series_id
                   WHERE s.code = ANY(%s) AND m.month >= DATE '2000-01-01' AND m.tvalue IS NOT NULL
                   ORDER BY s.code, m.month""", (STORY_CODES,))
        out: dict[str, list] = {code: [] for code in STORY_CODES}
        for r in rows:
            out[r["code"]].append([r["month"], r["tvalue"]])
        return jsonify(db.to_json({"series": out, "recessions": recession_bands(c)}))

    @app.get("/api/indicator/<code>")
    def api_indicator(code):
        if not CODE_RE.match(code):
            abort(404)
        c = conn()
        s = db.query_one(
            c, """SELECT s.id, s.code, s.name, s.category, s.source, s.unit, s.frequency,
                         s.description, s.explainer, s.stress_direction, s.heat_direction,
                         s.heat_transform, s.heat_label, t.warn_level, t.crit_level, t.rationale
                    FROM series s LEFT JOIN thresholds t ON t.series_id = s.id
                   WHERE s.code = %s""", (code,))
        if not s:
            abort(404, "unknown indicator")
        yoy = s["heat_transform"] == "yoy_pct"
        if yoy:
            history = db.query(
                c, "SELECT month AS d, tvalue AS v FROM v_monthly "
                   "WHERE series_id = %s AND tvalue IS NOT NULL ORDER BY month", (s["id"],))
        elif s["frequency"] == "daily":
            # ~6,000 daily readings since 2000 are more than a chart can show; weekly averages
            history = db.query(
                c, """SELECT min(obs_date) AS d, round(avg(value), 4) AS v
                        FROM observations WHERE series_id = %s
                       GROUP BY date_trunc('week', obs_date) ORDER BY 1""", (s["id"],))
        else:
            history = db.query(
                c, "SELECT obs_date AS d, value AS v FROM observations "
                   "WHERE series_id = %s ORDER BY obs_date", (s["id"],))
        points = [(r["d"], r["v"]) for r in history]
        mover = db.query_one(c, "SELECT * FROM v_movers WHERE code = %s", (code,))
        alerts = db.query(
            c, """SELECT obs_date, value, level, previous_level FROM alerts
                   WHERE series_id = %s ORDER BY obs_date DESC LIMIT 10""", (s["id"],))
        s.pop("id")
        return jsonify(db.to_json({
            "series": s,
            "measure": "yoy_pct" if yoy else "level",
            "history": [[d, v] for d, v in points],
            "latest": mover,
            "stats": {
                "crisis_2008": window_stats(points, dt.date(2007, 7, 1), dt.date(2009, 12, 31)),
                "covid_2020": window_stats(points, dt.date(2020, 2, 1), dt.date(2020, 12, 31)),
                "median": median([v for d, v in points if d >= dt.date(2000, 1, 1)]),
            },
            "alerts": alerts,
        }))

    # ------------------------------------------------------------------ admin
    def require_token():
        token = request.form.get("token", "")
        if not config.ADMIN_TOKEN:
            abort(403, "ADMIN_TOKEN is not configured on the server")
        if not hmac.compare_digest(token, config.ADMIN_TOKEN):
            abort(403, "wrong admin token")

    @app.get("/admin")
    def admin():
        c = conn()
        manual = db.query(c, "SELECT id, code, name FROM series WHERE source = 'MANUAL' ORDER BY code")
        recent = db.query(
            c, """SELECT s.code, o.obs_date, o.value, o.note
                    FROM observations o JOIN series s ON s.id = o.series_id
                   WHERE s.source = 'MANUAL'
                   ORDER BY o.obs_date DESC LIMIT 15""")
        thresholds = db.query(
            c, """SELECT s.id, s.code, s.name, s.stress_direction, t.warn_level, t.crit_level, t.rationale
                    FROM series s LEFT JOIN thresholds t ON t.series_id = s.id
                   ORDER BY s.code""")
        runs = db.query(
            c, """SELECT id, started_at, finished_at, status, trigger_source,
                         series_attempted, series_failed, rows_upserted, message
                    FROM load_runs ORDER BY id DESC LIMIT 10""")
        return render_template("admin.html", manual=manual, recent=recent,
                               thresholds=thresholds, runs=runs,
                               today=dt.date.today().isoformat())

    @app.post("/admin/observation")
    def admin_add_observation():
        require_token()
        try:
            series_id = int(request.form["series_id"])
            obs_date = dt.date.fromisoformat(request.form["obs_date"])
            value = Decimal(request.form["value"])
        except (KeyError, ValueError, InvalidOperation):
            flash("Please fill in a series, a valid date and a number.", "error")
            return redirect(url_for("admin"))
        if obs_date > dt.date.today():
            flash("Date can't be in the future.", "error")
            return redirect(url_for("admin"))
        if not (Decimal("-1000") < value < Decimal("1000")):
            flash("Value is out of range.", "error")
            return redirect(url_for("admin"))
        note = (request.form.get("note") or "").strip()[:500] or None

        c = conn()
        # Only manual series may be edited here; FRED data comes from the loader.
        series = db.query_one(c, "SELECT code FROM series WHERE id = %s AND source = 'MANUAL'",
                              (series_id,))
        if not series:
            abort(400, "unknown manual series")
        db.execute(
            c,
            """INSERT INTO observations (series_id, obs_date, value, note)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT (series_id, obs_date) DO UPDATE
                  SET value = EXCLUDED.value, note = EXCLUDED.note, loaded_at = now()""",
            (series_id, obs_date, value, note))
        c.commit()
        db.execute(c, "REFRESH MATERIALIZED VIEW CONCURRENTLY mv_stress_history")
        c.commit()
        flash(f"Saved {series['code']} = {value} on {obs_date}.", "ok")
        return redirect(url_for("admin"))

    @app.post("/admin/threshold")
    def admin_update_threshold():
        require_token()
        try:
            series_id = int(request.form["series_id"])
            warn = Decimal(request.form["warn_level"])
            crit = Decimal(request.form["crit_level"])
        except (KeyError, ValueError, InvalidOperation):
            flash("Thresholds must be numbers.", "error")
            return redirect(url_for("admin"))
        c = conn()
        s = db.query_one(c, "SELECT code, stress_direction FROM series WHERE id = %s", (series_id,))
        if not s:
            abort(400, "unknown series")
        # Critical must be "worse" than warning in the series' stress direction.
        worse_ok = crit <= warn if s["stress_direction"] == -1 else crit >= warn
        if not worse_ok:
            flash("Critical level must be beyond the warning level.", "error")
            return redirect(url_for("admin"))
        db.execute(
            c,
            """INSERT INTO thresholds (series_id, warn_level, crit_level)
               VALUES (%s, %s, %s)
               ON CONFLICT (series_id) DO UPDATE
                  SET warn_level = EXCLUDED.warn_level, crit_level = EXCLUDED.crit_level""",
            (series_id, warn, crit))
        c.commit()   # the trg_threshold_changed trigger has rebuilt this series' alerts
        flash(f"Updated thresholds for {s['code']}; alert history rebuilt.", "ok")
        return redirect(url_for("admin"))

    @app.errorhandler(400)
    @app.errorhandler(403)
    @app.errorhandler(404)
    def client_error(err):
        if request.path.startswith("/api/"):
            return jsonify(error=err.description), err.code
        return render_template("error.html", error=err), err.code

    return app
