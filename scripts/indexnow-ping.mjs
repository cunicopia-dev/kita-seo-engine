#!/usr/bin/env node
/**
 * indexnow-ping.mjs — notifies Bing (and IndexNow peers) of changed URLs.
 * (kita-seo-engine)
 *
 * Google does NOT use IndexNow (sitemaps cover Google). This exists because a
 * meaningful share of AI-browsing traffic rides Bing's index.
 *
 * Key from env: INDEXNOW_KEY (hex string). Publish the verification file at
 * https://{host}/{key}.txt — the key is public by design, but keep it in env
 * so the script works unchanged across environments.
 *
 * Bing flags single-burst submission as "batch mode": send small groups with
 * spacing (streaming-style) as changes occur.
 *
 * Usage: node indexnow-ping.mjs <url-list-file | sitemap-path>
 *        (file with one URL per line, or a local sitemap.xml to extract from)
 * Env:   INDEXNOW_HOST, INDEXNOW_KEY
 */
import { readFileSync } from 'fs'

const HOST = process.env.INDEXNOW_HOST || 'example.com'
const KEY = process.env.INDEXNOW_KEY
if (!KEY) { console.error('INDEXNOW_KEY is not set'); process.exit(1) }

const input = process.argv[2]
if (!input) { console.error('usage: indexnow-ping.mjs <urls-file|sitemap.xml>'); process.exit(1) }

const raw = readFileSync(input, 'utf-8')
let urls = input.endsWith('.xml')
  ? [...raw.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
  : raw.split('\n').map(s => s.trim()).filter(Boolean)

urls = urls.slice(0, 10000) // IndexNow per-request cap
let failed = 0
for (let i = 0; i < urls.length; i += 100) {
  const chunk = urls.slice(i, i + 100)
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: HOST,
      key: KEY,
      keyLocation: `https://${HOST}/${KEY}.txt`,
      urlList: chunk,
    })
  })
  if (!res.ok && res.status !== 202) { failed++; console.warn(`  chunk ${i / 100}: HTTP ${res.status}`) }
  if (i + 100 < urls.length) await new Promise(r => setTimeout(r, 2000))
}
console.log(`IndexNow: ${urls.length} URLs in ${Math.ceil(urls.length / 100)} group(s), ${failed} failed`)
if (failed) process.exit(1)
