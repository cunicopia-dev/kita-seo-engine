#!/usr/bin/env node
/**
 * build-record-sitemap.mjs — emit record-sitemap.xml from the route manifest.
 * (kita-seo-engine, Track A)
 *
 * Reads the same route-manifest.json the prerender used, so the sitemap and
 * the built page set always agree. Run after `nuxi generate`, before deploy.
 *
 * Usage: node build-record-sitemap.mjs <manifest-path> <out-dir>
 * Env:   SITE_URL (default https://example.com)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'fs'

const SITE = (process.env.SITE_URL || 'https://example.com').replace(/\/$/, '')
const manifestPath = process.argv[2] || 'route-manifest.json'
const outDir = process.argv[3] || 'public'

const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'))
const ids = manifest.ids || []
if (!ids.length) {
  console.error('FATAL: manifest has no ids — refusing to write an empty sitemap')
  process.exit(1)
}

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${ids.map(id => `  <url><loc>${SITE}/record/${id}</loc></url>`).join('\n')}
</urlset>
`
mkdirSync(outDir, { recursive: true })
writeFileSync(`${outDir}/record-sitemap.xml`, xml)
console.log(`record-sitemap.xml: ${ids.length} URLs (manifest: ${manifestPath})`)
