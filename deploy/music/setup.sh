#!/usr/bin/env bash
# Make this machine a Spotify speaker: install Spotify's own player (Soloist), send its sound to the monitor, keep it running.
# Usage: deploy/music/setup.sh [part of a sound output's name]     (as your own user, not with sudo)
# Safe to run again. It asks for the Soloist key once; the key goes straight into the player's own folder on this machine.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SPEAKER="${SPEAKER:-OptiPlex}" # the same name as music.speaker in config/smarthome.yaml
WANT="${1:-}"
BIN="$HOME/.local/bin/soloist"
KEY_FILE="$HOME/.local/share/soloist/credentials/api_key"
UNITS="$HOME/.config/systemd/user"
[ "$(id -u)" != 0 ] || { echo "Run this as your own user, not with sudo. It asks for your password when it needs it." >&2; exit 1; }
[[ "$SPEAKER" =~ ^[A-Za-z0-9\ ._-]+$ ]] || { echo "SPEAKER can have letters, digits, spaces, dots and dashes" >&2; exit 1; }

echo "== Sound"
missing=()
for pkg in pipewire pipewire-pulse wireplumber pulseaudio-utils curl; do
  dpkg -s "$pkg" >/dev/null 2>&1 || missing+=("$pkg")
done
if [ "${#missing[@]}" -gt 0 ]; then
  sudo apt-get update -q
  sudo apt-get install -y -q "${missing[@]}"
fi
sudo loginctl enable-linger "$(id -un)" # keep playing with nobody signed in
if ! id -nG "$(id -un)" | grep -qw audio; then
  sudo usermod -aG audio "$(id -un)"
  echo "Your user may use the sound card now, from the next start of the machine. Restart it, then run this again."
  exit 0
fi
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
systemctl --user daemon-reload
systemctl --user enable --now pipewire.socket pipewire-pulse.socket wireplumber.service
for _ in $(seq "${TRIES:-10}"); do
  pactl list short sinks 2>/dev/null | grep -q . && break
  sleep 1
done

# A monitor's speaker hangs on the HDMI or DisplayPort cable. The card plays there only once that profile is chosen.
if [ -z "$WANT" ]; then
  card=""
  while IFS= read -r line; do
    if [[ "$line" =~ ^[[:space:]]*Name:\ (.+)$ ]]; then card="${BASH_REMATCH[1]}"; fi
    if [[ "$line" =~ ^[[:space:]]*(output:hdmi-stereo[^:]*):\ .*available:\ yes ]]; then
      pactl set-card-profile "$card" "${BASH_REMATCH[1]}"
      sleep "${SETTLE:-1}"
      break
    fi
  done < <(LC_ALL=C pactl list cards)
fi
mapfile -t sinks < <(pactl list short sinks | cut -f 2)
picked="$(printf '%s\n' "${sinks[@]}" | grep -iF -- "${WANT:-hdmi}" | head -n 1 || true)"
if [ -z "$picked" ]; then
  echo "Could not tell which output is the monitor. Say which one, for example: $0 analog. This machine has:" >&2
  printf '  %s\n' "${sinks[@]}" >&2
  exit 1
fi
pactl set-default-sink "$picked"
pactl set-sink-mute "$picked" 0
pactl set-sink-volume "$picked" 100% # Spotify's own volume does the rest
echo "Playing through $picked"

echo "== Player"
"$HERE/update.sh"
if [ ! -s "$KEY_FILE" ]; then
  echo "Open https://developer.spotify.com/dashboard/soloist, press Generate, and paste the key here (it does not show)."
  read -rsp "Key: " key
  echo
  printf '%s\n' "$key" | "$BIN" setup-api-key >/dev/null || { echo "The player did not take that key. Run this again and paste it whole." >&2; exit 1; }
  unset key
fi

mkdir -p "$UNITS"
cat > "$UNITS/frankenstein-music.service" <<UNIT
[Unit]
Description=Spotify speaker for FrankensteinCentral
Wants=pipewire.service wireplumber.service
After=pipewire.service wireplumber.service

[Service]
ExecStart=%h/.local/bin/soloist --device-name "$SPEAKER" --cache-size 500
Restart=on-failure
RestartSec=10
# 10: this build is too old. Starting it again changes nothing; the nightly update does.
RestartPreventExitStatus=10

[Install]
WantedBy=default.target
UNIT
cat > "$UNITS/frankenstein-music-update.service" <<UNIT
[Unit]
Description=Update the Spotify player

[Service]
Type=oneshot
ExecStart="$HERE/update.sh"
UNIT
cat > "$UNITS/frankenstein-music-update.timer" <<UNIT
[Unit]
Description=Update the Spotify player every night

[Timer]
OnCalendar=*-*-* 04:20 America/New_York
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable -q frankenstein-music.service
systemctl --user enable -q --now frankenstein-music-update.timer
systemctl --user restart frankenstein-music.service
sleep "${SETTLE:-4}"
if ! systemctl --user is-active -q frankenstein-music.service; then
  echo "The player stopped right away. What it said:" >&2
  journalctl --user -u frankenstein-music.service -n 15 --no-pager >&2 || true
  exit 1
fi
echo "Done. On your phone, on the same Wi-Fi: open Spotify, play something, press the devices button and pick $SPEAKER."
