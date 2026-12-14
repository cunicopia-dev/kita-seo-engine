# kita-seo-engine

Programmatic SEO machine — generate thousands of search-targeted pages and get
them indexed without shooting yourself in the foot. Part of the
**kita** (Keith's Information Technology Architecture) micro-SaaS framework.

Battle-tested on a ~53k-page corpus. Every operational rule in here was paid
for with a real incident: wiped sitemaps, deleted `_nuxt` chunks breaking live
sessions, 70k URLs submitted to Google with zero indexed.

## The two tracks

**Track A — Hybrid-SSR entity pages (nightly data rebuild).** For hundreds to
thousands of *entity* pages (things people search by name). A nightly job
rebuilds them from data — code deploys never touch them. See
[`track-a/`](track-a/).

**Track B — Long-tail direct-HTML generation.** For tens of thousands of
*record* pages where a full framework build is overkill. Python renders HTML
directly from a template (~14k pages in ~60s). See [`track-b/`](track-b/).

**Plus:** gated wave-1 sitemap strategy (the part that actually moves
rankings), IndexNow pings for Bing, and the hard-won deploy rules.

## What's inside

```
kita-seo-engine/
├── track-a/
│   ├── nightly-prerender.sh        # nightly DATA rebuild → S3 + CloudFront
│   ├── build-record-sitemap.mjs    # sitemap from the route manifest
│   ├── build-tier1-sitemap.mjs     # gated wave-1 selection → tier1-sitemap.xml
│   └── route-manifest.example.json # build-time route manifest (shape)
├── track-b/
│   ├── entity-page-template.html   # {placeholder} head/body template
│   ├── generate.py                 # JSON → HTML renderer (example)
│   └── records.example.json        # example record input
├── scripts/
│   └── indexnow-ping.mjs           # Bing IndexNow pings, 100 URLs / 2s spacing
├── sql/
│   └── 001_seo_tier_assignments.sql
├── public/
│   ├── sitemap.xml                 # sitemap INDEX (robots lists only this)
│   └── robots.txt
├── docs/
│   └── pattern.md                  # the full architecture write-up
└── .env.example
```

## Spin-up

```bash
cp .env.example .env   # fill in your values (see "Env" below)

# --- Track B in 30 seconds (no infra needed) ---
APP_NAME="Acme" APP_URL="acme.com" \
  python3 track-b/generate.py track-b/records.example.json /tmp/kita-seo-dist
# → /tmp/kita-seo-dist/record/<slug>/<id>/<headline>/index.html

# --- Track A pieces ---
# 1. Wire your data pipeline to emit scripts/seo/route-manifest.json nightly
#    (shape: track-a/route-manifest.example.json).
# 2. Your framework build reads the manifest at build time (prerender routes).
# 3. Schedule track-a/nightly-prerender.sh (cron / AWS Batch / EventBridge).
# 4. Run build-tier1-sitemap.mjs after the corpus exists; gate wave expansion
#    on Search Console indexation (>50% of wave indexed, 7 consecutive days).

# --- IndexNow (Bing) ---
# Publish your key at https://{host}/{key}.txt, then:
node scripts/indexnow-ping.mjs public/record-sitemap.xml
```

## Env

| Var | Used by | Purpose |
|---|---|---|
| `APP_NAME`, `APP_URL` | Track B | template identity |
| `SITE_URL` | Track A, sitemaps | canonical site URL |
| `SRC_BUCKET`, `SRC_KEY` | nightly-prerender | last-deployed source snapshot |
| `SITE_BUCKET` | nightly-prerender | site S3 bucket |
| `CF_DIST_ID` | nightly-prerender | CloudFront distribution for purge |
| `ENTITY_PATHS` | nightly-prerender | invalidation paths |
| `DATABASE_URL` | build-tier1-sitemap | Postgres for wave selection |
| `INDEXNOW_HOST`, `INDEXNOW_KEY` | indexnow-ping | Bing IndexNow |

Secrets: `INDEXNOW_KEY` is public by design (it's published as a `.txt` file)
but stays in env so the script works unchanged across environments.
`DATABASE_URL` holds credentials — never commit `.env`.

## The rules that matter most

1. **Entity pages are DATA, not code.** Code deploys set `SKIP_ENTITY_PRERENDER=1`;
   the nightly job owns entity pages.
2. **Rebuild from the last-deployed snapshot, never a branch tip.** A nightly
   refresh must never revert the site to older code.
3. **`/_nuxt` uploads additively — never `--delete`.** Deleting prior builds'
   chunks breaks live sessions ("Failed to fetch dynamically imported module").
4. **Sitemaps are excluded from the `--delete` sync** and uploaded explicitly,
   only when the build produced them. A deploy that wipes sitemaps while the
   index still references them = soft-404s to Google.
5. **Sanity gate before deploy.** Refuse to sync if the build looks broken
   (<100 entity pages, missing `200.html`).
6. **Gate Google waves.** Submit ~500 high-value URLs first; expand only after
   >50% index for 7 consecutive days. A sitemap is a priority hint, not
   permission.
7. **IndexNow in small streaming groups** (100 URLs, 2s spacing). One bulk
   burst gets flagged as batch mode.

Full write-up: [`docs/pattern.md`](docs/pattern.md).

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
If you build on kita-seo-engine, keep the NOTICE with your copy.

kita-seo-engine is part of [kita](https://github.com/cunicopia-dev/kita), a kit of small parts for building micro-SaaS.
