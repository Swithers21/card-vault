#!/usr/bin/env python3
"""A one-off check (development only): how many of the printings TCGplayer has no photo of YGOPRODeck has, by card number."""
import json, re, sys, urllib.request
cat = json.load(open(sys.argv[1]))
UA = {"User-Agent": "CardVault/1.0 (personal Yu-Gi-Oh! collection tracker; one-off check)"}
with urllib.request.urlopen(urllib.request.Request("https://db.ygoprodeck.com/api/v7/cardinfo.php?tcgplayer_data=no", headers=UA), timeout=120) as r:
    db = json.load(r)["data"]
by_code = {}
for card in db:
    for s in card.get("card_sets") or []:
        by_code.setdefault(str(s.get("set_code") or "").upper(), []).append((card["name"], s.get("set_rarity"), [i["id"] for i in card.get("card_images") or []], card.get("type")))
print("YGOPRODeck cards:", len(db), "set codes:", len(by_code))
c, N, S = cat["cards"], cat["names"], cat["sets"]
TOK = re.compile(r"^(?:art )?token\s*(?::|\(|$)|\btoken(?:\s*\([^()]*\))*$|field center", re.I)
groups = {"token": [0, 0], "card": [0, 0]}
missing, found = [], []
for r in range(len(c["id"])):
    if not c["kind"][r] & 4 or c["kind"][r] & 3 == 1:
        continue
    nm, num = N[c["name"][r]], str(c["num"][r] or "").upper()
    g = "token" if TOK.search(nm) or num.startswith("TKN") else "card"
    groups[g][1] += 1
    hit = by_code.get(num)
    if hit:
        groups[g][0] += 1
        if len(found) < 25: found.append((num, nm[:40], hit[0][0][:40], hit[0][1], hit[0][2][:3], len(hit)))
    elif len(missing) < 40:
        missing.append((num, nm[:45], S[c["set"][r]][1][:30]))
print(json.dumps(groups))
for f in found: print("found", f)
for m in missing: print("missing", m)
for code in ("TKN5-EN047", "TKN5-EN052", "GLVI-EN001", "BLOD-EN001", "UP02-EN050"):
    print(code, by_code.get(code))
