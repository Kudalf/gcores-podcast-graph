#!/usr/bin/env python3
"""Build compact split static JSON artifacts for the ECharts 5 web app.

Outputs to web/public/data/:
  - core-index.json: people[], categories[], compact episodes[] (integer indexed), stats
  - episode-meta.json: episode id -> [title, duration_sec, album_title] (lazy loaded for drawer)
"""

from __future__ import annotations

import gzip
import json
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT_DIR / "data" / "raw"
RULES_PATH = ROOT_DIR / "config" / "domain_rules.json"
OUT_DIR = ROOT_DIR / "web" / "public" / "data"

CST = timezone(timedelta(hours=8))


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def parse_cst(iso_str: str | None) -> tuple[int, str] | None:
    if not iso_str:
        return None
    dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
    dt_cst = dt.astimezone(CST)
    return int(dt.timestamp()), dt_cst.strftime("%Y-%m-%d")


def main() -> None:
    rules = load(RULES_PATH)
    episodes_raw = load(RAW_DIR / "episodes.json")
    users_raw = load(RAW_DIR / "users.json")
    categories_raw = load(RAW_DIR / "categories.json")
    albums_raw = load(RAW_DIR / "albums.json")
    state = load(RAW_DIR / "sync_state.json")

    owner_allow = set(rules.get("owner_type_include") or ["gcores"])
    excluded_cats = set(rules.get("excluded_category_ids", {}).keys())
    excluded_entities = set(rules.get("excluded_entity_ids", {}).keys())
    aliases: dict[str, str] = rules.get("person_aliases") or {}

    now_ts = int(datetime.now(timezone.utc).timestamp())

    in_domain_total = 0
    in_domain_with_dj = 0
    excluded_cat_count = 0
    gpass_count = 0
    multi_dj_count = 0
    excluded_entity_hits: Counter[str] = Counter()

    valid_episodes: list[dict] = []
    person_ep_counts: Counter[str] = Counter()
    person_first_date: dict[str, str] = {}
    person_last_date: dict[str, str] = {}
    cat_ep_counts: Counter[str] = Counter()

    for ep in episodes_raw.values():
        if ep.get("owner_type") not in owner_allow:
            continue
        cid = str(ep.get("category_id") or "0")
        if cid in excluded_cats:
            excluded_cat_count += 1
            continue
        parsed = parse_cst(ep.get("published_at"))
        if not parsed:
            continue
        ts, date_cst = parsed
        if ts > now_ts:
            continue

        in_domain_total += 1
        is_gpass = bool(ep.get("is_require_privilege"))
        if is_gpass:
            gpass_count += 1

        raw_djs = ep.get("dj_ids") or []
        clean_djs: list[str] = []
        seen_djs: set[str] = set()
        for d in raw_djs:
            did = aliases.get(str(d), str(d))
            if did in excluded_entities:
                excluded_entity_hits[did] += 1
                continue
            if did not in seen_djs:
                seen_djs.add(did)
                clean_djs.append(did)

        if not clean_djs:
            continue

        in_domain_with_dj += 1
        if len(clean_djs) >= 2:
            multi_dj_count += 1

        for did in clean_djs:
            person_ep_counts[did] += 1
            if did not in person_first_date or date_cst < person_first_date[did]:
                person_first_date[did] = date_cst
            if did not in person_last_date or date_cst > person_last_date[did]:
                person_last_date[did] = date_cst

        cat_ep_counts[cid] += 1
        album_ids = ep.get("album_ids") or []
        album_title = albums_raw.get(str(album_ids[0]), {}).get("title", "") if album_ids else ""

        valid_episodes.append({
            "id": int(ep["id"]),
            "ts": ts,
            "date": date_cst,
            "cid": cid,
            "gpass": 1 if is_gpass else 0,
            "dur": int(ep.get("duration") or 0),
            "title": ep.get("title") or "",
            "album": album_title,
            "djs": clean_djs,
        })

    # Sort episodes chronologically
    valid_episodes.sort(key=lambda x: (x["ts"], x["id"]))

    # Sort people by episode count desc so indices are frequency-ordered
    sorted_person_ids = [uid for uid, _ in person_ep_counts.most_common()]
    person_idx = {uid: i for i, uid in enumerate(sorted_person_ids)}

    people_out = []
    for uid in sorted_person_ids:
        u = users_raw.get(uid, {})
        people_out.append({
            "id": uid,
            "name": u.get("nickname") or f"User_{uid}",
            "avatar": u.get("thumb") or "",
            "n": person_ep_counts[uid],
            "first": person_first_date[uid],
            "last": person_last_date[uid],
        })

    # Categories table
    sorted_cat_ids = [cid for cid, _ in cat_ep_counts.most_common()]
    cat_idx = {cid: i for i, cid in enumerate(sorted_cat_ids)}
    categories_out = [
        {
            "id": cid,
            "name": "未分类" if cid == "0" else categories_raw.get(cid, {}).get("name", f"分类 {cid}"),
            "count": cat_ep_counts[cid],
        }
        for cid in sorted_cat_ids
    ]

    # Compact episodes array: [id, date_yyyymmdd_int, cat_idx, is_gpass, duration_sec, [person_indices...]]
    episodes_out = []
    meta_out: dict[str, list] = {}
    for ep in valid_episodes:
        d_int = int(ep["date"].replace("-", ""))
        p_idxs = [person_idx[d] for d in ep["djs"]]
        episodes_out.append([ep["id"], d_int, cat_idx[ep["cid"]], ep["gpass"], ep["dur"], p_idxs])
        meta_out[str(ep["id"])] = [ep["title"], ep["album"]]

    min_date = valid_episodes[0]["date"] if valid_episodes else ""
    max_date = valid_episodes[-1]["date"] if valid_episodes else ""

    core_index = {
        "meta": {
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "source_last_sync": state.get("last_sync_utc"),
            "min_date": min_date,
            "max_date": max_date,
            "in_domain_total": in_domain_total,
            "in_domain_with_dj": in_domain_with_dj,
            "multi_dj_episodes": multi_dj_count,
            "gpass_episodes": gpass_count,
            "excluded_category_episodes": excluded_cat_count,
            "excluded_entities": [
                {"id": eid, "name": users_raw.get(eid, {}).get("nickname", eid), "hits": cnt}
                for eid, cnt in excluded_entity_hits.most_common()
            ],
            "people_count": len(people_out),
            "episodes_count": len(episodes_out),
        },
        "categories": categories_out,
        "people": people_out,
        "episodes": episodes_out,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    core_path = OUT_DIR / "core-index.json"
    meta_path = OUT_DIR / "episode-meta.json"

    core_bytes = json.dumps(core_index, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    meta_bytes = json.dumps(meta_out, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

    core_path.write_bytes(core_bytes)
    meta_path.write_bytes(meta_bytes)

    core_gz = len(gzip.compress(core_bytes))
    meta_gz = len(gzip.compress(meta_bytes))
    print(f"Built {core_path}: {len(core_bytes)/1024:.1f} KB raw ({core_gz/1024:.1f} KB gzip)")
    print(f"Built {meta_path}: {len(meta_bytes)/1024:.1f} KB raw ({meta_gz/1024:.1f} KB gzip)")
    print(f"Stats: {in_domain_with_dj}/{in_domain_total} episodes w/ DJs ({100*in_domain_with_dj/max(in_domain_total,1):.1f}%), {len(people_out)} people, {multi_dj_count} multi-DJ, {gpass_count} GPASS")
    print(f"Date range (CST): {min_date} .. {max_date}")
    print("Excluded entity hits:", dict(excluded_entity_hits))


if __name__ == "__main__":
    main()
