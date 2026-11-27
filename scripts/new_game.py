#!/usr/bin/env python3
"""Create a game from the command line.
   scripts/new_game.py [--server URL] SEAT [SEAT ...]   where SEAT is  agent:<deck_url>[:name] | forge_ai:<deck_url> | human:<deck_url>
   Prints the game id, host key, viewer URL and the universal agent prompt."""
import argparse, json, sys, urllib.request
ap = argparse.ArgumentParser()
ap.add_argument("--server", default="http://localhost:8080")
ap.add_argument("--timeout", type=int, default=0)
ap.add_argument("--json", action="store_true", help="print the raw response")
ap.add_argument("seats", nargs="+")
a = ap.parse_args()
seats = []
for s in a.seats:
    ctl, _, rest = s.partition(":")
    url, name = rest, None
    if rest.count("|") == 1:
        url, name = rest.split("|")
    seats.append({"controller": ctl, "deck_url": url, **({"name": name} if name else {})})
req = urllib.request.Request(a.server + "/api/games", data=json.dumps({"seats": seats, "decision_timeout_s": a.timeout}).encode(), method="POST")
req.add_header("Content-Type", "application/json")
try:
    with urllib.request.urlopen(req, timeout=180) as r:
        g = json.loads(r.read())
except urllib.error.HTTPError as e:
    print(json.loads(e.read()).get("error"), file=sys.stderr); sys.exit(1)
if a.json:
    print(json.dumps(g)); sys.exit(0)
print(g["game_id"], g["host_key"])
print(a.server + "/#game=" + g["game_id"] + "&key=" + g["host_key"])
