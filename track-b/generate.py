#!/usr/bin/env python3
"""
generate.py — Track B example: render long-tail record pages from JSON
through entity-page-template.html. (kita-seo-engine)

Each record is a dict. Keys matching {placeholders} in the template are
substituted per record; {{APP_NAME}} / {{APP_URL}} come from env and are
filled once. Unfilled {placeholders} are dropped.

Record fields used by the template:
  canonical, seo_title, seo_description, seo_keywords, headline, summary,
  body_html, date_published, entity_slug, entity_name, promo_line,
  related_links_html

Usage:
  python3 generate.py records.example.json ./dist-records
Env:
  APP_NAME (default "Example"), APP_URL (default "example.com")

URL rule: /{record_type}/{entity_slug}/{unique_id}/{headline_slug}/
The globally-unique record id in the URL prevents collisions and makes
debugging traceable. This script trusts each record's `canonical` field;
build it that way upstream.
"""
import json
import os
import re
import sys
from pathlib import Path

TEMPLATE = Path(__file__).with_name("entity-page-template.html").read_text()
APP_NAME = os.environ.get("APP_NAME", "Example")
APP_URL = os.environ.get("APP_URL", "example.com")


def render(record: dict) -> str:
    html = TEMPLATE.replace("{{APP_NAME}}", APP_NAME).replace("{{APP_URL}}", APP_URL)
    for key, value in record.items():
        html = html.replace("{" + key + "}", str(value))
    return re.sub(r"\{[a-z_]+\}", "", html)  # drop unfilled placeholders


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit("usage: generate.py <records.json> <out-dir>")
    records = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    for record in records:
        page = out / record["canonical"].strip("/") / "index.html"
        page.parent.mkdir(parents=True, exist_ok=True)
        page.write_text(render(record))
    print(f"wrote {len(records)} pages to {out}")


if __name__ == "__main__":
    main()
