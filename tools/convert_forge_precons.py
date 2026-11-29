#!/usr/bin/env python3
"""One-time conversion of Forge's preconstructed deck lists (.dck files, plain card lists) into the static JSON the
browser app serves from web/data/precons/. Run: tools/convert_forge_precons.py <forge res/quest dir>.

Output: web/data/precons/index.json (id, name, format, group) and one JSON per deck:
{"name", "commanders": [{"name","set","count"}], "main": [...], "sideboard": [...]}"""
import json, os, re, sys

src = sys.argv[1] if len(sys.argv) > 1 else "vendor/forge/res/quest"
out = os.path.join(os.path.dirname(__file__), "..", "web", "data", "precons")
YEAR_SET = re.compile(r"^(.*?)\s*\[([^\]]+)\]\s*\[(\d{4})\]$")

def display(n):
    m = YEAR_SET.match(n)
    return f"{m.group(1)} ({m.group(2)}, {m.group(3)})" if m else n

def parse(path):
    sections, cur, meta = {}, None, {}
    for line in open(path, encoding="utf-8", errors="replace"):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("[") and line.endswith("]"):
            cur = line[1:-1].lower()
            continue
        if cur == "metadata":
            if "=" in line:
                k, v = line.split("=", 1)
                meta[k.strip().lower()] = v.strip()
            continue
        m = re.match(r"^(\d+)\s+(.+)$", line)
        if not m or cur is None:
            continue
        parts = m.group(2).split("|")
        # a trailing "+" marks a foil in Forge deck files
        card = {"name": parts[0].strip().rstrip("+").strip(), "count": int(m.group(1))}
        if len(parts) > 1 and parts[1].strip():
            card["set"] = parts[1].strip()
        # (a third field is Forge's art variant, not a collector number)
        sections.setdefault(cur, []).append(card)
    return meta, sections

index = []
for kind, sub in (("commander", "commanderprecons"), ("constructed", "precons")):
    d = os.path.join(src, sub)
    os.makedirs(os.path.join(out, kind), exist_ok=True)
    for f in sorted(os.listdir(d)):
        if not f.endswith(".dck"):
            continue
        stem = f[:-4]
        meta, s = parse(os.path.join(d, f))
        deck = {"name": display(meta.get("name") or stem), "commanders": s.get("commander", []),
                "main": s.get("main", []), "sideboard": s.get("sideboard", [])}
        if not deck["main"]:
            continue
        with open(os.path.join(out, kind, stem + ".json"), "w", encoding="utf-8") as fh:
            json.dump(deck, fh, ensure_ascii=False, separators=(",", ":"))
        index.append({"id": f"precon:{kind}/{stem}", "name": deck["name"], "format": kind,
                      "group": "Commander precons" if kind == "commander" else "Precons"})
with open(os.path.join(out, "index.json"), "w", encoding="utf-8") as fh:
    json.dump(index, fh, ensure_ascii=False, separators=(",", ":"))
print(len(index), "decks")
