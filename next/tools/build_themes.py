#!/usr/bin/env python3
"""Which cards belong to which archetype, for the new Card Vault's deck builder, from card_themes.py's card-themes.js
(read from YGOPRODeck once a week).

Writes themes.json next to catalog.json:

  {"format": 1, "terms": [archetypes and names], "cards": [[name, archetype (term or -1), [terms its text quotes],
   [terms it's treated as], kind (m, e Extra Deck, s, t)]], "texts": {name: its text}}

and puts a "themes" stamp in version.json. The deck builder loads it only when you build with Claude: it sends Claude
your cards of the archetypes you're building around (and the cards that support them) rather than your whole
collection, and the text of only the cards newer than Claude knows.

Usage: python build_themes.py path/to/card-themes.js out_dir
"""
import hashlib
import json
import os
import sys

FORMAT = 1


def read_js(path):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    start, end = text.index("{"), text.rindex("}")
    return json.loads(text[start:end + 1])


def build(themes):
    terms = [str(t) for t in themes.get("terms") or []]
    cards = []
    for row in themes.get("cards") or []:
        if isinstance(row, list) and len(row) >= 5 and str(row[0]).strip():
            cards.append([str(row[0]), row[1] if isinstance(row[1], int) else -1, [i for i in row[2] if isinstance(i, int)],
                          [i for i in row[3] if isinstance(i, int)], str(row[4] or "m")])
    texts = {str(k): str(v)[:1500] for k, v in (themes.get("texts") or {}).items() if str(k).strip() and str(v).strip()}
    return {"format": FORMAT, "terms": terms, "cards": cards, "texts": texts}


def write(out_dir, data):
    text = json.dumps(data, separators=(",", ":"), sort_keys=True, ensure_ascii=False)
    path = os.path.join(out_dir, "themes.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    stamp = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    vpath = os.path.join(out_dir, "version.json")
    with open(vpath, encoding="utf-8") as f:
        version = json.load(f)
    version["themes"] = stamp
    with open(vpath + ".tmp", "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    os.replace(vpath + ".tmp", vpath)
    return stamp


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    if not os.path.exists(os.path.join(argv[2], "version.json")):
        print("No card data in %s to go with (build_data.py first): the archetypes wait." % argv[2])
        return 1
    try:
        themes = read_js(argv[1])
    except (OSError, ValueError):
        print("No %s yet: no archetypes for the deck builder." % argv[1])
        return 1
    data = build(themes)
    if not data["cards"]:
        print("%s has no cards: the deck builder's archetypes wait." % argv[1])
        return 1
    stamp = write(argv[2], data)
    print("New Card Vault archetypes: %d cards, %d with their text (newer than Claude knows) (%s)" % (len(data["cards"]), len(data["texts"]), stamp))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
