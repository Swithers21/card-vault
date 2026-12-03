"""Flipping through a master set like a real binder: the black inside cover with page 1 on the right, then two pages
at a time (2 and 3, 4 and 5 ...), ending on the back cover when the pages run out on a left page. Turned with the
arrows, a swipe, or the arrow keys; a page turns over the spine. Arranging shows the pages down the screen.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright
from test_binder import PRODUCTS, GROUPS, LIST


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Flip(unittest.TestCase):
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

    def open(self, motion="reduce", per=9):
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957}, reduced_motion=motion)
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.evaluate("() => { window.cvn.store.put('lists', Object.assign(%s, {per: %d})); }" % (LIST, per))
        page.evaluate("location.hash = '#/set/cori'")
        page.wait_for_selector(".pocket")
        return page

    def at(self, page):
        return page.inner_text(".flip-at")

    def sides(self, page):
        # what each side of the open binder shows: "cover", or how many cards and empty pockets
        return page.evaluate("""[...document.querySelectorAll('.spread > .fside')].map(s => s.classList.contains('cover-in') ? 'cover'
            : s.querySelectorAll('.pocket:not(.filler)').length + '+' + s.querySelectorAll('.filler').length)""")

    def test_flipping_through_like_a_binder(self):
        page = self.open()
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .chip", has_text="Flip like a binder").click()
        page.locator(".sheet [aria-label='Close']").click()
        page.wait_for_selector(".spread")
        self.assertEqual(page.evaluate("window.cvn.store.db.lists[0].view"), "flip")
        # the inside cover, and page 1 on the right
        self.assertEqual(self.at(page), "Inside cover and page 1")
        self.assertEqual(self.sides(page), ["cover", "9+0"])
        self.assertTrue(page.locator("[aria-label='Turn back a page']").is_disabled())
        self.assertIn("0 of 11", page.inner_text(".flip-progress"))
        # 11 cards, 9 to a page: page 2 on the left (2 cards, 7 empty pockets), the back cover on the right
        page.click("[aria-label='Turn the page']")
        page.wait_for_function("document.querySelector('.flip-at').textContent === 'Page 2 and the back cover'")
        self.assertEqual(self.sides(page), ["2+7", "cover"])
        self.assertTrue(page.locator("[aria-label='Turn the page']").is_disabled())
        # back, with the arrow key
        page.keyboard.press("ArrowLeft")
        page.wait_for_function("document.querySelector('.flip-at').textContent === 'Inside cover and page 1'")
        page.keyboard.press("ArrowRight")
        page.wait_for_function("document.querySelector('.flip-at').textContent === 'Page 2 and the back cover'")
        # a pocket opens its card
        self.assertEqual(page.locator(".spread a.pocket").first.get_attribute("href"), "#/card/109")
        self.assertIn("Card 10", page.locator(".spread a.pocket").first.get_attribute("title"))

    def test_two_pages_at_a_time(self):
        page = self.open(per=4)
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {view: 'flip'})); }")
        page.wait_for_selector(".spread")
        self.assertEqual(self.sides(page), ["cover", "4+0"])
        # a swipe to the left turns the page, even one that starts and ends on the same card (without opening it)
        box = page.locator(".spread .fpage a.pocket").first.bounding_box()
        y = box["y"] + box["height"] / 2
        page.mouse.move(box["x"] + box["width"] * 0.85, y)
        page.mouse.down()
        page.mouse.move(box["x"] + box["width"] * 0.15, y + 5, steps=6)
        page.mouse.up()
        page.wait_for_function("document.querySelector('.flip-at').textContent === 'Pages 2 and 3'")
        self.assertEqual(self.sides(page), ["4+0", "3+1"])                              # (11 cards: 4, 4 and 3)
        self.assertEqual(page.evaluate("location.hash"), "#/set/cori")                   # (a swipe isn't a tap on a card)
        self.assertEqual(page.evaluate("getComputedStyle(document.querySelector('.fpage .pockets')).gridTemplateColumns.split(' ').length"), 2)

    def test_a_page_turns_over_the_spine(self):
        page = self.open(motion="no-preference")
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {view: 'flip'})); }")
        page.wait_for_selector(".spread")
        page.click("[aria-label='Turn the page']")
        page.wait_for_selector(".leaf.fwd.go")
        # (turning: page 1 on the front of the leaf, page 2 on its back; underneath, the back cover)
        self.assertEqual(page.evaluate("[...document.querySelectorAll('.leaf .face')].map(f => f.querySelector('.fpage-n') ? f.querySelector('.fpage-n').textContent : 'cover')"), ["1", "2"])
        page.wait_for_selector(".leaf", state="detached")
        self.assertEqual(self.at(page), "Page 2 and the back cover")
        page.click("[aria-label='Turn back a page']")
        page.wait_for_selector(".leaf.back.go")
        page.wait_for_selector(".leaf", state="detached")
        self.assertEqual(self.at(page), "Inside cover and page 1")

    def test_arranging_shows_the_pages_down_the_screen(self):
        page = self.open()
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {view: 'flip'})); }")
        page.wait_for_selector(".spread")
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .btn-ink", has_text="Arrange the pockets").click()
        page.wait_for_selector(".binder.arranging")
        self.assertEqual(page.locator(".spread").count(), 0)
        page.locator(".arrange-bar .arrange-done").click()
        page.wait_for_selector(".spread")

    def test_the_spreads(self):
        page = self.open()
        got = page.evaluate("""async () => {
            const m = await import(new URL('js/screens/binder.js', location.href));
            return [0, 1, 2, 3, 16].map(n => m.spreadsOf(n).map(m.spreadName));
        }""")
        self.assertEqual(got[0], ["An empty binder"])
        self.assertEqual(got[1], ["Inside cover and page 1"])
        self.assertEqual(got[2], ["Inside cover and page 1", "Page 2 and the back cover"])
        self.assertEqual(got[3], ["Inside cover and page 1", "Pages 2 and 3"])
        self.assertEqual(len(got[4]), 9)
        self.assertEqual(got[4][-1], "Page 16 and the back cover")


if __name__ == "__main__":
    unittest.main()
