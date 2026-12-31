#!/usr/bin/env python3
"""Fetch GCORES (机核网) official podcast metadata via public JSON:API.

Supports full crawl and incremental sync (stopping once a page contains only
already-known episodes older than the stored high-water mark).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE_URL = "https://www.gcores.com/gapi/v1"
HEADERS = {
    "Accept": "application/vnd.api+json",
    "User-Agent": "gcores-podcast-graph/0.1 (+https://github.com)",
}
ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT_DIR / "data" / "raw"
EPISODES_FILE = RAW_DIR / "episodes.json"
USERS_FILE = RAW_DIR / "users.json"
CATEGORIES_FILE = RAW_DIR / "categories.json"
ALBUMS_FILE = RAW_DIR / "albums.json"
STATE_FILE = RAW_DIR / "sync_state.json"


def fetch_json(url: str, max_retries: int = 4, timeout: int = 20) -> dict:
    last_err: Exception | None = None
    for attempt in range(1, max_retries + 1):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_err = exc
            wait = min(2 ** attempt, 16)
            print(f"  [retry {attempt}/{max_retries}] {url} -> {exc}; sleeping {wait}s", file=sys.stderr)
            time.sleep(wait)
    raise RuntimeError(f"Failed to fetch {url} after {max_retries} retries: {last_err}")


def fetch_paginated(path: str, params: dict[str, str], delay: float = 0.35) -> tuple[list[dict], list[dict]]:
    all_data: list[dict] = []
    all_included: list[dict] = []
    offset = 0
    limit = 100
    page = 1
    while True:
        q = dict(params)
        q["page[limit]"] = str(limit)
        q["page[offset]"] = str(offset)
        url = f"{BASE_URL}/{path}?{urllib.parse.urlencode(q)}"
        payload = fetch_json(url)
        batch = payload.get("data") or []
        if not batch:
            break
        all_data.extend(batch)
        all_included.extend(payload.get("included") or [])
        print(f"  [{path}] page {page}: got {len(batch)} (total {len(all_data)})", flush=True)
        if len(batch) < limit:
            break
        offset += limit
        page += 1
        time.sleep(delay)
    return all_data, all_included


def load_json_map(path: Path) -> dict[str, dict]:
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


def extract_episode(item: dict) -> dict:
    attr = item.get("attributes") or {}
    rel = item.get("relationships") or {}
    cat_data = (rel.get("category") or {}).get("data")
    user_data = (rel.get("user") or {}).get("data")
    djs_data = (rel.get("djs") or {}).get("data") or []
    albums_data = (rel.get("albums") or {}).get("data") or []
    return {
        "id": str(item["id"]),
        "title": attr.get("title") or "",
        "published_at": attr.get("published-at"),
        "created_at": attr.get("created-at"),
        "duration": attr.get("duration"),
        "vol": attr.get("vol"),
        "owner_type": attr.get("owner-type"),
        "is_official": attr.get("is-official"),
        "is_free": attr.get("is-free"),
        "is_require_privilege": attr.get("is-require-privilege"),
        "is_limited_free": attr.get("is-limited-free"),
        "is_published": attr.get("is-published"),
        "is_fm": attr.get("is-fm"),
        "likes_count": attr.get("likes-count"),
        "comments_count": attr.get("comments-count"),
        "category_id": str(cat_data["id"]) if cat_data else None,
        "uploader_id": str(user_data["id"]) if user_data else None,
        "dj_ids": [str(d["id"]) for d in djs_data],
        "album_ids": [str(a["id"]) for a in albums_data],
    }


def extract_included(included: list[dict], users: dict[str, dict], categories: dict[str, dict], albums: dict[str, dict]) -> None:
    for obj in included:
        obj_type = obj.get("type")
        obj_id = str(obj.get("id"))
        attr = obj.get("attributes") or {}
        if obj_type == "users":
            users[obj_id] = {
                "id": obj_id,
                "nickname": attr.get("nickname") or "",
                "thumb": attr.get("thumb"),
                "intro": attr.get("intro") or "",
                "location": attr.get("location") or "",
                "followers_count": attr.get("followers-count"),
                "is_gcores_official": attr.get("is-gcores-official"),
                "is_brand": attr.get("is-brand"),
                "is_treated": attr.get("is-treated"),
                "brand_label": attr.get("brand-label"),
                "certified_info": attr.get("certified-info"),
            }
        elif obj_type == "categories":
            categories[obj_id] = {
                "id": obj_id,
                "name": attr.get("name") or "",
            }
        elif obj_type == "albums":
            albums[obj_id] = {
                "id": obj_id,
                "title": attr.get("title") or "",
                "owner_type": attr.get("owner-type"),
                "radios_count": attr.get("radios-count"),
            }


def sync(mode: str = "full", delay: float = 0.35, refresh_recent_pages: int = 1) -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    episodes = load_json_map(EPISODES_FILE)
    users = load_json_map(USERS_FILE)
    categories = load_json_map(CATEGORIES_FILE)
    albums = load_json_map(ALBUMS_FILE)
    state = load_json_map(STATE_FILE)

    print("1/3 Fetching categories...")
    cat_data, _ = fetch_paginated("categories", {}, delay=delay)
    for c in cat_data:
        cid = str(c["id"])
        categories[cid] = {"id": cid, "name": (c.get("attributes") or {}).get("name") or ""}

    print("2/3 Fetching official albums...")
    album_data, _ = fetch_paginated("albums", {"filter[owner-type]": "gcores"}, delay=delay)
    for a in album_data:
        aid = str(a["id"])
        attr = a.get("attributes") or {}
        albums[aid] = {
            "id": aid,
            "title": attr.get("title") or "",
            "owner_type": attr.get("owner-type"),
            "radios_count": attr.get("radios-count"),
        }

    print(f"3/3 Fetching official radios (mode={mode})...")
    offset = 0
    limit = 100
    page = 1
    new_count = 0
    updated_count = 0
    watermark = state.get("max_published_at") if mode == "incremental" else None

    while True:
        params = {
            "filter[owner-type]": "gcores",
            "sort": "-published-at",
            "include": "djs,category,albums,user",
            "page[limit]": str(limit),
            "page[offset]": str(offset),
        }
        url = f"{BASE_URL}/radios?{urllib.parse.urlencode(params)}"
        payload = fetch_json(url)
        batch = payload.get("data") or []
        if not batch:
            break

        extract_included(payload.get("included") or [], users, categories, albums)

        page_new = 0
        all_known_and_old = True
        for item in batch:
            ep = extract_episode(item)
            eid = ep["id"]
            if eid not in episodes:
                episodes[eid] = ep
                new_count += 1
                page_new += 1
                all_known_and_old = False
            else:
                if episodes[eid] != ep:
                    episodes[eid] = ep
                    updated_count += 1
                if watermark and (ep.get("published_at") or "") > watermark:
                    all_known_and_old = False

        print(
            f"  [radios] page {page} (offset={offset}): got {len(batch)}, new={page_new}, total_stored={len(episodes)}",
            flush=True,
        )

        if mode == "incremental" and page > refresh_recent_pages and all_known_and_old:
            print("  Reached watermark with all episodes known; stopping incremental sync.")
            break
        if len(batch) < limit:
            break
        offset += limit
        page += 1
        time.sleep(delay)

    pub_dates = [e["published_at"] for e in episodes.values() if e.get("published_at")]
    max_pub = max(pub_dates) if pub_dates else None
    min_pub = min(pub_dates) if pub_dates else None

    save_json(EPISODES_FILE, episodes)
    save_json(USERS_FILE, users)
    save_json(CATEGORIES_FILE, categories)
    save_json(ALBUMS_FILE, albums)
    save_json(
        STATE_FILE,
        {
            "last_sync_utc": datetime.now(timezone.utc).isoformat(),
            "mode": mode,
            "episode_count": len(episodes),
            "user_count": len(users),
            "category_count": len(categories),
            "album_count": len(albums),
            "new_count": new_count,
            "updated_count": updated_count,
            "min_published_at": min_pub,
            "max_published_at": max_pub,
        },
    )
    print(
        f"\nDone! Stored {len(episodes)} episodes ({new_count} new, {updated_count} updated), "
        f"{len(users)} users, {len(categories)} categories, {len(albums)} albums."
    )
    print(f"Date range: {min_pub} .. {max_pub}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch GCORES official podcast metadata.")
    parser.add_argument("--mode", choices=["full", "incremental"], default="full")
    parser.add_argument("--delay", type=float, default=0.35, help="Delay between API pages (seconds)")
    args = parser.parse_args()
    sync(mode=args.mode, delay=args.delay)


if __name__ == "__main__":
    main()
