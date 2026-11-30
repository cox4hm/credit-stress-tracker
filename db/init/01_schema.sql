-- =====================================================================
-- Credit Stress Tracker — core schema
-- Runs automatically on first start of the Postgres container, or via
-- deploy/setup_ubuntu.sh on a bare Ubuntu machine.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- series: one row per indicator we track (lookup / dimension table)
-- ---------------------------------------------------------------------
CREATE TABLE series (
    id                serial PRIMARY KEY,
    code              text        NOT NULL UNIQUE,          -- FRED series id, or our own code for manual series
    name              text        NOT NULL,
    category          text        NOT NULL
                      CHECK (category IN ('credit_spread', 'rates', 'housing',
                                          'stress_index', 'private_credit')),
    source            text        NOT NULL CHECK (source IN ('FRED', 'MANUAL')),
    unit              text        NOT NULL,                 -- e.g. 'percent', 'index'
    frequency         text        NOT NULL
                      CHECK (frequency IN ('daily', 'weekly', 'monthly', 'quarterly')),
    -- How this series feeds the composite stress score:
    --   1 = higher value means more stress, -1 = lower value means more stress, 0 = not scored
    stress_direction  smallint    NOT NULL DEFAULT 0 CHECK (stress_direction IN (-1, 0, 1)),
    stress_weight     numeric(4,2) NOT NULL DEFAULT 1 CHECK (stress_weight >= 0),
    is_active         boolean     NOT NULL DEFAULT true,
    description       text,
    created_at        timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- load_runs: audit log of every loader execution
-- ---------------------------------------------------------------------
CREATE TABLE load_runs (
    id                serial PRIMARY KEY,
    started_at        timestamptz NOT NULL DEFAULT now(),
    finished_at       timestamptz,
    status            text        NOT NULL DEFAULT 'running'
                      CHECK (status IN ('running', 'success', 'partial', 'failed')),
    trigger_source    text        NOT NULL DEFAULT 'manual',  -- 'systemd', 'cron', 'docker', 'manual', 'admin'
    series_attempted  int         NOT NULL DEFAULT 0,
    series_failed     int         NOT NULL DEFAULT 0,
    rows_upserted     int         NOT NULL DEFAULT 0,
    message           text,
    CHECK (finished_at IS NULL OR finished_at >= started_at)
);

-- ---------------------------------------------------------------------
-- observations: the time-series fact table (one value per series per date)
-- ---------------------------------------------------------------------
CREATE TABLE observations (
    series_id    int          NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    obs_date     date         NOT NULL,
    value        numeric(12,4) NOT NULL,
    note         text,                                       -- used for manually entered data (source, link)
    load_run_id  int          REFERENCES load_runs(id) ON DELETE SET NULL,
    loaded_at    timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (series_id, obs_date)                        -- also serves range scans per series
);

-- Cross-series lookups by date (e.g. "what did everything look like on 2008-09-15?")
CREATE INDEX idx_observations_date ON observations (obs_date);

-- ---------------------------------------------------------------------
-- thresholds: warning / critical levels per series (1:1 with series)
-- ---------------------------------------------------------------------
CREATE TABLE thresholds (
    series_id    int          PRIMARY KEY REFERENCES series(id) ON DELETE CASCADE,
    warn_level   numeric(12,4) NOT NULL,
    crit_level   numeric(12,4) NOT NULL,
    rationale    text
);

-- ---------------------------------------------------------------------
-- alerts: written by a trigger whenever a series changes level
-- ---------------------------------------------------------------------
CREATE TABLE alerts (
    id              serial PRIMARY KEY,
    series_id       int         NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    obs_date        date        NOT NULL,
    value           numeric(12,4) NOT NULL,
    level           text        NOT NULL CHECK (level IN ('normal', 'warning', 'critical')),
    previous_level  text        NOT NULL CHECK (previous_level IN ('normal', 'warning', 'critical')),
    created_at      timestamptz NOT NULL DEFAULT now(),
    acknowledged    boolean     NOT NULL DEFAULT false,
    UNIQUE (series_id, obs_date),
    CHECK (level <> previous_level)
);

CREATE INDEX idx_alerts_recent ON alerts (obs_date DESC);

-- ---------------------------------------------------------------------
-- events: historical / current market events shown on the charts
-- ---------------------------------------------------------------------
CREATE TABLE events (
    id           serial PRIMARY KEY,
    event_date   date  NOT NULL,
    title        text  NOT NULL,
    category     text  NOT NULL DEFAULT 'market'
                 CHECK (category IN ('market', 'policy', 'report')),
    description  text,
    source_url   text,
    UNIQUE (event_date, title)
);

COMMIT;
