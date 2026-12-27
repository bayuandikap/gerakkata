#!/usr/bin/env bash
set -euo pipefail

# Cloud Shell only persists $HOME, so apt packages and Chrome may disappear
# between sessions. Run the idempotent setup only when a render dependency is
# actually missing so normal worker starts stay instant.
need_setup=0

for cmd in ffmpeg ffprobe; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "[ensure-render-deps] $cmd not found in PATH."
    need_setup=1
  fi
done

chrome_dir="${HOME:-}/.cache/hyperframes/chrome/chrome-headless-shell"
if [ ! -d "$chrome_dir" ] || ! find "$chrome_dir" -type f -name chrome-headless-shell -print -quit 2>/dev/null | grep -q .; then
  echo "[ensure-render-deps] HyperFrames chrome-headless-shell not found."
  need_setup=1
fi

if [ "$need_setup" -eq 1 ]; then
  echo "[ensure-render-deps] Running scripts/setup.sh to restore render dependencies..."
  bash "$(dirname "$0")/setup.sh"
else
  echo "[ensure-render-deps] ffmpeg, ffprobe, and chrome-headless-shell are ready."
fi
