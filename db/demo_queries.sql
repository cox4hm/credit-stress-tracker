-- =====================================================================
-- Demo queries for the class presentation.
-- Run with:  psql "$DATABASE_URL" -f db/demo_queries.sql
-- or paste them one at a time into psql.
-- =====================================================================

\echo '--- 1. Dashboard summary (view with LATERAL joins) ---'
SELECT code, obs_date, value, change_prev, change_1y, level, hist_percentile
FROM v_latest
ORDER BY category, code;

\echo '--- 2. 50-day moving average and 1-week change of the high-yield spread (window functions) ---'
SELECT obs_date,
       value,
       round(avg(value) OVER (ORDER BY obs_date ROWS BETWEEN 49 PRECEDING AND CURRENT ROW), 3) AS ma_50d,
       value - LAG(value, 5) OVER (ORDER BY obs_date)                                       AS change_1w
FROM observations o
JOIN series s ON s.id = o.series_id
WHERE s.code = 'BAMLH0A0HYM2'
ORDER BY obs_date DESC
LIMIT 15;

\echo '--- 3. Then vs now: peak of each series in 2008-2009 compared with today ---'
SELECT s.code,
       max(o.value) FILTER (WHERE o.obs_date BETWEEN '2008-01-01' AND '2009-12-31') AS peak_2008_09,
       (SELECT value FROM v_latest v WHERE v.series_id = s.id)                      AS latest,
       round(100 * (SELECT value FROM v_latest v WHERE v.series_id = s.id)
             / NULLIF(max(o.value) FILTER (WHERE o.obs_date BETWEEN '2008-01-01' AND '2009-12-31'), 0), 1)
             AS pct_of_2008_peak
FROM series s
JOIN observations o ON o.series_id = s.id
WHERE s.stress_direction = 1
GROUP BY s.id, s.code
ORDER BY pct_of_2008_peak DESC NULLS LAST;

\echo '--- 4. Market snapshot on the day Lehman failed (uses idx_observations_date) ---'
SELECT s.code, s.name, o.value
FROM observations o
JOIN series s ON s.id = o.series_id
WHERE o.obs_date = '2008-09-15'
ORDER BY s.code;

\echo '--- 5. Stress score: worst days ever and the latest reading ---'
(SELECT 'worst' AS kind, obs_date, stress_score, components
 FROM mv_stress_history ORDER BY stress_score DESC LIMIT 5)
UNION ALL
(SELECT 'latest', obs_date, stress_score, components
 FROM mv_stress_history ORDER BY obs_date DESC LIMIT 1);

\echo '--- 6. Stress score by year (aggregate over the materialized view) ---'
SELECT extract(year FROM obs_date)::int AS year,
       round(avg(stress_score), 1)      AS avg_score,
       max(stress_score)                AS max_score
FROM mv_stress_history
GROUP BY 1
ORDER BY 1;

\echo '--- 7. Alerts written by the trigger, most recent first ---'
SELECT a.obs_date, s.code, a.previous_level || ' -> ' || a.level AS transition, a.value
FROM alerts a
JOIN series s ON s.id = a.series_id
ORDER BY a.obs_date DESC
LIMIT 20;

\echo '--- 8. Days spent at each level, per series (CASE + GROUP BY) ---'
SELECT s.code,
       count(*) FILTER (WHERE fn_level(s.id, o.value) = 'normal')   AS normal_obs,
       count(*) FILTER (WHERE fn_level(s.id, o.value) = 'warning')  AS warning_obs,
       count(*) FILTER (WHERE fn_level(s.id, o.value) = 'critical') AS critical_obs
FROM series s
JOIN observations o ON o.series_id = s.id
GROUP BY s.code
ORDER BY s.code;

\echo '--- 9. Dispersion: CCC minus BB, latest 10 days ---'
SELECT * FROM v_dispersion ORDER BY obs_date DESC LIMIT 10;

\echo '--- 10. Loader audit log ---'
SELECT id, started_at, finished_at - started_at AS duration, status,
       trigger_source, series_attempted, series_failed, rows_upserted
FROM load_runs
ORDER BY id DESC
LIMIT 10;

\echo '--- 11. Index demo: compare these two plans ---'
EXPLAIN ANALYZE
SELECT obs_date, value FROM observations
WHERE series_id = (SELECT id FROM series WHERE code = 'BAMLH0A0HYM2')
  AND obs_date >= '2025-01-01';

EXPLAIN ANALYZE
SELECT obs_date, value FROM observations
WHERE value > 10;   -- no index on value -> sequential scan
