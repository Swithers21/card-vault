#!/usr/bin/env python3
"""The Forbidden & Limited lists for the new Card Vault's deck builder, from banlist.py's banlist.json (read from
YGOPRODeck each night).

Writes banlist.json next to catalog.json, in the new app's shape:

  {"format": 1, "checked": when banlist.py last read them,
   "tcg": {card name: copies allowed (0 Forbidden, 1 Limited, 2 Semi-Limited)}, "ocg": {...}}

and puts a "banlist" stamp in version.json, so the app knows to fetch it. The deck builder (yours, and Claude's) never
puts more copies of a card in a deck for today's formats than the list allows. A list that isn't there (banlist.py
couldn't read it yet) writes nothing, so the app never takes an empty list to mean nothing is limited.

Usage: python build_banlist.py path/to/banlist.json out_dir
"""
import hashlib
import json
import os
import sys

FORMAT = 1
COPIES = {"Forbidden": 0, "Limited": 1, "Semi-Limited": 2}


def build(src):
    lists = (src or {}).get("lists") or {}
    out = {"format": FORMAT, "checked": str((src or {}).get("checked") or ""), "tcg": {}, "ocg": {}}
    for which in ("tcg", "ocg"):
        for name, status in (lists.get(which) or {}).items():
            n = COPIES.get(status)
            if n is not None and str(name).strip():
                out[which][str(name).strip()] = n
    return out


def write(out_dir, data):
    text = json.dumps(data, separators=(",", ":"), sort_keys=True, ensure_ascii=False)
    path = os.path.join(out_dir, "banlist.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    stamp = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    vpath = os.path.join(out_dir, "version.json")
    with open(vpath, encoding="utf-8") as f:
        version = json.load(f)
    version["banlist"] = stamp
    with open(vpath + ".tmp", "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    os.replace(vpath + ".tmp", vpath)
    return stamp


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    if not os.path.exists(os.path.join(argv[2], "version.json")):
        print("No card data in %s to go with (build_data.py first): the ban list waits." % argv[2])
        return 1
    try:
        with open(argv[1], encoding="utf-8") as f:
            src = json.load(f)
    except (OSError, ValueError):
        print("No %s yet: no ban list for the deck builder." % argv[1])
        return 1
    data = build(src)
    if not data["tcg"]:
        print("The TCG ban list wasn't read yet: the deck builder's waits.")
        return 1
    stamp = write(argv[2], data)
    print("New Card Vault ban list: %d TCG cards, %d OCG cards on it (%s)" % (len(data["tcg"]), len(data["ocg"]), stamp))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
