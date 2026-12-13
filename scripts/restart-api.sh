#!/usr/bin/env bash
# Restart the Janani backend API server in a new independent macOS Terminal window.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-8080}"

echo "Stopping any existing Janani API server on port $PORT..."

# Stop any tsx watch wrapper for apps/api so it doesn't respawn the child.
pkill -f "tsx watch.*src/server.ts" 2>/dev/null || true

# Stop anything still listening on $PORT.
PIDS="$(lsof -ti :"$PORT" -sTCP:LISTEN 2>/dev/null || true)"
if [ -n "$PIDS" ]; then
  kill $PIDS 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if ! lsof -ti :"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
      break
    fi
    sleep 0.3
  done
  # Force kill if still stubbornly bound.
  REMAINING="$(lsof -ti :"$PORT" -sTCP:LISTEN 2>/dev/null || true)"
  if [ -n "$REMAINING" ]; then
    kill -9 $REMAINING 2>/dev/null || true
    sleep 0.3
  fi
fi

LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || ifconfig | awk '/inet / && $2 != "127.0.0.1" { print $2; exit }')"
echo "Opening new Terminal window for Janani API (http://${LAN_IP:-localhost}:$PORT)..."

osascript - "$ROOT" <<'APPLESCRIPT'
on run argv
  set repoDir to item 1 of argv
  tell application "Terminal"
    activate
    do script "cd " & quoted form of repoDir & " && clear && echo '=== Janani Backend API (live logs) ===' && npm run api:dev"
  end tell
end run
APPLESCRIPT

echo "Done. Watch the new Terminal window for live logs."
