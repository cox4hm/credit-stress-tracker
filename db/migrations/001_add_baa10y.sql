-- Adds Moody's Baa spread (history back to 1986) for installs created
-- before it was part of 04_seed.sql. Safe to run more than once.
INSERT INTO series (code, name, category, source, unit, frequency,
                    stress_direction, stress_weight, description)
VALUES ('BAA10Y', 'Moody''s Baa corporate spread', 'credit_spread', 'FRED', 'percent', 'daily', 1, 1.50,
        'Yield on Baa-rated corporate bonds minus the 10-year Treasury. History back to 1986, so it covers 2008.')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description;

INSERT INTO thresholds (series_id, warn_level, crit_level, rationale)
SELECT id, 2.50, 3.50, 'Above its usual range; it spiked far higher in late 2008.'
FROM series WHERE code = 'BAA10Y'
ON CONFLICT (series_id) DO NOTHING;
