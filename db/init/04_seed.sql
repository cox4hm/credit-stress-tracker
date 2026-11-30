-- =====================================================================
-- Seed data: indicators, thresholds, events, and manually entered
-- Fitch private-credit default rates.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- Indicators. All FRED codes are real FRED series ids.
-- ---------------------------------------------------------------------
INSERT INTO series (code, name, category, source, unit, frequency,
                    stress_direction, stress_weight, description) VALUES
('BAMLH0A0HYM2', 'US high-yield bond spread (OAS)',        'credit_spread', 'FRED', 'percent', 'daily',     1, 1.50,
 'ICE BofA US High Yield Index option-adjusted spread over Treasuries. The headline junk-bond stress gauge.'),
('BAMLH0A3HYC',  'CCC & lower bond spread (OAS)',          'credit_spread', 'FRED', 'percent', 'daily',     1, 1.00,
 'Spread on the weakest rated corporate borrowers — the first to crack in a credit downturn.'),
('BAMLH0A1HYBB', 'BB bond spread (OAS)',                   'credit_spread', 'FRED', 'percent', 'daily',     1, 0.50,
 'Spread on the strongest junk-rated borrowers. Compare with CCC to measure dispersion.'),
('BAA10Y',       'Moody''s Baa corporate spread',          'credit_spread', 'FRED', 'percent', 'daily',     1, 1.50,
 'Yield on Baa-rated corporate bonds minus the 10-year Treasury. History back to 1986, so it covers 2008.'),
('BAMLC0A0CM',   'US investment-grade corporate spread',   'credit_spread', 'FRED', 'percent', 'daily',     1, 1.00,
 'ICE BofA US Corporate Index OAS. When even high-quality spreads jump, stress is spreading.'),
('DGS10',        '10-year Treasury yield',                 'rates',         'FRED', 'percent', 'daily',     1, 0.50,
 'Benchmark long-term rate. Higher yields raise refinancing costs for leveraged borrowers.'),
('T10Y2Y',       'Yield curve (10-year minus 2-year)',     'rates',         'FRED', 'percent', 'daily',    -1, 0.50,
 'Negative values (inversion) have preceded most US recessions. Lower = more stress.'),
('MORTGAGE30US', '30-year fixed mortgage rate',            'housing',       'FRED', 'percent', 'weekly',    0, 0.00,
 'Freddie Mac weekly average. Shown for 2008 context; not part of the score.'),
('DRSFRMACBS',   'Single-family mortgage delinquency rate','housing',       'FRED', 'percent', 'quarterly', 1, 1.00,
 'Share of residential mortgages 30+ days delinquent at all commercial banks. Peaked above 11% after 2008.'),
('STLFSI4',      'St. Louis Fed Financial Stress Index',   'stress_index',  'FRED', 'index',   'weekly',    1, 1.50,
 'Composite of 18 weekly market series. Zero = normal conditions; above zero = above-average stress.'),
('FITCH_PCDR',   'Fitch US private credit default rate',   'private_credit','MANUAL','percent','monthly',   1, 1.00,
 'Trailing-12-month default rate from Fitch Ratings press releases. Entered by hand on the admin page.');

-- ---------------------------------------------------------------------
-- Thresholds. These are judgment calls for a class project, informed by
-- long-run averages and 2008/2020 peaks — tune them and document why.
-- ---------------------------------------------------------------------
INSERT INTO thresholds (series_id, warn_level, crit_level, rationale)
SELECT s.id, v.warn, v.crit, v.why
FROM (VALUES
    ('BAMLH0A0HYM2', 5.00, 7.00, 'Long-run average is about 5%; 2008 peak was about 21%.'),
    ('BAMLH0A3HYC', 10.00, 14.00, 'CCC spreads above 10% have marked past default waves.'),
    ('BAMLH0A1HYBB', 3.50, 5.00, 'BB stress means trouble is moving up the quality ladder.'),
    ('BAA10Y',       2.50, 3.50, 'Above its usual range; it spiked far higher in late 2008.'),
    ('BAMLC0A0CM',   1.50, 2.50, 'Investment-grade spreads rarely exceed 2.5% outside crises.'),
    ('DGS10',        5.00, 5.50, 'Refinancing pressure for borrowers who took on debt at low rates.'),
    ('T10Y2Y',       0.00, -0.50, 'Inversion (below 0) is the classic recession warning.'),
    ('MORTGAGE30US', 7.50, 8.50, 'Affordability stress for new home buyers.'),
    ('DRSFRMACBS',   4.00, 6.00, 'Delinquencies rose past 4% in 2008 on the way to 11%.'),
    ('STLFSI4',      1.00, 2.50, 'Index is 0 at average stress; 2008 peaked above 5.'),
    ('FITCH_PCDR',   5.00, 6.50, 'Fitch series has only existed since 2024; levels above 6% are records.')
) AS v(code, warn, crit, why)
JOIN series s ON s.code = v.code;

-- ---------------------------------------------------------------------
-- Events drawn on the charts.
-- ---------------------------------------------------------------------
INSERT INTO events (event_date, title, category, description, source_url) VALUES
('2007-08-09', 'BNP Paribas freezes subprime funds', 'market',
 'Interbank lending seizes up; widely treated as the start of the credit crunch.', NULL),
('2008-03-16', 'Bear Stearns rescued by JPMorgan', 'market',
 'Fed-backed sale of Bear Stearns after a run on its funding.', NULL),
('2008-09-15', 'Lehman Brothers bankruptcy', 'market',
 'Largest bankruptcy in US history; credit markets freeze.', NULL),
('2008-09-16', 'AIG rescue', 'policy',
 'Federal Reserve lends to AIG, which had sold CDS protection on CDO tranches.', NULL),
('2020-03-23', 'Fed backstops corporate bond market', 'policy',
 'Fed announces corporate credit facilities during the COVID shock.', NULL),
('2023-03-10', 'Silicon Valley Bank fails', 'market',
 'Regional bank run tied to losses on long-dated bonds as rates rose.', NULL),
('2026-02-17', 'Basel Committee report on synthetic risk transfers', 'report',
 'Regulators flag data blind spots in the growing bank SRT market.',
 'https://www.bis.org/press/p260217.htm'),
('2026-10-30', 'Fitch: private credit defaults at record 6.3%', 'report',
 'Trailing-12-month US private credit default rate hits a record for Q3 2026.',
 'https://www.abfjournal.com/?p=174143');

-- ---------------------------------------------------------------------
-- Manual Fitch private-credit default rates (trailing 12 months, dated at
-- period end), as reported in Fitch press releases and coverage of them.
-- Add new months on the /admin page.
-- ---------------------------------------------------------------------
INSERT INTO observations (series_id, obs_date, value, note)
SELECT s.id, v.d::date, v.val, v.note
FROM (VALUES
    ('2025-10-31', 5.2, 'Fitch PCDR, TTM Oct 2025'),
    ('2025-12-31', 5.6, 'Fitch PCDR, TTM Dec 2025'),
    ('2026-01-31', 5.8, 'Fitch PCDR, TTM Jan 2026'),
    ('2026-04-30', 6.0, 'Fitch PCDR, TTM Apr 2026 (record at the time)'),
    ('2026-06-30', 6.0, 'Fitch PCDR, TTM Q2 2026'),
    ('2026-07-31', 6.1, 'Fitch PCDR, TTM Jul 2026'),
    ('2026-08-31', 6.3, 'Fitch PCDR, TTM Aug 2026'),
    ('2026-09-30', 6.3, 'Fitch PCDR, TTM Q3 2026 (record)')
) AS v(d, val, note)
JOIN series s ON s.code = 'FITCH_PCDR'
ORDER BY v.d;

COMMIT;
