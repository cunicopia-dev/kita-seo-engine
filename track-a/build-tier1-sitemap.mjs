#!/usr/bin/env node
/**
 * build-tier1-sitemap.mjs — gated wave-1 sitemap for the indexation strategy.
 * (kita-seo-engine, Track A)
 *
 * The problem it solves: submitting your entire multi-thousand-URL corpus to
 * Google at once and getting near-zero indexed. The fix: submit a small,
 * high-value wave-1 set, prove it indexes (gate: >50% of the wave indexed for
 * 7 consecutive days, measured via the Search Console API), then expand in
 * gated waves.
 *
 * This script IS the documented, rerunnable selection:
 *   - top N entity pages by your traffic/importance rank, limited to pages
 *     the prerender actually built (read back the live record sitemap — it
 *     encodes "page exists AND has real content")
 *   - top M record pages by your quality score, newest first
 *
 * It writes the selection to a `seo_tier_assignments` table (wave rows are
 * deleted and reinserted, so reruns are idempotent) and emits
 * `public/tier1-sitemap.xml`, which ships with the frontend.
 *
 * Every other page stays live, internally linked, and free of noindex.
 * A sitemap is a priority hint, not permission.
 *
 * Usage: node build-tier1-sitemap.mjs
 * Requires: DATABASE_URL (Postgres connection string)
 * Env:      SITE_URL (default https://example.com)
 *
 * Adapt the two SELECTs to your schema — the selection query is the one
 * domain-specific part of this script, by design.
 */
import { execFileSync } from 'child_process'
import { writeFileSync } from 'fs'

const SITE = (process.env.SITE_URL || 'https://example.com').replace(/\/$/, '')
// Tune per corpus: keep wave 1 small. Prove it, then expand.
const TARGETS = { entities: 200, records: 150 }

const db = (sql) => {
  const out = execFileSync('psql', [process.env.DATABASE_URL, '-X', '-q', '-At',
    '-F', '\t', '-v', 'ON_ERROR_STOP=1'],
    { encoding: 'utf-8', input: sql, maxBuffer: 1 << 24 })
  return out.split('\n').filter(Boolean).map(l => l.split('\t'))
}

// --- Selection -------------------------------------------------------------

// Only promote entity pages the live sitemap already lists: that file is built
// from prerendered output and excludes pages that fail the content quality
// gate, so it encodes "page exists AND has real content".
const liveSitemap = await (await fetch(`${SITE}/record-sitemap.xml`)).text()
const builtSlugs = new Set(
  [...liveSitemap.matchAll(/<loc>[^<]*\/record\/([^<]+)<\/loc>/g)].map(m => m[1]))

const topEntities = db(`
  SELECT slug FROM app.entities
  ORDER BY traffic_rank NULLS LAST
  LIMIT ${TARGETS.entities * 2}
`).map(([slug]) => slug).filter(s => builtSlugs.has(s)).slice(0, TARGETS.entities)

const topRecords = db(`
  SELECT record_path FROM app.records
  WHERE quality_score = 'HIGH'
  ORDER BY published_at DESC
  LIMIT ${TARGETS.records}
`).map(([p]) => p)

// --- Persist the choice (idempotent: delete wave rows, reinsert) ------------
db(`DELETE FROM app.seo_tier_assignments WHERE wave = 1`)
const rows = [
  ...topEntities.map(s => `(1, '${SITE}/record/${s}')`),
  ...topRecords.map(p => `(1, '${SITE}${p}')`),
]
db(`INSERT INTO app.seo_tier_assignments (wave, url) VALUES ${rows.join(',')}`)

// --- Emit the sitemap --------------------------------------------------------
const urls = rows.map(r => r.match(/'(https?:[^']+)'/)[1])
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`
writeFileSync('public/tier1-sitemap.xml', xml)
console.log(`tier1-sitemap.xml: ${urls.length} URLs (${topEntities.length} entities, ${topRecords.length} records)`)
