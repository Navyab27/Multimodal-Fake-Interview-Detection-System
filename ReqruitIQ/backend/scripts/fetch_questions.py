#!/usr/bin/env python3
"""
Fetch real interview questions for Round 2 (Aptitude), Round 3 (DSA) and Round 5 (Cultural fit) and
store them in data/question_bank/ — the same cache the API endpoints use
(POST /questions/aptitude, POST /questions/dsa, POST /questions/cultural).

Examples (run from ReqruitIQ/backend):

    .venv/bin/python scripts/fetch_questions.py --company Google --role "Software Engineer (L4/L5)"
    .venv/bin/python scripts/fetch_questions.py --company Amazon --role "SDE II" --round dsa --refresh
    .venv/bin/python scripts/fetch_questions.py --company Meta --role "ML Engineer" --jd-file jd.txt --show

Search uses Google first. Set ONE of these in backend/.env for real Google results:
    GOOGLE_CSE_API_KEY=...  GOOGLE_CSE_ID=...      (Programmable Search Engine, "search the entire web")
    SERPAPI_KEY=...                                (SerpAPI, engine=google)
Without them it falls back to DuckDuckGo/Bing HTML (best effort) plus the
role-relevant IndiaBix sections / LeetCode topic lists.
DSA hidden tests need the code sandbox (Piston on :2000, or the local fallback).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config  # noqa: E402,F401  (loads .env before the service reads its keys)
from services import question_fetch_service as qfs  # noqa: E402


def _print_aptitude(data: dict, show: bool) -> None:
    print(f"\nRound 2 · Aptitude — {data['count']} questions (profile: {data['profile']}, search: {data['search_engine']})")
    for i, q in enumerate(data["questions"], 1):
        print(f"  {i}. [{q['category']}] {q['question'][:110]}")
        if show:
            for o in q["options"]:
                mark = "✓" if o["key"] == q["correctKey"] else " "
                print(f"       {mark} {o['key']}. {o['text']}")
        print(f"       source: {q['source']['url']}")


def _print_dsa(data: dict, show: bool) -> None:
    print(f"\nRound 3 · DSA — {data['count']} problems (profile: {data['profile']}, search: {data['search_engine']})")
    for p in data["problems"]:
        via = p["source"].get("found_via", {})
        how = f"found via {via.get('engine')} → {via.get('url')}" if via.get("kind") == "search" else via.get("detail", "")
        print(f"  • {p['title']} ({p['tag']}) — {len(p['samples'])} examples + {p['hidden_count']} hidden tests")
        print(f"       languages: {', '.join(p['languages'])}")
        print(f"       source: {p['source']['url']}  [{how}]")
        if show:
            print("       " + p["statement"][:400].replace("\n", "\n       "))


def _print_cultural(data: dict, show: bool) -> None:
    print(f"\nRound 5 · Cultural fit — {data['count']} questions (values from: {data.get('values_url') or 'n/a'})")
    if data.get("values"):
        print("  company values: " + "; ".join(v["name"] for v in data["values"]))
    for q in data["questions"]:
        print(f"  • [{q['category']}] {q['prompt']}")
        print(f"       source: {q['source']['url']}  (sample answer: {q.get('sample_source') or 'none'})")
        if show:
            for b in q.get("look_for", []):
                print(f"         - {b}")


async def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--company", required=True)
    ap.add_argument("--role", required=True)
    ap.add_argument("--round", choices=["aptitude", "dsa", "cultural", "all"], default="all")
    ap.add_argument("--jd-file", help="optional job description text file (sharpens role detection)")
    ap.add_argument("--refresh", action="store_true", help="ignore the 7-day cache and fetch again")
    ap.add_argument("--show", action="store_true", help="print options / statements too")
    ap.add_argument("--json", action="store_true", help="dump raw JSON instead of a summary")
    args = ap.parse_args()

    jd = open(args.jd_file).read() if args.jd_file else ""
    print(f"Search backends: {', '.join(qfs.search_backends())}")
    rounds = ["aptitude", "dsa", "cultural"] if args.round == "all" else [args.round]
    for kind in rounds:
        data = await qfs.get_round_questions(kind, args.company, args.role, jd, refresh=args.refresh)
        if args.json:
            print(json.dumps(data, indent=2))
        elif kind == "aptitude":
            _print_aptitude(data, args.show)
        elif kind == "cultural":
            _print_cultural(data, args.show)
        else:
            _print_dsa(data, args.show)
        print(f"  cached → {qfs._cache_path(kind, args.company, args.role)}{' (from cache)' if data.get('cached') else ''}")


if __name__ == "__main__":
    asyncio.run(main())
