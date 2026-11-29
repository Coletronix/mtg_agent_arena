#!/usr/bin/env python3
"""A scripted agent that plays legal-but-random moves through the HTTP API.

Useful for testing the server end to end and as a reference client:

    python3 agents/random_agent.py --server http://localhost:8642 --game <game_id> [--seat 1] [--name bot]

(the server is an arena bridge connected to the host's browser, or the Node test host: node tests/http_host.mjs)

Only the Python standard library is used.
"""
import argparse
import json
import random
import sys
import time
import urllib.error
import urllib.request


class Client:
    def __init__(self, server):
        self.server = server.rstrip("/")
        self.token = None

    def call(self, method, path, body=None, timeout=150):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.server + path, data=data, method=method)
        req.add_header("Content-Type", "application/json")
        if self.token:
            req.add_header("Authorization", "Bearer " + self.token)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")


def answer(decision, rng, aggression):
    t = decision["type"]
    did = decision["id"]
    if t == "priority":
        opts = [o for o in decision["options"] if o["id"] != "pass"]
        lands = [o for o in opts if o.get("kind") == "play_land"]
        if lands:
            return {"decision_id": did, "choice": lands[0]["id"]}
        if opts and rng.random() < 0.8:
            return {"decision_id": did, "choice": rng.choice(opts)["id"]}
        return {"decision_id": did, "choice": "pass"}
    if t == "choose":
        opts = decision["options"]
        ents = [o for o in opts if o["id"] not in ("ok", "cancel")]
        buttons = [o for o in opts if o["id"] in ("ok", "cancel")]
        lo, hi = decision.get("min", 1), decision.get("max", 1)
        if ents and (lo > 0 or not buttons or rng.random() < 0.6):
            n = rng.randint(max(lo, 1 if not buttons else lo), max(lo, min(hi, len(ents)))) if hi > 0 else 0
            n = max(n, lo)
            if n == 0 and buttons:
                return {"decision_id": did, "choices": [buttons[0]["id"]]}
            return {"decision_id": did, "choices": [o["id"] for o in rng.sample(ents, min(n, len(ents)))]}
        if buttons:
            ok = [b for b in buttons if b["id"] == "ok"]
            return {"decision_id": did, "choices": [(ok or buttons)[0]["id"]]}
        return {"decision_id": did, "choices": []}
    if t == "number":
        lo = decision.get("min", 0)
        hi = decision.get("max")
        hi = lo + 3 if hi is None else hi
        return {"decision_id": did, "number": rng.randint(lo, hi)}
    if t == "declare_attackers":
        attacks = []
        for a in decision["attackers"]:
            if a.get("can_attack") and rng.random() < aggression:
                attacks.append({"attacker": a["id"], "defender": rng.choice(a["can_attack"])})
        return {"decision_id": did, "attacks": attacks}
    if t == "declare_blockers":
        blocks = []
        for b in decision["blockers"]:
            if b.get("can_block") and rng.random() < 0.35:
                blocks.append({"blocker": b["id"], "attacker": rng.choice(b["can_block"])})
        return {"decision_id": did, "blocks": blocks}
    if t == "assign_amounts":
        return {"decision_id": did, "auto": True}
    if t == "order":
        return {"decision_id": did, "order": [o["id"] for o in decision["options"]]}
    if t == "text":
        return {"decision_id": did, "text": ""}
    return {"decision_id": did, "choices": []}


def _name(text):
    """'Cast Lightning Bolt (c55) for {R}' -> 'Lightning Bolt'."""
    import re
    m = re.search(r"(?:Cast|Play land|Activate)\s+(.+?)\s*\(c\d+\)", text or "")
    if m:
        return m.group(1)
    return re.sub(r"\s*\(c\d+[^)]*\)", "", text or "").strip()


def explain(decision, ans):
    """A short, human-readable caption for spectators (names, not ids), as the API guide asks agents to write."""
    t = decision["type"]
    opts = {o["id"]: o for o in decision.get("options") or []}
    if t == "priority":
        o = opts.get(ans.get("choice"))
        if not o or o["id"] == "pass":
            return None
        kind = o.get("kind")
        if kind == "play_land":
            return f"Playing {_name(o['text'])} to grow my mana for bigger spells later."
        if kind == "cast_spell":
            return f"Casting {_name(o['text'])}; I have the mana for it now, so I'm using it."
        return f"Using {_name(o['text'])}'s ability while I have the chance."
    if t == "declare_attackers":
        names = {a["id"]: a["name"] for a in decision.get("attackers", [])}
        atk = [names.get(a["attacker"], "a creature") for a in ans.get("attacks", [])]
        if not atk:
            return "Holding everyone back this turn to stay safe on defence."
        return "Attacking with " + ", ".join(atk) + " to pressure their life total."
    if t == "declare_blockers":
        names = {b["id"]: b["name"] for b in decision.get("blockers", [])}
        blk = [names.get(b["blocker"], "a creature") for b in ans.get("blocks", [])]
        if not blk:
            return "Taking the hit rather than risking my creatures in a block."
        return "Blocking with " + ", ".join(blk) + " to protect my life total."
    if t == "choose":
        picked = [opts[c]["text"] for c in ans.get("choices", []) if c in opts]
        if any("Keep" in p for p in picked):
            return "Keeping this opening hand."
        if any("Mulligan" in p for p in picked):
            return "Sending this hand back for a fresh one."
        cards = [opts[c] for c in ans.get("choices", []) if c in opts and opts[c].get("card")]
        if cards:
            names = ", ".join(_name(o["text"]).split(" (")[0] for o in cards[:3])
            prompt = decision.get("prompt", "").lower()
            if "discard" in prompt:
                return f"Discarding {names}; it's the card I need least right now."
            if "target" in prompt:
                return f"Aiming at {names}."
            return f"Picking {names}."
    return None


def fallback(decision):
    """A conservative answer used after the server rejected the random one."""
    t, did = decision["type"], decision["id"]
    if t == "priority":
        return {"decision_id": did, "choice": "pass"}
    if t == "declare_attackers":
        return {"decision_id": did, "attacks": []}
    if t == "declare_blockers":
        return {"decision_id": did, "blocks": []}
    if t == "choose":
        opts = decision["options"]
        ents = [o for o in opts if o["id"] not in ("ok", "cancel")]
        lo = decision.get("min", 1)
        if ents and lo > 0:
            return {"decision_id": did, "choices": [o["id"] for o in ents[:lo]]}
        for b in ("ok", "cancel"):
            if any(o["id"] == b for o in opts):
                return {"decision_id": did, "choices": [b]}
        return {"decision_id": did, "choices": [opts[0]["id"]] if opts else []}
    if t == "number":
        return {"decision_id": did, "number": decision.get("min", 0)}
    return answer(decision, random.Random(0), 0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--server", default="http://localhost:8642")
    ap.add_argument("--game", required=True)
    ap.add_argument("--seat", type=int)
    ap.add_argument("--name", default="random-bot")
    ap.add_argument("--seed", type=int)
    ap.add_argument("--aggression", type=float, default=0.6)
    ap.add_argument("--max-decisions", type=int, default=100000)
    ap.add_argument("--verbose", action="store_true")
    ap.add_argument("--delay", type=float, default=0.0, help="seconds to wait before each answer (makes games watchable)")
    args = ap.parse_args()
    rng = random.Random(args.seed)
    c = Client(args.server)
    body = {"name": args.name}
    if args.seat is not None:
        body["seat"] = args.seat
    code, j = c.call("POST", f"/api/games/{args.game}/join", body)
    if code != 200:
        print("join failed:", code, j, file=sys.stderr)
        sys.exit(1)
    c.token = j["token"]
    print(f"[{args.name}] joined seat {j['seat']} with deck {j['deck']['name']}", flush=True)
    code, obs = c.call("GET", "/api/agent/next?wait=60")
    n = 0
    errors = 0
    while True:
        st = obs.get("status")
        if st == "game_over":
            print(f"[{args.name}] game over: {obs.get('result')}", flush=True)
            return
        if st == "error":
            print(f"[{args.name}] server error: {obs.get('error')}", flush=True)
            sys.exit(2)
        if st != "decision":
            code, obs = c.call("GET", "/api/agent/next?wait=60&compact=1")
            continue
        d = obs["decision"]
        n += 1
        if n > args.max_decisions:
            print(f"[{args.name}] reached max decisions, conceding", flush=True)
            c.call("POST", "/api/agent/concede", {})
            code, obs = c.call("POST", "/api/agent/act", {"decision_id": d["id"], "concede": True})
            return
        a = answer(d, rng, args.aggression)
        why = explain(d, a)
        if why:
            a["reasoning"] = why
        if args.delay:
            time.sleep(args.delay)
        if args.verbose:
            print(f"[{args.name}] {d['type']}: {d.get('prompt', '')[:100]!r} -> {json.dumps(a)[:200]}", flush=True)
        code, obs2 = c.call("POST", "/api/agent/act?wait=60&compact=1", a)
        if code == 400:
            errors += 1
            print(f"[{args.name}] rejected ({obs2.get('error')}); answer was {json.dumps(a)[:200]}", flush=True)
            code, obs2 = c.call("POST", "/api/agent/act?wait=60&compact=1", fallback(d))
            if code == 400:
                print(f"[{args.name}] fallback also rejected: {obs2.get('error')}", flush=True)
                time.sleep(0.5)
                code, obs2 = c.call("GET", "/api/agent/next?wait=60&compact=1")
        obs = obs2


if __name__ == "__main__":
    main()
