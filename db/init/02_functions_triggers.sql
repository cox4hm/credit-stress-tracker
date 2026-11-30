-- =====================================================================
-- Functions and triggers
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- fn_level(series, value) -> 'normal' | 'warning' | 'critical'
-- Respects stress_direction: for direction -1 (e.g. yield curve),
-- LOWER values are worse, so the comparison flips.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_level(p_series_id int, p_value numeric)
RETURNS text
LANGUAGE sql
STABLE
AS $$
    SELECT CASE
        WHEN t.series_id IS NULL OR p_value IS NULL THEN 'normal'
        WHEN s.stress_direction = -1 THEN
            CASE WHEN p_value <= t.crit_level THEN 'critical'
                 WHEN p_value <= t.warn_level THEN 'warning'
                 ELSE 'normal' END
        ELSE
            CASE WHEN p_value >= t.crit_level THEN 'critical'
                 WHEN p_value >= t.warn_level THEN 'warning'
                 ELSE 'normal' END
    END
    FROM series s
    LEFT JOIN thresholds t ON t.series_id = s.id
    WHERE s.id = p_series_id;
$$;

-- ---------------------------------------------------------------------
-- Trigger: after an observation is inserted (or its value revised),
-- compare its level with the previous observation's level. If the level
-- changed, record an alert. If a revision means the level no longer
-- changed, remove the stale alert.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_observation_alert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_prev_value  numeric;
    v_prev_level  text;
    v_new_level   text;
BEGIN
    SELECT o.value INTO v_prev_value
    FROM observations o
    WHERE o.series_id = NEW.series_id
      AND o.obs_date  < NEW.obs_date
    ORDER BY o.obs_date DESC
    LIMIT 1;

    v_new_level  := fn_level(NEW.series_id, NEW.value);
    v_prev_level := CASE WHEN v_prev_value IS NULL THEN 'normal'
                         ELSE fn_level(NEW.series_id, v_prev_value) END;

    IF v_new_level <> v_prev_level THEN
        INSERT INTO alerts (series_id, obs_date, value, level, previous_level)
        VALUES (NEW.series_id, NEW.obs_date, NEW.value, v_new_level, v_prev_level)
        ON CONFLICT (series_id, obs_date) DO UPDATE
            SET value          = EXCLUDED.value,
                level          = EXCLUDED.level,
                previous_level = EXCLUDED.previous_level,
                created_at     = now();
    ELSE
        DELETE FROM alerts
        WHERE series_id = NEW.series_id AND obs_date = NEW.obs_date;
    END IF;

    RETURN NULL;   -- AFTER trigger: return value is ignored
END;
$$;

CREATE TRIGGER trg_observation_alert_ins
AFTER INSERT ON observations
FOR EACH ROW
EXECUTE FUNCTION fn_observation_alert();

-- Only fire on UPDATE when the value actually changed (FRED often re-sends
-- identical values for recent dates).
CREATE TRIGGER trg_observation_alert_upd
AFTER UPDATE OF value ON observations
FOR EACH ROW
WHEN (OLD.value IS DISTINCT FROM NEW.value)
EXECUTE FUNCTION fn_observation_alert();

-- ---------------------------------------------------------------------
-- Changing a threshold should re-evaluate that series' alert history.
-- fn_rebuild_alerts(series) recomputes every level transition with a
-- window function (LAG) instead of row-by-row triggers.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_rebuild_alerts(p_series_id int)
RETURNS int
LANGUAGE plpgsql
AS $$
DECLARE
    v_count int;
BEGIN
    DELETE FROM alerts WHERE series_id = p_series_id;

    INSERT INTO alerts (series_id, obs_date, value, level, previous_level)
    SELECT series_id, obs_date, value, lvl, prev_lvl
    FROM (
        SELECT o.series_id, o.obs_date, o.value,
               fn_level(o.series_id, o.value) AS lvl,
               COALESCE(LAG(fn_level(o.series_id, o.value))
                        OVER (ORDER BY o.obs_date), 'normal') AS prev_lvl
        FROM observations o
        WHERE o.series_id = p_series_id
    ) x
    WHERE lvl <> prev_lvl;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION fn_threshold_changed()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM fn_rebuild_alerts(NEW.series_id);
    RETURN NULL;
END;
$$;

CREATE TRIGGER trg_threshold_changed
AFTER INSERT OR UPDATE ON thresholds
FOR EACH ROW
EXECUTE FUNCTION fn_threshold_changed();

COMMIT;
