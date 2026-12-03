#!/usr/bin/env python3
"""A one-off check (development only): which TCGplayer picture sizes exist for a sample of products. Writes probe.json."""
import json, random, sys, time, urllib.request, urllib.error
cat = json.load(open(sys.argv[1]))
out_file = sys.argv[2]
c, S, N = cat["cards"], cat["sets"], cat["names"]
random.seed(7)
rows = list(range(len(c["id"])))
photo = [r for r in rows if not c["kind"][r] & 4 and c["kind"][r] & 3 != 1]
nophoto = [r for r in rows if c["kind"][r] & 4]
recent = [r for r in photo if (S[c["set"][r]][3] or "") >= "2025-06-01"]
pick = random.sample(photo, 160) + random.sample(recent, 100) + random.sample(nophoto, 40)
SIZES = ["200w", "in_400x400", "in_1000x1000"]
def ok(pid, size):
    req = urllib.request.Request("https://tcgplayer-cdn.tcgplayer.com/product/%d_%s.jpg" % (pid, size), headers={"User-Agent": "CardVault/1.0 (personal collection tracker; one-off check)"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status == 200 and len(r.read(64)) > 0
    except Exception:
        return False
res = []
for r in pick:
    pid = c["id"][r]
    got = {s: ok(pid, s) for s in SIZES}
    res.append({"id": pid, "flag": "nophoto" if c["kind"][r] & 4 else "photo", "set": S[c["set"][r]][1], "date": S[c["set"][r]][3], "name": N[c["name"][r]], **got})
    time.sleep(0.12)
summary = {}
for grp in ("photo", "nophoto"):
    g = [x for x in res if x["flag"] == grp]
    summary[grp] = {"n": len(g), **{s: sum(x[s] for x in g) for s in SIZES},
                    "200w_missing_but_400": sum(1 for x in g if not x["200w"] and x["in_400x400"]),
                    "none": sum(1 for x in g if not any(x[s] for s in SIZES))}
print(json.dumps(summary, indent=1))
json.dump({"summary": summary, "results": res}, open(out_file, "w"), indent=0)
