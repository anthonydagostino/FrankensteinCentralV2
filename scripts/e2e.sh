#!/usr/bin/env bash
# Browser integration tests: the glance view and the accessibility run for the new interface. Starts the backend in mock mode on a spare port against the
# built frontend, runs frontend/e2e/glance.mjs and frontend/e2e/a11y.mjs with Playwright, and stops the server. Needs a built frontend
# (npm run build) and Playwright with Chromium available to node (npx playwright install chromium once).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${E2E_PORT:-8777}"
DATA="$(mktemp -d)"
cd "$ROOT/backend"
PY=.venv/bin/python; [ -x "$PY" ] || PY=python3
# FC_ENV_FILE: a real .env in the checkout must not turn a mock into the live service
FC_ENV_FILE=/dev/null MOCK_MODE=true SECRET_KEY=e2e-not-a-real-secret-aaaaaaaaaaaa KIOSK_TOKEN=e2e-not-a-real-token-aaaaaaaaaaaa DASHBOARD_PASSWORD_HASH='' \
  DATA_DIR="$DATA" APP_PORT="$PORT" "$PY" run.py > "$DATA/server.log" 2>&1 &
SERVER=$!
trap 'code=$?; [ $code = 0 ] || tail -40 "$DATA/server.log"; kill $SERVER 2>/dev/null || true; rm -rf "$DATA"' EXIT
for _ in $(seq 1 30); do curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null && break; sleep 1; done
# wait for the first refresh of every module the glance view shows, so the check sees data rather than the warm-up state
COOKIES="$DATA/cookies"
curl -sf -c "$COOKIES" -H 'content-type: application/json' -d '{"password":"anything"}' "http://127.0.0.1:$PORT/api/auth/login" >/dev/null
for _ in $(seq 1 60); do
  ready=1
  for m in weather calendar finance/summary lockin transit benefits plex vault containers; do
    curl -sf -b "$COOKIES" "http://127.0.0.1:$PORT/api/$m" | grep '"status":"ok"' >/dev/null || ready=0
  done
  [ "$ready" = 1 ] && break
  sleep 1
done
cd "$ROOT/frontend"
BASE_URL="http://127.0.0.1:$PORT" PASSWORD=anything KIOSK_TOKEN=e2e-not-a-real-token-aaaaaaaaaaaa node e2e/glance.mjs
# the new interface: axe-core on every page, both themes, phone and desktop widths
BASE_URL="http://127.0.0.1:$PORT" PASSWORD=anything node e2e/a11y.mjs
