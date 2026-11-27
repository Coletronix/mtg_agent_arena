#!/usr/bin/env bash
# Start a game between two random bots on a running server and wait for it to end.
# Usage: scripts/test_bots.sh [deck_url_a] [deck_url_b]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
S=${SERVER:-http://localhost:8080}
A=${1:-https://archidekt.com/decks/28316486/space_deck}
B=${2:-https://archidekt.com/decks/21319716/quandrix_unlimited_secrets_of_strixhaven}
mkdir -p "$ROOT/data/logs"
read -r G K < <(curl -s -X POST "$S/api/games" -H 'Content-Type: application/json' \
  -d "{\"seats\":[{\"deck_url\":\"$A\"},{\"deck_url\":\"$B\"}]}" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['game_id'], d['host_key'])")
echo "game $G key $K"
echo "$G $K" > "$ROOT/data/logs/lastgame"
python3 "$ROOT/agents/random_agent.py" --server "$S" --game "$G" --seat 0 --name botA --seed ${SEED:-2} --verbose --delay ${DELAY:-0} > "$ROOT/data/logs/botA.log" 2>&1 &
python3 "$ROOT/agents/random_agent.py" --server "$S" --game "$G" --seat 1 --name botB --seed $(( ${SEED:-2} + 1 )) --verbose --delay ${DELAY:-0} > "$ROOT/data/logs/botB.log" 2>&1
wait
tail -n1 "$ROOT/data/logs/botA.log"; tail -n1 "$ROOT/data/logs/botB.log"
