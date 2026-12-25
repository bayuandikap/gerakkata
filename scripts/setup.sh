#!/usr/bin/env bash
set -euo pipefail

# Idempotent setup for Google Cloud Shell / Debian-based session.
# Re-run after a new Cloud Shell VM session. Non-$HOME packages may be lost.

export DEBIAN_FRONTEND=noninteractive

# Suppress the Cloud Shell ephemeral-VM apt warning delay.
mkdir -p "$HOME/.cloudshell"
touch "$HOME/.cloudshell/no-apt-get-warning"

echo "[setup] Updating apt index..."
sudo apt-get update -y

echo "[setup] Installing system packages..."
sudo apt-get install -y --no-install-recommends \
  ffmpeg \
  fonts-noto-core \
  fonts-noto-cjk \
  fonts-dejavu-core \
  libnss3 \
  libatk1.0-0 \
  libatk-bridge2.0-0 \
  libcups2 \
  libdrm2 \
  libxkbcommon0 \
  libxcomposite1 \
  libxdamage1 \
  libxrandr2 \
  libgbm1 \
  libpango-1.0-0 \
  libcairo2 \
  libasound2t64 \
  libxshmfence1 \
  libxfixes3 \
  libx11-xcb1 \
  libxcb1 \
  libxext6

# Chrome for HyperFrames is provided by `hyperframes browser ensure`
# (chrome-headless-shell downloaded into $HOME/.cache/hyperframes).
# The Ubuntu `chromium-browser` apt package is a snap stub here, so avoid it.

if [ ! -d node_modules/hyperframes ]; then
  echo "[setup] Installing Node dependencies..."
  npm ci --no-audit --no-fund
fi

echo "[setup] Ensuring HyperFrames chrome-headless-shell..."
node node_modules/hyperframes/bin/hyperframes.mjs browser ensure

echo "[setup] Verifying..."
command -v ffmpeg >/dev/null && ffmpeg -version | head -n 1
command -v ffprobe >/dev/null && ffprobe -version | head -n 1
node --version
npm --version

echo "[setup] Done."
