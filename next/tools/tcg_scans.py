#!/usr/bin/env python3
"""Exact pictures of the printings TCGplayer has no photo of, for the new Card Vault: Yugipedia's scan of each English
print (the same card number, the same rarity) - a set's tokens, Winner's Pack cards, 2020 reprints, promos.

The daily workflow runs this before it builds the new app's card data. For each TCGplayer product with no photo (not a
sealed one), it finds the set's gallery on Yugipedia ("Set Card Galleries:Chaos Origins (TCG-EN-1E)"), picks that
print's scan the way card_scans.py does for Japanese cards (card_scans.best_file), and keeps a small copy as
card-scans-en/<TCGplayer product id>.jpg. build_data.py marks those products, and the app shows the scan.

Yugipedia asks for at most one request a second and for sites to keep their own copy of the pictures they use, so that
is what this does (card_scans.Web paces the requests): the folder is kept between runs and a picture is never downloaded
twice; a print Yugipedia has no scan of is looked for again after two weeks; a few hundred a run, newest sets first,
until all are done. A product TCGplayer has since photographed loses its scan.

    python next/tools/tcg_scans.py      (CARDVAULT_EN_SCANS_MAX pictures at most, CARDVAULT_EN_SCANS_MINUTES minutes)
"""
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, ROOT)
import card_scans as cs  # noqa: E402

TCG_FILE = os.environ.get("CARDVAULT_TCG_DATA", os.path.join(ROOT, "tcgplayer-data.js"))
OUT_DIR = os.environ.get("CARDVAULT_EN_SCANS_DIR", os.path.join(ROOT, "card-scans-en"))
MAX_DOWNLOADS = int(os.environ.get("CARDVAULT_EN_SCANS_MAX", "500"))
MAX_MINUTES = float(os.environ.get("CARDVAULT_EN_SCANS_MINUTES", "10"))
WIDTH = 360                 # pixels wide: big enough for a card's page and up close, small enough to keep (about 30 KB)
RETRY_MISSES_DAYS = 14
# English prints' lists on Yugipedia, newest naming first: "Set Card Lists:Chaos Origins (TCG-EN)", older sets' "(TCG-NA)"
LIST_TAG = re.compile(r"^Set Card Lists:(.+) \(TCG-(EN|NA|EU)\)$")
EDITIONS = ["1E", "UE", "LE"]


def read_tcg(path=TCG_FILE):
    with open(path, "r", encoding="utf-8") as handle:
        text = handle.read()
    return cs.window_value(text[text.index("=", text.index("window.TCG_DATA")) + 1:])


def no_photo(data):
    """{product id: (set date, number, name, rarity, set name)} for TCGplayer's products with no photo that are cards."""
    groups, rar, out = data["groups"], data.get("rarities") or [], {}
    for row in data["products"]:
        if len(row) < 8 or row[7] != 1 or (len(row) > 6 and row[6] == 1):
            continue
        number = str(row[3] or "").strip().upper()
        if not re.fullmatch(r"[A-Z0-9]+-[A-Z0-9]+", number):
            continue
        rarity = rar[row[4]] if isinstance(row[4], int) and 0 <= row[4] < len(rar) else str(row[4] or "")
        g = groups[row[1]]
        out[str(row[0])] = (str(g[3] or ""), number, str(row[2] or ""), rarity, str(g[1] or ""))
    return out


def targets(products, idx):
    """The products to look for this run: not kept already, not missed lately; the newest sets first."""
    todo = []
    for pid, (day, number, name, rarity, set_name) in products.items():
        if pid in idx["scans"]:
            continue
        missed = idx["miss"].get(pid)
        if missed and cs.days_since(missed) < RETRY_MISSES_DAYS:
            continue
        todo.append((day, pid, number, name, rarity))
    todo.sort(key=lambda t: (t[0], t[1]), reverse=True)
    return todo


def gallery_titles(web, number):
    """The gallery pages of the English set a card number is in, and its region in file names ("EN", or older sets'
    "NA"/"EU"): the list page "Set Card Lists:X (TCG-EN)" has galleries "Set Card Galleries:X (TCG-EN-1E)" (-UE, -LE)."""
    j = web.api(action="ask", query="[[Card number::%s]]|?Card number|limit=20" % number)
    results = (j.get("query") or {}).get("results") or {}
    lists = []
    for key, row in (results.items() if isinstance(results, dict) else enumerate(results)):
        title = str((row or {}).get("fulltext") or (key if isinstance(key, str) else "")).split("#", 1)[0].strip()
        m = LIST_TAG.match(title)
        if m and (m.group(1), m.group(2)) not in lists:
            lists.append((m.group(1), m.group(2)))
    if not lists:
        return [], ""
    name, region = lists[0]
    wanted = ["Set Card Galleries:%s (TCG-%s-%s)" % (name, region, e) for e in EDITIONS] + ["Set Card Galleries:%s (TCG-%s)" % (name, region)]
    # (which of them there are: one request)
    j = web.api(action="query", prop="info", titles="|".join(wanted))
    there = {p.get("title") for p in (j.get("query") or {}).get("pages") or [] if not p.get("missing") and not p.get("invalid")}
    return [t for t in wanted if t in there], ("EN" if region == "EN" else region)


def run(tcg_file=TCG_FILE, out_dir=OUT_DIR, max_downloads=MAX_DOWNLOADS, minutes=MAX_MINUTES):
    if not os.path.isfile(tcg_file):
        cs.say("No tcgplayer-data.js yet: nothing to do.")
        return 0
    cs.WIDTH = WIDTH
    os.makedirs(out_dir, exist_ok=True)
    products = no_photo(read_tcg(tcg_file))
    idx = cs.read_index(out_dir)
    # (a product TCGplayer has photographed since: its scan isn't needed)
    idx["scans"] = {k: v for k, v in idx["scans"].items() if k in products}
    idx["miss"] = {k: v for k, v in idx["miss"].items() if k in products}
    todo = targets(products, idx)
    web = cs.Web(time.time() + minutes * 60)
    galleries, by_set = {}, {}
    got = missed = 0
    stopped = ""
    plan = []    # (product id, Yugipedia file)

    def read(titles, region):
        files, names = [], {}
        for t in titles:
            if t not in galleries:
                galleries[t] = cs.read_gallery(web, t)
            files.extend(galleries[t][0])
            names.update(galleries[t][1])
        return files, names, region

    def files_for(number, own=False):
        """A card number's set's scans and {number: Yugipedia's name}, read once a run; the galleries' titles kept for two
        months. By the number's set code ("CORI"), or (own) by the number itself: a token's "TKN5" is in many sets."""
        key = number if own else number.split("-")[0]
        if key in by_set:
            return by_set[key]
        known = idx["sets"].get("en:" + key) or {}
        if known.get("g") is not None and cs.days_since(known.get("t")) < 60:
            titles, region = known["g"], known.get("r") or "EN"
        else:
            titles, region = gallery_titles(web, number)
            idx["sets"]["en:" + key] = {"g": titles, "r": region, "t": cs.today()}
        by_set[key] = read(titles, region)
        if not own and number not in by_set:
            by_set[number] = by_set[key]      # (looked up by this very number: no need to ask again for it)
        return by_set[key]

    def scan_of(number, name, rarity):
        """This print's scan: the same card number's set, the same rarity (None when Yugipedia has none)."""
        codes, _ = cs.wanted(rarity)

        def pick(files, names, region):
            f = cs.best_file(files, names.get(number) or name, region, rarity)
            return f if f and f["set"] == number.split("-")[0] and (not codes or f["rarity"] in codes) else None
        f = pick(*files_for(number))
        # (not in the galleries of the set the code was first seen in: the number's own set)
        return f or pick(*files_for(number, own=True))

    def fetch(plan):
        n = 0
        urls = cs.thumb_urls(web, sorted({f for _, f in plan}))
        done = {}
        for pid, f in plan:
            url = urls.get(f)
            if not url:
                idx["miss"][pid] = cs.today()
                continue
            if f not in done:
                try:
                    done[f] = cs.download(web, url, out_dir, pid)
                except IOError:
                    if web.streak >= cs.BLOCKED_AFTER:
                        raise cs.Blocked("Yugipedia: %d failures in a row" % web.streak)
                    continue
                if done[f]:
                    n += 1
            if done[f]:
                idx["scans"][pid] = {"f": done[f], "src": f, "t": cs.today()}
                idx["miss"].pop(pid, None)
            else:
                idx["miss"][pid] = cs.today()
        return n

    try:
        for day, pid, number, name, rarity in todo:
            if len(plan) + got >= max_downloads or web.time_left() < 60:
                stopped = "the rest wait for the next run"
                break
            f = scan_of(number, name, rarity)
            if not f:
                idx["miss"][pid] = cs.today()
                missed += 1
                continue
            kept = next((v for v in idx["scans"].values() if v.get("src") == f["file"]), None)
            if kept:
                idx["scans"][pid] = {"f": kept["f"], "src": f["file"], "t": cs.today()}
                continue
            plan.append((pid, f["file"]))
            if len(plan) >= 50:
                got += fetch(plan)
                plan = []
                cs.write_index(out_dir, idx)
        if plan:
            got += fetch(plan)
    except cs.Blocked as err:
        stopped = str(err) + "; the rest wait for the next run"
    except (IOError, ValueError) as err:
        stopped = "Yugipedia didn't answer (%s); the rest wait for the next run" % err
    cs.write_index(out_dir, idx)
    removed = cs.tidy_folder(out_dir, idx)
    cs.say("English card scans: %d new, %d with no scan on Yugipedia yet, %d kept for %d products with no TCGplayer photo, %d still to look for%s%s. %d requests."
           % (got, missed, len(idx["scans"]), len(products), max(0, len(todo) - got - missed),
              ", %d unused removed" % removed if removed else "", "; " + stopped if stopped else "", web.requests))
    return 0


def kept_ids(out_dir=OUT_DIR):
    """The products with a scan kept (for build_data.py): {product id}."""
    idx = cs.read_index(out_dir)
    return {int(k) for k in idx["scans"] if str(k).isdigit()}


if __name__ == "__main__":
    try:
        sys.exit(run())
    except KeyboardInterrupt:
        sys.exit(1)
