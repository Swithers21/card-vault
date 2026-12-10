"""Start a master set: every set there is to collect in the language (not just the newest), newest first under its year;
found by name or code; sets with nothing to collect (only boxes and packs) left out.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, price

# (150 sets, one a year-ish apart: 2002 to 2026; and one with only a booster box)
GROUPS = [[1000 + i, "Old Set %03d" % i, "OS%02d" % (i % 100), "%d-%02d-01" % (2002 + i // 6, 1 + i % 6 * 2)] for i in range(150)] + [
    [2000, "Maze of Muertos", "MZMU", "2026-02-20"], [2001, "Only A Box", "OBOX", "2026-03-01"], [2002, "Some Promo", "", ""]]
PRODUCTS = [[50000 + i, i, "Card %d" % i, "OS%02d-EN001" % (i % 100), 0, price(1)] for i in range(150)] + [
    [60000, 150, "Muertos Card", "MZMU-EN001", 0, price(1)], [60001, 151, "Only A Box Booster Box", "", 4, price(90), 1], [60002, 152, "Promo Card", "", 0, price(1)]]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class EverySet(unittest.TestCase):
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

    def test_every_set(self):
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("location.hash = '#/new-set/set'")
        page.wait_for_selector(".set-count")
        # (all 152 with cards: the box-only one left out; the oldest there too)
        self.assertEqual(page.inner_text(".set-count"), "152 English sets, newest first")
        self.assertEqual(page.locator(".set-year .row").count(), 152)
        years = page.locator(".set-year-h").all_text_contents()      # (years off screen aren't drawn till scrolled to: their text, still there)
        self.assertEqual(years[:2], ["2026", "2025"])
        self.assertEqual(years[-2:], ["2002", "Date unknown"])
        self.assertEqual(page.locator(".set-year").first.locator(".row .row-title").first.inner_text(), "Old Set 149")      # (Nov 2026: the newest)
        self.assertIn("Old Set 000", page.locator(".set-year", has_text="2002").text_content())
        self.assertNotIn("Only A Box", page.text_content("#main"))
        # (found by name or code)
        page.fill("input[aria-label='Find a set']", "mzmu")
        page.wait_for_function("document.querySelector('.set-count').innerText === '1 set found'")
        self.assertEqual(page.locator(".set-year .row .row-title").all_inner_texts(), ["Maze of Muertos"])
        page.fill("input[aria-label='Find a set']", "zzzz")
        page.wait_for_function("document.querySelector('.set-count').innerText.startsWith('No set found')")
        page.fill("input[aria-label='Find a set']", "old set 000")
        page.wait_for_function("document.querySelectorAll('.set-year .row').length === 1")
        page.locator(".set-year .row").click()
        page.wait_for_selector(".pocket")


if __name__ == "__main__":
    unittest.main()
