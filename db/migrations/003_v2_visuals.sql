-- =====================================================================
-- Version 2: long-history indicators, the heat map, "what moved",
-- indicator pages and the 2008 story.
--
-- Safe to run more than once. New installs get it from db/init/05_v2.sql;
-- existing installs get it from app/migrate.py when the scheduler starts.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. More kinds of indicator, and the columns the new views need
-- ---------------------------------------------------------------------
ALTER TABLE series DROP CONSTRAINT IF EXISTS series_category_check;
ALTER TABLE series ADD CONSTRAINT series_category_check
    CHECK (category IN ('credit_spread', 'rates', 'housing', 'stress_index', 'private_credit',
                        'consumer', 'lending', 'economy', 'context'));

ALTER TABLE series ADD COLUMN IF NOT EXISTS heat_row       smallint;  -- position in the heat map (NULL = not shown)
ALTER TABLE series ADD COLUMN IF NOT EXISTS heat_group     text;      -- row group label, e.g. 'Markets'
ALTER TABLE series ADD COLUMN IF NOT EXISTS heat_label     text;      -- short row label
ALTER TABLE series ADD COLUMN IF NOT EXISTS heat_transform text NOT NULL DEFAULT 'level';
ALTER TABLE series ADD COLUMN IF NOT EXISTS heat_direction smallint NOT NULL DEFAULT 0;
ALTER TABLE series ADD COLUMN IF NOT EXISTS explainer      text;      -- longer plain-English text for the indicator page
ALTER TABLE series ADD COLUMN IF NOT EXISTS backfilled_from date;     -- earliest date the loader has asked FRED for

ALTER TABLE series DROP CONSTRAINT IF EXISTS series_heat_transform_check;
ALTER TABLE series ADD CONSTRAINT series_heat_transform_check
    CHECK (heat_transform IN ('level', 'yoy_pct'));
ALTER TABLE series DROP CONSTRAINT IF EXISTS series_heat_direction_check;
ALTER TABLE series ADD CONSTRAINT series_heat_direction_check
    CHECK (heat_direction IN (-1, 0, 1));

-- ---------------------------------------------------------------------
-- 2. New indicators. All have FRED history back to 2000 or earlier.
-- ---------------------------------------------------------------------
INSERT INTO series (code, name, category, source, unit, frequency,
                    stress_direction, stress_weight, description) VALUES
('VIXCLS',     'Stock market fear gauge (VIX)',             'stress_index', 'FRED', 'index',   'daily',     1, 1.00,
 'How much movement options traders expect in the S&P 500 over the next month. Spikes when investors panic.'),
('UNRATE',     'Unemployment rate',                         'economy',      'FRED', 'percent', 'monthly',   1, 0.50,
 'Share of people looking for work who can''t find it. Job losses are how credit trouble reaches households.'),
('FEDFUNDS',   'Federal Reserve policy rate',               'rates',        'FRED', 'percent', 'monthly',   0, 0.00,
 'The overnight rate the Fed sets. Shown for context; not part of the stress score.'),
('CSUSHPINSA', 'Home prices (Case-Shiller national index)', 'housing',      'FRED', 'index',   'monthly',   0, 0.00,
 'S&P CoreLogic Case-Shiller US National Home Price Index (January 2000 = 100).'),
('DRCCLACBS',  'Credit-card delinquency rate',              'consumer',     'FRED', 'percent', 'quarterly', 1, 0.50,
 'Share of credit-card balances at commercial banks that are 30+ days past due.'),
('DRTSCILM',   'Banks tightening business-loan standards',  'lending',      'FRED', 'percent', 'quarterly', 1, 0.75,
 'Net share of loan officers who say they made it harder for mid-size and large firms to borrow (Fed survey).'),
('USREC',      'US recession (NBER dates)',                 'context',      'FRED', 'index',   'monthly',   0, 0.00,
 '1 during months the National Bureau of Economic Research dates as a recession, otherwise 0. Used to shade the charts.')
ON CONFLICT (code) DO UPDATE
    SET name = EXCLUDED.name, category = EXCLUDED.category, unit = EXCLUDED.unit,
        frequency = EXCLUDED.frequency, stress_direction = EXCLUDED.stress_direction,
        stress_weight = EXCLUDED.stress_weight, description = EXCLUDED.description;

INSERT INTO thresholds (series_id, warn_level, crit_level, rationale)
SELECT s.id, v.warn, v.crit, v.why
FROM (VALUES
    ('VIXCLS',    25.0, 35.0, 'The VIX averages about 19; above 30 has meant real fear (2008, 2011, 2020).'),
    ('UNRATE',     5.5,  7.0, 'A rise of a point or more from the low has marked every recession since 1970.'),
    ('DRCCLACBS',  4.0,  5.5, 'Card delinquencies were near 4% before 2008 and peaked near 7%.'),
    ('DRTSCILM',  20.0, 40.0, 'Readings above 20 mean banks are pulling back; above 40 is crisis-level.')
) AS v(code, warn, crit, why)
JOIN series s ON s.code = v.code
ON CONFLICT (series_id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 3. Heat-map rows and longer explanations
-- ---------------------------------------------------------------------
UPDATE series s
   SET heat_row = v.heat_row, heat_group = v.heat_group, heat_label = v.heat_label,
       heat_transform = v.heat_transform, heat_direction = v.heat_direction
  FROM (VALUES
    ('BAA10Y',     1, 'Markets',    'Corporate bond spread',      'level',    1),
    ('STLFSI4',    2, 'Markets',    'Financial stress index',     'level',    1),
    ('VIXCLS',     3, 'Markets',    'Stock market fear (VIX)',    'level',    1),
    ('T10Y2Y',     4, 'Markets',    'Yield curve (inverted = hot)','level',  -1),
    ('DRTSCILM',   5, 'Banks',      'Banks tightening loans',     'level',    1),
    ('CSUSHPINSA', 6, 'Households', 'Home prices (falling = hot)','yoy_pct', -1),
    ('DRSFRMACBS', 7, 'Households', 'Missed mortgage payments',   'level',    1),
    ('DRCCLACBS',  8, 'Households', 'Missed card payments',       'level',    1),
    ('UNRATE',     9, 'Jobs',       'Unemployment',               'level',    1)
  ) AS v(code, heat_row, heat_group, heat_label, heat_transform, heat_direction)
 WHERE s.code = v.code;

UPDATE series s SET explainer = v.txt
  FROM (VALUES
('BAMLH0A0HYM2',
 'The extra interest that companies with junk credit ratings pay compared with the US government. Investors demand more when they think more of these companies will default. Around 5 percentage points is normal; it went above 20 at the worst of 2008. FRED only shares the last three years of this ICE index for free, so the long-run comparisons on this site use the Moody''s Baa spread instead.'),
('BAMLH0A3HYC',
 'The same spread for the weakest borrowers, rated CCC or lower. These companies are first to run out of road when money gets tight, so this spread usually moves first and furthest.'),
('BAMLH0A1HYBB',
 'The spread for the strongest junk-rated companies, rated BB. When this one rises too, trouble is moving up the quality ladder instead of staying with the weakest borrowers.'),
('BAA10Y',
 'Moody''s Baa corporate bond yield minus the 10-year Treasury yield. Baa is the lowest rung of investment grade: solid companies, but not the safest. It is the longest free credit-spread series on FRED, so it is how this site compares today with 2001, 2008 and 2020. It roughly tripled between mid-2007 and the end of 2008.'),
('BAMLC0A0CM',
 'The spread on investment-grade corporate bonds: the companies everyone assumes are safe. When even these spreads jump, stress has spread beyond the weak borrowers.'),
('DGS10',
 'The yield on 10-year US Treasury notes. It sets the floor for mortgage rates and most long-term borrowing. Higher yields make it more expensive for indebted companies and households to refinance.'),
('T10Y2Y',
 'The 10-year Treasury yield minus the 2-year yield. Normally long-term rates are higher. When short rates rise above long rates the curve is "inverted", which has come before almost every US recession since the 1970s, usually by a year or more. It inverted in 2006 and again in 2022.'),
('MORTGAGE30US',
 'Freddie Mac''s weekly average rate on a 30-year fixed mortgage. It shows how expensive it is to buy a home with a loan. It is context, not part of the stress score.'),
('DRSFRMACBS',
 'The share of single-family mortgage balances at US commercial banks that are 30 or more days past due. This was the heart of 2008: it climbed from under 2% in 2005 to over 11% by 2010 as borrowers who could only afford their homes while prices rose stopped paying.'),
('STLFSI4',
 'The St. Louis Fed Financial Stress Index blends 18 weekly market measures (interest rates, spreads and volatility) into one number. Zero means average conditions; above zero means more stress than usual. It peaked above 8 in late 2008 and near 4 in March 2020.'),
('FITCH_PCDR',
 'Fitch Ratings'' trailing-12-month default rate for US private credit: loans made by investment funds instead of banks, with no public price to watch. Fitch only started publishing it in 2024, so it cannot be compared with 2008. It is entered by hand from Fitch press releases on the admin page.'),
('VIXCLS',
 'The VIX measures how much the S&P 500 is expected to swing over the next 30 days, based on options prices. It is often called the fear gauge. It usually sits between 12 and 20; it passed 60 in late 2008 and again in March 2020.'),
('UNRATE',
 'The share of the labor force that is looking for work and can''t find it. Credit trouble reaches families through job losses: people who lose income miss loan payments, which causes more losses for lenders. It doubled from under 5% to 10% between 2007 and 2009.'),
('FEDFUNDS',
 'The overnight interest rate the Federal Reserve targets. The Fed raised it from 1% to over 5% between 2004 and 2006, which made adjustable-rate mortgages reset higher. It cut to near zero in late 2008 and again in 2020.'),
('CSUSHPINSA',
 'The Case-Shiller national home price index. This site looks at how much prices changed over the last 12 months. Prices rose more than 10% a year in the mid-2000s boom, started falling in early 2007, and were down about 13% a year at the bottom in 2009. Falling prices meant many owners owed more than their homes were worth.'),
('DRCCLACBS',
 'The share of credit-card balances at commercial banks that are 30 or more days past due. Card payments are usually the first bill people skip when money runs short, so this shows strain on household budgets.'),
('DRTSCILM',
 'From the Federal Reserve''s quarterly survey of bank loan officers: the share who tightened standards on business loans minus the share who loosened them. When banks pull back, companies that need to refinance can''t, which turns a slowdown into defaults. It hit records in late 2008 and again in mid-2020.'),
('USREC',
 'Recession months as dated by the National Bureau of Economic Research. Used to shade the charts gray.')
  ) AS v(code, txt)
 WHERE s.code = v.code;

-- ---------------------------------------------------------------------
-- 4. More events for the story and the charts
-- ---------------------------------------------------------------------
INSERT INTO events (event_date, title, category, description, source_url) VALUES
('2000-03-10', 'Dot-com stocks peak', 'market',
 'The Nasdaq peaks before losing most of its value over the next two years.', NULL),
('2007-04-02', 'New Century Financial files for bankruptcy', 'market',
 'One of the largest subprime mortgage lenders collapses as borrowers stop paying.', NULL),
('2007-09-18', 'Fed starts cutting rates', 'policy',
 'The Federal Reserve cuts its policy rate by half a point, the first cut of the crisis.', NULL),
('2022-03-16', 'Fed starts raising rates', 'policy',
 'First increase of the fastest rate-hiking cycle since the early 1980s.', NULL)
ON CONFLICT (event_date, title) DO NOTHING;

-- ---------------------------------------------------------------------
-- 5. "Then vs now" bars: include the new household, bank and job series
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
      AND s.category IN ('credit_spread', 'stress_index', 'housing', 'consumer', 'lending', 'economy')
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

-- ---------------------------------------------------------------------
-- 6. v_monthly: one value per series per month (average of that month).
--    Quarterly readings are spread over the three months they describe.
--    tvalue is the value the heat map uses: the level, or the % change
--    from 12 months earlier for series like home prices.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_monthly AS
WITH m AS (
    SELECT o.series_id, mo.month::date AS month, avg(o.value) AS value
    FROM observations o
    JOIN series s ON s.id = o.series_id
    CROSS JOIN LATERAL generate_series(
        date_trunc('month', o.obs_date),
        date_trunc('month', o.obs_date)
            + CASE WHEN s.frequency = 'quarterly' THEN interval '2 months' ELSE interval '0 months' END,
        interval '1 month') AS mo(month)
    GROUP BY o.series_id, mo.month
)
SELECT m.series_id,
       m.month,
       m.value,
       CASE WHEN s.heat_transform = 'yoy_pct'
            THEN round(100 * (m.value / NULLIF(p.value, 0) - 1), 2)
            ELSE m.value
       END AS tvalue
FROM m
JOIN series s ON s.id = m.series_id
LEFT JOIN m p ON s.heat_transform = 'yoy_pct'
             AND p.series_id = m.series_id
             AND p.month = (m.month - interval '12 months')::date;

-- ---------------------------------------------------------------------
-- 7. mv_heatmap: every heat-map indicator, every month since 2000,
--    ranked 0–100 against its own history (100 = most stressed month).
--    Like the stress score, ranks use the whole history (see README).
-- ---------------------------------------------------------------------
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_heatmap AS
WITH t AS (
    SELECT m.series_id, m.month, m.value, m.tvalue, s.heat_direction
    FROM v_monthly m
    JOIN series s ON s.id = m.series_id
    WHERE s.is_active AND s.heat_row IS NOT NULL
      AND m.tvalue IS NOT NULL
      AND m.month >= DATE '2000-01-01'
)
SELECT series_id,
       month,
       value,
       tvalue,
       round(100 * (CASE WHEN heat_direction = -1 THEN 1 - percent_rank() OVER w
                         ELSE percent_rank() OVER w END)::numeric, 1) AS heat
FROM t
WINDOW w AS (PARTITION BY series_id ORDER BY tvalue)
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_heatmap_key ON mv_heatmap (series_id, month);

-- ---------------------------------------------------------------------
-- 8. v_movers: the newest reading of every indicator next to the one a
--    week earlier (daily and weekly data) or the previous release
--    (monthly and quarterly data), both ranked against the indicator's
--    own history. stress_rank flips direction -1 series so that higher
--    always means "more stressed".
-- ---------------------------------------------------------------------
DROP VIEW IF EXISTS v_movers;
CREATE VIEW v_movers AS
WITH base AS (
    SELECT s.id, s.code, s.name, s.unit, s.frequency, s.category, s.source, s.heat_transform,
           CASE WHEN s.stress_direction <> 0 THEN s.stress_direction ELSE s.heat_direction END AS dir
    FROM series s
    WHERE s.is_active AND s.category <> 'context'
),
levels AS (
    SELECT b.code, b.name, b.unit, b.frequency, b.category, b.source, b.dir,
           'level'::text AS measure,
           l.obs_date AS latest_date, l.value AS latest,
           p.obs_date AS prior_date,  p.value AS prior,
           h.n AS history_count, h.first_date,
           round(100.0 * rl.r / h.n, 1) AS pct_latest,
           round(100.0 * rp.r / h.n, 1) AS pct_prior
    FROM base b
    JOIN LATERAL (
        SELECT obs_date, value FROM observations
        WHERE series_id = b.id ORDER BY obs_date DESC LIMIT 1
    ) l ON true
    LEFT JOIN LATERAL (
        SELECT obs_date, value FROM observations
        WHERE series_id = b.id
          AND obs_date < l.obs_date
          AND (b.frequency IN ('monthly', 'quarterly') OR obs_date <= l.obs_date - 7)
        ORDER BY obs_date DESC LIMIT 1
    ) p ON true
    JOIN LATERAL (
        SELECT count(*) AS n, min(obs_date) AS first_date FROM observations WHERE series_id = b.id
    ) h ON true
    JOIN LATERAL (
        SELECT count(*) AS r FROM observations WHERE series_id = b.id AND value <= l.value
    ) rl ON true
    LEFT JOIN LATERAL (
        SELECT count(*) AS r FROM observations WHERE series_id = b.id AND value <= p.value
    ) rp ON p.value IS NOT NULL
    WHERE b.heat_transform = 'level'
),
-- Series read as "% change over 12 months" (home prices) use the heat map's ranks.
yoy AS (
    SELECT b.code, b.name, 'percent'::text AS unit, b.frequency, b.category, b.source, b.dir,
           'yoy_pct'::text AS measure,
           l.month AS latest_date, l.tvalue AS latest,
           p.month AS prior_date,  p.tvalue AS prior,
           h.n AS history_count, h.first_date,
           CASE b.dir WHEN -1 THEN 100 - l.heat ELSE l.heat END AS pct_latest,
           CASE b.dir WHEN -1 THEN 100 - p.heat ELSE p.heat END AS pct_prior
    FROM base b
    JOIN LATERAL (
        SELECT month, tvalue, heat FROM mv_heatmap m
        JOIN series s ON s.id = m.series_id WHERE s.code = b.code
        ORDER BY month DESC LIMIT 1
    ) l ON true
    LEFT JOIN LATERAL (
        SELECT month, tvalue, heat FROM mv_heatmap m
        JOIN series s ON s.id = m.series_id WHERE s.code = b.code AND month < l.month
        ORDER BY month DESC LIMIT 1
    ) p ON true
    JOIN LATERAL (
        SELECT count(*) AS n, min(month) AS first_date FROM mv_heatmap m
        JOIN series s ON s.id = m.series_id WHERE s.code = b.code
    ) h ON true
    WHERE b.heat_transform = 'yoy_pct'
)
SELECT u.*,
       u.latest - u.prior AS change,
       CASE u.dir WHEN -1 THEN 100 - u.pct_latest ELSE u.pct_latest END AS stress_rank,
       CASE u.dir WHEN -1 THEN 100 - u.pct_prior  ELSE u.pct_prior  END AS stress_rank_prior
FROM (SELECT * FROM levels UNION ALL SELECT * FROM yoy) u;

COMMIT;

-- Fill the heat map from whatever data is already loaded (fast when empty).
REFRESH MATERIALIZED VIEW mv_heatmap;
