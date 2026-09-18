#!/bin/bash
# =============================================================================
# nightly-prerender.sh — nightly DATA rebuild of the hybrid-SSR site
# (kita-seo-engine, Track A)
# =============================================================================
# Ownership rule: this job owns ENTITY PAGES (data). Code deploys do not.
# Deploys set SKIP_ENTITY_PRERENDER=1; this job is the only writer of the
# entity-page set.
#
# Flow:
#   1. Fetch the LAST-DEPLOYED source snapshot (never a branch tip — a nightly
#      refresh must never revert the site to older code).
#   2. Fetch the pre-built entity payload tarball (best effort; without it the
#      render falls back to per-page API calls).
#   3. nuxi generate (reads the route manifest committed by your data pipeline).
#   4. Build sitemaps from the manifest.
#   5. Sanity gate — refuse to deploy a broken build.
#   6. S3 sync (additive _nuxt!) + explicit sitemap upload + CloudFront purge.
#
# Env (set by the scheduler / job definition):
#   SRC_BUCKET    source snapshot bucket
#   SRC_KEY       e.g. web-src/latest.tar.gz
#   SITE_BUCKET   the site's S3 bucket
#   CF_DIST_ID    CloudFront distribution id
#   ENTITY_PATHS  space-separated invalidation paths, e.g. "/record/* /record-sitemap.xml"
# =============================================================================
set -euo pipefail

SRC_BUCKET="${SRC_BUCKET:?set SRC_BUCKET}"
SRC_KEY="${SRC_KEY:-web-src/latest.tar.gz}"
SITE_BUCKET="${SITE_BUCKET:?set SITE_BUCKET}"
CF_DIST_ID="${CF_DIST_ID:?set CF_DIST_ID}"
ENTITY_PATHS="${ENTITY_PATHS:-"/record/* /record-sitemap.xml"}"
WORK=/work/src

echo "=== Nightly prerender $(date -u) ==="

# 1. Source snapshot (uploaded by the deploy script after every code deploy)
mkdir -p "$WORK"
aws s3 cp "s3://${SRC_BUCKET}/${SRC_KEY}" /work/src.tar.gz --only-show-errors
tar -xzf /work/src.tar.gz -C "$WORK"
find "$WORK" -name '._*' -delete   # macOS tar AppleDouble files crash Tailwind
cd "$WORK"
echo "source snapshot: $(cat .source-revision 2>/dev/null || echo unknown)"

# 2. Entity payloads (pre-rendered per-record JSON). Best effort: a missing
#    tarball only costs speed (fallback = per-page API calls), never failure.
if aws s3 cp "s3://${SRC_BUCKET}/web-payloads/latest.tar.gz" /work/payloads.tar.gz \
    --only-show-errors 2>/dev/null; then
    mkdir -p scripts/seo
    tar -xzf /work/payloads.tar.gz -C /work
    mv /work/entity-payloads scripts/seo/entity-payloads
    echo "payloads: $(ls scripts/seo/entity-payloads | wc -l) entities"
else
    echo "WARN: no payload tarball — falling back to the API for every entity page"
fi

# 3. Build. Big generates cross Node's ~2GB default heap; raise it.
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=6144}"
npm ci --no-audit --no-fund --loglevel=error
npx nuxi generate

# 4. Sitemaps (built from the same manifest the prerender used)
node track-a/build-record-sitemap.mjs scripts/seo/route-manifest.json ./dist

# 5. Sanity gate: never --delete over prod with a broken build.
PAGES=$(find dist/record -name index.html 2>/dev/null | wc -l)
if [ "$PAGES" -lt 100 ] || [ ! -f dist/200.html ]; then
  echo "FATAL: build failed sanity checks (record pages: $PAGES) — not deploying"
  exit 1
fi
echo "record pages: $PAGES"

# 6. Deploy.
# /_nuxt chunks are content-hashed but still referenced by open tabs / cached
# HTML from earlier builds. Upload them ADDITIVELY; exclude /_nuxt from the
# --delete pass. Old chunks cost pennies; deleting them breaks live sessions
# ("Failed to fetch dynamically imported module").
aws s3 sync ./dist/_nuxt "s3://${SITE_BUCKET}/_nuxt" --only-show-errors
# shellcheck disable=SC2086
aws s3 sync ./dist "s3://${SITE_BUCKET}" --delete --only-show-errors \
  --exclude "_nuxt/*" --exclude "record-sitemap.xml" --exclude "BingSiteAuth.xml"

# Generated sitemaps are EXCLUDED from the sync above so that no deploy can
# delete them with --delete while the sitemap index still references them
# (soft-404s to crawlers). Upload explicitly, and only when the build made them.
for SM in record-sitemap.xml; do
  if [ -f "./dist/$SM" ]; then
    aws s3 cp "./dist/$SM" "s3://${SITE_BUCKET}/$SM" \
      --content-type "application/xml" --cache-control "public, max-age=3600" \
      --only-show-errors
    echo "uploaded $SM"
  else
    echo "WARN: ./dist/$SM not built — leaving the live copy untouched"
  fi
done

# shellcheck disable=SC2086
INV=$(aws cloudfront create-invalidation --distribution-id "$CF_DIST_ID" \
  --paths $ENTITY_PATHS "/index.html" "/_nuxt/*" \
  --query 'Invalidation.Id' --output text)
echo "Invalidation: $INV"
echo "=== Done $(date -u) ==="
