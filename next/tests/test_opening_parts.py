"""Opening what has packs, decks, a promo pack, or some of each: each part filled one at a time (the decks, then the
packs, then the promo pack), moving on to the next by itself once one has as many cards as it holds (from each set's
Yugipedia page, put in or changed when you open it, and remembered for the set); the promo pack's cards found in any set.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, price
from test_openings import GROUPS as BASE_GROUPS, PRODUCTS as BASE_PRODUCTS, pull

GROUPS = BASE_GROUPS + [[3, "Structure Deck: Blue-Eyes White Destiny", "SDWD", "2025-01-10"]]
PRODUCTS = BASE_PRODUCTS + [
    [352, 0, "Battles of Legend: Monster Mayhem Special Edition", "", 4, price(12.0), 1],
    [500, 2, "Blue-Eyes White Dragon", "SDWD-EN001", 0, price(1.0)], [501, 2, "Sage with Eyes of Blue", "SDWD-EN002", 0, price(0.5)],
    [502, 2, "Blue-Eyes Alternative White Dragon", "SDWD-EN003", 2, price(4.0)], [503, 2, "The White Stone of Ancients", "SDWD-EN004", 0, price(0.3)],
    [550, 2, "Structure Deck: Blue-Eyes White Destiny", "", 4, price(10.0), 1],
]
PACKS = {"Battles of Legend: Monster Mayhem": {"pack": 5, "box": 24}, "Structure Deck: Blue-Eyes White Destiny": {"deck": 4, "decks": 1}}
COPY = "{id: '%s', pid: %d, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: 'Sealed shelf', stock: false, note: '', added: '2026-12-03T20:00:00Z'}"


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class OpeningParts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS, packs=PACKS)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def open_app(self, *copies):
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        for c in copies:
            page.evaluate("() => window.cvn.store.put('items', %s)" % c)
        return page

    def sheet(self, page, pid, copy):
        page.evaluate("location.hash = '#/card/%d?copy=%s'" % (pid, copy))
        page.locator("button", has_text="Open it").click()
        page.wait_for_selector(".sheet .btn-ink:not([disabled])")

    def brk(self, page):
        return page.evaluate("window.cvn.store.db.breaks[0]")

    def now(self, page):
        return page.inner_text(".pack-now h2").replace("\n", " ")

    def test_a_box_moves_on_to_the_next_pack_by_itself(self):
        page = self.open_app(COPY % ("box", 350))
        self.sheet(page, 350, "box")
        # (its set's numbers, from Yugipedia: 24 packs, 5 cards a pack; one at a time to start)
        self.assertEqual(page.input_value(".sheet input[aria-label='Packs in it']"), "24")
        self.assertEqual(page.input_value(".sheet input[aria-label='Cards in a pack']"), "5")
        self.assertIn("Pack: from Yugipedia", page.inner_text(".open-whence"))
        self.assertEqual(page.locator(".sheet input[aria-label='Cards in a deck']").count(), 0)
        page.fill(".sheet input[aria-label='Packs in it']", "3")
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".pack-now")
        self.assertEqual(self.now(page), "Pack 1 of 3 · 0 of 5 cards")
        for _ in range(4):
            pull(page, "babel")
        self.assertEqual(self.now(page), "Pack 1 of 3 · 4 of 5 cards")
        pull(page, "sheou")
        # (the fifth card: pack 1 is done, on to pack 2)
        self.assertIn("Pack 1 is done: on to pack 2", page.inner_text(".toast"))
        self.assertEqual(self.now(page), "Pack 2 of 3 · 0 of 5 cards")
        self.assertEqual(self.brk(page)["opened"], 2)
        for _ in range(5):
            pull(page, "imps")
        self.assertEqual(self.now(page), "Pack 3 of 3 · 0 of 5 cards")
        for _ in range(5):
            pull(page, "lurrie")
        # (the last pack: it stays, and says so)
        self.assertIn("That was the last one", page.inner_text(".toast"))
        self.assertEqual(self.now(page), "Pack 3 of 3 · 5 of 5 cards")
        self.assertEqual(sorted({(x["pack"], x["qty"]) for x in self.brk(page)["pulls"]}), [(1, 1), (1, 4), (2, 5), (3, 5)])

    def test_a_structure_deck(self):
        page = self.open_app(COPY % ("sd", 550))
        self.sheet(page, 550, "sd")
        # (a deck: no packs, one deck of 4 cards, from Yugipedia)
        self.assertEqual(page.input_value(".sheet input[aria-label='Packs in it']"), "0")
        self.assertEqual(page.inner_text(".sheet .open-count .stepper output"), "1")
        self.assertEqual(page.input_value(".sheet input[aria-label='Cards in a deck']"), "4")
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".pack-now")
        self.assertEqual(self.now(page), "Deck 1 · 0 of 4 cards")
        self.assertEqual(page.locator(".pack-chip").all_inner_texts()[0].split("\n")[0], "Deck")
        for name in ("blue-eyes white dragon", "sage", "alternative", "white stone"):
            pull(page, name)
        self.assertIn("That was the last one", page.inner_text(".toast"))
        self.assertIn("4 cards pulled from 1 deck", page.inner_text(".open-worth"))
        page.locator("button", has_text="Done opening").click()
        page.wait_for_function("!!window.cvn.store.db.breaks[0].done")
        self.assertIsNone(self.brk(page)["left"])                                          # (no packs to put back)
        page.evaluate("location.hash = '#/insights/openings'")
        page.wait_for_selector(".rows .row")
        self.assertEqual(page.inner_text(".rows .row .code").split(), ["1", "deck"])

    def test_decks_packs_and_a_promo_pack(self):
        page = self.open_app(COPY % ("se", 352))
        self.sheet(page, 352, "se")
        # (a Special Edition: a promo pack, to start)
        self.assertEqual(page.locator(".sheet [aria-label='Promo pack'] .chip[aria-pressed=true]").inner_text(), "Yes")
        page.fill(".sheet input[aria-label='Packs in it']", "2")
        page.locator(".sheet [aria-label='One more deck']").click()
        self.assertEqual(page.input_value(".sheet input[aria-label='Cards in a pack']"), "5")
        page.fill(".sheet input[aria-label='Cards in a deck']", "2")
        page.fill(".sheet input[aria-label='Cards in the promo pack']", "1")
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".pack-now")
        # (the deck first, then the packs, then the promo pack)
        self.assertEqual([c.split("\n")[0] for c in page.locator(".pack-chip").all_inner_texts()], ["Deck", "1", "Promo"])
        self.assertEqual(self.now(page), "Deck 1 · 0 of 2 cards")
        pull(page, "babel")
        pull(page, "babel")
        self.assertIn("Deck 1 is done: on to pack 1", page.inner_text(".toast"))
        for _ in range(5):
            pull(page, "imps")
        self.assertEqual(self.now(page), "Pack 2 of 2 · 0 of 5 cards")
        for _ in range(5):
            pull(page, "lurrie")
        # (the promo pack: its cards from any set)
        self.assertEqual(self.now(page), "Promo pack · 0 of 1 cards")
        self.assertIn("Searching every set", page.inner_text("#main"))
        pull(page, "chaos dragon")
        self.assertIn("That was the last one", page.inner_text(".toast"))
        self.assertEqual([c.split("\n")[0] for c in page.locator(".pack-chip").all_inner_texts()], ["Deck", "1", "2", "Promo"])
        b = self.brk(page)
        self.assertEqual((b["packsIn"], b["decksIn"], b["promoIn"], b["opened"]), (2, 1, 1, 2))
        self.assertEqual(sorted({(str(x["pack"]), x["pid"]) for x in b["pulls"]}), [("1", 304), ("2", 308), ("d1", 301), ("promo", 400)])
        self.assertIn("pulled from 2 packs, 1 deck and a promo pack", page.inner_text(".open-worth"))
        # (back to the deck: its own cards)
        page.locator(".pack-chip[aria-label='Deck 1']").click()
        self.assertEqual(self.now(page), "Deck 1 · 2 of 2 cards")
        self.assertIn("Searching Battles of Legend", page.inner_text("#main"))
        # (the sizes you put in kept for the set, on your other devices too; the one as it came from Yugipedia, not)
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.packSizes"), {"Battles of Legend: Monster Mayhem": {"deck": 2, "promo": 1}})
        self.assertGreater(page.evaluate("window.cvn.store.db.settings.packSizesMod"), 0)
        # (and offered next time)
        page.evaluate("() => window.cvn.store.put('items', %s)" % (COPY % ("se2", 352)))
        self.sheet(page, 352, "se2")
        self.assertEqual(page.input_value(".sheet input[aria-label='Cards in a deck']"), "2")
        self.assertIn("Deck: as you set it last time", page.inner_text(".open-whence"))

    def test_no_size_no_moving_on(self):
        page = self.open_app(COPY % ("se", 352))
        self.sheet(page, 352, "se")
        page.fill(".sheet input[aria-label='Packs in it']", "2")
        page.fill(".sheet input[aria-label='Cards in a pack']", "")
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".pack-now")
        for _ in range(6):
            pull(page, "babel")
        self.assertEqual(self.now(page), "Pack 1 of 2")
        page.locator("button", has_text="Next pack").click()
        self.assertEqual(self.now(page), "Pack 2 of 2")
        page.locator("button", has_text="Promo pack").click()
        self.assertEqual(self.now(page), "Promo pack")


if __name__ == "__main__":
    unittest.main()
