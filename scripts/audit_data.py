#!/usr/bin/env python3
"""Audit raw GCORES dataset to verify domain boundaries, categories, albums, and entity DJs."""

from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT_DIR / "data" / "raw"
REPORT_PATH = ROOT_DIR / "data" / "audit_report.json"


def load(name: str) -> dict:
    return json.loads((RAW_DIR / name).read_text(encoding="utf-8"))


def main() -> None:
    episodes = load("episodes.json")
    users = load("users.json")
    categories = load("categories.json")
    albums = load("albums.json")

    print(f"Total episodes: {len(episodes)} | users: {len(users)} | categories: {len(categories)} | albums: {len(albums)}")

    # Category stats
    cat_eps: dict[str, list[dict]] = defaultdict(list)
    for ep in episodes.values():
        cat_eps[ep.get("category_id") or "NONE"].append(ep)

    print("\n=== CATEGORIES BY EPISODE COUNT ===")
    cat_rows = []
    for cid, eps in sorted(cat_eps.items(), key=lambda x: -len(x[1])):
        cname = categories.get(cid, {}).get("name", "(none)")
        no_dj = sum(1 for e in eps if not e.get("dj_ids"))
        solo = sum(1 for e in eps if len(e.get("dj_ids") or []) == 1)
        multi = sum(1 for e in eps if len(e.get("dj_ids") or []) >= 2)
        priv = sum(1 for e in eps if e.get("is_require_privilege"))
        durs = [e["duration"] for e in eps if isinstance(e.get("duration"), (int, float)) and e["duration"] > 0]
        med_dur = sorted(durs)[len(durs) // 2] if durs else 0
        samples = [e["title"][:32] for e in sorted(eps, key=lambda x: x.get("published_at") or "", reverse=True)[:2]]
        cat_rows.append({
            "id": cid, "name": cname, "total": len(eps),
            "multi_dj": multi, "solo": solo, "no_dj": no_dj, "priv": priv,
            "med_dur_min": round(med_dur / 60, 1),
            "samples": samples,
        })
        print(f"  {cid:>4} | {cname:<14} | n={len(eps):>4} | multi={multi:>4} solo={solo:>4} no_dj={no_dj:>3} | priv={priv:>4} | med={med_dur/60:>5.1f}m | {samples[0] if samples else ''}")

    # Top DJs
    dj_counts: Counter[str] = Counter()
    dj_multi_counts: Counter[str] = Counter()
    for ep in episodes.values():
        cat_id = ep.get("category_id")
        if cat_id in {"64", "65"}:
            continue
        djs = list(dict.fromkeys(ep.get("dj_ids") or []))
        for d in djs:
            dj_counts[d] += 1
            if len(djs) >= 2:
                dj_multi_counts[d] += 1

    print("\n=== TOP 35 DJS (EXCLUDING 有声书 64/65) ===")
    for uid, cnt in dj_counts.most_common(35):
        u = users.get(uid, {})
        print(f"  {uid:>7} | n={cnt:>4} (multi={dj_multi_counts[uid]:>4}) | brand={str(u.get('is_brand')):<5} | {u.get('nickname')}")

    # Suspect entity accounts
    suspect_kw = re.compile(r"(机核|编辑部|小助手|官方|出版|publishing|暴造|玩的核|wondercore|吉考斯|gc?ores|嘉宾|电台|播客|频道|工作室|俱乐部|社|喵$)", re.I)
    print("\n=== SUSPECT NON-PERSON ENTITY DJS ===")
    suspects = []
    for uid, cnt in dj_counts.most_common():
        u = users.get(uid, {})
        nick = u.get("nickname") or ""
        if u.get("is_brand") or u.get("is_gcores_official") or suspect_kw.search(nick):
            suspects.append({
                "id": uid, "nickname": nick, "count": cnt,
                "is_brand": u.get("is_brand"), "is_gcores_official": u.get("is_gcores_official"),
            })
            if cnt >= 2 or u.get("is_brand") or u.get("is_gcores_official"):
                print(f"  {uid:>7} | n={cnt:>3} | brand={str(u.get('is_brand')):<5} off={str(u.get('is_gcores_official')):<5} | {nick}")

    # Cross-check known people
    print("\n=== KNOWN ANCHORS CHECK ===")
    for uid, label in [("31418", "重轻"), ("3", "西蒙"), ("124832", "annann"), ("423928", "困鼠"), ("989554", "玩的核WonderCores")]:
        total = sum(1 for e in episodes.values() if uid in (e.get("dj_ids") or []))
        no_ab = dj_counts.get(uid, 0)
        print(f"  {label} ({uid}): all_official={total}, excl_audiobooks={no_ab}, nickname={users.get(uid,{}).get('nickname')}")

    # Check empty DJ episodes (non-audiobook)
    non_ab = [e for e in episodes.values() if e.get("category_id") not in {"64", "65"}]
    no_dj_eps = [e for e in non_ab if not e.get("dj_ids")]
    print(f"\n=== COVERAGE (EXCL. 有声书 64/65) ===")
    print(f"  Total: {len(non_ab)}, with DJs: {len(non_ab) - len(no_dj_eps)} ({100*(len(non_ab)-len(no_dj_eps))/max(len(non_ab),1):.1f}%), missing DJs: {len(no_dj_eps)}")
    print(f"  Short (<180s): {sum(1 for e in non_ab if isinstance(e.get('duration'), (int,float)) and 0 < e['duration'] < 180)}")

    REPORT_PATH.write_text(json.dumps({"categories": cat_rows, "suspect_entities": suspects}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nSaved audit report to {REPORT_PATH}")


if __name__ == "__main__":
    main()
