"""A master set's binder as it is in real life: pages of 4, 9, 12 or 16 pockets, the cards in your own order (tap a
pocket, then the pocket it goes in), pack art, extra copies (decoration) and empty pockets anywhere, kept when tokens
are turned off and on, and the set's own order back in one tap.  Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, price

GROUPS = [[1, "Chaos Origins", "CORI", "2026-07-03"], [2, "Other Set", "OTH", "2025-01-01"]]
PRODUCTS = [[100 + i, 0, "Card %d" % (i + 1), "CORI-EN%03d" % (i + 1), 0, price(1 + i)] for i in range(10)]
PRODUCTS += [
    [110, 0, "Token: Yugi", "TKN5-EN047", 1, price(2)],
    [120, 0, "Chaos Origins Booster Pack [1st Edition]", "", 4, price(4.5), 1],
    [121, 0, "Chaos Origins Sleeved Booster Pack", "", 4, price(5), 1],
    [122, 0, "Chaos Origins Booster Box [1st Edition]", "", 4, price(90), 1],
    [200, 1, "Other Card", "OTH-EN001", 0, price(1)],
    [201, 1, "Other Set Booster Pack", "", 4, price(3), 1],
]
LIST = "{id: 'cori', kind: 'set', setId: 1, code: 'CORI', name: 'Chaos Origins', tokens: true, centers: true, extra: [], skip: [], added: '2026-12-01'}"


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Binder(unittest.TestCase):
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

    def open(self, width=390, height=844):
        ctx = self.browser.new_context(viewport={"width": width, "height": height})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.evaluate("() => { window.cvn.store.put('lists', %s); }" % LIST)
        page.evaluate("location.hash = '#/set/cori'")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 11")
        return page

    def tags(self, page):
        return [t.strip() for t in page.locator(".pocket-tag span").all_text_contents()]

    def layout(self, page):
        return page.evaluate("window.cvn.store.db.lists.find(l => l.id === 'cori').layout || null")

    def arrange(self, page):
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .btn-ink", has_text="Arrange the pockets").click()
        page.wait_for_selector(".arrange-bar")

    def tap(self, page, label):
        page.locator(".pocket[aria-label^='%s']" % label).click()

    def test_pockets_on_a_page(self):
        page = self.open()
        self.assertEqual(page.locator(".page").first.locator(".pocket").count(), 9)
        cols = lambda: page.evaluate("getComputedStyle(document.querySelector('.pockets')).gridTemplateColumns.split(' ').length")
        self.assertEqual(cols(), 3)
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .chip", has_text="16").click()
        page.wait_for_function("document.querySelectorAll('.page').length === 1")
        self.assertEqual(cols(), 4)
        page.locator(".sheet .chip", has_text="12").click()
        page.wait_for_function("document.querySelector('.page').querySelectorAll('.pocket').length === 11")
        self.assertEqual(cols(), 4)                                                     # (4 across, 3 down)
        page.locator(".sheet .chip").filter(has_text="4").last.click()
        page.wait_for_function("document.querySelectorAll('.page').length === 3")      # (11 cards: 4, 4, 3)
        self.assertEqual(cols(), 2)
        self.assertEqual(page.evaluate("window.cvn.store.db.lists[0].per"), 4)

    def test_moving_cards_into_your_order(self):
        page = self.open()
        self.arrange(page)
        self.tap(page, "Card 5 (EN005")
        self.assertIn("Moving Card 5 (EN005 Common)", page.inner_text(".arrange-bar"))
        self.tap(page, "Card 1 (EN001")                    # (it goes in that pocket; the rest shift along)
        page.wait_for_function("document.querySelector('.pocket-tag span').textContent.includes('EN005')")
        self.assertEqual(self.tags(page)[:6], ["EN005 Common", "EN001 Common", "EN002 Common", "EN003 Common", "EN004 Common", "EN006 Common"])
        self.tap(page, "Card 2 (EN002")
        self.tap(page, "Card 10 (EN010")                   # (moving one later: it ends up in the pocket tapped)
        page.wait_for_function("document.querySelectorAll('.pocket-tag span')[9].textContent.includes('EN002')")
        self.assertEqual(self.layout(page)[:3], [104, 100, 102])
        page.locator(".arrange-bar button", has_text="Undo").click()
        page.wait_for_function("document.querySelectorAll('.pocket-tag span')[2].textContent.includes('EN002')")
        page.locator(".arrange-bar .arrange-done").click()
        self.assertEqual(page.locator(".arrange-bar").count(), 0)
        # kept: opened again, the same order
        page.reload()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 11")
        self.assertEqual(self.tags(page)[:2], ["EN005 Common", "EN001 Common"])
        self.assertEqual(page.locator("a.pocket").count(), 11)                          # (pockets open the card again)

    def test_pack_art_and_an_empty_pocket(self):
        page = self.open()
        self.arrange(page)
        page.locator(".arrange-bar button", has_text="Pack art").click()
        page.wait_for_selector(".pack-pick .pocket")
        names = page.locator(".pack-pick .pocket-tag").all_inner_texts()
        self.assertEqual(names, ["Chaos Origins Booster Pack [1st Edition]", "Chaos Origins Sleeved Booster Pack"])   # (not the box)
        page.fill(".sheet input[type=search]", "other set")
        page.wait_for_function("document.querySelectorAll('.pack-pick').length === 2")
        self.assertIn("Other Set Booster Pack", page.locator(".pack-pick").last.inner_text())
        page.locator(".pack-pick .pocket").first.click()
        page.wait_for_selector(".sheet", state="detached")
        self.assertIn("Moving the pack art", page.inner_text(".arrange-bar"))
        self.assertEqual(self.tags(page)[0], "Pack art")                                # (in the first pocket, to move)
        self.tap(page, "Card 4 (EN004")
        page.wait_for_function("document.querySelectorAll('.pocket-tag span')[4].textContent === 'Pack art'")
        self.assertIn("0 of 11", page.inner_text(".worth"))                            # (pack art isn't a card to collect)
        page.locator(".arrange-bar button", has_text="Empty pocket").click()
        page.locator(".arrange-bar button", has_text="Leave it here").click()
        self.assertEqual(self.tags(page)[0], "Empty pocket")
        self.assertEqual(page.locator(".page").nth(1).locator(".pocket").count(), 4)   # (13 pockets: 9 and 4)
        lay = self.layout(page)
        self.assertTrue(lay[0].startswith("gap:") and lay[5].startswith("pack:120:"), lay)
        # taking the empty pocket out again
        page.locator(".pocket-gap").click()
        page.locator(".arrange-bar button", has_text="Remove").click()
        page.wait_for_function("document.querySelectorAll('.pocket-gap').length === 0")
        page.locator(".arrange-bar .arrange-done").click()
        self.assertEqual(page.locator("a.pocket-pack").get_attribute("href"), "#/card/120")
        self.assertIsNotNone(page.locator(".pocket-pack img").get_attribute("src"))
        # still need: just the cards
        page.locator(".chip", has_text="Still need").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 11 && !document.querySelector('.pocket-pack')")

    def test_a_hidden_token_keeps_its_pocket(self):
        page = self.open()
        self.arrange(page)
        self.tap(page, "Token: Yugi")
        self.tap(page, "Card 1 (EN001")
        page.wait_for_function("document.querySelector('.pocket-tag span').textContent.includes('Token')")
        page.locator(".arrange-bar .arrange-done").click()
        page.locator(".chip", has_text="Tokens").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 10")
        # arranged while the token's hidden
        self.arrange(page)
        self.tap(page, "Card 3 (EN003")
        self.tap(page, "Card 1 (EN001")
        page.wait_for_function("document.querySelector('.pocket-tag span').textContent.includes('EN003')")
        page.locator(".arrange-bar .arrange-done").click()
        page.locator(".chip", has_text="Tokens").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 11")
        self.assertEqual(self.tags(page)[:3], ["EN047 Token", "EN003 Common", "EN001 Common"])

    def test_back_to_the_sets_order(self):
        page = self.open()
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {layout: ['pack:120:aa', 109, 100]})); }")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 12")
        self.assertEqual(self.tags(page)[:4], ["Pack art", "EN010 Common", "EN047 Token", "EN001 Common"])   # (the token: after the card before it in the set)
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .btn", has_text="Back to the set's order").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 11")
        self.assertEqual(self.tags(page)[:2], ["EN001 Common", "EN002 Common"])
        self.assertIsNone(self.layout(page))
        page.click(".toast button")                                                    # (Undo)
        page.wait_for_function("document.querySelectorAll('.pocket').length === 12")

    def test_the_order_rules(self):
        page = self.open()
        got = page.evaluate("""async () => {
            const m = await import(new URL('js/screens/binder.js', location.href));
            const cards = [1, 2, 3, 4].map(id => ({id}));
            return {
                // cards the order doesn't place go after the card before them in the set's order
                arranged: m.arrange(cards, [3, 'pack:9:x', 1]).map(s => s.key),
                packFirst: m.arrange(cards, ['pack:9:x', 3]).map(s => s.key),
                later: m.moved([1, 2, 3, 4], 1, 3), earlier: m.moved([1, 2, 3, 4], 4, 2),
                // pockets hidden for now (a hidden card, its extra copy) keep their place
                kept: m.keepHidden([2, 1], [5, 1, 6, 'copy:6:z', 2]),
                // a card's own pocket takes your first copy, wherever its extra copies are
                filled: [...m.filled([{key: 'copy:1:a', card: {id: 1}, copy: true}, {key: 'copy:1:b', card: {id: 1}, copy: true}, {key: 1, card: {id: 1}}],
                                     new Map([[1, 2]])).entries()],
                // pockets added at the same moment each get their own name
                distinct: new Set([m.newCopy(1), m.newCopy(1), m.newPack(2), m.newPack(2), m.newGap(), m.newGap()]).size};
        }""")
        self.assertEqual(got["arranged"], [3, 4, "pack:9:x", 1, 2])
        self.assertEqual(got["packFirst"], ["pack:9:x", 1, 2, 3, 4])                   # (pack art at the front stays first)
        self.assertEqual(got["later"], [2, 3, 1, 4])
        self.assertEqual(got["earlier"], [1, 4, 2, 3])
        self.assertEqual(got["kept"], [5, 2, 1, 6, "copy:6:z"])
        self.assertEqual(got["filled"], [["copy:1:a", True], ["copy:1:b", False], [1, True]])
        self.assertEqual(got["distinct"], 6)

    def test_pack_art_cut_to_fill_its_pocket(self):
        page = self.open()
        got = page.evaluate("""async () => {
            const m = await import(new URL('js/screens/binder.js', location.href));
            const r = c => [c.width, c.height, c.left, c.top].map(n => Math.round(n * 10) / 10);
            const all = [];
            for (const [W, H] of [[200, 200], [200, 327], [1000, 1000]]) for (const z of [0.5, 0.84, 1, 2.5]) for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) all.push(m.packCrop(W, H, {z, x, y}));
            return {square: r(m.packCrop(200, 200)), tall: r(m.packCrop(200, 327)),
                    // (never a gap at a pocket's edge: the photo always covers the pocket)
                    covers: all.every(c => c.left <= 0.001 && c.top <= 0.001 && c.left + c.width >= 99.999 && c.top + c.height >= 99.999)};
        }""")
        # a square photo with the pack in the middle third: a card-sized cut from the pack's middle, filling the pocket
        self.assertEqual(got["square"], [212.6, 145.8, -56.3, -22.9])
        self.assertEqual(got["tall"], [130.0, 145.8, -15.0, -22.9])
        self.assertTrue(got["covers"])
        # adjusting a pack art's cut, kept with the binder
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {layout: ['pack:120:aa']})); }")
        page.wait_for_selector(".pocket-pack .pack-art")
        self.arrange(page)
        page.locator(".pocket-pack").click()
        page.locator(".arrange-bar button", has_text="Adjust").click()
        page.wait_for_selector(".fit-sheet")
        page.locator(".fit-sheet input[aria-label='Zoom']").fill("1.5")
        page.locator(".fit-sheet input[aria-label='Up and down']").fill("-0.5")
        page.wait_for_function("(window.cvn.store.db.lists[0].fit || {})['pack:120:aa'] && window.cvn.store.db.lists[0].fit['pack:120:aa'].y === -0.5")
        self.assertEqual(page.evaluate("window.cvn.store.db.lists[0].fit['pack:120:aa']"), {"z": 1.5, "y": -0.5})
        page.locator(".fit-sheet .btn", has_text="Reset").click()
        page.wait_for_function("Object.keys(window.cvn.store.db.lists[0].fit['pack:120:aa']).length === 0")
        page.locator(".fit-sheet .btn-ink", has_text="Done").click()
        # taking the pack art out takes its cut with it
        page.locator(".pocket-pack").click()
        page.locator(".arrange-bar button", has_text="Remove").click()
        page.wait_for_function("!document.querySelector('.pocket-pack')")
        self.assertEqual(page.evaluate("window.cvn.store.db.lists[0].fit"), {})

    def test_extra_copies_to_decorate_with(self):
        page = self.open()
        self.arrange(page)
        self.tap(page, "Token: Yugi")
        page.locator(".arrange-bar button", has_text="Add a copy").click()
        self.assertIn("Moving an extra copy of Token: Yugi (EN047 Token)", page.inner_text(".arrange-bar"))
        self.tap(page, "Card 1 (EN001")
        page.wait_for_function("document.querySelector('.pocket-tag span').textContent.includes('(extra)')")
        self.tap(page, "an extra copy")
        page.locator(".arrange-bar button", has_text="Add a copy").click()            # (another, next to it)
        page.locator(".arrange-bar button", has_text="Leave it here").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 13")
        self.assertEqual(self.tags(page)[:3], ["EN047 Token (extra)", "EN047 Token (extra)", "EN001 Common"])
        self.assertIn("0 of 11", page.inner_text(".worth"))                            # (extra copies aren't to collect)
        page.locator(".arrange-bar .arrange-done").click()
        # two tokens: its own pocket and one extra filled, the other extra still to get
        page.evaluate("() => { window.cvn.store.put('items', {id: 't', pid: 110, ed: '1st Edition', cond: 'NM', qty: 2, place: '', stock: false, added: '2026-12-01'}); }")
        page.wait_for_function("document.querySelector('.worth').innerText.includes('1 of 11')")
        page.wait_for_function("JSON.stringify([...document.querySelectorAll('.pocket')].filter(p => p.textContent.includes('Token')).map(p => p.classList.contains('missing'))) === '[false,true,false]'")
        # still need: just the cards
        page.locator(".chip", has_text="Still need").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 10")
        self.assertNotIn("(extra)", page.inner_text(".binder"))
        page.locator(".chip", has_text="Have").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 1")    # (the token: not its extra copies)
        page.locator(".chip", has_text="Every card").click()
        # hidden with their card, and back with it
        page.locator(".chip", has_text="Tokens").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 10")
        self.arrange(page)
        self.tap(page, "Card 3 (EN003")
        self.tap(page, "Card 1 (EN001")
        page.locator(".arrange-bar .arrange-done").click()
        page.locator(".chip", has_text="Tokens").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 13")
        self.assertEqual(self.tags(page)[:3], ["EN047 Token (extra)", "EN047 Token (extra)", "EN003 Common"])
        # taking one out
        self.arrange(page)
        page.locator(".pocket[aria-label^='an extra copy']").first.click()
        page.locator(".arrange-bar button", has_text="Remove").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 12")
        self.assertEqual(sum(1 for k in self.layout(page) if str(k).startswith("copy:110:")), 1)


if __name__ == "__main__":
    unittest.main()
