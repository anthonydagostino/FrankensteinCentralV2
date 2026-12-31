#!/usr/bin/env bash
# Get Spotify's current player for this machine and restart it if it changed. A build stops working 90 days after
# it was made, so setup.sh runs this every night. Spotify does not allow copies to be passed on: it is never in this repository.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HOME/.local/share/frankenstein-music/soloist"
case "$(uname -m)" in
  x86_64) arch=x86_64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) echo "Spotify has no player for $(uname -m)" >&2; exit 1 ;;
esac
url="https://soloist-builds.spotifycdn.com/soloist_release_$arch.tar.gz"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --proto '=https' --retry 3 -o "$tmp/soloist.tar.gz" "$url" || { echo "Could not download the player from Spotify. The old one stays." >&2; exit 1; }
mkdir "$tmp/new"
tar -xzf "$tmp/soloist.tar.gz" -C "$tmp/new" --no-same-owner
new="$(find "$tmp/new" -type f -name soloist | head -n 1)"
[ -n "$new" ] || { echo "Spotify's download had no player in it. The old one stays." >&2; exit 1; }
mkdir "$tmp/player"
install -m 755 "$new" "$tmp/player/soloist"
new="$tmp/player/soloist"
chmod 755 "$tmp"
version="$(PLAYER="$tmp/player" "$HERE/player.sh" --version | head -n 1)" || { echo "The new player does not run on this machine. The old one stays." >&2; exit 1; }

if [ -f "$BIN" ] && cmp -s "$new" "$BIN"; then
  echo "The player is up to date: $version"
else
  mkdir -p "$(dirname "$BIN")"
  install -m 755 "$new" "$BIN.new"
  mv "$BIN.new" "$BIN"
  echo "Installed the player: $version"
  if systemctl --user is-enabled -q frankenstein-music.service 2>/dev/null; then systemctl --user restart frankenstein-music.service; fi
fi
