#!/usr/bin/env python3
"""Builds web/data/cardpool.json, the pool random decks are dealt from: every card that appears in a precon
(web/data/precons), with what the generator needs. Input: Scryfall's "Oracle Cards" bulk file (.jsonl.gz from
https://api.scryfall.com/bulk-data). Run: tools/build_cardpool.py oracle-cards.jsonl.gz

Each entry: [name, colours, colour identity, type code, mana value, flags] where type code is one of
L(and) C(reature) I(nstant) S(orcery) A(rtifact) E(nchantment) P(laneswalker) B(attle), and flags has "g" for a
legendary creature that can be a commander and "b" for a basic land."""
import glob, gzip, json, os, sys

root = os.path.join(os.path.dirname(__file__), "..")
names = set()
for f in glob.glob(os.path.join(root, "web/data/precons/*/*.json")):
    d = json.load(open(f, encoding="utf-8"))
    for s in ("main", "commanders", "sideboard"):
        for c in d[s]:
            names.add(c["name"].lower())

def tcode(t):
    for k, w in (("L", "Land"), ("C", "Creature"), ("P", "Planeswalker"), ("B", "Battle"), ("I", "Instant"), ("S", "Sorcery"), ("A", "Artifact"), ("E", "Enchantment")):
        if w in t:
            return k
    return None

out = []
with gzip.open(sys.argv[1], "rt", encoding="utf-8") as fh:
    for line in fh:
        line = line.strip().rstrip(",")
        if not line.startswith("{"):
            continue
        c = json.loads(line)
        n = c.get("name", "")
        faces = c.get("card_faces") or []
        if n.lower() not in names and not (faces and faces[0].get("name", "").lower() in names):
            continue
        if c.get("legalities", {}).get("commander") not in ("legal",) and "Basic" not in c.get("type_line", ""):
            continue
        tl = c.get("type_line") or (faces[0].get("type_line") if faces else "")
        t = tcode(tl.split("//")[0])
        if not t:
            continue
        colours = "".join(c.get("colors") or (faces[0].get("colors") if faces else []) or [])
        flags = ""
        if "Legendary" in tl and "Creature" in tl.split("//")[0]:
            flags += "g"
        if "Basic Land" in tl:
            flags += "b"
        out.append([n, colours, "".join(c.get("color_identity") or []), t, int(c.get("cmc") or 0), flags])
out.sort()
with open(os.path.join(root, "web/data/cardpool.json"), "w", encoding="utf-8") as fh:
    json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
print(len(out), "cards")
