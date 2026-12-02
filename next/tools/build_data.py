#!/usr/bin/env python3
"""The new Card Vault's card data, from the nightly tcgplayer-data.js (update_tcgplayer_data.py).

Two files, so a phone downloads as little as possible:
  catalog.json  every Yu-Gi-Oh! printing TCGplayer sells: its set, name, card number, rarity, and whether it's a
                sealed product, a token, or has no photo yet. Changes only when TCGplayer adds or changes products.
  prices.json   today's prices, by printing (its editions: 1st Edition, Unlimited...): market, lowest listing, and
                the market price 1, 7 and 30 days ago. Changes every day.
  version.json  when both were made (a small file the app checks to know whether to fetch the others).

Both are laid out by column (one list per field, in the same order) so the app reads them quickly, in the
background, without slowing the screen.

Usage: python build_data.py path/to/tcgplayer-data.js out_dir
"""
import hashlib
import json
import os
import re
import sys

FORMAT = 1
# a sealed product's name that says it's a token, not a box of them
TOKEN = re.compile(r"\btokens?\b", re.I)
NOT_TOKEN = re.compile(r"\b(box|pack|case|tin|deck|bundle|collection|display|set of|lot)\b", re.I)


def read_tcg_data(path):
    with open(path, encoding="ascii") as f:
        text = f.read()
    if "JSON.parse(" in text:   # (how the nightly job writes it: the data as text, read with JSON.parse)
        start = text.index("JSON.parse(") + len("JSON.parse(")
        return json.loads(json.loads(text[start:text.rindex(");")]))
    start = text.index("=") + 1   # (or written out plainly, as older copies were)
    return json.loads(text[start:text.rindex(";")])


def build(data):
    groups, rarities, subtypes = data["groups"], data["rarities"], data["subtypes"]
    products = data["products"]
    # sets, in the order TCGplayer released them (newest first); unknown dates last
    order = sorted(range(len(groups)), key=lambda i: (groups[i][3] or "0000"), reverse=True)
    set_at = {g: n for n, g in enumerate(order)}
    names, name_at = [], {}
    cols = {k: [] for k in ("id", "set", "name", "num", "rar", "kind")}
    price = {"id": [], "p": []}
    counts = [[0, 0] for _ in groups]
    for row in products:
        pid, gi, name, number, ri, prices = row[0], row[1], row[2], row[3], row[4], row[5]
        sealed = len(row) > 6 and row[6] == 1
        no_photo = len(row) > 7 and row[7] == 1
        # kind: 0 a card, 1 sealed, 2 a token (an unnumbered one TCGplayer files with sealed), +4 no photo yet
        kind = 0
        if sealed:
            kind = 2 if TOKEN.search(name) and not NOT_TOKEN.search(name) else 1
        if no_photo:
            kind += 4
        if name not in name_at:
            name_at[name] = len(names)
            names.append(name)
        cols["id"].append(pid)
        cols["set"].append(set_at[gi])
        cols["name"].append(name_at[name])
        cols["num"].append(number)
        cols["rar"].append(ri)
        cols["kind"].append(kind)
        counts[gi][1 if (kind & 3) == 1 else 0] += 1
        if prices:
            # [edition, market, low, market 1, 7 and 30 days ago, ...]: kept as they are
            price["id"].append(pid)
            price["p"].append(prices)
    sets = [[groups[i][0], groups[i][1], groups[i][2], groups[i][3], counts[i][0], counts[i][1]] for i in order]
    catalog = {"format": FORMAT, "sets": sets, "rarities": rarities, "names": names, "cards": cols}
    prices = {"format": FORMAT, "generated": data.get("generated"), "history": data.get("history") or {},
              "editions": subtypes, "prices": price}
    return catalog, prices


def write(out_dir, catalog, prices):
    os.makedirs(out_dir, exist_ok=True)
    stamps = {}
    for name, obj in (("catalog", catalog), ("prices", prices)):
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        path = os.path.join(out_dir, name + ".json")
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(path + ".tmp", path)
        # (a short fingerprint: the app fetches a file again only when this changes)
        stamps[name] = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    version = {"format": FORMAT, "generated": prices.get("generated"), "catalog": stamps["catalog"], "prices": stamps["prices"]}
    with open(os.path.join(out_dir, "version.json"), "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    return version


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    catalog, prices = build(read_tcg_data(argv[1]))
    v = write(argv[2], catalog, prices)
    n = len(catalog["cards"]["id"])
    print("New Card Vault data: %d printings in %d sets, %d priced (%s)" % (n, len(catalog["sets"]), len(prices["prices"]["id"]), v))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
