"""Icons keep to their size on every screen: an icon in a box with no size of its own (Settings' Appearance row, say)
once stretched to fill it, hundreds of pixels across. Unfolded (wide, tabs at the side) and folded (narrow).
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS

SCREENS = ["#/", "#/sets", "#/decks", "#/decks/builder", "#/market", "#/hunt", "#/shop", "#/settings", "#/appearance", "#/add", "#/insights", "#/card/11"]
BIG = """() => [...document.querySelectorAll('svg[viewBox="0 0 24 24"]')].map(s => { const r = s.getBoundingClientRect(); return [s.closest('[class]') ? s.closest('[class]').className : '', Math.round(r.width), Math.round(r.height)]; })
  .filter(([, w, h]) => w > 64 || h > 64)"""


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Icons(unittest.TestCase):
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

    def test_no_icon_stretched(self):
        for w, h in ((957, 673), (461, 678)):
            ctx = self.browser.new_context(viewport={"width": w, "height": h})
            self.addCleanup(ctx.close)
            ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
            page = ctx.new_page()
            page.goto(self.url)
            page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
            page.evaluate("() => window.cvn.store.put('items', {id: 'a', pid: 11, ed: '1st Edition', cond: 'NM', qty: 1, place: 'Box', stock: false, added: '2026-12-01'})")
            # (a deck from Claude kept, so its row shows on the deck builder)
            page.evaluate("localStorage.setItem('cvn.aiDeck', JSON.stringify({at: '2026-12-20T00:00:00Z', name: 'Dragon Ash', format: 'Advanced', checked: {main: [], extra: [], side: [], notes: [], size: 0}}))")
            for screen in SCREENS:
                page.evaluate("h => { location.hash = h; }", screen)
                page.wait_for_timeout(350)
                self.assertEqual(page.evaluate(BIG), [], "%s at %dx%d" % (screen, w, h))
            page.evaluate("location.hash = '#/settings'")
            page.wait_for_selector("a.row[href='#/appearance']")
            sizes = page.evaluate("[...document.querySelectorAll(\"a.row[href='#/appearance'] svg\")].map(s => Math.round(s.getBoundingClientRect().width))")
            self.assertEqual(sizes, [22, 22])


if __name__ == "__main__":
    unittest.main()
