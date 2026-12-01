#!/usr/bin/env python3
"""Providers whose free access is in effect, from providers.json, with a conditional GET.

Python 3, standard library only. Run: python3 free_now.py

Prints one line per provider, sorted by slug: slug, last_verified, card_required
(tab-separated). A null value prints as "not stated": null never means "no".

providers.json does not carry free_now (status.json does). This keeps the rule of
scripts/lib/status.mjs: verified is true and the last probe did not report "tier-ended".

The response body and its ETag are kept in a cache directory; the next run sends
If-None-Match and reuses the copy on 304 Not Modified. Set FLAH_API_BASE to read
another copy of the API (the repository's test serves a local one).
"""
import json
import os
import urllib.error
import urllib.request

API = os.environ.get("FLAH_API_BASE", "https://freellmapihub.com/api/v1").rstrip("/")
CACHE = os.environ.get("FLAH_CACHE_DIR", os.path.join(os.path.expanduser("~"), ".cache", "flah-example"))
# Name your project and give a way to reach you.
USER_AGENT = "example-router/1.0 (+https://example.com/contact)"


def get_json(name):
    body_path = os.path.join(CACHE, name)
    etag_path = body_path + ".etag"
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    if os.path.exists(body_path) and os.path.exists(etag_path):
        with open(etag_path, encoding="utf-8") as f:
            headers["If-None-Match"] = f.read().strip()
    request = urllib.request.Request(f"{API}/{name}", headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=30) as res:
            body = res.read()
            etag = res.headers.get("ETag")
    except urllib.error.HTTPError as err:
        if err.code != 304:
            raise
        with open(body_path, "rb") as f:
            return json.loads(f.read())
    os.makedirs(CACHE, exist_ok=True)
    with open(body_path, "wb") as f:
        f.write(body)
    if etag:
        with open(etag_path, "w", encoding="utf-8") as f:
            f.write(etag)
    elif os.path.exists(etag_path):
        os.remove(etag_path)
    return json.loads(body)


def shown(value):
    if value is None:
        return "not stated"
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


providers = get_json("providers.json")["providers"]
for p in sorted(providers, key=lambda p: p["slug"]):
    free_now = p.get("verified") is True and p.get("probe_status") != "tier-ended"
    if free_now:
        print(f"{p['slug']}\t{shown(p.get('last_verified'))}\t{shown(p.get('card_required'))}")
