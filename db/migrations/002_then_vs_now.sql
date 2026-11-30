-- ---------------------------------------------------------------------
-- v_then_vs_now: "how close are we to 2008?" for every stress series
-- that has data from before and during the crisis.
--   calm_2007   = average in the first half of 2007 (before the crunch)
--   peak_crisis = worst reading from mid-2007 through 2009
--   pct_of_crisis = where today sits on the road from calm (0%) to the
--                   crisis peak (100%). Negative = calmer than early 2007.
-- Series without 2007 data (e.g. ICE spreads, Fitch) drop out naturally.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_then_vs_now AS
WITH windows AS (
    SELECT s.id, s.code, s.name, s.unit,
           avg(o.value) FILTER (WHERE o.obs_date BETWEEN '2007-01-01' AND '2007-06-30') AS calm_2007,
           max(o.value) FILTER (WHERE o.obs_date BETWEEN '2007-07-01' AND '2009-12-31') AS peak_crisis
    FROM series s
    JOIN observations o ON o.series_id = s.id
    WHERE s.is_active
      AND s.stress_direction = 1
      AND s.category IN ('credit_spread', 'stress_index', 'housing')
    GROUP BY s.id, s.code, s.name, s.unit
)
SELECT w.code,
       w.name,
       w.unit,
       round(w.calm_2007, 3) AS calm_2007,
       w.peak_crisis,
       l.value               AS latest,
       l.obs_date            AS latest_date,
       round(100 * (l.value - w.calm_2007) / NULLIF(w.peak_crisis - w.calm_2007, 0), 1)
                             AS pct_of_crisis
FROM windows w
JOIN LATERAL (
    SELECT value, obs_date
    FROM observations
    WHERE series_id = w.id
    ORDER BY obs_date DESC
    LIMIT 1
) l ON true
WHERE w.calm_2007 IS NOT NULL
  AND w.peak_crisis IS NOT NULL;
