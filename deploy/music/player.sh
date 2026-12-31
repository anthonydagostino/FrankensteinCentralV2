#!/usr/bin/env bash
# Run Spotify's player in its container, as you, with this machine's sound and network. Arguments go to the player.
# PLAYER: the player's folder, when it is not the installed one. NAME: a name for the container.
set -euo pipefail
player="${PLAYER:-$HOME/.local/share/frankenstein-music}"
data="$HOME/.local/share/soloist"
cache="$HOME/.cache/soloist"
sound="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/pulse"
mkdir -p "$data" "$cache"
chmod 700 "$data" # it holds the key and the Spotify session
args=(--rm -i --network host --user "$(id -u):$(id -g)" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges)
[ -z "${NAME:-}" ] || args+=(--name "$NAME")
args+=(--mount "type=bind,src=$player,dst=/player,readonly" --mount "type=bind,src=$data,dst=/data/soloist" --mount "type=bind,src=$cache,dst=/cache/soloist")
# the folder, not the socket in it: the socket is a new one after the sound server restarts
if [ -d "$sound" ]; then args+=(--mount "type=bind,src=$sound,dst=/sound" --env PULSE_SERVER=unix:/sound/native); fi
exec docker run "${args[@]}" frankenstein-music "$@"
