-- =====================================================================
-- Views and the composite stress-score materialized view
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- v_latest: the dashboard's summary table — newest value of every active
-- series, its change vs. the previous reading and vs. one year earlier,
-- its threshold level, and where it ranks in its own history.
-- LATERAL joins use the (series_id, obs_date) primary-key index.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_latest AS
SELECT s.id              AS series_id,
       s.code,
       s.name,
       s.category,
       s.unit,
       s.frequency,
       s.source,
       l.obs_date,
       l.value,
       p.value           AS prev_value,
       l.value - p.value AS change_prev,
       y.value           AS year_ago_value,
       l.value - y.value AS change_1y,
       fn_level(s.id, l.value) AS level,
       t.warn_level,
       t.crit_level,
       h.hist_percentile,
       h.hist_min,
       h.hist_max,
       h.hist_count
FROM series s
JOIN LATERAL (
    SELECT obs_date, value
    FROM observations
    WHERE series_id = s.id
    ORDER BY obs_date DESC
    LIMIT 1
) l ON true
LEFT JOIN LATERAL (
    SELECT value
    FROM observations
    WHERE series_id = s.id AND obs_date < l.obs_date
    ORDER BY obs_date DESC
    LIMIT 1
) p ON true
LEFT JOIN LATERAL (
    SELECT value
    FROM observations
    WHERE series_id = s.id AND obs_date <= l.obs_date - 365
    ORDER BY obs_date DESC
    LIMIT 1
) y ON true
LEFT JOIN LATERAL (
    SELECT round(100.0 * avg(CASE WHEN o.value <= l.value THEN 1 ELSE 0 END), 1) AS hist_percentile,
           min(o.value) AS hist_min,
           max(o.value) AS hist_max,
           count(*)     AS hist_count
    FROM observations o
    WHERE o.series_id = s.id
) h ON true
LEFT JOIN thresholds t ON t.series_id = s.id
WHERE s.is_active;

-- ---------------------------------------------------------------------
-- v_dispersion: CCC spread minus BB spread on each date both exist.
-- A widening gap = the weakest borrowers are being punished much more
-- than the solid ones (the "dispersion" signal).
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_dispersion AS
SELECT ccc.obs_date,
       ccc.value             AS ccc_spread,
       bb.value              AS bb_spread,
       ccc.value - bb.value  AS dispersion
FROM observations ccc
JOIN series sc ON sc.id = ccc.series_id AND sc.code = 'BAMLH0A3HYC'
JOIN observations bb ON bb.obs_date = ccc.obs_date
JOIN series sb ON sb.id = bb.series_id AND sb.code = 'BAMLH0A1HYBB';

-- ---------------------------------------------------------------------
-- mv_stress_history: composite 0–100 stress score for every date.
--
-- Method
--   1. For each scored series, rank every observation against that
--      series' full history with percent_rank() (0 = calmest reading ever,
--      1 = most stressed). Direction -1 series are flipped.
--   2. Build a date × series grid and forward-fill each series' latest
--      rank onto days it did not report (weekly/monthly/quarterly data),
--      using the "running count" gap-fill trick with window functions.
--   3. Drop stale values (older than the series' allowed age).
--   4. Weighted average of the available components, scaled to 0–100.
--
-- Note: percentiles use the FULL history, including later data. That is
-- fine for a monitoring dashboard but would be look-ahead bias in a
-- back-test. See README "Limitations".
-- ---------------------------------------------------------------------
CREATE MATERIALIZED VIEW mv_stress_history AS
WITH scored AS (
    SELECT id, stress_direction, stress_weight,
           CASE frequency
               WHEN 'daily'     THEN 10
               WHEN 'weekly'    THEN 21
               WHEN 'monthly'   THEN 75
               WHEN 'quarterly' THEN 200
           END AS max_age_days
    FROM series
    WHERE is_active AND stress_direction <> 0 AND stress_weight > 0
),
ranked AS (
    SELECT o.series_id,
           o.obs_date,
           (CASE WHEN sc.stress_direction = 1
                 THEN percent_rank() OVER w
                 ELSE 1 - percent_rank() OVER w
            END)::numeric AS pct
    FROM observations o
    JOIN scored sc ON sc.id = o.series_id
    WINDOW w AS (PARTITION BY o.series_id ORDER BY o.value)
),
days AS (
    SELECT DISTINCT obs_date AS day FROM ranked
),
grid AS (
    SELECT d.day, sc.id AS series_id, sc.stress_weight, sc.max_age_days,
           r.pct, r.obs_date AS src_date
    FROM days d
    CROSS JOIN scored sc
    LEFT JOIN ranked r ON r.series_id = sc.id AND r.obs_date = d.day
),
grouped AS (
    SELECT g.*,
           count(g.pct) OVER (PARTITION BY g.series_id ORDER BY g.day) AS grp
    FROM grid g
),
filled AS (
    SELECT day, series_id, stress_weight, max_age_days,
           first_value(pct)      OVER (PARTITION BY series_id, grp ORDER BY day) AS pct,
           first_value(src_date) OVER (PARTITION BY series_id, grp ORDER BY day) AS src_date
    FROM grouped
)
SELECT day AS obs_date,
       round(100 * sum(pct * stress_weight) / NULLIF(sum(stress_weight), 0), 1)::numeric(5,1)
           AS stress_score,
       count(*)::int AS components
FROM filled
WHERE pct IS NOT NULL
  AND day - src_date <= max_age_days
GROUP BY day
HAVING count(*) >= 3          -- need at least 3 indicators for a meaningful score
WITH NO DATA;

-- Unique index lets the loader use REFRESH MATERIALIZED VIEW CONCURRENTLY
-- (the dashboard keeps reading the old version during a refresh).
CREATE UNIQUE INDEX idx_mv_stress_history_date ON mv_stress_history (obs_date);

COMMIT;

-- First (non-concurrent) population; runs outside the transaction.
REFRESH MATERIALIZED VIEW mv_stress_history;

-- "Then vs now" comparison view (same file as db/migrations/002_then_vs_now.sql)
\ir ../migrations/002_then_vs_now.sql
