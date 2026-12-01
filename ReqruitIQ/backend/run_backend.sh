#!/usr/bin/env bash
# Start the FastAPI backend with the project's virtualenv.
# Running `uvicorn` with the system Python misses packages (google-auth-oauthlib, …),
# which breaks Google sign-in with a 500.
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  python3.11 -m venv .venv
  .venv/bin/python -m pip install -r requirements.txt
fi
exec .venv/bin/python -m uvicorn main:app --host 0.0.0.0 --port "${PORT:-8000}" --reload
