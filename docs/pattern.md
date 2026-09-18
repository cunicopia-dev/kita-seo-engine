# Programmatic SEO — the full pattern

The architecture behind `kita-seo-engine`: two page-generation tracks run in
parallel, with a sitemap strategy that actually moves rankings. Domain-agnostic
— replace "records" with whatever your corpus is.

## Track A — Hybrid-SSR entity pages (nightly data rebuild)

For a few hundred to a few thousand *entity* pages (the things people search by
name).

Pipeline:

1. **Route manifest from the database.** A nightly query writes
   `scripts/seo/route-manifest.json`: `{ generated, source, ids: [...] }`.
   The framework config reads it at build time
   (`track-a/route-manifest.example.json` shows the shape). The build never
   queries the DB directly — the manifest decouples data refresh from code.
2. **Rebuild from the last-deployed source snapshot.** The deploy script uploads
   a source tarball (`web-src/latest.tar.gz`) to object storage; the nightly job
   rebuilds from *that*, never from a branch tip. A nightly refresh can never
   revert the site to code older than what's deployed.
3. **Data payloads, not API fan-out.** A separate extractor pre-builds per-entity
   JSON payloads into a tarball. Without this, each page made ~6 queries at
   render time (~2,580 round-trips, ~47 min); with it the render is local file
   reads. Payload build is best-effort: missing tarball degrades to API calls,
   never fails the job.
4. **Sanity gate before deploy.** Refuse to sync if the build looks broken
   (e.g. `< 100` entity pages, missing `200.html`, homepage lacks brand string).
   The `--delete` sync is the most dangerous line in the pipeline — gate it.
5. **S3 sync + CDN invalidation** with two hard-won rules:
   - `/_nuxt` chunks are content-hashed but referenced by older HTML (open tabs,
     cached pages). **Upload additively, never `--delete` them** — deleting a
     prior build's chunks breaks live sessions with "Failed to fetch dynamically
     imported module".
   - Generated sitemaps are **excluded from the `--delete` pass** and uploaded
     explicitly only when the build produced them. Twice, a deploy wiped the
     sitemaps while the sitemap index still referenced them → soft-404s to
     crawlers.
6. **Head tags for crawlers.** Render real `<title>`/meta/OG/JSON-LD natively
   in the page component (one canonical head-composable for all SEO pages).
   Post-build head injection is the fallback if your renderer can't do it
   natively.

Reference implementation: `track-a/nightly-prerender.sh`.

## Track B — Long-tail direct-HTML generation

For tens of thousands of *record* pages where a full framework build is
overkill.

Pipeline:

1. **A script renders HTML directly from templates** (no framework SSG).
   ~14k pages in ~60 seconds. Templates use `{placeholder}` substitution (see
   `track-b/entity-page-template.html`); `{{APP_NAME}}`/`{{APP_URL}}` are
   app-level (env), `{seo_title}` etc. are per-record.
2. **Standalone CSS** shared by all pages (one stylesheet, e.g. via Tailwind
   CLI: `npx @tailwindcss/cli -i input.css -o dist/styles.css --minify`).
3. **Incremental mode**: only generate new/changed records; skip the rest.
4. **Sync to a separate bucket/prefix**, served by CDN path patterns
   (`/record/*`) — the long-tail corpus never touches the main deploy.
5. URL pattern: `/{record_type}/{entity_slug}/{unique_id}/{headline_slug}/`
   — the globally-unique record id in the URL prevents collisions and makes
   debugging traceable.

Every SEO page is a landing page: one conversion CTA above the fold, 5–10
related internal links per page (keeps crawlers moving, spreads rank), and a
breadcrumb entity → record hierarchy as plain links.

## Sitemap strategy (the part that actually moves rankings)

- **Static sitemap index** in `public/` (`sitemap.xml` → family sitemaps).
  `robots.txt` lists **only the sitemap index** — never the family sitemaps.
- **Gated waves.** Submitting a whole multi-thousand-URL corpus at once and
  getting near-zero indexed is the classic failure. The fix: submit a small
  high-value wave-1 set (~500 URLs: top entities by traffic rank, best records
  by quality score), prove it indexes (gate: >50% indexed for 7 consecutive
  days via Search Console API), then expand. The selection query is a
  checked-in script (`track-a/build-tier1-sitemap.mjs`) writing to a
  `seo_tier_assignments` table — idempotent (wave rows deleted + reinserted).
  Every other page stays live and internally linked; a sitemap is a priority
  hint, not permission.
- **Bing gets the full corpus** via its own webmaster registration +
  **IndexNow**, not robots.txt. IndexNow pings go out in small streaming groups
  (100 URLs, 2s spacing) — one bulk burst gets flagged as "batch mode".
  Reference: `scripts/indexnow-ping.mjs` (key from `INDEXNOW_KEY` env var,
  published at `https://{host}/{key}.txt`).

## Pre-render vs code deploy separation

The single most important operational rule: **entity pages are DATA, not code.**
They change when the data changes. Rebuilding them on every code deploy is
wasted work (~47 min, thousands of API calls, identical output). Code deploys
run with `SKIP_ENTITY_PRERENDER=1`; the nightly batch owns entity pages. The
only overlap is content-in-git (blog/docs), which ships with every deploy.

## Also worth stealing

- **WAF/rate-limit allowlisting for the build machine**: the nightly job makes
  hundreds of unauthenticated API calls; give the build host/EIP a rate-limit
  bypass or your own WAF will throttle the prerender.
- **AppleDouble cleanup**: strip `._*` files from source tarballs (macOS tar
  artifacts crash some UTF-8 scanners, e.g. Tailwind's).
- **Node heap**: set `--max-old-space-size` for big generates (bundlers cross
  the default ~2GB ceiling on large prerenders).
- **Build-time entity quality gate**: exclude thin/duplicate entity pages from
  the sitemap (and optionally from prerender) at manifest time — a page with no
  real content is worse than no page.
