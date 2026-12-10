"""Moving copies to another place from a card's page: which copies, how many (the rest stay where they are), where to
(a place you have or a new one); onto a copy just like them that's already there, else a copy of their own; graded
ones never mixed with raw ones, ones away at a grading company not offered; undone in one tap.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS, choose_place

ITEMS = [
    {"id": "a", "pid": 11, "ed": "1st Edition", "cond": "NM", "qty": 4, "paid": 2, "place": "Binder A", "stock": False, "note": "", "added": "2026-12-01"},
    {"id": "b", "pid": 11, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": 2, "place": "Deck box", "stock": False, "note": "", "added": "2026-12-02"},
    {"id": "g", "pid": 11, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": 2, "place": "Slabs", "stock": False, "note": "", "added": "2026-12-03",
     "grade": {"co": "PSA", "g": "10"}},
    {"id": "z", "pid": 11, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": 2, "place": "", "stock": False, "note": "", "added": "2026-12-04",
     "grading": {"co": "PSA", "sent": "2026-12-05"}},
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class MoveCopies(unittest.TestCase):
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

    def open(self, copy="a"):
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
        page.evaluate("c => { location.hash = '#/card/11?copy=' + c; }", copy)
        page.wait_for_selector(".copies-move")
        return page

    def items(self, page):
        return {x["id"]: (x["qty"], x.get("place", ""), x.get("paid"), bool(x.get("grade"))) for x in page.evaluate("window.cvn.store.db.items.filter(x => x.pid === 11)")}

    def start_move(self, page, which=None):
        page.locator(".copies-move").click()
        page.wait_for_selector(".move-sheet")
        if which:
            page.locator(".move-sheet .row", has_text=which).click()

    def test_some_of_them_onto_a_copy_already_there(self):
        page = self.open()
        self.start_move(page)
        # (the copy you came in on, first; every copy but the one away at PSA; all of them to start)
        rows = page.locator(".move-sheet .rows .row")
        self.assertEqual(rows.count(), 3)
        self.assertEqual(page.locator(".move-sheet .row[aria-pressed=true] .row-sub").inner_text(), "Binder A")
        self.assertEqual(page.inner_text(".move-sheet .stepper output"), "4")
        # (nowhere new chosen yet: can't move)
        self.assertTrue(page.locator(".move-sheet .btn-ink").is_disabled())
        page.locator(".move-sheet [aria-label='One fewer']").click()
        page.locator(".move-sheet [aria-label='One fewer']").click()
        self.assertIn("2 stay in Binder A", page.inner_text(".move-sheet .stepper + .hint"))
        choose_place(page, "Deck box")
        self.assertEqual(page.inner_text(".move-sheet .btn-ink"), "Move 2 copies to Deck box")
        page.locator(".move-sheet .btn-ink").click()
        page.wait_for_selector(".move-sheet", state="detached")
        self.assertIn("Moved 2 copies of Magician of Dark Chaos to Deck box", page.inner_text(".toast"))
        # (2 stay in Binder A; onto the same kind of copy in the deck box, not a new one)
        got = self.items(page)
        self.assertEqual(got["a"], (2, "Binder A", 2, False))
        self.assertEqual(got["b"], (3, "Deck box", 2, False))
        self.assertEqual(len(got), 4)
        # (undone)
        page.locator(".toast button", has_text="Undo").click()
        got = self.items(page)
        self.assertEqual(got["a"], (4, "Binder A", 2, False))
        self.assertEqual(got["b"], (1, "Deck box", 2, False))

    def test_all_or_one_to_a_new_place(self):
        page = self.open()
        # all of them: the same copy, in its new place
        self.start_move(page)
        choose_place(page, "Trade binder")
        page.locator(".move-sheet .btn-ink").click()
        self.assertEqual(self.items(page)["a"], (4, "Trade binder", 2, False))
        # one of them: a copy of its own there, the same in every other way
        self.start_move(page, "Trade binder")
        for _ in range(3):
            page.locator(".move-sheet [aria-label='One fewer']").click()
        choose_place(page, "Shelf")
        page.locator(".move-sheet .btn-ink").click()
        got = self.items(page)
        self.assertEqual(got["a"], (3, "Trade binder", 2, False))
        new = [k for k in got if k not in ("a", "b", "g", "z")]
        self.assertEqual(len(new), 1)
        self.assertEqual(got[new[0]], (1, "Shelf", 2, False))
        moved = page.evaluate("id => window.cvn.store.db.items.find(x => x.id === id)", new[0])
        self.assertEqual((moved["ed"], moved["cond"], moved["stock"]), ("1st Edition", "NM", False))
        # (to the place they're already in: can't)
        self.start_move(page, "Shelf")
        choose_place(page, "Shelf")
        self.assertTrue(page.locator(".move-sheet .btn-ink").is_disabled())
        self.assertEqual(page.inner_text(".move-sheet .btn-ink"), "Choose where they go")

    def test_a_graded_copy_stays_its_own(self):
        page = self.open("g")
        self.start_move(page)
        self.assertEqual(page.locator(".move-sheet .row[aria-pressed=true] .row-title").inner_text(), "×1 · PSA 10")
        self.assertEqual(page.locator(".move-sheet .stepper").count(), 0)         # (just the one: no how-many)
        choose_place(page, "Deck box")
        page.locator(".move-sheet .btn-ink").click()
        got = self.items(page)
        self.assertEqual(got["g"], (1, "Deck box", 2, True))
        self.assertEqual(got["b"], (1, "Deck box", 2, False))                    # (not mixed with the raw one)


if __name__ == "__main__":
    unittest.main()
