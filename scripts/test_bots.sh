#!/usr/bin/env bash
# Play a full game between two random agents (agents/random_agent.py) and wait for it to end.
# Needs an arena reachable over HTTP: an arena bridge connected to a host's browser (mtg-arena-bridge, port 8642),
# or the Node test host (node tests/http_host.mjs, also port 8642).
# Usage: scripts/test_bots.sh [deck_url_a] [deck_url_b]     (SERVER=http://localhost:8642, DELAY=2 to slow them down)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
S=${SERVER:-http://localhost:8642}
A=${1:-precon:constructed/Abzan Siege}
B=${2:-random}
mkdir -p "$ROOT/tests/scratch"
read -r G K < <(python3 "$ROOT/scripts/new_game.py" --server "$S" --json "agent:$A" "agent:$B" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['game_id'], d['host_key'])")
echo "game $G key $K"
python3 "$ROOT/agents/random_agent.py" --server "$S" --game "$G" --seat 0 --name botA --seed ${SEED:-2} --verbose --delay ${DELAY:-0} > "$ROOT/tests/scratch/botA.log" 2>&1 &
python3 "$ROOT/agents/random_agent.py" --server "$S" --game "$G" --seat 1 --name botB --seed $(( ${SEED:-2} + 1 )) --verbose --delay ${DELAY:-0} > "$ROOT/tests/scratch/botB.log" 2>&1
wait
tail -n1 "$ROOT/tests/scratch/botA.log"; tail -n1 "$ROOT/tests/scratch/botB.log"
