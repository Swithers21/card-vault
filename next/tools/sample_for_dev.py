#!/usr/bin/env python3
"""For building the new Card Vault only (not the website): a few sets' card pictures, so the app can be looked at
with real cards where TCGplayer's picture server isn't reachable. Usage: python sample_for_dev.py data_dir out_dir"""
import json
import os
import sys
import time
import urllib.request

CODES = ["CORI", "BETB", "LOB", "RA03", "ENSP1"]   # (Chaos Origins, Beyond the Brave, Legend of Blue Eyes, Quarter Century Bonanza, a promo)
NEWEST = 2                                          # and the newest sets


def main(data_dir, out_dir):
    cat = json.load(open(os.path.join(data_dir, "catalog.json"), encoding="utf-8"))
    sets = cat["sets"]
    want = {i for i, s in enumerate(sets) if s[2] in CODES} | set(range(NEWEST))
    print("Sets:", [sets[i][1] for i in sorted(want)])
    c = cat["cards"]
    ids = [c["id"][k] for k in range(len(c["id"])) if c["set"][k] in want]
    os.makedirs(out_dir, exist_ok=True)
    got = 0
    for n, pid in enumerate(ids):
        for size in (["200w", "in_1000x1000"] if n < 40 else ["200w"]):
            dest = os.path.join(out_dir, "%d_%s.jpg" % (pid, size))
            if os.path.exists(dest):
                continue
            url = "https://tcgplayer-cdn.tcgplayer.com/product/%d_%s.jpg" % (pid, size)
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "CardVault-dev-sample/1 (github.com/Swithers21/card-vault)"})
                with urllib.request.urlopen(req, timeout=20) as r:
                    open(dest, "wb").write(r.read())
                got += 1
            except Exception as e:
                print("skip", pid, size, e)
            time.sleep(0.05)
    print("pictures:", got, "of", len(ids))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
