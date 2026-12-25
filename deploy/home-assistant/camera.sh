#!/usr/bin/env bash
# Set up the USB webcam plugged into this machine: find it, start go2rtc on it, and check that a picture comes out.
# Usage: deploy/home-assistant/camera.sh [part of the camera's name]
# Safe to run again, and worth running again after the webcam was unplugged: the container keeps the old connection.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
BY_ID="${WEBCAM_DIR:-/dev/v4l/by-id}"
FRAME_URL="http://127.0.0.1:1984/api/frame.jpeg?src=room"
WANT="${1:-}"

# The by-id name stays the same across reboots and USB ports; /dev/video0 may not. index0 is the picture, the others carry metadata.
shopt -s nullglob nocasematch
found=("$BY_ID"/*-video-index0)
picked=()
for path in "${found[@]}"; do
  name="${path##*/}"
  if [ -n "$WANT" ]; then
    [[ "$name" == *"$WANT"* ]] && picked+=("$path")
  elif [[ "$name" == *logitech* || "$name" == *usb-046d* ]]; then # 046d is Logitech's USB number
    picked+=("$path")
  fi
done
# no Logitech by name, but only one camera: that is the one
if [ -z "$WANT" ] && [ "${#picked[@]}" -eq 0 ] && [ "${#found[@]}" -eq 1 ]; then picked=("${found[0]}"); fi

if [ "${#found[@]}" -eq 0 ]; then
  echo "No USB webcam found. Plug it into this machine, wait a few seconds and run this again." >&2
  exit 1
fi
if [ "${#picked[@]}" -ne 1 ]; then
  echo "Say which camera to use, for example: $0 C920. Plugged in now:" >&2
  printf '  %s\n' "${found[@]##*/}" >&2
  exit 1
fi
webcam="${picked[0]}"
echo "Using ${webcam##*/}"

# Remembered in .env next to the compose file, so a plain "docker compose up -d" here keeps the camera too.
touch .env
kept="$(grep -vE '^(WEBCAM|COMPOSE_PROFILES)=' .env || true)"
{
  if [ -n "$kept" ]; then printf '%s\n' "$kept"; fi
  printf 'WEBCAM=%s\nCOMPOSE_PROFILES=camera\n' "$webcam"
} > .env
docker compose up -d --force-recreate --no-deps go2rtc

echo "Waiting for a picture"
frame="$(mktemp)"
trap 'rm -f "$frame"' EXIT
for _ in $(seq "${TRIES:-10}"); do
  # a JPEG starts with the bytes ff d8
  if curl -sf -m 10 -o "$frame" "$FRAME_URL" && [ "$(head -c 2 "$frame" | od -An -tx1 | tr -d ' \n')" = "ffd8" ]; then
    cat <<DONE
The webcam works. In Home Assistant: Settings, Devices and services, Add integration, Generic Camera, then
  Still image URL:   $FRAME_URL
  Stream source URL: rtsp://127.0.0.1:8554/room?video=h264
Name it "Room" and give it an area. It shows on the dashboard within 15 seconds.
DONE
    exit 0
  fi
  sleep 2
done
echo "go2rtc started but gave no picture. Is another program using the webcam? Its last lines:" >&2
docker compose logs --tail 20 go2rtc >&2
exit 1
