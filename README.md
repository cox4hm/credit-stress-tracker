# Credit Stress Tracker

[![Tests](https://github.com/cox4hm/credit-stress-tracker/actions/workflows/tests.yml/badge.svg)](https://github.com/cox4hm/credit-stress-tracker/actions/workflows/tests.yml)

**How close are today's credit markets to the warning signs that came before 2008?**

A live dashboard that collects credit-market indicators from the Federal Reserve's free data service every day,
turns them into one **0–100 stress score**, shows which indicators are pushing it up, and compares it with the
2008, 2020 and 2022 peaks.

The indicators are the closest public warning signs for the kind of credit stress seen in 2007–2008: junk-bond
spreads, the gap between the weakest and strongest borrowers, the yield curve, mortgage delinquencies, the
St. Louis Fed Financial Stress Index, and Fitch's private credit default rate. Under the hood it's a PostgreSQL time
series with database triggers that write an alert whenever an indicator crosses into warning or critical territory.

**Live demo:** https://credit-tracker-cox4hm.northcentralus.cloudapp.azure.com

> Started as a class project for a Database & Design course. Not investment advice.

## Run it on Windows (PowerShell + Docker Desktop)

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it. Then:

```powershell
cd $HOME\projects\credit-stress-tracker
Copy-Item .env.example .env       # then: notepad .env  (set ADMIN_TOKEN; FRED key optional)
docker compose up -d --build
docker compose logs -f scheduler  # watch the first load (Ctrl+C to stop watching)
```

Open <http://localhost:8000>. To pick up new code later: `git pull` then
`docker compose up -d --build`. To start over with an empty database: `docker compose down -v`.
A public link is in [docs/hosting.md](docs/hosting.md).

## What the dashboard shows

- **Where the score comes from:** today's score split into the points each indicator adds, as one stacked bar
  set against the 2008, 2020 and 2022 peaks and the long-run average, with each indicator's change over 30 days.
- **What changed:** every indicator's rank in its own history, now vs. a week (or one release) ago.
- **Every warning light since 2000:** a heat map, one row per indicator and one column per month,
  with recessions marked and a count of how many lights were "on" each month.
- **Then vs. now:** how far each indicator sits between 2007 calm and its 2008 peak, plus small
  charts laying the last 48 months over January 2006 – December 2009.
- **How 2008 happened:** a seven-step scrolling story whose chart and numbers come from the data.
- **Indicator pages** (`/indicator/BAA10Y` and so on): full history since 2000 with recession bands,
  thresholds, events, the 2008 and 2020 extremes, and a plain-English explanation.

---

## Architecture

```
            ┌────────────────────┐   daily (systemd timer / cron / Docker scheduler)
FRED API ──▶│ app/loader.py      │──────────────┐
            │ fetch → upsert     │              ▼
            └────────────────────┘     ┌──────────────────────────┐
                                       │ PostgreSQL               │
Admin form ───────────────────────────▶│  tables · trigger alerts │
(manual Fitch data, thresholds)        │  views · materialized    │
                                       │  stress-score view       │
                                       └────────────┬─────────────┘
                                                    │ SQL
                                       ┌────────────▼─────────────┐
Browser ◀── HTML + JSON API ───────────│ app/web.py (Flask)       │
(Chart.js dashboard)                   └──────────────────────────┘
```

## Database design

```mermaid
erDiagram
    SERIES ||--o{ OBSERVATIONS : has
    SERIES ||--o| THRESHOLDS : "has at most one"
    SERIES ||--o{ ALERTS : raises
    LOAD_RUNS ||--o{ OBSERVATIONS : "loaded"
    SERIES {
        serial id PK
        text code UK "FRED id or manual code"
        text category "CHECK constraint"
        text source "FRED or MANUAL"
        text frequency
        smallint stress_direction "1, -1 or 0"
        numeric stress_weight
    }
    OBSERVATIONS {
        int series_id PK, FK
        date obs_date PK
        numeric value
        text note
        int load_run_id FK
    }
    THRESHOLDS {
        int series_id PK, FK
        numeric warn_level
        numeric crit_level
    }
    ALERTS {
        serial id PK
        int series_id FK
        date obs_date
        text level
        text previous_level
    }
    LOAD_RUNS {
        serial id PK
        timestamptz started_at
        text status
        int rows_upserted
    }
    EVENTS {
        serial id PK
        date event_date
        text title
    }
```

| Feature | Where | What to say about it |
|---|---|---|
| **Normalized schema** | `db/init/01_schema.sql` | `series` is a dimension table; `observations` is a narrow fact table keyed by `(series_id, obs_date)`, so a new indicator is a new row, not a new column. |
| **Constraints** | same | `CHECK` constraints on categories, levels and statuses; FKs with `ON DELETE CASCADE` or `SET NULL`; `UNIQUE (series_id, obs_date)` on alerts. |
| **Composite primary key as index** | `observations` PK | Supports the most common query: one series over a date range. `idx_observations_date` supports "everything on date X". |
| **Trigger** | `db/init/02_functions_triggers.sql` | `trg_observation_alert_*` compares each new value with the previous reading's level and logs a transition. The UPDATE trigger only fires when the value really changed (`WHEN (OLD.value IS DISTINCT FROM NEW.value)`). |
| **Set-based rebuild** | `fn_rebuild_alerts` | Changing a threshold recomputes the whole alert history in one query using the `LAG()` window function instead of a loop. |
| **Upsert** | `app/loader.py` | `INSERT … ON CONFLICT DO UPDATE … WHERE value IS DISTINCT FROM` makes the loader idempotent, picks up FRED revisions, and counts only real changes via `RETURNING`. |
| **Views** | `db/init/03_views.sql` | `v_latest` uses `LATERAL` joins for the latest value, previous value, one-year-ago value and historical percentile. `v_dispersion` self-joins observations (CCC minus BB). |
| **Materialized view** | `mv_stress_history` | `percent_rank()` per series, forward-fill of weekly, monthly and quarterly data with the running-count gap-fill trick, staleness filter, weighted average. Has a unique index so it can be refreshed `CONCURRENTLY`. |
| **Audit table** | `load_runs` | Every loader run records status, counts and errors. Each observation remembers which run wrote it. |
| **Transactions** | `app/loader.py` | One transaction per series, so a failing series is rolled back without losing the others (run status becomes `partial`). |
| **SQL-injection safety** | everywhere | All queries use `%s` parameters. The admin form also checks that only `MANUAL` series can be edited. |

## Indicators

| Code | What it is | Frequency | Scored? |
|---|---|---|---|
| `BAA10Y` | Moody's Baa corporate spread (history to 1986, covers 2008) | daily | yes (weight 1.5) |
| `BAMLH0A0HYM2` | US high-yield bond spread (FRED shares about 3 years) | daily | yes (weight 1.5) |
| `BAMLH0A3HYC` | CCC and lower spread (weakest borrowers) | daily | yes |
| `BAMLH0A1HYBB` | BB spread (strongest junk) | daily | yes (0.5) |
| `BAMLC0A0CM` | Investment-grade corporate spread | daily | yes |
| `DGS10` | 10-year Treasury yield | daily | yes (0.5) |
| `T10Y2Y` | 10y minus 2y yield curve (lower = worse) | daily | yes (0.5) |
| `MORTGAGE30US` | 30-year mortgage rate | weekly | no (context only) |
| `DRSFRMACBS` | Mortgage delinquency rate | quarterly | yes |
| `STLFSI4` | St. Louis Fed Financial Stress Index | weekly | yes (1.5) |
| `FITCH_PCDR` | Fitch US private credit default rate | monthly, **entered manually** | yes |
| `VIXCLS` | Stock market fear gauge (VIX) | daily | yes |
| `UNRATE` | Unemployment rate | monthly | yes (0.5) |
| `DRCCLACBS` | Credit-card delinquency rate | quarterly | yes (0.5) |
| `DRTSCILM` | Banks tightening business-loan standards (Fed survey) | quarterly | yes (0.75) |
| `FEDFUNDS` | Fed policy rate | monthly | no (context) |
| `CSUSHPINSA` | Case-Shiller home prices, read as % change over a year | monthly | heat map only |
| `USREC` | NBER recession months (shades the charts) | monthly | no |

Version 2 views: `v_monthly` (one value per series per month), `mv_heatmap` (each month ranked
0–100 against the indicator's own history since 2000) and `v_movers` (latest vs. prior reading).
They live in `db/migrations/003_v2_visuals.sql`, which new databases run from `db/init/05_v2.sql`
and existing ones get from `app/migrate.py` when the scheduler starts.

To change weights, update `series.stress_weight` and run
`REFRESH MATERIALIZED VIEW mv_stress_history;`.

---

## The dashboard

The interface is built to explain, not just display:

- **Stress meter and narrator.** A gauge plus a plain-English paragraph generated from today's numbers.
- **Ticker tape** of every indicator, with the latest alert as "breaking" news.
- **Then vs. now.** For each indicator with 2007–09 history, how far today sits between early-2007 calm (0%) and its crisis peak (100%). Backed by the `v_then_vs_now` view.
- **Pause & explain.** Every chart has a cutaway with an everyday analogy, the key points and what to watch. All text lives in `app/static/explainers.js`.
- **Build a CDO, then knock it over.** An interactive tranche tower driven by a one-factor Gaussian copula model (`app/static/cdo_lab.js`). Sliders for default probability and correlation show why "AAA" slices failed once defaults started moving together. The "today" preset turns the latest junk-bond spread into an implied default rate.
- **Jargon, translated.** A glossary of the terms used on the page.

## Updating an existing install

```bash
# from Windows PowerShell
scp -P 2222 $HOME\Downloads\credit-stress-tracker.zip vboxuser@localhost:~
# in the VM
unzip -o credit-stress-tracker.zip && cd credit-stress-tracker && bash deploy/update.sh
```

`update.sh` keeps your `.env` and data, applies `db/migrations/*.sql` (safe to re-run), loads any new series and restarts the web service.

## Setup

A free **FRED API key** is optional: <https://fred.stlouisfed.org/docs/api/api_key.html>.
Without one, the loader downloads the same public CSV files the FRED website offers.

### Option A: bare Ubuntu with systemd (the original class setup)

```bash
cd credit-stress-tracker
bash deploy/setup_ubuntu.sh
```

The script installs PostgreSQL and Python, creates the database and user,
loads the schema, writes `.env` (it asks for your FRED key and generates an
admin token), creates a virtualenv, installs systemd units for the daily
loader and the web server, and runs the first full load.

- Dashboard: <http://localhost:8000>
- Admin: <http://localhost:8000/admin> (token is `ADMIN_TOKEN` in `.env`)

Useful commands:

```bash
systemctl list-timers credit-tracker-loader.timer    # when the next load runs
sudo systemctl start credit-tracker-loader.service   # load now
journalctl -u credit-tracker-loader.service -n 50    # loader logs
journalctl -u credit-tracker-web.service -f          # web logs
set -a; source .env; set +a; psql "$DATABASE_URL"    # SQL shell
```

To use cron instead of systemd, see `deploy/crontab.example`.

### Option B: Docker Compose

See "Run it on Windows" at the top for PowerShell. On macOS or Linux:

```bash
cp .env.example .env        # then put an admin token (and optionally a FRED key) in it
docker compose up -d --build
docker compose logs -f scheduler   # watch the first load (about a minute)
```

The database scripts in `db/init/` run automatically the first time the
`db` container starts. The `scheduler` container loads data on start-up and
then every day at `SCHEDULE_AT`. The database port isn't published, so a
local PostgreSQL install won't clash with it.

SQL shell: `docker compose exec db psql -U tracker credit_tracker`.
To start over completely: `docker compose down -v`.

### Option C: run the pieces by hand (for development)

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env && nano .env
set -a; source .env; set +a
for f in db/init/*.sql; do psql "$DATABASE_URL" -f "$f"; done
python -m app.loader                       # first run backfills to 2000
flask --app "app.web:create_app()" run --port 8000
```

### Loader options

```bash
python -m app.loader                        # daily: re-pulls the last 45 days
python -m app.loader --backfill 2000-01-01  # reload full history
python -m app.loader --series DGS10         # one series only
```

### Tests

```bash
python -m unittest discover -s tests -v
```

---

## Presentation demo script (about 10 minutes)

1. **Show the dashboard.** Point out the stress score, the 2008 peak on the
   chart, the event lines, and the latest-readings table.
2. **Show the schema.** Open the ER diagram above and explain why the
   observations table is narrow and long (one row per series per date).
3. **Show the trigger working live.** On `/admin`, add a Fitch reading above
   6.5. Then show the new row in "Recent alerts", or run:
   ```sql
   SELECT * FROM alerts ORDER BY created_at DESC LIMIT 3;
   ```
4. **Show the set-based rebuild.** Change a threshold on `/admin` and show
   that the alert count for that series changes immediately.
5. **Run `db/demo_queries.sql`.** It includes window functions (moving
   averages, `LAG`), a "2008 peak vs today" comparison, the market on the
   day Lehman failed, `FILTER` aggregates, and `EXPLAIN ANALYZE` showing an
   index scan next to a sequential scan.
   ```bash
   psql "$DATABASE_URL" -f db/demo_queries.sql
   ```
6. **Show it running on Linux.** Run `systemctl list-timers`, view the
   `journalctl` logs, and show the `load_runs` table on `/admin`.

## Limitations (worth mentioning; professors like this)

- **Daily, not real-time.** FRED publishes daily data the next business
  morning. Real-time CDX and tranche prices require paid terminals such as
  Bloomberg or Markit.
- **Look-ahead in the score.** Percentile ranks use each series' full
  history, including later data. That's fine for monitoring but would bias a
  back-test. A fix would be expanding-window percentiles.
- **Changing composition.** The Fitch series only exists from 2024, so the
  score uses more components in recent years. The `components` column shows
  how many went into each day's score.
- **Threshold flapping.** A series hovering at a threshold logs many alerts.
  An extension would be hysteresis, for example requiring 3 consecutive days
  past the level.
- **The thresholds are judgment calls.** Each one's reasoning is stored in
  `thresholds.rationale`.

## Ideas to extend it

- Read-only database role for the web app and a separate write role for the
  loader (`GRANT SELECT …`)
- Table partitioning of `observations` by year
- Email or Discord notification from a `LISTEN/NOTIFY` channel on new alerts
- Expanding-window percentiles to remove look-ahead bias
- Monthly roll-up table with a scheduled `INSERT … SELECT`

## Project layout

```
credit-stress-tracker/
├── app/
│   ├── config.py        environment settings
│   ├── db.py            psycopg2 helpers
│   ├── fred.py          FRED API client (retries, missing values)
│   ├── loader.py        daily ETL into Postgres (CLI)
│   ├── migrate.py       re-applies db/migrations on start
│   ├── scheduler.py     daily loop for Docker
│   ├── web.py           Flask app: dashboard, JSON API, admin
│   ├── templates/       HTML (Jinja)
│   └── static/          app.js, heatmap.js, movers.js, overlay.js, story.js,
│                        indicator.js, common.js, style.css
├── db/
│   ├── init/            01 schema · 02 functions/triggers · 03 views · 04 seed · 05 v2
│   ├── migrations/      safe-to-rerun upgrades
│   └── demo_queries.sql
├── deploy/              Caddyfile (hosting), setup_ubuntu.sh, systemd units
├── docs/hosting.md      public link on Azure
├── tests/               unit tests (no DB needed)
├── Dockerfile, docker-compose.yml, docker-compose.prod.yml, requirements.txt, .env.example
```

## Data sources

- Federal Reserve Bank of St. Louis, FRED: <https://fred.stlouisfed.org>.
  ICE BofA index data is redistributed by FRED under ICE's terms, so check
  FRED's notes on each series before publishing charts.
- S&P CoreLogic Case-Shiller U.S. National Home Price Index and NBER recession dates, via FRED.
- Fitch Ratings U.S. Private Credit Default Rate (press releases), entered
  manually.

## About

Built by **Harper Cox**, Integrated Science and Technology (biotechnology concentration), James Madison University.
One of a series of public-data dashboards; see also the
[Defense Contract Tracker](https://github.com/cox4hm/defense-contract-tracker) and the
[Biotech Pipeline Radar](https://github.com/cox4hm/biotech-pipeline-radar).

- Portfolio: [cox4hm.github.io](https://cox4hm.github.io)
- LinkedIn: [linkedin.com/in/harper-cox-41a78b327](https://www.linkedin.com/in/harper-cox-41a78b327/)
- Email: [harpercox@icloud.com](mailto:harpercox@icloud.com)

Data from [FRED](https://fred.stlouisfed.org) (Federal Reserve Bank of St. Louis); see the sources above for each
series' terms. This is an educational project, not investment advice. Code released under the MIT License.
