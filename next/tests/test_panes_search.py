"""A card beside its list on a wide screen (the Duo unfolded, the PC): the list stays, where it was and as it was (what you
typed to find in it too); a card tapped in the list takes the place of the one beside, so Back (or the card's ✕, or
Escape) closes it; folded, a card opens over the list as ever. And one search for everything, from the Search tab: your
cards, the shop, your master sets and want list, every set and every card, each opening where it lives, kept in the
address for Back, the last few searches kept to tap again.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS
from test_quicker import ITEMS

LIST = "() => { window.cvn.store.put('lists', {id: 'L1', kind: 'set', setId: 1, name: 'Chaos Origins', code: 'CORI', extra: [], skip: [], added: '2026-12-01'}); }"


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class PanesSearch(unittest.TestCase):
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

    def open(self, size=(957, 673), items=ITEMS):
        ctx = self.browser.new_context(viewport={"width": size[0], "height": size[1]})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        ctx.add_init_script("localStorage.setItem('cvn.newsSeen', '999')")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("items => window.cvn.store.put('items', items)", items)
        page.evaluate("location.hash = '#/'")
        page.wait_for_function("document.querySelectorAll('.cards .tile .tile-name').length && ![...document.querySelectorAll('.tile-name')].some(t => t.innerText === '…')")
        return page

    def pane_name(self, page):
        return page.locator(".pane-card .slab-name").inner_text()

    # ---------- beside ----------
    def test_a_card_beside_its_list(self):
        page = self.open()
        # (what you typed to find in your cards stays, and where the list was)
        page.locator("button[aria-label='Find in your cards']").click()
        page.fill("input[aria-label='Find in your cards']", "chaos")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 3")
        page.evaluate("document.querySelector('.shell').scrollTop = 120")
        page.locator(".cards a.tile[data-hold='11:a']").scroll_into_view_if_needed()
        self.assertGreater(page.evaluate("document.querySelector('.shell').scrollTop"), 0)
        length = page.evaluate("history.length")
        page.locator(".cards a.tile[data-hold='11:a']").click()
        page.wait_for_selector(".pane-card .slab-name")
        self.assertEqual(self.pane_name(page), "Magician of Dark Chaos")
        self.assertEqual(page.input_value("input[aria-label='Find in your cards']"), "chaos")
        self.assertEqual(page.locator("main .cards .tile").count(), 3)
        # (the list where it was: not back at its top, the card tapped still in sight; narrower, so the browser keeps
        # the same things in view)
        self.assertGreater(page.evaluate("document.querySelector('.shell').scrollTop"), 0)
        self.assertTrue(page.evaluate("(() => { const r = document.querySelector(\".cards a.tile[data-hold='11:a']\").getBoundingClientRect(); return r.bottom > 60 && r.top < innerHeight; })()"))
        # (the list on the left, the card on the right, side by side, once it has slid in)
        page.wait_for_function("document.querySelector('.pane-card').getAnimations().length === 0")
        lb, cb = page.locator("main .cards").bounding_box(), page.locator(".pane-card").bounding_box()
        self.assertLessEqual(lb["x"] + lb["width"], cb["x"] + 1)
        self.assertEqual(round(cb["x"] + cb["width"]), 957)
        self.assertEqual(page.locator(".tab[aria-current=page]").inner_text(), "Cards")
        # (another card from the list: in its place; swiping goes by the list)
        page.locator(".cards a.tile[data-hold='13:b']").click()
        page.wait_for_function("document.querySelector('.pane-card .slab-name').innerText === 'Chaos Dragon' && location.hash === '#/card/13?copy=b'")
        self.assertEqual(page.evaluate("history.length"), length + 1)
        self.assertEqual(page.locator(".pane-card .card-steps .num").inner_text(), "3 of 3")
        page.locator(".pane-card button[aria-label='Previous card']").click()
        page.wait_for_function("location.hash === '#/card/14?copy=c'")
        # (closed: its ✕, then Escape, then Back)
        page.locator(".pane-card button[aria-label='Close the card']").click()
        page.wait_for_selector(".pane-card", state="detached")
        self.assertIn(page.evaluate("location.hash"), ("#/", ""))
        self.assertEqual(page.input_value("input[aria-label='Find in your cards']"), "chaos")
        self.assertGreater(page.evaluate("document.querySelector('.shell').scrollTop"), 0)
        page.locator(".cards a.tile[data-hold='11:a']").click()
        page.wait_for_selector(".pane-card .slab-name")
        page.keyboard.press("Escape")
        page.wait_for_selector(".pane-card", state="detached")
        page.locator(".cards a.tile[data-hold='11:a']").click()
        page.wait_for_selector(".pane-card .slab-name")
        page.go_back()
        page.wait_for_selector(".pane-card", state="detached")
        self.assertEqual(page.evaluate("history.length"), length + 1)

    def test_its_sheets_and_other_printings(self):
        page = self.open()
        page.locator(".cards a.tile[data-hold='11:a']").click()
        page.wait_for_selector(".pane-card .slab-name")
        # (a sheet from the card beside comes up over everything)
        page.locator(".pane-card button", has_text="Add another").click()
        page.wait_for_selector(".sheet .btn-ink")
        box = page.locator(".sheet").bounding_box()
        self.assertEqual(page.evaluate("([x, y]) => !!document.elementFromPoint(x, y).closest('.sheet')", [box["x"] + box["width"] / 2, box["y"] + 20]), True)
        # (its shade over the tabs too)
        self.assertEqual(page.evaluate("document.elementFromPoint(44, 300).className"), "scrim")
        page.keyboard.press("Escape")
        page.wait_for_selector(".sheet", state="detached")
        self.assertEqual(page.locator(".pane-card").count(), 1)
        # (its other printing: in its place too)
        page.locator(".pane-card .cards a.tile[href='#/card/12']").click()
        page.wait_for_function("location.hash === '#/card/12'")
        page.go_back()
        page.wait_for_selector(".pane-card", state="detached")

    def test_folded_a_card_opens_over_the_list(self):
        page = self.open(size=(461, 678))
        page.locator(".cards a.tile[data-hold='11:a']").click()
        page.wait_for_selector(".slab-name")
        self.assertEqual(page.locator(".pane-card").count(), 0)
        self.assertEqual(page.locator("main .cards a.tile[data-hold='13:b']").count(), 0)
        # (unfolded there and then: the list comes back beside it)
        page.set_viewport_size({"width": 957, "height": 673})
        page.wait_for_selector(".pane-card .slab-name")
        self.assertGreater(page.locator("main .cards .tile").count(), 0)
        page.set_viewport_size({"width": 461, "height": 678})
        page.wait_for_selector(".pane-card", state="detached")
        self.assertEqual(page.locator("main .slab-name").inner_text(), "Magician of Dark Chaos")

    def test_beside_a_set_and_a_card_opened_straight(self):
        page = self.open()
        page.evaluate(LIST)
        page.evaluate("location.hash = '#/set/L1'")
        page.wait_for_selector(".pocket[data-hold='15']")
        page.locator(".pocket[data-hold='15']").click()
        page.wait_for_selector(".pane-card .slab-name")
        self.assertEqual(self.pane_name(page), "Dark Spell")
        self.assertEqual(page.locator(".tab[aria-current=page]").inner_text(), "Sets")
        self.assertGreater(page.locator("main .pocket").count(), 0)
        # (a card's address opened straight, with no list: the whole screen)
        page.goto(self.url + "#/card/21")
        page.reload()
        page.wait_for_selector(".slab-name")
        self.assertEqual(page.locator(".pane-card").count(), 0)

    # ---------- search ----------
    def sections(self, page):
        return page.locator(".search-part .section-h h2").all_inner_texts()

    def test_search_everything(self):
        page = self.open(size=(461, 678))
        page.evaluate(LIST)
        page.evaluate("() => { window.cvn.store.put('wants', {id: 'w1', pid: 15, target: 0.3, note: '', added: '2026-12-01'}); }")
        page.locator(".tab", has_text="Search").click()
        page.wait_for_selector("input[aria-label='Search everything']")
        self.assertEqual(page.locator(".tab[aria-current=page]").inner_text(), "Search")
        page.fill("input[aria-label='Search everything']", "chaos")
        page.wait_for_selector(".search-part[aria-label='Every card'] .row")
        self.assertEqual(self.sections(page), ["Your cards", "In the shop", "Your master sets and checklists", "Sets", "Every card"])
        self.assertEqual(page.locator(".search-part[aria-label='Your cards'] .row-title").all_inner_texts(), ["Magician of Dark Chaos", "Chaos Dragon", "Chaos Dragon"])
        self.assertIn("Chaos Origins", page.locator(".search-part[aria-label='Sets']").inner_text())
        page.wait_for_function("location.hash === '#/search?q=chaos'")
        # (a result opens where it lives; Back comes back to the same search)
        page.locator(".search-part[aria-label='Your cards'] a.row").first.click()
        page.wait_for_function("location.hash === '#/card/11?copy=a'")
        page.go_back()
        page.wait_for_selector(".search-part[aria-label='Your cards'] .row")
        self.assertEqual(page.input_value("input[aria-label='Search everything']"), "chaos")
        # (a place; a set by its name; the want list)
        page.fill("input[aria-label='Search everything']", "binder b")
        page.wait_for_function("document.querySelector('.search-part[aria-label=\"Your cards\"]') && document.querySelector('.search-part[aria-label=\"Your cards\"]').innerText.includes('Other Card')")
        page.fill("input[aria-label='Search everything']", "other set")
        page.wait_for_function("document.querySelector('.search-part[aria-label=\"Sets\"]') && document.querySelector('.search-part[aria-label=\"Sets\"]').innerText.includes('Some Other Set')")
        page.fill("input[aria-label='Search everything']", "dark spell")
        page.wait_for_selector(".search-part[aria-label='On your want list'] .row")
        self.assertIn("your price $0.30", page.locator(".search-part[aria-label='On your want list']").inner_text())
        page.fill("input[aria-label='Search everything']", "zzqx")
        page.wait_for_selector("text=Nothing found for “zzqx”")
        # (the searches you opened something from, kept to tap again)
        page.locator("button[aria-label='Clear the search']").click()
        page.wait_for_selector(".search-recent .chip")
        self.assertEqual(page.locator(".search-recent .chip").all_inner_texts(), ["chaos"])
        page.locator(".search-recent .chip", has_text="chaos").click()
        page.wait_for_selector(".search-part[aria-label='Your cards'] .row")

    def test_search_results_beside_and_swiped(self):
        page = self.open()
        page.evaluate("location.hash = '#/search?q=chaos'")
        page.wait_for_selector(".search-part[aria-label='Every card'] .row")
        page.locator(".search-part[aria-label='Your cards'] a.row").first.click()
        page.wait_for_selector(".pane-card .slab-name")
        self.assertEqual(page.input_value("input[aria-label='Search everything']"), "chaos")
        self.assertTrue(page.locator(".pane-card .card-steps .num").inner_text().startswith("1 of "))
        page.locator(".pane-card button[aria-label='Next card']").click()
        page.wait_for_function("location.hash === '#/card/14?copy=c'")


if __name__ == "__main__":
    unittest.main()
