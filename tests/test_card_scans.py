"""The nightly job that gives the Market's Japanese and Korean chase cards a picture of their own print (card_scans.py).

Run against a pretend Yugipedia shaped like the real one: the ask query that names a set's list page ("Set Card
Lists:Original Artwork Collection (OCG-JP)#..."), the gallery's file list (prop=images, in pages) and wiki text
("YAC1-JP001; Exodia the Obliterator; Ultra Rare"), file addresses (prop=imageinfo) and the pictures themselves.
"""
import io
import json
import re
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import card_scans as cs  # noqa: E402

try:
    from PIL import Image
except ImportError:     # pragma: no cover
    Image = None

BIGWEB = "https://image.bigweb.co.jp/new/imgc/035/869/3586905.jpg"
FULLAHEAD = "https://makeshop-multi-images.akamaized.net/fullyugi/itemimages/0000000880303_WxcOdOo.jpg"


def png(color=(200, 30, 30, 255), size=(421, 614)):
    if Image is None:
        return b"\x89PNG\r\n\x1a\n" + b"0" * 64
    out = io.BytesIO()
    Image.new("RGBA", size, color).save(out, "PNG")
    return out.getvalue()


def market(jp=None, kr=None):
    """ocg-market.js rows: [prefix, name, date, line, cards, chase, local, box]; chase: [number, name, rarity, price, stock, img]."""
    return {"generated": "2026-10-17T00:00:00+00:00", "fx": {"JPY": 150, "KRW": 1400},
            "jp": jp if jp is not None else [
                ["YAC1", "Original Artwork Collection", "2026-09-26", "boxed", 100, [
                    ["YAC1-JP085", "Jinzo", "Ultra Rare (Manga Monochrome)", 480, 1, BIGWEB],
                    ["YAC1-JP085", "Jinzo", "Ultra Rare (Manga Color)", 680, 1, BIGWEB],
                    ["YAC1-JP085", "Jinzo", "Secret Rare (Manga Color)", 1380, 1, BIGWEB],
                    ["YAC1-JP001", "Exodia the Obliterator", "Prismatic Secret Rare (Overframe)", 9000, 1, BIGWEB],
                    ["YAC1-JP002", "完璧な蛾", "Ultra Rare", 500, 1, ""],
                    ["YAC1-JP070", "Max Metalmorph", "Super Rare", 100, 1, FULLAHEAD]], "", None],
                ["OLD1", "Old Set", "2004-01-01", "core", 50, [["OLD1-JP001", "Old Card", "Rare", 100, 1, BIGWEB]], "", None]],
            "kr": kr if kr is not None else [
                ["YAC1", "Original Artwork Collection", "2026-10-01", "boxed", 100, [
                    ["YAC1-KR085", "Jinzo", "Ultra Rare (Manga Monochrome)", 9000, 3, BIGWEB],
                    ["YAC1-KR070", "Max Metalmorph", "Super Rare", 2000, 3, ""]], "", [84000, 6]]]}


def cards_list():
    """ocg-cards.js: names, rar, and per set [[tail, nameIdx, [[rarIdx, yen, stock, img, ...]]]]."""
    rar = ["Ultra Rare (Manga Monochrome)", "Ultra Rare (Manga Color)", "Secret Rare (Manga Color)", "Prismatic Secret Rare (Overframe)", "Ultra Rare", "Super Rare"]
    return {"generated": "2026-10-17T00:00:00+00:00", "fx": {}, "names": ["Jinzo", "Exodia the Obliterator", "Max Metalmorph"], "rar": rar, "ja": [""],
            "jp": [["YAC1", ["", "", ""], [["085", 0, [[0, 480, 1, 3586905, 0, 0, 0, 0], [1, 680, 1, 3586906, 0, 0, 0, 0], [2, 1380, 1, 0, 0, 0, 0, 0]]],
                                           ["001", 1, [[3, 9000, 1, 0, 0, 0, 0, 0]]], ["070", 2, [[5, 100, 1, FULLAHEAD, 0, 0, 0, 0]]]]]],
            "kr": [["YAC1", ["", "", ""], [["085", 0, [[0, 9000, 3, 0, 0, 0, 0]]]]]]}


# The galleries Yugipedia has (file names as the real ones are written)
JP_GALLERY = ["JinzoYAC1-JP-UR-MangaStyle-Monochrome-x.png",   # (a broken name: skipped)
              "Jinzo-YAC1-JP-UR-MangaStyle-Monochrome.png", "Jinzo-YAC1-JP-UR-MangaStyle-Color.png", "Jinzo-YAC1-JP-ScR-MangaStyle-Monochrome.png",
              "ExodiatheObliterator-YAC1-JP-UR.png", "ExodiatheObliterator-YAC1-JP-PScR-EA.png", "ExodiatheObliterator-YAC1-JP-PScR.png",
              "PerfectEclosionPerfectlyUltimateGreatMoth-YAC1-JP-UR.png", "MaxMetalmorph-YAC1-JP-SR.png", "Back-JP.png", "Jinzo-YAC1-JP-UR-VG.png"]
JP_WIKITEXT = "{{Set gallery|rarity=Super Rare|\nYAC1-JP001; Exodia the Obliterator; Ultra Rare\nYAC1-JP002; Perfect Eclosion - Perfectly Ultimate Great Moth; Ultra Rare\nYAC1-JP070; Max Metalmorph\n}}"
KR_GALLERY = ["MaxMetalmorph-YAC1-KR-SR.png"]     # (no Korean scan of Jinzo: the Japanese print's stands in)
# English tokens: a gallery by number (an English set's galleries are by edition: "(TCG-EN-1E)"); field center cards (no
# number), and tokens their set's gallery hasn't: files found by searching
# (a token's file says who's on it last, as Yugipedia's do)
EN_GALLERY = ["Token-TKN5-EN-UR-1E-JoeyandRedEyesBlackDragon.png", "Token-TKN5-EN-UR-1E-YamiYugiandDarkMagician.png",
              "Token-TKN5-EN-UR-1E-PegasusandToonSummonedSkull.png", "Back-EN.png"]
# (a card number's own page, for a token its set's gallery doesn't have yet: its pictures)
EN_PAGES = {"TKN5-EN054": ["Token-TK04-JP-R-KalinandInfernityDoomDragon.png", "Token-LDK9-EN-UR-1E-KalinandInfernityDoomDragon.png", "CG Star.svg"],
            "TKN5-EN050": ["Token-TK01-JP-R-YutoandDarkRebellionXyzDragon.png", "Token-TKN5-EN-UR-1E-YutoandDarkRebellionXyzDragon.png"]}
EN_WIKITEXT = "{{Set gallery|rarity=Ultra Rare|\nTKN5-EN052; Token (Joey and Red-Eyes Black Dragon)\nTKN5-EN047; Token (Yami Yugi and Dark Magician)\n}}"
EN_FILES = ["File:FieldCenter-AshBlossomJoyousSpring-JUDGE-EN.png", "File:FieldCenter-AshBlossomJoyousSpring-OTS-JP.png"]
# TCGplayer's: two tokens (one with no photo), two field center cards with no number and no photo (one Yugipedia has),
# filed with the sealed products, as TCGplayer does; a token with no number (filed the same way) and a box of them
TCG_TOKENS = {"groups": [[1, "Beyond the Brave", "BETB", "2026-11-01"], [2, "Judge Promotional Cards", "", "2019-01-01"]], "rarities": ["Ultra Rare", ""],
              "products": [[901, 0, "Token: Joey and Red-Eyes Black Dragon", "TKN5-EN052", 0, [], 0, 1],
                           [902, 0, "Token: Yami Yugi and Dark Magician", "TKN5-EN047", 0, []],
                           [903, 1, "Official Judge Field Center Token: Ash Blossom & Joyous Spring", "", 1, [], 1, 1],
                           [904, 1, "Official Judge Field Center Token: Nobody Knows (2019 UDS Qualifier)", "", 1, [], 1, 1],
                           [905, 0, "Dark Magician", "BETB-EN001", 0, []],
                           [906, 1, "Token: Sheep", "", 1, [], 1],
                           [907, 1, "Field Center Tokens Display Box", "", 1, [], 1]]}


class FakeYugipedia:
    def __init__(self):
        self.lists = {"YAC1-JP": "Set Card Lists:Original Artwork Collection (OCG-JP)", "YAC1-KR": "Set Card Lists:Original Artwork Collection (OCG-KR)",
                      "TKN5-EN": "Set Card Lists:Token Pack 5 (TCG-EN)"}
        self.galleries = {"Set Card Galleries:Original Artwork Collection (OCG-JP)": (JP_GALLERY, JP_WIKITEXT),
                          "Set Card Galleries:Original Artwork Collection (OCG-KR)": (KR_GALLERY, ""),
                          "Set Card Galleries:Token Pack 5 (TCG-EN-1E)": (EN_GALLERY, EN_WIKITEXT)}
        self.searches = []
        self.page_asks = []
        self.calls = []
        self.down = False
        self.pictures = 0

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
            title = next((t for k, t in self.lists.items() if number.startswith(k)), None)
            res = {title + "#abc": {"printouts": {"Card number": [number]}}, "Yu-Gi-Oh! Card Database": {"printouts": {}}} if title else []
            return json.dumps({"query": {"results": res}}).encode(), "application/json"
        if q.get("prop") == "images" and q["titles"] in EN_PAGES:
            # (a card number's page, by its redirect)
            self.page_asks.append(q["titles"])
            return json.dumps({"query": {"redirects": [{"from": q["titles"], "to": "Token"}],
                                         "pages": [{"title": "Token", "images": [{"title": "File:" + f} for f in EN_PAGES[q["titles"]]]}]}}).encode(), "application/json"
        if q.get("prop") == "images":
            files, _ = self.galleries.get(q["titles"], ([], ""))
            if not files and q.get("redirects"):
                self.page_asks.append(q["titles"])
            # (in pages of 4, like a big gallery's)
            start = int(q.get("imcontinue", "0"))
            page = files[start:start + 4]
            j = {"query": {"pages": [{"title": q["titles"], "images": [{"title": "File:" + f} for f in page]}]}}
            if start + 4 < len(files):
                j["continue"] = {"imcontinue": str(start + 4), "continue": "||"}
            return json.dumps(j).encode(), "application/json"
        if q.get("list") == "search":
            # (Yugipedia's files whose names match: a field center card's, and other files of the same card)
            self.searches.append((q.get("srsearch"), q.get("srnamespace")))
            keys = cs.name_keys(re.sub(r'^"field center" |^token ', "", q["srsearch"]))
            hits = [t for t in EN_FILES if any(k in cs.loose(t) for k in keys)] + ["File:AshBlossomJoyousSpring-RA04-EN-UR-1E.png"]
            return json.dumps({"query": {"search": [{"title": t} for t in hits]}}).encode(), "application/json"
        if q.get("action") == "query" and not q.get("prop") and not q.get("list"):
            # (which pages there are)
            return json.dumps({"query": {"pages": [{"title": t} if t in self.galleries else {"title": t, "missing": True}
                                                   for t in q["titles"].split("|")]}}).encode(), "application/json"
        if q.get("prop") == "revisions":
            _, text = self.galleries.get(q["titles"], ([], ""))
            return json.dumps({"query": {"pages": [{"title": q["titles"], "revisions": [{"slots": {"main": {"content": text}}}]}]}}).encode(), "application/json"
        if q.get("prop") == "imageinfo":
            # (like Yugipedia: asked for a small copy, iiurlwidth, it refuses; the picture's own address, it gives)
            if "iiurlwidth" in q or "iiurlheight" in q:
                web.streak = cs.BLOCKED_AFTER
                raise cs.Blocked("Yugipedia refused (HTTP 403)")
            titles = q["titles"].split("|")
            return json.dumps({"query": {"pages": [{"title": t, "imageinfo": [{"url": "https://ms.yugipedia.com/" + t[5:]}]} for t in titles]}}).encode(), "application/json"
        raise AssertionError("unexpected request " + url)


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)
        self.market = os.path.join(self.dir, "ocg-market.js")
        self.cards = os.path.join(self.dir, "ocg-cards.js")
        self.out = os.path.join(self.dir, "card-scans")
        self.tcg = os.path.join(self.dir, "tcgplayer-data.js")
        self.write(self.market, "OCG_MARKET", market())
        self.write(self.cards, "OCG_CARDS", cards_list())
        self.yp = FakeYugipedia()
        real = self.real_fetch = cs.Web.fetch
        cs.Web.fetch = lambda web, url, pause, accept="application/json", limit=3_000_000: self.yp.fetch(web, url, pause, accept, limit)
        self.addCleanup(setattr, cs.Web, "fetch", real)
        self.quiet = []
        real_say = cs.say
        cs.say = self.quiet.append
        self.addCleanup(setattr, cs, "say", real_say)

    def write(self, path, name, data):
        with open(path, "w", encoding="utf-8") as f:
            f.write("/* Card Vault: test. */\nwindow." + name + " = " + json.dumps(data) + ";\n")

    def run_job(self, **kw):
        return cs.run(self.market, self.cards, self.out, self.tcg, **kw)

    def market_now(self):
        return cs.read_js(self.market, "OCG_MARKET")[1]

    def chase(self, region="jp", prefix="YAC1"):
        s = next(x for x in self.market_now()[region] if x[0] == prefix)
        return {(c[0], c[2]): c[5] for c in s[5]}

    def index(self):
        with open(os.path.join(self.out, "index.json")) as f:
            return json.load(f)


class Matching(unittest.TestCase):
    def files(self, names):
        return [f for f in (cs.parse_file("File:" + n) for n in names) if f]

    def test_a_file_name_is_read_into_its_parts(self):
        f = cs.parse_file("File:DarkMagician-YAC1-JP-UR-MangaStyle-Monochrome.png")
        self.assertEqual((f["name"], f["set"], f["region"], f["rarity"], f["extra"]), ("darkmagician", "YAC1", "JP", "UR", ["MangaStyle", "Monochrome"]))
        self.assertEqual(cs.parse_file("File:HarpieLady-RDKP25-JP-FORR.png")["set"], "RDKP25")
        self.assertIsNone(cs.parse_file("File:Back-JP.png"))
        self.assertIsNone(cs.parse_file("File:Jinzo-YAC1-JP-UR-VG.png"))          # (a video-game render)
        # (a token's file says who's on it last)
        t = cs.parse_file("File:Token-TKN5-EN-SR-UE-BastionandWaterDragon.png")
        self.assertEqual((t["name"], t["set"], t["region"], t["rarity"], t["extra"]), ("tokenbastionandwaterdragon", "TKN5", "EN", "SR", ["UE"]))
        self.assertEqual(t["name"], cs.loose('Token (Bastion and "Water Dragon")'))
        self.assertEqual(cs.parse_file("File:KuribohToken-OP30-EN-SR-UE.png")["name"], "kuribohtoken")
        self.assertEqual(cs.parse_file("File:Token-AB12-JP-C.png")["name"], "token")
        self.assertEqual(cs.parse_file("File:Token-AB12-JP-C-Reprint.png")["name"], "token")
        self.assertEqual(cs.parse_file("File:Token-AB12-JP-C-Alt-YugiandDarkMagician.png")["name"], "tokenyugianddarkmagician")
        self.assertIsNone(cs.parse_file("File:Some-picture.svg"))

    def test_names_are_compared_the_way_file_names_spell_them(self):
        self.assertEqual(cs.loose('Penalty Game "GREED, the Illusion of Avarice"'), "penaltygamegreedtheillusionofavarice")
        self.assertEqual(cs.loose("Winged Dragon, Guardian of the Fortress #1"), "wingeddragonguardianofthefortress1")
        self.assertEqual(cs.loose("Cú Chulainn the Awakened"), "cuchulainntheawakened")

    def test_a_manga_version_gets_its_own_version_and_never_the_other(self):
        files = self.files(JP_GALLERY)
        self.assertEqual(cs.best_file(files, "Jinzo", "JP", "Ultra Rare (Manga Color)")["file"], "Jinzo-YAC1-JP-UR-MangaStyle-Color.png")
        self.assertEqual(cs.best_file(files, "Jinzo", "JP", "Secret Rare (Manga Monochrome)")["file"], "Jinzo-YAC1-JP-ScR-MangaStyle-Monochrome.png")
        # (no Secret Rare colour scan: the colour Ultra Rare's, the same artwork; never the black-and-white one)
        self.assertEqual(cs.best_file(files, "Jinzo", "JP", "Secret Rare (Manga Color)")["file"], "Jinzo-YAC1-JP-UR-MangaStyle-Color.png")
        only_mono = self.files(["Jinzo-YAC1-JP-UR-MangaStyle-Monochrome.png"])
        self.assertIsNone(cs.best_file(only_mono, "Jinzo", "JP", "Ultra Rare (Manga Color)"))
        self.assertIsNone(cs.best_file(only_mono, "Jinzo", "JP", "Ultra Rare"))          # (a plain print isn't the manga one)

    def test_an_overframe_print_gets_its_extended_art_else_its_usual_art(self):
        files = self.files(JP_GALLERY)
        self.assertEqual(cs.best_file(files, "Exodia the Obliterator", "JP", "Prismatic Secret Rare (Overframe)")["file"], "ExodiatheObliterator-YAC1-JP-PScR-EA.png")
        self.assertEqual(cs.best_file(files, "Exodia the Obliterator", "JP", "Prismatic Secret Rare")["file"], "ExodiatheObliterator-YAC1-JP-PScR.png")
        self.assertEqual(cs.best_file(self.files(["ExodiatheObliterator-YAC1-JP-UR.png"]), "Exodia the Obliterator", "JP", "Prismatic Secret Rare (Overframe)")["file"],
                         "ExodiatheObliterator-YAC1-JP-UR.png")

    def test_the_language_must_match(self):
        files = self.files(["MaxMetalmorph-YAC1-KR-SR.png"])
        self.assertIsNone(cs.best_file(files, "Max Metalmorph", "JP", "Super Rare"))
        self.assertIsNotNone(cs.best_file(files, "Max Metalmorph", "KR", "Super Rare"))

    def test_an_official_image_is_used_only_when_there_is_no_scan(self):
        files = self.files(["Jinzo-AB12-JP-OP.png", "Jinzo-AB12-JP-UR.png"])
        self.assertEqual(cs.best_file(files, "Jinzo", "JP", "Super Rare")["file"], "Jinzo-AB12-JP-UR.png")

    def test_the_gallery_text_gives_english_names_by_number(self):
        names = cs.gallery_names(JP_WIKITEXT + "\nRD/KP25-JPS00; Exalted Celestial (Rush Duel); Ultra Rare\n307-001; Giga Gagagigo; Common")
        self.assertEqual(names["YAC1-JP002"], "Perfect Eclosion - Perfectly Ultimate Great Moth")
        self.assertEqual(names["RD/KP25-JPS00"], "Exalted Celestial")
        self.assertEqual(names["307-001"], "Giga Gagagigo")
        self.assertNotIn("{{SET GALLERY|RARITY=SUPER RARE|", names)


class Job(Base):
    def test_the_cards_with_no_photo_that_loads_get_their_print_and_the_files_point_at_it(self):
        self.assertEqual(self.run_job(), 0)
        ch = self.chase()
        self.assertEqual(ch[("YAC1-JP085", "Ultra Rare (Manga Monochrome)")], "scan:jp-yac1-jp085-ultra-rare-manga-monochrome.jpg" if Image else
                         "scan:jp-yac1-jp085-ultra-rare-manga-monochrome.png")
        self.assertTrue(ch[("YAC1-JP085", "Ultra Rare (Manga Color)")].startswith("scan:jp-yac1-jp085-ultra-rare-manga-color."))
        self.assertTrue(ch[("YAC1-JP001", "Prismatic Secret Rare (Overframe)")].startswith("scan:"))
        # (a Japanese-only name in Card Vault's list: found by its number in the gallery's text)
        self.assertTrue(ch[("YAC1-JP002", "Ultra Rare")].startswith("scan:"))
        # (Fullahead's photo loads: left as it is)
        self.assertEqual(ch[("YAC1-JP070", "Super Rare")], FULLAHEAD)
        idx = self.index()
        self.assertEqual(idx["scans"]["yac1-jp085|ultra rare (manga color)".upper().split("|")[0] + "|ultra rare (manga color)"]["src"], "Jinzo-YAC1-JP-UR-MangaStyle-Color.png")
        for v in idx["scans"].values():
            self.assertTrue(os.path.isfile(os.path.join(self.out, v["f"])))
        # the card list's rows with the same print point at it too; a BIGWEB-only row that has none keeps its photo
        cards = cs.read_js(self.cards, "OCG_CARDS")[1]
        rows = cards["jp"][0][2]
        self.assertTrue(str(rows[0][2][0][3]).startswith("scan:jp-yac1-jp085-ultra-rare-manga-monochrome."))
        self.assertTrue(str(rows[1][2][0][3]).startswith("scan:"))
        self.assertEqual(rows[2][2][0][3], FULLAHEAD)

    @unittest.skipIf(Image is None, "Pillow isn't installed")
    def test_the_pictures_are_small_jpegs(self):
        self.run_job()
        f = self.index()["scans"]["YAC1-JP085|ultra rare (manga monochrome)"]["f"]
        with Image.open(os.path.join(self.out, f)) as im:
            self.assertEqual((im.format, im.width), ("JPEG", cs.WIDTH))
        self.assertLess(os.path.getsize(os.path.join(self.out, f)), 30_000)

    def test_a_korean_print_with_no_scan_of_its_own_gets_the_japanese_prints(self):
        self.run_job()
        kr = self.chase("kr")
        self.assertTrue(kr[("YAC1-KR085", "Ultra Rare (Manga Monochrome)")].startswith("scan:"))
        self.assertTrue(kr[("YAC1-KR070", "Super Rare")].startswith("scan:kr-yac1-kr070-super-rare."))
        idx = self.index()
        self.assertEqual(idx["scans"]["YAC1-KR085|ultra rare (manga monochrome)"]["f"], idx["scans"]["YAC1-JP085|ultra rare (manga monochrome)"]["f"])

    def test_a_scan_kept_for_one_print_is_not_downloaded_again_for_another(self):
        self.run_job(max_downloads=1)
        self.run_job()
        idx = self.index()
        files = [v["f"] for k, v in idx["scans"].items() if k.endswith("|ultra rare (manga monochrome)")]
        self.assertEqual(len(files), 2)
        self.assertEqual(len(set(files)), 1)
        self.assertEqual(self.yp.pictures, len({v["src"] for v in idx["scans"].values()}))

    def test_a_card_yugipedia_has_no_scan_of_is_asked_again_only_after_two_weeks(self):
        self.run_job()
        self.assertIn("OLD1-JP001|rare", self.index()["miss"])
        calls = len(self.yp.calls)
        self.run_job()
        self.assertEqual(len(self.yp.calls), calls, "nothing new to look for, so nothing was asked")
        idx = self.index()
        idx["miss"]["OLD1-JP001|rare"] = (date.today() - timedelta(days=15)).isoformat()
        with open(os.path.join(self.out, "index.json"), "w") as f:
            json.dump(idx, f)
        self.run_job()
        self.assertGreater(len(self.yp.calls), calls)

    def test_a_picture_is_never_downloaded_twice(self):
        self.run_job()
        pictures = self.yp.pictures
        self.write(self.market, "OCG_MARKET", market())       # (tomorrow's list from ocg_market.py: BIGWEB links again)
        self.write(self.cards, "OCG_CARDS", cards_list())
        self.run_job()
        self.assertEqual(self.yp.pictures, pictures)
        self.assertTrue(self.chase()[("YAC1-JP085", "Ultra Rare (Manga Monochrome)")].startswith("scan:"))

    def test_a_lost_picture_is_fetched_again(self):
        self.run_job()
        f = self.index()["scans"]["YAC1-JP085|ultra rare (manga monochrome)"]["f"]
        os.remove(os.path.join(self.out, f))
        pictures = self.yp.pictures
        self.write(self.market, "OCG_MARKET", market())
        self.run_job()
        self.assertGreater(self.yp.pictures, pictures)
        self.assertTrue(os.path.isfile(os.path.join(self.out, f)))

    def test_the_number_a_run_downloads_is_capped_and_the_rest_come_next_time(self):
        self.run_job(max_downloads=2)
        self.assertLessEqual(self.yp.pictures, 2)
        self.assertIn("the rest wait for the next run", self.quiet[-1])
        self.run_job()
        self.assertTrue(all(v.startswith("scan:") or v == FULLAHEAD for k, v in self.chase().items()))

    def english(self):
        with open(os.path.join(self.out, "en.json")) as f:
            return json.load(f)["scans"]

    def test_english_tokens_and_field_centers(self):
        self.write(self.tcg, "TCG_DATA", TCG_TOKENS)
        self.run_job()
        en = self.english()
        # (a token by its number, from its set's English gallery: its own print)
        # (a small JPEG with Pillow; without it, as the PNG it came)
        ext = ".jpg" if Image else ".png"
        self.assertEqual(en["901"], ["en-tkn5-en052-ultra-rare" + ext, 0])
        self.assertEqual(en["902"], ["en-tkn5-en047-ultra-rare" + ext, 0])
        # (a field center card by the card it shows, among Yugipedia's files: an English one, marked a similar photo)
        self.assertEqual(en["903"][1], 1)
        self.assertTrue(os.path.isfile(os.path.join(self.out, en["903"][0])))
        idx = self.index()
        self.assertEqual(idx["scans"]["center|ashblossomjoyousspring"]["src"], "FieldCenter-AshBlossomJoyousSpring-JUDGE-EN.png")
        self.assertIn(('"field center" Ash Blossom & Joyous Spring', "6"), self.yp.searches)
        # (one Yugipedia has no scan of: asked again in two weeks; a card that's neither, or a box of tokens: not looked for)
        self.assertNotIn("904", en)
        self.assertIn("center|nobodyknows", idx["miss"])
        self.assertNotIn("905", en)
        self.assertIn("token|tokensheep", idx["miss"])
        self.assertFalse(any("Display Box" in (x or "") for x, _ in self.yp.searches))
        self.assertNotIn("907", en)
        self.assertIn("English tokens and field centers: 3 new, 2 with no scan on Yugipedia yet, 3 of their printings with a scan", self.quiet[-1])
        # (a few of the ones not found, and why, in the log)
        self.assertIn("English tokens and field centers not found on Yugipedia (a few): Nobody Knows (no gallery for 2019 UDS Qualifier, Judge Program; "
                      "search: AshBlossomJoyousSpring-RA04-EN-UR-1E.png); "
                      "Token: Sheep (search: AshBlossomJoyousSpring-RA04-EN-UR-1E.png)", self.quiet[-2])
        # (the next run: nothing asked again)
        before = len(self.yp.calls)
        self.run_job()
        self.assertFalse(any("search" in u or "TKN5" in u for u in self.yp.calls[before:]))
        self.assertEqual(self.english(), en)

    def test_english_tokens_by_another_spelling_or_by_name(self):
        tcg = dict(TCG_TOKENS, products=[
            # ("&" in TCGplayer's name, "and" in Yugipedia's; the set's gallery doesn't give its name)
            [908, 0, "Token: Pegasus & Toon Summoned Skull", "TKN5-EN032", 0, [], 0, 1],
            # (not in its set's gallery yet: its own page's picture, another printing's, a similar photo; or this one's)
            [909, 0, 'Token: Kalin and "Infernity Doom Dragon"', "TKN5-EN054", 0, [], 0, 1],
            [911, 0, 'Token: Yuto and "Dark Rebellion Xyz Dragon"', "TKN5-EN050", 0, [], 0, 1],
            # (in no set list Yugipedia has, and nothing on its page)
            [910, 0, "Token: Nobody", "TKN9-EN001", 0, [], 0, 1]])
        self.write(self.tcg, "TCG_DATA", tcg)
        self.run_job()
        en = self.english()
        srcs = {k: v["src"] for k, v in self.index()["scans"].items()}
        self.assertEqual(en["908"][1], 0)
        self.assertEqual(srcs["TKN5-EN032|ultra rare"], "Token-TKN5-EN-UR-1E-PegasusandToonSummonedSkull.png")
        self.assertEqual(en["909"][1], 1)
        self.assertEqual(srcs["TKN5-EN054|ultra rare"], "Token-LDK9-EN-UR-1E-KalinandInfernityDoomDragon.png")      # (an English one first)
        self.assertEqual(en["911"][1], 0)
        self.assertEqual(srcs["TKN5-EN050|ultra rare"], "Token-TKN5-EN-UR-1E-YutoandDarkRebellionXyzDragon.png")
        self.assertNotIn("910", en)
        self.assertIn("TKN9-EN001 (no English set list; nothing on its page)", self.quiet[-2])
        # (a numbered token's own page asked for only when its gallery hasn't it; not searched for by name)
        self.assertEqual(sorted(self.yp.page_asks), ["TKN5-EN050", "TKN5-EN054", "TKN9-EN001"])
        self.assertEqual(self.yp.searches, [])
        # (only the edition galleries Yugipedia has are read)
        self.assertFalse(any("TCG-EN-UE" in urllib.parse.unquote(u) and "prop=images" in u for u in self.yp.calls))

    def test_field_centers_in_their_sets_miscellaneous_gallery(self):
        # (a set's Miscellaneous Gallery: its field center cards, by file name or by caption, among its boxes and mats)
        self.yp.galleries["Miscellaneous Gallery:Maze of Muertos"] = (
            ["MZMU-BoosterPack-EN.png", "Darkuriboh-MZMU-EN-FieldCenter.png", "SandwichDay-Playmat-EN.png", "MZMU-EN-FC2.png",
             "HeartofGaia-MZMU-JP-FieldCenter.png", "HeartofGaia-MZMU-EN-FieldCenter.png", "MZMU-Playmat-EN.png"],
            "{{Gallery|\nMZMU-BoosterPack-EN.png | Booster Pack\nSandwichDay-Playmat-EN.png | Playmat featuring [[Sandwich Day]]\n"
            "MZMU-Playmat-EN.png | Playmat featuring \"[[Doom Jester]]\"\n"
            "MZMU-EN-FC2.png | [[Field Center Card]] featuring \"[[Sandwich Day]]\"\n}}")
        # (and on an event's own page, or its Premiere! event's)
        self.yp.galleries["Phantom Revenge"] = (["Ninja-PHRV-EN-FieldCenter.png"], "")
        self.yp.galleries["Age of Overlord Premiere! event"] = (["AGOV-Premiere-FieldCenter-OddEyesArcrayDragon-EN.png"], "")
        tcg = {"groups": [[1, "Yu-Gi-Oh! Tokens", "", "2026-10-01"], [2, "Maze of Muertos", "MZMU", "2026-09-01"]], "rarities": [""],
               "products": [[921, 0, "Field Center Token: Darkuriboh (Maze of Muertos)", "", 0, [], 1, 1],
                            [922, 0, "Field Center Token: Sandwich Day (Maze of Muertos)", "", 0, [], 1, 1],
                            # (no set in its name: TCGplayer's set's)
                            [923, 1, "Field Center Token: Heart of Gaia", "", 0, [], 1, 1],
                            [924, 0, "Field Center Token: Ninja (Phantom Revenge)", "", 0, [], 1, 1],
                            # (one its set's gallery hasn't: not the playmat, not another card's)
                            [925, 0, "Field Center Token: Doom Jester (Maze of Muertos)", "", 0, [], 1, 1],
                            [926, 0, "Field Center Token: Nowhere (Lost Event 2020)", "", 0, [], 1, 1],
                            [927, 0, "Field Center Token: Odd-Eyes Arcray Dragon (Age of Overlord)", "", 0, [], 1, 1]]}
        self.write(self.tcg, "TCG_DATA", tcg)
        self.run_job()
        en = self.english()
        srcs = {k: v["src"] for k, v in self.index()["scans"].items()}
        self.assertEqual(en["921"][1], 0)
        self.assertEqual(srcs["center|darkuriboh"], "Darkuriboh-MZMU-EN-FieldCenter.png")
        self.assertEqual(srcs["center|sandwichday"], "MZMU-EN-FC2.png")
        self.assertEqual(srcs["center|heartofgaia"], "HeartofGaia-MZMU-EN-FieldCenter.png")       # (the English one)
        self.assertEqual(srcs["center|ninja"], "Ninja-PHRV-EN-FieldCenter.png")
        self.assertEqual(srcs["center|oddeyesarcraydragon"], "AGOV-Premiere-FieldCenter-OddEyesArcrayDragon-EN.png")
        self.assertNotIn("925", en)
        self.assertNotIn("926", en)
        self.assertIn("Doom Jester (Miscellaneous Gallery:Maze of Muertos: 7 pictures, naming it MZMU-Playmat-EN.png; search: ", self.quiet[-2])
        self.assertIn("Nowhere (no gallery for Lost Event 2020, Yu-Gi-Oh! Tokens; search: ", self.quiet[-2])
        # (each gallery read once)
        reads = [u for u in self.yp.calls if "prop=revisions" in u and "Maze" in urllib.parse.unquote(u)]
        self.assertEqual(len(reads), 1)
        # (the log: how many found, the pages read and their field center pictures, the pages Yugipedia hasn't)
        line = next(l for l in self.quiet if l.startswith("Field center cards:"))
        self.assertTrue(line.startswith("Field center cards: 5 found this run. Pages read: Miscellaneous Gallery:Maze of Muertos (7 pictures; "
                                        "field center ones: Darkuriboh-MZMU-EN-FieldCenter.png, MZMU-EN-FC2.png, HeartofGaia-MZMU-JP-FieldCenter.png, "
                                        "HeartofGaia-MZMU-EN-FieldCenter.png); Phantom Revenge (1 pictures; field center ones: Ninja-PHRV-EN-FieldCenter.png)"), line)
        self.assertIn("Not on Yugipedia: Maze of Muertos, ", line)
        self.assertIn("Lost Event 2020", line)
        self.assertNotIn("Not on Yugipedia: Miscellaneous Gallery", line)

    def test_only_field_centers_are_looked_up_again_after_the_token_fix(self):
        # (last run's tokens not found stay not found for two weeks; its field center cards are looked up again, once)
        self.write(self.tcg, "TCG_DATA", TCG_TOKENS)
        os.makedirs(self.out)
        old = {"v": cs.INDEX_VERSION, "scans": {}, "en": cs.EN_LOOK - 1, "sets": {},
               "miss": {"TKN5-EN052|ultra rare": cs.today(), "center|ashblossomjoyousspring": cs.today()}}
        with open(os.path.join(self.out, "index.json"), "w") as f:
            json.dump(old, f)
        self.run_job()
        en = self.english()
        self.assertNotIn("901", en)
        self.assertIn("903", en)
        self.assertEqual(self.index()["en"], cs.EN_LOOK)

    def test_english_ones_not_found_the_old_way_are_looked_up_again(self):
        # (last night's run looked for an English set's gallery under the wrong name, and noted these as not found, for two
        # weeks, and the set as having no gallery, for two months)
        self.write(self.tcg, "TCG_DATA", TCG_TOKENS)
        os.makedirs(self.out)
        old = {"v": cs.INDEX_VERSION, "scans": {}, "miss": {"TKN5-EN052|ultra rare": cs.today(), "center|ashblossomjoyousspring": cs.today(),
                                                             "YAC1-JP001|ultra rare": cs.today()},
               "sets": {"en:TKN5": {"g": [], "t": cs.today()}}}
        with open(os.path.join(self.out, "index.json"), "w") as f:
            json.dump(old, f)
        self.run_job()
        en = self.english()
        self.assertIn("901", en)
        self.assertIn("903", en)
        idx = self.index()
        self.assertEqual(idx["en"], cs.EN_LOOK)
        self.assertEqual(idx["sets"]["en:TKN5"]["g"], ["Set Card Galleries:Token Pack 5 (TCG-EN-1E)"])
        self.assertIn("YAC1-JP001|ultra rare", idx["miss"])            # (a Japanese card's: not looked up again yet)
        # (and once, not every night)
        idx["miss"]["TKN5-EN052|ultra rare"] = cs.today()
        idx["scans"].pop("TKN5-EN052|ultra rare")
        with open(os.path.join(self.out, "index.json"), "w") as f:
            json.dump(idx, f)
        before = len(self.yp.calls)
        self.run_job()
        self.assertNotIn("901", self.english())
        self.assertFalse(any("TKN5" in u for u in self.yp.calls[before:]))

    def test_english_ones_with_no_photo_first_and_the_rest_last(self):
        self.write(self.tcg, "TCG_DATA", TCG_TOKENS)
        # (room for three: the two with no TCGplayer photo, then the first Japanese one; the token with a photo waits)
        self.run_job(max_downloads=3)
        en = self.english()
        self.assertIn("901", en)
        self.assertIn("903", en)
        self.assertNotIn("902", en)
        self.assertEqual(self.yp.pictures, 3)
        self.assertTrue(any(not v.get("en") for v in self.index()["scans"].values()))

    def test_the_cards_with_no_photo_at_all_come_first(self):
        # TCGplayer has a photo of Exodia's English print, none of Jinzo's: Jinzo's come first
        with open(self.tcg, "w") as f:
            f.write("window.TCG_DATA = " + json.dumps({"products": [[1, 0, "Exodia the Obliterator", "X-EN001", 0, [], 0]]}) + ";")
        todo = cs.targets(self.market_now(), {"scans": {}, "miss": {}}, cs.tcg_photo_names(self.tcg))
        names = [c[1] for _, _, _, c in todo]
        self.assertLess(names.index("Jinzo"), names.index("Exodia the Obliterator"))
        # (and newer sets first within that)
        self.assertLess(names.index("Jinzo"), names.index("Old Card"))

    def test_a_manga_overframe_or_rush_duel_card_counts_as_having_no_photo(self):
        # TCGplayer has a photo of every name here, but the English print looks different from these
        names = {"Jinzo", "Exodia the Obliterator", "Old Card", "Dark Magician of Chaos"}
        with open(self.tcg, "w") as f:
            f.write("window.TCG_DATA = " + json.dumps({"products": [[i, 0, n, "X-EN%03d" % i, 0, [], 0] for i, n in enumerate(sorted(names))]}) + ";")
        m = market(jp=market()["jp"] + [["RD/LP01", "Limited Pack Remastered Edition", "2026-10-17", "other", 10,
                                           [["RD/LP01-JP001", "Dark Magician of Chaos", "Over Rush Rare", 900, 1, "https://shop93-makeshop.akamaized.net/images/common/nonimg90.gif"]], "", None]])
        todo = cs.targets(m, {"scans": {}, "miss": {}}, cs.tcg_photo_names(self.tcg))
        prio = {(c[0], c[2]): p for p, _, _, c in todo}
        self.assertEqual(prio[("YAC1-JP085", "Ultra Rare (Manga Color)")], 0)
        self.assertEqual(prio[("YAC1-JP001", "Prismatic Secret Rare (Overframe)")], 0)
        self.assertEqual(prio[("RD/LP01-JP001", "Over Rush Rare")], 0)
        self.assertEqual(prio[("OLD1-JP001", "Rare")], 1)          # (an ordinary print: the English photo is the same artwork)

    def test_yugipedia_being_down_leaves_the_files_as_they_were_and_working(self):
        self.yp.down = True
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(self.chase()[("YAC1-JP085", "Ultra Rare (Manga Monochrome)")], BIGWEB)
        self.assertIn("didn't answer", self.quiet[-1])
        self.assertEqual(cs.read_js(self.cards, "OCG_CARDS")[1]["names"][0], "Jinzo")

    def test_a_refusal_from_yugipedia_stops_the_run_at_once(self):
        # (the real fetcher this time: Yugipedia answering 403 Forbidden is asked nothing more until the next run)
        cs.Web.fetch = self.real_fetch
        asked = []

        def refuse(req, timeout=None):
            asked.append(req.full_url)
            raise urllib.error.HTTPError(req.full_url, 403, "Forbidden", {}, None)
        real_open = cs.urllib.request.urlopen
        cs.urllib.request.urlopen = refuse
        self.addCleanup(setattr, cs.urllib.request, "urlopen", real_open)
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(len(asked), 1)
        self.assertIn("Yugipedia refused (HTTP 403)", self.quiet[-1])
        self.assertEqual(cs.read_js(self.cards, "OCG_CARDS")[1]["names"][0], "Jinzo")

    def test_unused_pictures_are_removed(self):
        self.run_job()
        stray = os.path.join(self.out, "jp-gone-card.jpg")
        open(stray, "wb").write(b"x")
        self.run_job()
        self.assertFalse(os.path.exists(stray))

    def test_no_list_yet_does_nothing(self):
        os.remove(self.market)
        self.assertEqual(self.run_job(), 0)


# ------------------------------------------------------------------ CardTrader
TOKEN = "ct-secret-token-123"


class FakeCardTrader:
    """CardTrader's API as the job reads it: its games, its expansions, and each expansion's catalog ("blueprints")."""

    def __init__(self):
        self.calls, self.pictures = [], []
        self.unauthorized = False
        self.exps = [{"id": 10, "game_id": 4, "name": "Maze of Muertos"}, {"id": 11, "game_id": 4, "name": "Justice Hunters"},
                     {"id": 12, "game_id": 1, "name": "Core Set 2020"}, {"id": 13, "game_id": 4, "name": "Legend of Blue Eyes White Dragon"}]
        self.bps = {
            10: [{"id": 501, "name": 'Maze of Muertos: "Darkuriboh" Field Center Card', "tcg_player_id": 921,
                  "image_url": "https://www.cardtrader.com/uploads/blueprints/image/501/show_darkuriboh.jpg"},
                 {"id": 502, "name": "Darkuriboh", "tcg_player_id": 999, "image_url": "https://www.cardtrader.com/uploads/blueprints/image/502/x.jpg"},
                 {"id": 503, "name": 'Maze of Muertos: "Heart of Gaia" Field Center Card', "tcg_player_id": None,
                  "image_url": "/uploads/blueprints/image/503/gaia.jpg"},
                 {"id": 504, "name": "Token(Sheep)", "tcg_player_id": 926, "image_url": "/uploads/blueprints/image/504/sheep.jpg"}],
            11: [{"id": 601, "name": 'Justice Hunters: "Yummy★Snatchy" Field Center Card', "tcg_player_id": None,
                  "image_url": "/uploads/blueprints/image/601/yummy.jpg"},
                 # (a token with the same name: not the field center card)
                 {"id": 602, "name": "Yummy★Snatchy Token", "tcg_player_id": 997, "image_url": "/uploads/blueprints/image/602/t.jpg"}],
            13: [{"id": 701, "name": "Blue-Eyes White Dragon", "tcg_player_id": 5, "image_url": "/uploads/blueprints/image/701/bewd.jpg"}]}

    def get(self, ct, path, **params):
        ct.requests += 1
        self.calls.append((path, params))
        if self.unauthorized:
            raise cs.Blocked("CardTrader didn't accept the token (HTTP 401)")
        if path == "/games":
            return [{"id": 1, "name": "magic", "display_name": "Magic: the Gathering"}, {"id": 4, "name": "yugioh", "display_name": "Yu-Gi-Oh!"}]
        if path == "/expansions":
            return self.exps
        if path == "/blueprints/export":
            return self.bps.get(params["expansion_id"], [])
        raise AssertionError("unexpected CardTrader request " + path)

    def picture(self, ct, url):
        ct.requests += 1
        self.pictures.append(url)
        return png()


CT_PRODUCTS = {"groups": [[1, "Yu-Gi-Oh! Tokens", "", "2026-10-01"], [2, "Maze of Muertos", "MZMU", "2026-02-20"]], "rarities": [""],
               "products": [[921, 0, "Field Center Token: Darkuriboh (Maze of Muertos)", "", 0, [], 1, 1],
                            [922, 1, "Field Center Token: Heart of Gaia", "", 0, [], 1, 1],
                            [923, 0, "Field Center Token: Yummy Snatchy", "", 0, [], 1, 1],
                            [924, 0, "Field Center Token: Nothing Here", "", 0, [], 1, 1],
                            # (a token Yugipedia hasn't: by TCGplayer's number only)
                            [926, 0, "Token: Sheep", "", 0, [], 1, 1]]}


class CardTraderPictures(Job):
    def setUp(self):
        super().setUp()
        self.ct = FakeCardTrader()
        for name in ("get", "picture"):
            real = getattr(cs.CardTrader, name)
            self.addCleanup(setattr, cs.CardTrader, name, real)
        cs.CardTrader.get = lambda ct, path, **params: self.ct.get(ct, path, **params)
        cs.CardTrader.picture = lambda ct, url: self.ct.picture(ct, url)
        pause = cs.CT_PAUSE
        cs.CT_PAUSE = 0
        self.addCleanup(setattr, cs, "CT_PAUSE", pause)
        self.write(self.tcg, "TCG_DATA", CT_PRODUCTS)

    def run_with_token(self, token=TOKEN, **kw):
        with mock.patch.dict(os.environ, {"CARDTRADER_TOKEN": token} if token else {}, clear=False):
            if not token:
                os.environ.pop("CARDTRADER_TOKEN", None)
            return self.run_job(**kw)

    def ct_line(self):
        return next(l for l in self.quiet if l.startswith("CardTrader"))

    def test_field_centers_yugipedia_hasnt_from_cardtraders_catalog(self):
        self.run_with_token()
        en = self.english()
        ext = ".jpg" if Image else ".png"
        # (by TCGplayer's number: the same thing)
        self.assertEqual(en["921"], ["ct-501" + ext, 0])
        # (by name, with its set: the same thing; by name in another set: a similar photo)
        self.assertEqual(en["922"], ["ct-503" + ext, 0])
        self.assertEqual(en["923"], ["ct-601" + ext, 1])
        self.assertNotIn("924", en)
        self.assertEqual(en["926"], ["ct-504" + ext, 0])
        # (only Yu-Gi-Oh!'s expansions read; the pictures from CardTrader's own address, a relative one too)
        self.assertNotIn(("/blueprints/export", {"expansion_id": 12}), self.ct.calls)
        self.assertIn("https://www.cardtrader.com/uploads/blueprints/image/503/gaia.jpg", self.ct.pictures)
        self.assertEqual(len(self.ct.pictures), 4)
        self.assertEqual(self.ct_line(), "CardTrader: 4 new pictures (2 by TCGplayer's number); 3 of 3 expansions read")
        idx = self.index()
        self.assertNotIn("center|darkuriboh", idx["miss"])
        self.assertIn("center|nothinghere", idx["miss"])
        # (the token nowhere it could be seen: not in the log, the kept files, or the website's files)
        for line in self.quiet:
            self.assertNotIn(TOKEN, line)
        for name in os.listdir(self.out):
            with open(os.path.join(self.out, name), "rb") as f:
                self.assertNotIn(TOKEN.encode(), f.read())
        # (the next run: the catalog isn't read again, nothing fetched again)
        before = len(self.ct.calls)
        self.run_with_token()
        self.assertFalse(any(path == "/blueprints/export" for path, _ in self.ct.calls[before:]))
        self.assertEqual(len(self.ct.pictures), 4)
        self.assertEqual(self.english()["921"], ["ct-501" + ext, 0])

    def test_a_few_expansions_a_night_the_wanted_ones_first(self):
        with mock.patch.object(cs, "CT_READS", 1):
            self.run_with_token()
            # (Maze of Muertos first: a field center card wanted is from it)
            self.assertEqual([p for path, p in self.ct.calls if path == "/blueprints/export"], [{"expansion_id": 10}])
            self.assertIn("1 of 3 expansions read", self.ct_line())
            self.assertNotIn("923", self.english())
            self.run_with_token()
            self.run_with_token()
        self.assertEqual(sorted(p["expansion_id"] for path, p in self.ct.calls if path == "/blueprints/export"), [10, 11, 13])
        self.assertIn("923", self.english())

    def test_no_token_no_cardtrader(self):
        self.run_with_token(token="")
        self.assertEqual(self.ct.calls, [])
        self.assertEqual(self.ct_line(), "CardTrader: no token set up (the CARDTRADER_TOKEN secret), skipped")
        self.assertNotIn("921", self.english())

    def test_a_token_cardtrader_doesnt_accept(self):
        self.ct.unauthorized = True
        self.run_with_token()
        self.assertIn("CardTrader didn't accept the token", self.ct_line())
        self.assertNotIn("921", self.english())
        # (the rest of the run's work still kept)
        self.assertTrue(os.path.isfile(os.path.join(self.out, "index.json")))


# (Job's own tests run once, in Job: not again here)
for _name in [n for n in dir(Job) if n.startswith("test_") and n not in CardTraderPictures.__dict__]:
    setattr(CardTraderPictures, _name, None)


class CardTraderRequests(unittest.TestCase):
    """What goes to CardTrader: the token only to its API, in a header; only ever reading."""

    def opened(self, error=None):
        seen = []

        class Res(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        def urlopen(req, timeout=0):
            seen.append(req)
            if error:
                raise urllib.error.HTTPError(req.full_url, error, "no", {}, None)
            return Res(b"[]" if "api.cardtrader.com" in req.full_url else png())
        return seen, mock.patch.object(cs.urllib.request, "urlopen", urlopen)

    def test_token_in_the_header_to_the_api_only(self):
        seen, patch = self.opened()
        ct = cs.CardTrader(TOKEN, 9e18)
        with patch, mock.patch.object(cs, "CT_PAUSE", 0):
            ct.get("/blueprints/export", expansion_id=10)
            ct.picture("https://www.cardtrader.com/uploads/blueprints/image/501/x.jpg")
        api, pic = seen
        self.assertEqual(api.full_url, "https://api.cardtrader.com/api/v2/blueprints/export?expansion_id=10")
        self.assertEqual(api.get_header("Authorization"), "Bearer " + TOKEN)
        self.assertEqual(api.get_method(), "GET")
        self.assertIsNone(pic.get_header("Authorization"))
        self.assertNotIn(TOKEN, pic.full_url + api.full_url)

    def test_a_refused_token_says_so_without_the_token(self):
        seen, patch = self.opened(401)
        ct = cs.CardTrader(TOKEN, 9e18)
        with patch, mock.patch.object(cs, "CT_PAUSE", 0):
            with self.assertRaises(cs.Blocked) as err:
                ct.get("/games")
        self.assertIn("didn't accept the token", str(err.exception))
        self.assertNotIn(TOKEN, str(err.exception))


# ------------------------------------------------------------------ what's in each set's packs, boxes and decks
SET_PAGES = {
    "Battles of Legend: Monster Mayhem": "'''Battles of Legend: Monster Mayhem''' is a [[booster pack]].\n==Breakdown==\nEach pack contains 5 cards: 1 [[Secret Rare]].\nEach Booster Box contains 24 packs.",
    "Structure Deck: Blue-Eyes White Destiny": "==Breakdown==\nIn the TCG, each Structure Deck contains:\n* 1 Preconstructed Deck of 46 cards\n* 2 [[Ultra Rare]]s",
    "Legendary Decks II": "The set contains:\n* 3 preconstructed Decks\nEach of the 3 preconstructed Decks include the following:\n* 43-card Deck",
}
SET_TCG = {"groups": [[1, "Battles of Legend: Monster Mayhem", "BLMM", "2025-06-13"], [2, "Structure Deck: Blue-Eyes White Destiny", "SDWD", "2025-01-10"],
                      [3, "Old Set", "OLD", "2010-01-01"], [4, "Judge Promotional Cards", "", "2019-01-01"], [5, "Legendary Decks II", "LDK2", "2016-10-07"],
                      [6, "Cards Only Set", "COS", "2024-01-01"]],
           "rarities": ["Common", ""],
           "products": [[1, 0, "Battles of Legend: Monster Mayhem Booster Box", "", 1, [], 1], [2, 0, "Battles of Legend: Monster Mayhem Booster Pack", "", 1, [], 1],
                        [3, 1, "Structure Deck: Blue-Eyes White Destiny", "", 1, [], 1], [4, 2, "Old Set Booster Pack", "", 1, [], 1],
                        [5, 3, "Official Judge Field Center Token: Ash Blossom", "", 1, [], 1, 1], [6, 4, "Legendary Decks II", "", 1, [], 1],
                        [7, 5, "Some Card", "COS-EN001", 0, []]]}


class SetBreakdowns(Job):
    def setUp(self):
        super().setUp()
        self.yp.galleries.update({k: ([], v) for k, v in SET_PAGES.items()})
        self.write(self.tcg, "TCG_DATA", SET_TCG)

    def sets(self):
        with open(os.path.join(self.out, "sets.json")) as f:
            return json.load(f)["sets"]

    def asked(self, start=0):
        return [urllib.parse.parse_qs(urllib.parse.urlsplit(u).query).get("titles", [""])[0] for u in self.yp.calls[start:] if "prop=revisions" in u]

    def test_whats_in_each_sets_packs_boxes_and_decks(self):
        self.run_job()
        got = self.sets()
        # (each set with sealed product, newest first; not a set of single cards, not field center cards)
        self.assertEqual(sorted(got), ["Battles of Legend: Monster Mayhem", "Legendary Decks II", "Old Set", "Structure Deck: Blue-Eyes White Destiny"])
        self.assertEqual(self.asked()[:4], ["Battles of Legend: Monster Mayhem", "Structure Deck: Blue-Eyes White Destiny", "Legendary Decks II", "Old Set"])
        strip = lambda v: {k: v[k] for k in ("pack", "box", "deck", "decks")}
        self.assertEqual(strip(got["Battles of Legend: Monster Mayhem"]), {"pack": 5, "box": 24, "deck": None, "decks": None})
        self.assertEqual(strip(got["Structure Deck: Blue-Eyes White Destiny"]), {"pack": None, "box": None, "deck": 46, "decks": 1})
        self.assertEqual(strip(got["Legendary Decks II"]), {"pack": None, "box": None, "deck": 43, "decks": 3})
        self.assertEqual(strip(got["Old Set"]), {"pack": None, "box": None, "deck": None, "decks": None})
        line = next(l for l in self.quiet if l.startswith("Set breakdowns"))
        self.assertEqual(line, "Set breakdowns from Yugipedia: 4 read this run (1 with cards per pack, 2 with a deck's size); 3 of 4 sets known")
        # (the next run: none read again; a page that said nothing, after a month; one that did, after half a year)
        before = len(self.yp.calls)
        self.run_job()
        self.assertEqual(self.asked(before), [])
        data = {"v": 1, "sets": self.sets()}
        data["sets"]["Old Set"]["t"] = "2000-01-01"
        with open(os.path.join(self.out, "sets.json"), "w") as f:
            json.dump(data, f)
        before = len(self.yp.calls)
        self.run_job()
        self.assertEqual(self.asked(before), ["Old Set"])

    def test_a_few_sets_a_night(self):
        with mock.patch.object(cs, "SET_READS", 2):
            self.run_job()
            self.assertEqual(sorted(self.sets()), ["Battles of Legend: Monster Mayhem", "Structure Deck: Blue-Eyes White Destiny"])
            self.run_job()
        self.assertEqual(len(self.sets()), 4)

    def test_the_words_it_reads(self):
        read = cs.read_breakdown
        self.assertEqual(read("Rarity Collection", "Each [[Booster Pack]] contains nine cards. 24 packs per box.")["pack"], 9)
        self.assertEqual(read("Rarity Collection", "Each [[Booster Pack]] contains nine cards. 24 packs per box.")["box"], 24)
        self.assertEqual(read("Chaos Origins", "This set contains 100 cards in total. Each 9-card pack has ...")["pack"], 9)
        # (a booster set's size is never taken for a deck's)
        self.assertIsNone(read("Chaos Origins", "This set contains 100 cards in total.")["deck"])
        self.assertEqual(read("Structure Deck: Yugi", "Each Structure Deck: Yugi contains 56 cards in total.")["deck"], 56)
        # (numbers out of reason: not taken)
        self.assertIsNone(read("Odd", "Each pack contains 95 cards.")["pack"])


for _name in [n for n in dir(Job) if n.startswith("test_") and n not in SetBreakdowns.__dict__]:
    setattr(SetBreakdowns, _name, None)


class PackSizesFile(unittest.TestCase):
    def test_packs_json_and_its_stamp(self):
        sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "next", "tools"))
        import build_packs
        data = build_packs.build({"sets": {"Battles of Legend: Monster Mayhem": {"pack": 5, "box": 24, "deck": None, "decks": None, "t": "x"},
                                           "Structure Deck: X": {"pack": None, "box": None, "deck": 46, "decks": 1},
                                           "Nothing Known": {"pack": None, "box": None, "deck": None, "decks": None},
                                           "Odd": {"pack": 500, "box": True, "deck": "x", "decks": 99}}})
        self.assertEqual(data, {"format": 1, "sets": {"Battles of Legend: Monster Mayhem": [5, 24, 0, 0], "Structure Deck: X": [0, 0, 46, 1]}})
        out = tempfile.mkdtemp()
        with open(os.path.join(out, "version.json"), "w") as f:
            json.dump({"catalog": "a"}, f)
        stamp = build_packs.write(out, data)
        with open(os.path.join(out, "version.json")) as f:
            self.assertEqual(json.load(f), {"catalog": "a", "packs": stamp})
        with open(os.path.join(out, "packs.json")) as f:
            self.assertEqual(json.load(f), data)


if __name__ == "__main__":
    unittest.main()
