"""Stand-in pictures for cards TCGplayer has no photo of: YGOPRODeck's full-size picture of each, downloaded once; the
small pictures kept from before swapped for full-size ones (new cards first, within the day's limit), and kept as
they are if the swap can't be made.
Run: python -m unittest discover -s tests
"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import stand_in_images as si  # noqa: E402

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 64
CARDS = {"Old Card": 1, "New Card": 2, "Gone Card": 3}


class FakeYGOPRODeck:
    """Answers card lookups by name, and pictures (small or full size: told apart by their contents)."""
    def __init__(self, broken=()):
        self.asked = []
        self.broken = set(broken)

    def get(self, url, limit=2_000_000):
        self.asked.append(url)
        if "/cardinfo.php?" in url:
            from urllib.parse import urlsplit, parse_qs
            names = parse_qs(urlsplit(url).query).get("name", [""])[0].split("|")
            data = [{"id": CARDS[n], "name": n, "card_images": [{"image_url": "https://images.example/full/%d.jpg" % CARDS[n],
                                                                 "image_url_small": "https://images.example/small/%d.jpg" % CARDS[n]}]}
                    for n in names if n in CARDS]
            return (200, json.dumps({"data": data}).encode()) if data else (400, b"{}")
        if any(("/%d.jpg" % CARDS[n]) in url for n in self.broken):
            return 404, b""
        return 200, JPEG + url.encode()


def data_file(folder, names):
    rows = [[i, 0, n, "SET-EN%03d" % i, 0, [], 0, 1] for i, n in enumerate(names)]
    path = os.path.join(folder, "tcgplayer-data.js")
    with open(path, "w", encoding="utf-8") as f:
        f.write("window.TCG_DATA = " + json.dumps({"format": 4, "products": rows}) + ";")
    return path


class StandIns(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.out = os.path.join(self.dir, "card-images")
        os.makedirs(self.out)
        self.real_get = si.get
        self.addCleanup(setattr, si, "get", self.real_get)
        self.quiet = []
        self.addCleanup(setattr, si, "say", si.say)
        si.say = self.quiet.append

    def keep(self, key, body, index):
        with open(os.path.join(self.out, key + ".jpg"), "wb") as f:
            f.write(body)
        with open(os.path.join(self.out, "index.json"), "w") as f:
            json.dump(index, f)

    def picture(self, key):
        with open(os.path.join(self.out, key + ".jpg"), "rb") as f:
            return f.read()

    def index(self):
        with open(os.path.join(self.out, "index.json")) as f:
            return json.load(f)

    def run_job(self, fake, names=("Old Card", "New Card")):
        si.get = fake.get
        return si.run(data_file(self.dir, names), self.out)

    def test_full_size_pictures_and_the_small_ones_swapped(self):
        self.keep("oldcard", JPEG + b"small", {"oldcard": {"id": 1, "t": 1}})
        fake = FakeYGOPRODeck()
        self.run_job(fake)
        self.assertIn(b"/full/2.jpg", self.picture("newcard"))
        self.assertIn(b"/full/1.jpg", self.picture("oldcard"))
        self.assertTrue(self.index()["oldcard"]["full"] and self.index()["newcard"]["full"])
        self.assertFalse([u for u in fake.asked if "/small/" in u])
        # (the next day: nothing asked for again)
        again = FakeYGOPRODeck()
        self.run_job(again)
        self.assertEqual(again.asked, [])
        self.assertIn("0 small ones still to swap", self.quiet[-1])

    def test_new_cards_first_within_the_days_limit(self):
        self.keep("oldcard", JPEG + b"small", {"oldcard": {"id": 1, "t": 1}})
        real = si.MAX_DOWNLOADS
        si.MAX_DOWNLOADS = 1
        self.addCleanup(setattr, si, "MAX_DOWNLOADS", real)
        self.run_job(FakeYGOPRODeck())
        self.assertIn(b"/full/2.jpg", self.picture("newcard"))
        self.assertEqual(self.picture("oldcard"), JPEG + b"small")
        self.assertIn("1 small ones still to swap", self.quiet[-1])

    def test_a_swap_that_cant_be_made_keeps_the_small_one(self):
        self.keep("oldcard", JPEG + b"small", {"oldcard": {"id": 1, "t": 1}})
        self.run_job(FakeYGOPRODeck(broken=["Old Card"]))
        self.assertEqual(self.picture("oldcard"), JPEG + b"small")
        self.assertNotIn("miss", self.index()["oldcard"])


if __name__ == "__main__":
    unittest.main()
