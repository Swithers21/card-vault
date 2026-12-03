"""Exact pictures of the printings TCGplayer has no photo of (next/tools/tcg_scans.py): Yugipedia's scan of each English
print, kept as card-scans-en/<product id>.jpg; build_data.py marks those products. Run against a pretend Yugipedia
shaped like the real one (the ask query naming a set's list page, which gallery pages there are, a gallery's files and
wiki text, file addresses, the pictures).  Run: python -m unittest discover -s next/tests
"""
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "tools"))
sys.path.insert(0, os.path.join(HERE, "..", ".."))
import tcg_scans  # noqa: E402
import card_scans as cs  # noqa: E402
import build_data  # noqa: E402

try:
    from PIL import Image
except ImportError:
    Image = None

RARITIES = ["Common", "Super Rare", "Ultra Rare", "Secret Rare", ""]
GROUPS = [[1, "Chaos Origins", "CORI", "2026-07-03"], [2, "Beyond the Brave", "BETB", "2026-10-09"], [3, "Legend of Blue Eyes White Dragon", "LOB", "2002-03-08"]]
# (id, set, name, number, rarity, prices, sealed, no TCGplayer photo)
PRODUCTS = [
    [702468, 0, "Token: Yugi", "TKN5-EN047", 1, [], 0, 1],
    [702469, 0, 'Token: Aporia and "Meklord Astro Mekanikle"', "TKN5-EN048", 1, [], 0, 1],
    [702470, 0, 'Token: Kite and "Number 62: Galaxy-Eyes Prime Photon Dragon"', "TKN5-EN049", 1, [], 0, 1],   # (no scan on Yugipedia)
    [702500, 0, "Griffoh", "CORI-ENSP1", 3, [], 0, 1],
    [719900, 1, 'Token: Joey and "Red-Eyes Black Dragon"', "TKN5-EN052", 1, [], 0, 1],                        # (another set's TKN5 token)
    [1001, 2, "Blue-Eyes White Dragon", "LOB-001", 2, [], 0, 1],                                               # (an old set: "NA" scans)
    [1002, 2, "Dark Magician", "LOB-005", 2, [], 0, 1],                    # (Yugipedia has only another rarity: not this print)
    [2000, 0, "Chaos Origins Booster Box", "", 4, [], 1, 1],               # (sealed: not looked for)
    [3000, 0, "Chaos Dragon", "CORI-EN001", 0, [], 0, 0],                  # (TCGplayer has a photo: not looked for)
]
LISTS = {"TKN5-EN047": "Chaos Origins (TCG-EN)", "TKN5-EN048": "Chaos Origins (TCG-EN)", "TKN5-EN049": "Chaos Origins (TCG-EN)",
         "CORI-ENSP1": "Chaos Origins (TCG-EN)", "TKN5-EN052": "Beyond the Brave (TCG-EN)",
         "LOB-001": "Legend of Blue Eyes White Dragon (TCG-NA)", "LOB-005": "Legend of Blue Eyes White Dragon (TCG-NA)"}
GALLERIES = {
    "Set Card Galleries:Chaos Origins (TCG-EN-1E)": (
        ["TokenYugi-TKN5-EN-SR-1E.png", "TokenAporia-TKN5-EN-SR-1E.png", "Griffoh-CORI-EN-ScR-1E.png", "Griffoh-CORI-EN-ScR-1E-VG.png"],
        "{{Set gallery|\nTKN5-EN047; Token (Yugi); Super Rare\nTKN5-EN048; Token (Aporia); Super Rare\nTKN5-EN049; Token (Kite); Super Rare\nCORI-ENSP1; Griffoh; Secret Rare\n}}"),
    "Set Card Galleries:Beyond the Brave (TCG-EN-1E)": (["TokenJoey-TKN5-EN-SR-1E.png"], "TKN5-EN052; Token (Joey); Super Rare"),
    "Set Card Galleries:Legend of Blue Eyes White Dragon (TCG-NA-UE)": (
        ["BlueEyesWhiteDragon-LOB-NA-UR-UE.png", "DarkMagician-LOB-NA-SR-UE.png"], "LOB-001; Blue-Eyes White Dragon; Ultra Rare\nLOB-005; Dark Magician; Ultra Rare"),
}


def png():
    if Image is None:
        return b"\x89PNG\r\n\x1a\n" + b"0" * 64
    b = io.BytesIO()
    Image.new("RGBA", (421, 614), (40, 90, 200, 255)).save(b, "PNG")
    return b.getvalue()


class FakeYugipedia:
    def __init__(self):
        self.calls, self.down, self.pictures = [], False, 0

    def asks(self):
        return [c for c in self.calls if "action=ask" in c]

    def fetch(self, web, url, pause, accept="application/json", limit=0):
        web.requests += 1
        self.calls.append(url)
        if self.down:
            web.streak += 1
            raise IOError("network")
        u = urllib.parse.urlsplit(url)
        if u.netloc == "ms.yugipedia.com":
            self.pictures += 1
            return png(), "image/png"
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        if q.get("action") == "ask":
            number = q["query"].split("::")[1].split("]]")[0]
            lst = LISTS.get(number)
            res = {"Set Card Lists:" + lst + "#x": {"printouts": {}}, number + " card page": {"printouts": {}}} if lst else []
            return json.dumps({"query": {"results": res}}).encode(), "application/json"
        if q.get("prop") == "info":
            pages = [dict({"title": t}, **({} if t in GALLERIES else {"missing": True})) for t in q["titles"].split("|")]
            return json.dumps({"query": {"pages": pages}}).encode(), "application/json"
        if q.get("prop") == "images":
            files, _ = GALLERIES.get(q["titles"], ([], ""))
            return json.dumps({"query": {"pages": [{"title": q["titles"], "images": [{"title": "File:" + f} for f in files]}]}}).encode(), "application/json"
        if q.get("prop") == "revisions":
            _, text = GALLERIES.get(q["titles"], ([], ""))
            return json.dumps({"query": {"pages": [{"title": q["titles"], "revisions": [{"slots": {"main": {"content": text}}}]}]}}).encode(), "application/json"
        if q.get("prop") == "imageinfo":
            ts = q["titles"].split("|")
            return json.dumps({"query": {"pages": [{"title": t, "imageinfo": [{"thumburl": "https://ms.yugipedia.com/thumb/" + t[5:] + "/360px-x.png"}]} for t in ts]}}).encode(), "application/json"
        raise AssertionError("unexpected request " + url)


class Scans(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)
        self.tcg = os.path.join(self.dir, "tcgplayer-data.js")
        self.out = os.path.join(self.dir, "card-scans-en")
        self.data(PRODUCTS)
        self.yp = FakeYugipedia()
        real = cs.Web.fetch
        cs.Web.fetch = lambda web, url, pause, accept="application/json", limit=3_000_000: self.yp.fetch(web, url, pause, accept, limit)
        self.addCleanup(setattr, cs.Web, "fetch", real)
        self.said = []
        real_say = cs.say
        cs.say = self.said.append
        self.addCleanup(setattr, cs, "say", real_say)

    def data(self, products):
        d = {"format": 4, "groups": GROUPS, "rarities": RARITIES, "subtypes": ["1st Edition"], "products": products}
        with open(self.tcg, "w", encoding="utf-8") as f:
            f.write("window.TCG_DATA = " + json.dumps(d) + ";")

    def run_job(self, **kw):
        return tcg_scans.run(tcg_file=self.tcg, out_dir=self.out, minutes=5, **kw)

    def index(self):
        with open(os.path.join(self.out, "index.json"), encoding="utf-8") as f:
            return json.load(f)

    def test_the_prints_with_no_photo_get_their_own_scan(self):
        self.run_job()
        idx = self.index()
        self.assertEqual(sorted(idx["scans"]), ["1001", "702468", "702469", "702500", "719900"])
        self.assertEqual(idx["scans"]["702469"]["src"], "TokenAporia-TKN5-EN-SR-1E.png")
        self.assertEqual(idx["scans"]["719900"]["src"], "TokenJoey-TKN5-EN-SR-1E.png")     # (found by its own number: another set's TKN5)
        self.assertEqual(idx["scans"]["1001"]["src"], "BlueEyesWhiteDragon-LOB-NA-UR-UE.png")
        self.assertEqual(sorted(idx["miss"]), ["1002", "702470"])                          # (none of that rarity; none at all)
        for pid in ("702468", "1001"):
            self.assertTrue(os.path.isfile(os.path.join(self.out, pid + ".jpg" if Image else pid + ".png")))
        if Image:
            with Image.open(os.path.join(self.out, "702468.jpg")) as im:
                self.assertEqual(im.width, 360)
        self.assertIn("5 new", self.said[-1])

    def test_a_picture_is_never_downloaded_twice_and_a_miss_waits_two_weeks(self):
        self.run_job()
        pictures, asks = self.yp.pictures, len(self.yp.asks())
        self.run_job()
        self.assertEqual(self.yp.pictures, pictures)
        self.assertEqual(len(self.yp.asks()), asks)                                        # (nothing to look for)
        idx = self.index()
        idx["miss"]["702470"] = "2026-01-01"                                               # (long ago: looked for again)
        with open(os.path.join(self.out, "index.json"), "w", encoding="utf-8") as f:
            json.dump(idx, f)
        reads = len([c for c in self.yp.calls if "prop=images" in c])
        self.run_job()
        self.assertEqual(self.index()["miss"]["702470"], cs.today())                      # (looked for again today)
        self.assertGreater(len([c for c in self.yp.calls if "prop=images" in c]), reads)
        self.assertEqual(len(self.yp.asks()), asks)                                        # (the set's galleries were known)

    def test_a_product_tcgplayer_has_photographed_since_loses_its_scan(self):
        self.run_job()
        self.data([row[:7] + [0] if row[0] == 702468 else row for row in PRODUCTS])
        self.run_job()
        self.assertNotIn("702468", self.index()["scans"])
        self.assertFalse(any(f.startswith("702468.") for f in os.listdir(self.out)))

    def test_the_pictures_a_run_downloads_are_capped(self):
        self.run_job(max_downloads=2)
        self.assertEqual(len(self.index()["scans"]), 2)
        self.assertIn("the rest wait for the next run", self.said[-1])
        self.run_job()
        self.assertEqual(len(self.index()["scans"]), 5)

    def test_yugipedia_being_down_changes_nothing(self):
        self.yp.down = True
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(self.index()["scans"], {})
        self.assertIn("didn't answer", self.said[-1])

    def test_the_card_data_marks_the_scanned_products(self):
        self.run_job()
        scans = build_data.scanned(self.out)
        self.assertEqual(scans, {702468, 702469, 702500, 719900, 1001})
        d = {"format": 4, "generated": "2026-12-01T00:00:00Z", "history": {}, "groups": GROUPS, "rarities": RARITIES, "subtypes": ["1st Edition"], "products": PRODUCTS}
        catalog, _ = build_data.build(d, scans)
        kind = dict(zip(catalog["cards"]["id"], catalog["cards"]["kind"]))
        self.assertEqual((kind[702468], kind[702470], kind[3000]), (12, 4, 0))              # (no photo + a scan; no photo; a photo)
        self.assertEqual(build_data.scanned(os.path.join(self.dir, "nowhere")), set())


if __name__ == "__main__":
    unittest.main()
