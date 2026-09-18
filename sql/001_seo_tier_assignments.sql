-- 001_seo_tier_assignments.sql — wave-gated sitemap assignments
-- (kita-seo-engine, Track A)
--
-- Written by track-a/build-tier1-sitemap.mjs (idempotent: wave rows are
-- deleted and reinserted on every run). The schema name is configurable;
-- the script uses `app.` — change both together.

CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE IF NOT EXISTS app.seo_tier_assignments (
  wave       INTEGER      NOT NULL,
  url        TEXT         NOT NULL,
  created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
  PRIMARY KEY (wave, url)
);

CREATE INDEX IF NOT EXISTS seo_tier_assignments_wave_idx
  ON app.seo_tier_assignments (wave);
