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

# Chrome needs system shared libraries that may be absent on a restored
# workspace. Download them with a user-owned apt state (no sudo) and extract
# them into $HOME so renders keep working after a restore.
chrome_libs="${HOME:-}/.cache/gerakkata/chrome-libs"
if [ ! -f "$chrome_libs/libglib-2.0.so.0" ]; then
  echo "[ensure-render-deps] Chrome system libraries missing; restoring into $chrome_libs ..."
  apt_root="${HOME:-}/.cache/gerakkata/apt"
  mkdir -p "$apt_root/etc/apt/apt.conf.d" "$apt_root/etc/apt/preferences.d" \
    "$apt_root/var/lib/apt/lists/partial" "$apt_root/var/cache/apt/archives/partial" \
    "$apt_root/var/lib/dpkg"
  touch "$apt_root/var/lib/dpkg/status"
  cat > "$apt_root/etc/apt/sources.list" <<'EOF'
deb [trusted=yes] http://archive.ubuntu.com/ubuntu noble main restricted universe multiverse
deb [trusted=yes] http://archive.ubuntu.com/ubuntu noble-updates main restricted universe multiverse
deb [trusted=yes] http://security.ubuntu.com/ubuntu noble-security main restricted universe multiverse
EOF

  apt-get \
    -o Dir::State="$apt_root/var/lib/apt" \
    -o Dir::State::status="$apt_root/var/lib/dpkg/status" \
    -o Dir::Cache="$apt_root/var/cache/apt" \
    -o Dir::Etc="$apt_root/etc/apt" \
    update -qq

  pkgs="fonts-noto-core fonts-dejavu-core libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libgbm1 libpango-1.0-0 libcairo2 libasound2t64 libxshmfence1 libxfixes3 libx11-xcb1 libxcb1 libxext6 libxcursor1 libxft2 libxinerama1 libxtst6 libxi6 libxrender1 libx11-6 libxss1"
  (
    cd "$apt_root/var/cache/apt/archives"
    apt-get \
      -o Dir::State="$apt_root/var/lib/apt" \
      -o Dir::State::status="$apt_root/var/lib/dpkg/status" \
      -o Dir::Cache="$apt_root/var/cache/apt" \
      -o Dir::Etc="$apt_root/etc/apt" \
      install -d -y --no-install-recommends $pkgs
  )

  chrome_libs_root="${HOME:-}/.cache/gerakkata/chrome-libs-root"
  rm -rf "$chrome_libs_root"
  mkdir -p "$chrome_libs_root"
  for deb in "$apt_root"/var/cache/apt/archives/*.deb; do
    [ -e "$deb" ] || continue
    dpkg-deb -x "$deb" "$chrome_libs_root"
  done

  rm -rf "$chrome_libs"
  mkdir -p "$chrome_libs"
  if [ -d "$chrome_libs_root/usr/lib/x86_64-linux-gnu" ]; then
    cp -a "$chrome_libs_root/usr/lib/x86_64-linux-gnu/." "$chrome_libs/"
  fi
  if [ -d "$chrome_libs_root/lib/x86_64-linux-gnu" ]; then
    cp -a "$chrome_libs_root/lib/x86_64-linux-gnu/." "$chrome_libs/"
  fi

  echo "[ensure-render-deps] Chrome system libraries restored to $chrome_libs."
else
  echo "[ensure-render-deps] Chrome system libraries are ready."
fi
