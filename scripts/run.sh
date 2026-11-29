#!/usr/bin/env bash
# Serve the arena's web pages. Everything else (the rules engine, the games, the AI) runs in the browser.
# Usage: scripts/run.sh [--port 3000] [--host 127.0.0.1] [--public-url URL]
#   Archidekt only lets pages at exactly http://localhost:3000 load its decks, so keep the default port for that.
#   --public-url: the address other people open for invite and player links (e.g. your LAN address or the place
#   you publish web/ to). Without it, links use the address the host's browser shows.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT=3000 HOST=127.0.0.1 PUBLIC=""
while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --host) HOST="$2"; shift 2 ;;
    --public-url) PUBLIC="${2%/}"; shift 2 ;;
    *) echo "Unknown argument $1" >&2; exit 2 ;;
  esac
done
[ -f "$ROOT/web/vendor/ironsmith/engine_bg.wasm" ] || "$ROOT/scripts/setup.sh"
if [ -n "$PUBLIC" ]; then printf '{"public_url": "%s"}\n' "$PUBLIC" > "$ROOT/web/config.json"; else printf '{}\n' > "$ROOT/web/config.json"; fi
echo "MTG Agent Arena: open http://localhost:$PORT/ in a browser (Ctrl+C to stop)."
exec python3 -m http.server "$PORT" --bind "$HOST" --directory "$ROOT/web"
