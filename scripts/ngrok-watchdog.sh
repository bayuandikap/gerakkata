#!/usr/bin/env bash
# Watchdog for the ngrok free tunnel.
# The ngrok free account has one fixed domain, so the public link stays the same
# when the tunnel process restarts.
# Needs the project secret NGROK_AUTHTOKEN in the environment.
# Usage: NGROK_AUTHTOKEN=... bash scripts/ngrok-watchdog.sh
set -u

NGROK=/tmp/gerakkata/ngrok
NGROK_TGZ=https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz
TARGET=3000
LOG=/tmp/gerakkata/ngrok.log
URLFILE=/tmp/gerakkata/tunnel.url
PIDFILE=/tmp/gerakkata/ngrok.pid
AGENT_API=http://127.0.0.1:4040/api/tunnels
CHECK_INTERVAL=15
FAIL_LIMIT=3

ensure_ngrok() {
  if [ -x "$NGROK" ]; then
    return 0
  fi
  echo "$(date -u +%FT%TZ) downloading ngrok"
  curl -fsSL -o /tmp/gerakkata/ngrok.tgz "$NGROK_TGZ" || return 1
  tar -xzf /tmp/gerakkata/ngrok.tgz -C /tmp/gerakkata ngrok || return 1
  rm -f /tmp/gerakkata/ngrok.tgz
  chmod +x "$NGROK"
}

start_tunnel() {
  if [ -f "$PIDFILE" ]; then
    old=$(cat "$PIDFILE" 2>/dev/null || true)
    if [ -n "${old:-}" ]; then
      kill "$old" 2>/dev/null || true
    fi
  fi
  pkill -f "ngrok http $TARGET" 2>/dev/null || true
  sleep 1
  rm -f "$LOG"
  # ngrok reads the token from the NGROK_AUTHTOKEN environment variable, so it
  # never appears in the process list.
  if [ -n "${NGROK_DOMAIN:-}" ]; then
    nohup "$NGROK" http "$TARGET" --url "https://$NGROK_DOMAIN" --log "$LOG" --log-format logfmt > /dev/null 2>&1 &
  else
    nohup "$NGROK" http "$TARGET" --log "$LOG" --log-format logfmt > /dev/null 2>&1 &
  fi
  echo $! > "$PIDFILE"
  for i in $(seq 1 30); do
    url=$(curl -s --max-time 3 "$AGENT_API" 2>/dev/null | grep -oE 'https://[a-z0-9-]+\.ngrok-free\.(app|dev)' | head -1)
    if [ -z "${url:-}" ]; then
      url=$(grep -oE 'url=https://[a-z0-9-]+\.ngrok-free\.(app|dev)' "$LOG" 2>/dev/null | head -1 | cut -d= -f2)
    fi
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

if [ -z "${NGROK_AUTHTOKEN:-}" ]; then
  echo "NGROK_AUTHTOKEN is not set. Save it as a project secret."
  exit 1
fi
export NGROK_AUTHTOKEN

# Optional: the free static domain claimed in the ngrok dashboard.
# Save it as the project secret NGROK_DOMAIN (e.g. name.ngrok-free.app).
# Without it, ngrok uses a random URL that can change on restart.
NGROK_DOMAIN="${NGROK_DOMAIN:-}"

mkdir -p /tmp/gerakkata
ensure_ngrok || { echo "ngrok download failed"; exit 1; }

# Seed the current URL if known, so we do not restart a healthy tunnel.
if [ ! -f "$URLFILE" ]; then
  url=$(curl -s --max-time 3 "$AGENT_API" 2>/dev/null | grep -oE 'https://[a-z0-9-]+\.ngrok-free\.(app|dev)' | head -1)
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
    echo "$(date -u +%FT%TZ) ngrok is down, starting tunnel"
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
