#!/usr/bin/env bash
# Deploy main within a minute of every merge, and again every morning five minutes before the kiosk monitor wakes.
#
#   sudo deploy/autodeploy/install.sh [http://192.168.1.185:8088]
#
# What it does: installs frankenstein-deploy-watch.timer, which every minute runs frankenstein-deploy --if-moved
# (deploys only when main moved since the last deploy; DEPLOY_WATCH=0 leaves it out, and removes it if it is there),
# and a morning systemd timer that runs deploy/autodeploy/frankenstein-deploy from this checkout (fetch
# main, fast-forward if it moved, docker compose up -d --build unless that commit is already deployed and answers
# with its VERSION, wait for it to, prune old images) as the owner of this checkout; /usr/local/bin/frankenstein-deploy is a
# copy for running it by hand. The time defaults to the kiosk's KIOSK_WAKE minus five minutes, read from the
# installed kiosk unit (07:00 America/New_York when there is none), so a new build is up before the monitor turns
# on and reloads. DEPLOY_AT=06:55 and DEPLOY_TZ=America/New_York override it; DEPLOY_USER picks another user
# (it needs to run docker without sudo). DEPLOY_NOW=1 also runs one deploy right away.
set -euo pipefail
URL="${1:-http://127.0.0.1:8088}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
case "$URL" in http://*|https://*) ;; *) echo "dashboard url must start with http:// or https://" >&2; exit 1 ;; esac

DEPLOY_USER="${DEPLOY_USER:-$(stat -c %U "$REPO")}"
id "$DEPLOY_USER" >/dev/null 2>&1 || { echo "no such user: $DEPLOY_USER" >&2; exit 1; }
if ! runuser -u "$DEPLOY_USER" -- docker info >/dev/null 2>&1; then
  echo "$DEPLOY_USER cannot run docker. Add them to the docker group (sudo usermod -aG docker $DEPLOY_USER, then log in again) or set DEPLOY_USER." >&2
  exit 1
fi
runuser -u "$DEPLOY_USER" -- git -C "$REPO" rev-parse --verify -q origin/main >/dev/null || { echo "$REPO has no origin/main; is this the deployed checkout?" >&2; exit 1; }

# five minutes before the kiosk wakes, read from the installed kiosk unit when there is one
kiosk_unit=/etc/systemd/system/frankenstein-kiosk.service
WAKE="$(grep -o 'KIOSK_WAKE=[0-9:]*' "$kiosk_unit" 2>/dev/null | cut -d= -f2 || true)"
KTZ="$(grep -o 'KIOSK_TZ=[^ ]*' "$kiosk_unit" 2>/dev/null | cut -d= -f2 || true)"
WAKE="${WAKE:-07:00}"; KTZ="${KTZ:-America/New_York}"
TZ_NAME="${DEPLOY_TZ:-$KTZ}"
if [ -n "${DEPLOY_AT:-}" ]; then
  AT="$DEPLOY_AT"
else
  minutes=$(( (10#${WAKE%%:*} * 60 + 10#${WAKE##*:} - 5 + 1440) % 1440 ))
  AT="$(printf '%02d:%02d' $((minutes / 60)) $((minutes % 60)))"
fi
case "$AT" in [01][0-9]:[0-5][0-9]|2[0-3]:[0-5][0-9]) ;; *) echo "DEPLOY_AT must look like 06:55" >&2; exit 1 ;; esac
[ -f "/usr/share/zoneinfo/$TZ_NAME" ] || { echo "unknown time zone: $TZ_NAME" >&2; exit 1; }

install -m 755 "$HERE/frankenstein-deploy" /usr/local/bin/frankenstein-deploy
units="frankenstein-deploy.service frankenstein-deploy.timer"
[ "${DEPLOY_WATCH:-1}" = 0 ] || units="$units frankenstein-deploy-watch.service frankenstein-deploy-watch.timer"
for f in $units; do
  body="$(cat "$HERE/$f")"
  body="${body//__DEPLOY_USER__/$DEPLOY_USER}"; body="${body//__REPO__/$REPO}"; body="${body//__URL__/${URL%/}}"
  body="${body//__AT__/$AT}"; body="${body//__TZ__/$TZ_NAME}"
  printf '%s\n' "$body" > "/etc/systemd/system/$f"
done
systemctl daemon-reload
systemctl enable --now frankenstein-deploy.timer >/dev/null
if [ "${DEPLOY_WATCH:-1}" = 0 ]; then
  systemctl disable --now frankenstein-deploy-watch.timer >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/frankenstein-deploy-watch.service /etc/systemd/system/frankenstein-deploy-watch.timer
  systemctl daemon-reload
else
  systemctl enable --now frankenstein-deploy-watch.timer >/dev/null
  echo "frankenstein-deploy-watch checks main every minute and deploys when it moved."
fi
echo "frankenstein-deploy runs at $AT ($TZ_NAME) as $DEPLOY_USER from $REPO; kiosk wakes at $WAKE ($KTZ)."
echo "next: $(systemctl list-timers --no-pager frankenstein-deploy.timer | sed -n 2p | awk '{print $1, $2, $3, $4}')"
echo "logs: journalctl -u frankenstein-deploy -u frankenstein-deploy-watch; by hand: sudo systemctl start frankenstein-deploy.service"
if [ "${DEPLOY_NOW:-0}" = 1 ]; then systemctl start frankenstein-deploy.service; journalctl -u frankenstein-deploy --no-pager -n 5; fi
