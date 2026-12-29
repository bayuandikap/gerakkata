#!/usr/bin/env bash
# Watchdog for the Cloudflare Quick Tunnel.
# Restarts cloudflared only after repeated failed health checks, so a short
# network blip does not change the public URL.
# Usage: bash scripts/tunnel-watchdog.sh
set -u

CF=/tmp/gerakkata/cloudflared
TARGET=http://127.0.0.1:3000
LOG=/tmp/gerakkata/tunnel.log
URLFILE=/tmp/gerakkata/tunnel.url
PIDFILE=/tmp/gerakkata/cloudflared.pid
CHECK_INTERVAL=15
FAIL_LIMIT=3

start_tunnel() {
  if [ -f "$PIDFILE" ]; then
    old=$(cat "$PIDFILE" 2>/dev/null || true)
    if [ -n "${old:-}" ]; then
      kill "$old" 2>/dev/null || true
    fi
  fi
  pkill -f "cloudflared tunnel --url" 2>/dev/null || true
  sleep 1
  rm -f "$LOG"
  # HTTP/2 is more stable than QUIC on this network.
  nohup "$CF" tunnel --protocol http2 --url "$TARGET" > "$LOG" 2>&1 &
  echo $! > "$PIDFILE"
  for i in $(seq 1 30); do
    url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" 2>/dev/null | tail -1)
    if [ -n "${url:-}" ]; then
      printf '%s\n' "$url" > "$URLFILE"
      return 0
    fi
    sleep 1
  done
  return 1
}

alive() {
  pid=$(cat "$PIDFILE" 2>/dev/null || true)
  [ -n "${pid:-}" ] && kill -0 "$pid" 2>/dev/null
}

mkdir -p /tmp/gerakkata

# Seed the current URL if known, so we do not restart a healthy tunnel.
if [ ! -f "$URLFILE" ]; then
  url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" 2>/dev/null | tail -1)
  [ -n "${url:-}" ] && printf '%s\n' "$url" > "$URLFILE"
fi

fails=0
while true; do
  url=$(cat "$URLFILE" 2>/dev/null || true)
  code=""
  if [ -n "${url:-}" ]; then
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$url/api/health" 2>/dev/null || true)
  fi
  if [ "${code:-}" = "200" ]; then
    fails=0
  elif ! alive; then
    echo "$(date -u +%FT%TZ) cloudflared is down, starting tunnel"
    fails=0
    start_tunnel
    sleep 25
  else
    fails=$((fails + 1))
    echo "$(date -u +%FT%TZ) health check failed ($fails/$FAIL_LIMIT) code=${code:-none}"
    if [ "$fails" -ge "$FAIL_LIMIT" ]; then
      echo "$(date -u +%FT%TZ) restarting tunnel"
      fails=0
      start_tunnel
      sleep 25
    fi
  fi
  sleep "$CHECK_INTERVAL"
done
