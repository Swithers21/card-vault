#!/usr/bin/env python3
"""A one-off check (development only): which TCGplayer picture sizes there are, and how big each is."""
import json, sys, urllib.request
cat = json.load(open(sys.argv[1]))
c = cat["cards"]
ids = [c["id"][r] for r in range(len(c["id"])) if not c["kind"][r] & 4 and c["kind"][r] & 3 == 0][::4000][:6]
for pid in ids:
    out = []
    for size in ("200w", "400w", "in_200x200", "in_400x400", "in_600x600", "in_1000x1000", "in_2000x2000"):
        try:
            with urllib.request.urlopen(urllib.request.Request("https://tcgplayer-cdn.tcgplayer.com/product/%d_%s.jpg" % (pid, size), headers={"User-Agent": "CardVault/1.0"}), timeout=20) as r:
                b = r.read()
                w = h = 0
                i = 2
                while i < len(b) - 9:   # (the picture's size, from its JPEG header)
                    if b[i] == 0xFF and b[i + 1] in (0xC0, 0xC1, 0xC2):
                        h, w = int.from_bytes(b[i + 5:i + 7], "big"), int.from_bytes(b[i + 7:i + 9], "big"); break
                    i += 2 + int.from_bytes(b[i + 2:i + 4], "big") if b[i] == 0xFF else 1
                out.append("%s %dx%d %dKB" % (size, w, h, len(b) // 1024))
        except Exception as e:
            out.append("%s none (%s)" % (size, str(e)[:30]))
    print(pid, " | ".join(out))
