#!/usr/bin/env python3
"""
Create the VantaOS / RecruitIQ database on Supabase (docs/database.md → db/schema.sql).

Run from ReqruitIQ/backend:

    .venv/bin/python scripts/setup_supabase.py            # apply schema + verify
    .venv/bin/python scripts/setup_supabase.py --seed     # …and load the demo data (db/seed.sql)
    .venv/bin/python scripts/setup_supabase.py --verify   # only check what exists

Needs in backend/.env:
    SUPABASE_URL          https://<project-ref>.supabase.co          (Project Settings → API)
    SUPABASE_SECRET_KEY   service-role / sb_secret_… key              (Project Settings → API Keys)
    SUPABASE_DB_URL       Postgres connection string — only to CREATE the tables
                          (Supabase → Connect → "Session pooler" URI, with your DB password)

Without SUPABASE_DB_URL the script tells you to paste db/schema.sql into the SQL Editor instead,
then verifies the result through the REST API the app uses.
"""

from __future__ import annotations

import argparse
import os
import re
import socket
import sys
from pathlib import Path

import httpx
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = ROOT / "db" / "schema.sql"
SEED = ROOT / "db" / "seed.sql"
TABLES = ["users", "applications", "interviews", "interview_scores", "mail_tracks",
          "roadmaps", "roadmap_milestones", "roadmaps_overview", "kv_store"]


def env() -> dict:
    vals = {k: (v or "").strip() for k, v in dotenv_values(ROOT / ".env").items()}
    for k in ("SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_DB_URL"):
        vals[k] = os.getenv(k, vals.get(k, "")).strip()
    return vals


def check_project(url: str) -> bool:
    host = re.sub(r"^https?://", "", url).split("/")[0]
    try:
        socket.gethostbyname(host)
        return True
    except OSError:
        print(f"✗ {host} does not resolve — this Supabase project doesn't exist (deleted, or a typo in SUPABASE_URL).")
        print("  Create a project at https://supabase.com/dashboard and copy its Project URL + secret key into backend/.env.")
        return False


def apply_sql(db_url: str, path: Path) -> bool:
    import psycopg

    sql = path.read_text()
    try:
        with psycopg.connect(db_url, autocommit=True, connect_timeout=15) as conn:
            conn.execute(sql)
        print(f"✓ applied {path.relative_to(ROOT)}")
        return True
    except Exception as e:  # noqa: BLE001
        print(f"✗ could not apply {path.name}: {e}")
        if "password authentication failed" in str(e):
            print("  → check the database password in SUPABASE_DB_URL (Project Settings → Database → Reset password).")
        if "could not translate host name" in str(e) or "Network is unreachable" in str(e):
            print("  → use the 'Session pooler' connection string (IPv4); the direct db.<ref>.supabase.co host is IPv6-only.")
        return False


def verify(url: str, key: str) -> bool:
    headers = {"apikey": key, "Authorization": f"Bearer {key}"}
    ok = True
    print("Verifying through the REST API (what the backend uses):")
    for t in TABLES:
        try:
            r = httpx.get(f"{url}/rest/v1/{t}", params={"select": "*", "limit": 1}, headers=headers, timeout=15)
        except httpx.HTTPError as e:
            print(f"  ✗ {t:20s} {e}")
            ok = False
            continue
        if r.status_code == 200:
            print(f"  ✓ {t:20s} ok")
        else:
            ok = False
            print(f"  ✗ {t:20s} HTTP {r.status_code} {r.text[:120]}")
    return ok


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seed", action="store_true", help="also load db/seed.sql (demo user, interview, mail, roadmap)")
    ap.add_argument("--verify", action="store_true", help="only verify, don't apply")
    args = ap.parse_args()

    e = env()
    url, key, db_url = e.get("SUPABASE_URL", "").rstrip("/"), e.get("SUPABASE_SECRET_KEY", ""), e.get("SUPABASE_DB_URL", "")
    if not (url and key):
        print("✗ SUPABASE_URL and SUPABASE_SECRET_KEY must be set in backend/.env")
        return 1
    if not check_project(url):
        return 1

    if not args.verify:
        if db_url:
            if not apply_sql(db_url, SCHEMA):
                return 1
            if args.seed and not apply_sql(db_url, SEED):
                return 1
        else:
            print("SUPABASE_DB_URL is not set, so the tables can't be created from here.")
            print(f"→ Open Supabase → SQL Editor → New query, paste {SCHEMA} and click Run.")
            if args.seed:
                print(f"→ Then run {SEED} the same way for demo data.")
            print("  (or add SUPABASE_DB_URL to backend/.env and re-run this script)\n")

    ok = verify(url, key)
    print("\nDatabase ready ✓" if ok else "\nSome tables are missing — apply db/schema.sql (see above).")
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
