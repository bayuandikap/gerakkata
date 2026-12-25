#!/usr/bin/env bash
set -euo pipefail

echo "== System resources =="
echo "-- nproc --"
nproc || true
echo "-- free -h --"
free -h || true
echo "-- df -h --"
df -h || true

echo
echo "== Tooling =="
for cmd in node npm ffmpeg ffprobe chromium-browser google-chrome google-chrome-stable python3 git; do
  if command -v "$cmd" >/dev/null 2>&1; then
    printf '%-20s %s\n' "$cmd:" "$(command -v "$cmd")"
    case "$cmd" in
      node|npm|ffmpeg|git|python3)
        "$cmd" --version 2>/dev/null | head -n 1 || true
        ;;
    esac
  else
    printf '%-20s %s\n' "$cmd:" "MISSING"
  fi
done

echo
echo "== Repo disk usage (top-level) =="
du -sh ./* ./.git 2>/dev/null | sort -h || true
