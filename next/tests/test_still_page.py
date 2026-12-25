"""The page itself never scrolls; the screen scrolls inside the app's frame. iOS 26 floats bars fixed to the bottom of a
scrolling page up to the middle of the screen as you scroll up (after the keyboard has been up, or with Reduce Motion's
cross-fades): with nothing scrolling the page, the tab bar stays at the bottom, the header at the top.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class StillPage(unittest.TestCase):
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

    def test_the_bar_stays_put(self):
        for w, h in ((673, 957), (390, 844)):
            ctx = self.browser.new_context(viewport={"width": w, "height": h})
            self.addCleanup(ctx.close)
            ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(self.url)
            page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
            items = [{"id": "c%d" % i, "pid": 11 + i % 12, "ed": "1st Edition", "cond": "NM", "qty": 1, "place": "Box %d" % i, "stock": False,
                      "added": "2026-12-%02d" % (1 + i % 20)} for i in range(120)]
            page.evaluate("items => window.cvn.store.put('items', items)", items)
            page.evaluate("location.hash = '#/'")
            page.wait_for_selector(".cards .tile")
            bar = "(() => { const r = document.querySelector('.tabbar').getBoundingClientRect(); return [Math.round(r.bottom), Math.round(r.top)]; })()"
            self.assertEqual(page.evaluate(bar)[0], h)
            # (the page: nothing to scroll; the screen: plenty)
            self.assertLessEqual(page.evaluate("document.scrollingElement.scrollHeight"), h)
            self.assertGreater(page.evaluate("document.querySelector('.shell').scrollHeight"), 2 * h)
            # (down by a swipe, then back up part way: the page never moves; the bar stays at the bottom, the header at the top)
            page.mouse.move(w / 2, h / 2)
            for dy in (900, 900, -500, -300):
                page.mouse.wheel(0, dy)
                page.wait_for_timeout(120)
                self.assertEqual(page.evaluate("window.scrollY"), 0)
                self.assertEqual(page.evaluate(bar)[0], h)
                self.assertEqual(round(page.evaluate("document.querySelector('header.top').getBoundingClientRect().top")), 0)
            self.assertGreater(page.evaluate("document.querySelector('.shell').scrollTop"), 500)
            # (a field focused and left, as when the keyboard comes and goes: still all in place)
            page.locator("[aria-label='Find in your cards']").first.click()
            page.keyboard.type("dark")
            page.locator("header.top h1").click()
            page.wait_for_timeout(400)
            self.assertEqual(page.evaluate("window.scrollY"), 0)
            self.assertEqual(page.evaluate(bar)[0], h)
            # (and the next tab starts at its top)
            y = page.evaluate("document.querySelector('.shell').scrollTop")
            page.locator(".tab", has_text="Sets").click()
            page.wait_for_function("document.querySelector('header.top h1').innerText === 'Master sets'")
            self.assertEqual(page.evaluate("document.querySelector('.shell').scrollTop"), 0)
            # (and back: where you were on your cards, as the browser would for a page that scrolls)
            page.go_back()
            page.wait_for_function("y => Math.abs(document.querySelector('.shell').scrollTop - y) < 2", arg=y, timeout=5000)
            self.assertEqual(page.evaluate(bar)[0], h)
            self.assertEqual(errors, [])

    def test_back_to_your_spot_from_a_card(self):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        items = [{"id": "c%d" % i, "pid": 11 + i % 12, "ed": "1st Edition", "cond": "NM", "qty": 1, "place": "Box %d" % i, "stock": False,
                  "added": "2026-12-%02d" % (1 + i % 20)} for i in range(120)]
        page.evaluate("items => window.cvn.store.put('items', items)", items)
        page.evaluate("location.hash = '#/'")
        page.wait_for_selector(".cards .tile")
        page.evaluate("document.querySelector('.shell').scrollTo(0, 1500)")
        page.wait_for_timeout(150)
        # (a card's page starts at its top; the in-app back button returns to the spot in the list)
        page.evaluate("[...document.querySelectorAll('.cards a.tile')].find(t => t.getBoundingClientRect().top > 100).click()")
        page.wait_for_selector(".copies-move, .card-head, .back")
        page.wait_for_function("location.hash.startsWith('#/card/')")
        self.assertEqual(page.evaluate("document.querySelector('.shell').scrollTop"), 0)
        page.locator("header.top .back").click()
        page.wait_for_function("Math.abs(document.querySelector('.shell').scrollTop - 1500) < 2", timeout=5000)
        # (a reload keeps it too)
        page.reload()
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded", timeout=15000)
        page.wait_for_function("Math.abs(document.querySelector('.shell').scrollTop - 1500) < 2", timeout=5000)


if __name__ == "__main__":
    unittest.main()
