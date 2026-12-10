"""Moving many cards at once from your collection: Move cards, tap the ones to move (all their copies to start), how
many of each on top of the card, then one place for them all; onto copies just like them already there, ones already
there left where they are, ones away being graded not offered; undone in one tap.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS, choose_place

ITEMS = [
    {"id": "a", "pid": 11, "ed": "1st Edition", "cond": "NM", "qty": 4, "paid": 2, "place": "Binder A", "stock": False, "note": "", "added": "2026-12-01"},
    {"id": "b", "pid": 13, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": None, "place": "Binder A", "stock": False, "note": "", "added": "2026-12-02"},
    {"id": "c", "pid": 15, "ed": "1st Edition", "cond": "NM", "qty": 3, "paid": None, "place": "", "stock": False, "note": "", "added": "2026-12-03"},
    {"id": "d", "pid": 21, "ed": "1st Edition", "cond": "NM", "qty": 2, "paid": None, "place": "Binder B", "stock": False, "note": "", "added": "2026-12-04"},
    {"id": "e", "pid": 11, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": 2, "place": "Deck box", "stock": False, "note": "", "added": "2026-12-05"},
    {"id": "g", "pid": 12, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": None, "place": "", "stock": False, "note": "", "added": "2026-12-06",
     "grading": {"co": "PSA", "sent": "2026-12-07"}},
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class MoveMany(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def open(self):
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("items => window.cvn.store.put('items', items)", ITEMS)
        page.evaluate("location.hash = '#/'")
        page.wait_for_function("document.querySelectorAll('.cards .tile .tile-name').length && ![...document.querySelectorAll('.tile-name')].some(t => t.innerText === '…')")
        page.locator("button", has_text="Move cards").click()
        page.wait_for_selector(".pick-bar")
        return page

    def card(self, page, copy):
        """The button for picking copy `copy` (by the place it's in and its name)."""
        it = next(x for x in ITEMS if x["id"] == copy)
        name = next(p[2] for p in PRODUCTS if p[0] == it["pid"]).split(" (")[0]
        return page.locator(".pick-hit[aria-label^='Pick %s%s'], .pick-hit[aria-label^='Unpick %s%s']" % (
            name, ", in " + it["place"] if it["place"] else "", name, ", in " + it["place"] if it["place"] else ""))

    def items(self, page):
        return {x["id"]: (x["qty"], x.get("place", "")) for x in page.evaluate("window.cvn.store.db.items")}

    def bar(self, page):
        return page.inner_text(".pick-bar p")

    def test_pick_how_many_and_where(self):
        page = self.open()
        self.assertEqual(self.bar(page), "Tap the cards to move")
        self.assertTrue(page.locator(".pick-bar .btn-ink").is_disabled())
        # (away being graded: can't be picked)
        self.assertTrue(page.locator(".pick-hit[aria-label*='away being graded']").is_disabled())
        # (picked: all 4 to start, then 2 of them)
        self.card(page, "a").click()
        self.assertEqual(self.card(page, "a").get_attribute("aria-pressed"), "true")
        tile = page.locator(".pick-tile[data-picked=true]")
        self.assertEqual(tile.locator("output").inner_text().replace("\n", ""), "4/4")
        self.assertEqual(self.bar(page), "4 cards picked")
        tile.locator("[aria-label='One fewer Magician of Dark Chaos']").click()
        tile.locator("[aria-label='One fewer Magician of Dark Chaos']").click()
        self.assertEqual(tile.locator("output").inner_text().replace("\n", ""), "2/4")
        self.assertEqual(self.card(page, "a").get_attribute("aria-pressed"), "true")     # (the count doesn't unpick it)
        # (a card with one copy: no count on it)
        self.card(page, "c").click()
        self.card(page, "d").click()
        self.assertEqual(self.bar(page), "7 cards picked")
        self.card(page, "d").click()                                                      # (tapped again: unpicked)
        self.assertEqual(self.bar(page), "5 cards picked")
        page.locator(".pick-bar .btn-ink").click()
        page.wait_for_selector(".sheet")
        self.assertEqual(page.inner_text(".sheet h2"), "Move 5 cards")
        self.assertIn("From Binder A (2), No place (3)", page.inner_text(".sheet"))
        self.assertEqual(page.inner_text(".sheet .btn-ink"), "Choose where they go")
        self.assertTrue(page.locator(".sheet .btn-ink").is_disabled())
        choose_place(page, "Deck box")
        page.locator(".sheet .btn-ink", has_text="Move 5 cards to Deck box").click()
        self.assertIn("Moved 5 cards to Deck box", page.inner_text(".toast"))
        self.assertEqual(page.locator(".pick-bar").count(), 0)                            # (done picking)
        # (2 stay in Binder A, 2 join the one just like them in the Deck box; the 3 with no place go there too)
        now = self.items(page)
        self.assertEqual((now["a"], now["e"], now["c"], now["d"]), ((2, "Binder A"), (3, "Deck box"), (3, "Deck box"), (2, "Binder B")))
        self.assertEqual(len(now), len(ITEMS))
        page.locator(".toast button", has_text="Undo").click()
        now = self.items(page)
        self.assertEqual((now["a"], now["e"], now["c"]), ((4, "Binder A"), (1, "Deck box"), (3, "")))
        self.assertEqual(len(now), len(ITEMS))

    def test_pick_all_shown_and_ones_already_there(self):
        page = self.open()
        # (just Binder A's: found by its name)
        page.locator("[aria-label='Find in your cards']").first.click()
        page.fill("input[aria-label='Find in your cards']", "Binder A")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 2")
        page.locator(".pick-line button", has_text="Pick all shown").click()
        self.assertEqual(self.bar(page), "5 cards picked")
        self.assertEqual(page.locator(".pick-line button").inner_text(), "Unpick all")
        # (and one from somewhere else, still picked once the search is cleared)
        page.fill("input[aria-label='Find in your cards']", "")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 6")
        self.card(page, "d").click()
        self.assertEqual(self.bar(page), "7 cards picked")
        page.locator(".pick-tile[data-picked=true] [aria-label='One fewer Other Card']").click()
        self.assertEqual(self.bar(page), "6 cards picked")
        page.locator(".pick-bar .btn-ink").click()
        choose_place(page, "Binder B")
        self.assertIn("1 card is already in Binder B, so it stays put.", page.inner_text(".sheet"))
        page.locator(".sheet .btn-ink", has_text="Move 5 cards to Binder B").click()
        now = self.items(page)
        # (the one already there left as it was: not split in two)
        self.assertEqual((now["a"], now["b"], now["d"]), ((4, "Binder B"), (1, "Binder B"), (2, "Binder B")))
        self.assertEqual(len(now), len(ITEMS))

    def test_two_alike_into_one_and_back(self):
        page = self.open()
        # (2 of Binder A's 4 and the Deck box's 1: just alike, so one copy of 3 in the new place)
        self.card(page, "a").click()
        page.locator(".pick-tile[data-picked=true] [aria-label='One fewer Magician of Dark Chaos']").click()
        page.locator(".pick-tile[data-picked=true] [aria-label='One fewer Magician of Dark Chaos']").click()
        self.card(page, "e").click()
        self.assertEqual(self.bar(page), "3 cards picked")
        page.locator(".pick-bar .btn-ink").click()
        choose_place(page, "Top loaders")
        page.locator(".sheet .btn-ink", has_text="Move 3 cards to Top loaders").click()
        items = page.evaluate("window.cvn.store.db.items")
        there = [(x["pid"], x["qty"]) for x in items if x.get("place") == "Top loaders"]
        self.assertEqual(there, [(11, 3)])
        self.assertEqual(self.items(page)["a"], (2, "Binder A"))
        self.assertNotIn("e", self.items(page))
        # (undone: just as it was, nothing left in the new place)
        page.locator(".toast button", has_text="Undo").click()
        self.assertEqual(self.items(page), {x["id"]: (x["qty"], x["place"]) for x in ITEMS})

    def test_all_already_there_and_cancel(self):
        page = self.open()
        self.card(page, "d").click()
        page.locator(".pick-bar .btn-ink").click()
        choose_place(page, "Binder B")
        self.assertIn("They're all in Binder B already.", page.inner_text(".sheet"))
        self.assertEqual(page.inner_text(".sheet .btn-ink"), "They're already there")
        self.assertTrue(page.locator(".sheet .btn-ink").is_disabled())
        page.locator(".sheet [aria-label='Close']").click()
        # (Cancel: nothing moved, and the cards go back to opening their pages)
        page.locator(".pick-bar button", has_text="Cancel").click()
        self.assertEqual(page.locator(".pick-bar").count(), 0)
        self.assertEqual(page.locator(".cards a.tile").count(), 6)
        self.assertEqual(self.items(page), {x["id"]: (x["qty"], x["place"]) for x in ITEMS})


if __name__ == "__main__":
    unittest.main()
