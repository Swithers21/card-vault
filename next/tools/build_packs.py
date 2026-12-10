#!/usr/bin/env python3
"""What's in each set's packs, boxes and decks, for the new Card Vault's openings, from card_scans.py's
card-scans/sets.json (read from each set's Yugipedia page, a few sets a night).

Writes packs.json next to catalog.json, in the new app's shape:

  {"format": 1, "sets": {set name: [cards in a pack, packs in a box, cards in a deck, decks]}}   (0: not known)

only for the sets with something known, and puts a "packs" stamp in version.json, so the app knows to fetch it. When
you open a box, the app starts from its set's numbers (you can change them): how many packs are in it, and how many
cards make a pack (or a deck), so it moves on to the next pack by itself.

Usage: python build_packs.py path/to/card-scans/sets.json out_dir
"""
import hashlib
import json
import os
import sys

FORMAT = 1
RANGES = (("pack", 1, 20), ("box", 2, 60), ("deck", 20, 80), ("decks", 1, 6))


def build(sets_json):
    out = {}
    for name, v in ((sets_json or {}).get("sets") or {}).items():
        if not isinstance(v, dict) or not str(name).strip():
            continue
        row = []
        for key, lo, hi in RANGES:
            n = v.get(key)
            row.append(n if isinstance(n, int) and not isinstance(n, bool) and lo <= n <= hi else 0)
        if any(row[:3]):
            out[str(name)] = row
    return {"format": FORMAT, "sets": out}


def write(out_dir, data):
    text = json.dumps(data, separators=(",", ":"), sort_keys=True, ensure_ascii=False)
    path = os.path.join(out_dir, "packs.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    stamp = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    vpath = os.path.join(out_dir, "version.json")
    with open(vpath, encoding="utf-8") as f:
        version = json.load(f)
    version["packs"] = stamp
    with open(vpath + ".tmp", "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    os.replace(vpath + ".tmp", vpath)
    return stamp


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    if not os.path.exists(os.path.join(argv[2], "version.json")):
        print("No card data in %s to go with (build_data.py first): what's in the packs waits." % argv[2])
        return 1
    try:
        with open(argv[1], encoding="utf-8") as f:
            sets_json = json.load(f)
    except (OSError, ValueError):
        print("No %s yet: no pack sizes." % argv[1])
        return 1
    data = build(sets_json)
    stamp = write(argv[2], data)
    rows = data["sets"].values()
    print("New Card Vault pack sizes: %d sets (%d with cards per pack, %d with packs per box, %d with a deck's size) (%s)"
          % (len(data["sets"]), sum(1 for r in rows if r[0]), sum(1 for r in rows if r[1]), sum(1 for r in rows if r[2]), stamp))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
