"""Trade mode: your cards (from your collection or the shop's stock) on one side, theirs (found by name or code) on the
other, cash either way; what each side is worth at today's prices and whether it's fair, as you go. Made: yours out,
theirs in (into the collection or the shop, where you say), each of theirs costing its share of what you gave, the trade
kept with both sides' worth that day; undone in one tap. The trade in progress kept on the device. Started from a card's
quick actions too.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS, choose_place
from test_quicker import ITEMS, TOUCH


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Trade(unittest.TestCase):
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

    def open(self, size=(461, 678)):
        ctx = self.browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=True)
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        ctx.add_init_script("localStorage.setItem('cvn.newsSeen', '999')")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("items => window.cvn.store.put('items', items)", ITEMS)
        page.evaluate("location.hash = '#/shop'")
        page.locator("a.btn", has_text="Trade").click()
        page.wait_for_selector("section[aria-label='You give']")
        return page

    def theirs(self, page, q, name):
        page.fill("input[aria-label='Find their card']", q)
        page.locator(".show-result", has_text=name).first.click()

    def total(self, page):
        return page.locator(".trade-total").inner_text()

    def items(self, page):
        return sorted((x["pid"], x["qty"], x.get("place", ""), x.get("paid"), bool(x.get("stock"))) for x in page.evaluate("window.cvn.store.db.items"))

    def test_a_trade_made_and_undone(self):
        page = self.open()
        before = self.items(page)
        # (yours: one of the four Magicians, $60)
        page.locator("button", has_text="Add from your cards").click()
        page.locator(".trade-pick .show-result[aria-label^='Trade Magician of Dark Chaos, in Binder A']").click()
        page.locator(".trade-pick .btn-ink", has_text="Done").click()
        self.assertIn("1 card · $60.00", page.locator("section[aria-label='You give'] .section-h").inner_text())
        # (theirs: three Other Cards at $2, a Quarter Century Chaos Dragon at $30; and $20 cash)
        self.theirs(page, "other card", "Other Card")
        page.locator("section[aria-label='You get'] .show-line button[aria-label='One more']").click()
        page.locator("section[aria-label='You get'] .show-line button[aria-label='One more']").click()
        # (the Quarter Century Chaos Dragon: the $30 one of the two with that code)
        page.fill("input[aria-label='Find their card']", "CORI-EN001")
        page.locator(".show-result", has_text="$30.00").click()
        self.assertEqual(page.locator("section[aria-label='You get'] .show-line").count(), 2)
        page.fill("input[aria-label='Cash they add']", "20")
        self.assertIn("4 cards · $36.00", page.locator("section[aria-label='You get'] .section-h").inner_text())
        # ($60 against $6 + $30 + $20 cash: giving $4 more, in words)
        self.assertIn("$60.00", self.total(page))
        self.assertIn("$56.00", self.total(page))
        self.assertIn("You're giving $4.00 more", self.total(page))
        # (made: theirs into a trade binder, each costing its share of the $40 you gave beyond their cash)
        page.locator(".trade-total .btn-ink", has_text="Make the trade").click()
        page.wait_for_selector(".sheet .btn-ink")
        choose_place(page, "Trade binder")
        page.locator(".sheet .btn-ink", has_text="Make the trade").click()
        after = self.items(page)
        self.assertIn((11, 3, "Binder A", 2, False), after)
        new = [x for x in after if x[2] == "Trade binder"]
        self.assertEqual(sorted((x[0], x[1], x[3]) for x in new), [(14, 1, 33.34), (21, 3, 2.22)])
        trades = page.evaluate("window.cvn.store.db.trades")
        self.assertEqual(len(trades), 1)
        self.assertEqual((trades[0]["gave"], trades[0]["got"], trades[0]["cashIn"]), (60, 56, 20))
        self.assertEqual([(l["pid"], l["qty"]) for l in trades[0]["give"]], [(11, 1)])
        # (the trade in progress is cleared; the history has it)
        self.assertEqual(page.locator(".trade-total").count(), 0)
        page.locator("a[aria-label='Your trades']").click()
        page.wait_for_selector(".rows .row")
        self.assertIn("Gave 1 card, got 4 cards and $20.00", page.locator(".rows .row").first.inner_text())
        page.locator(".rows .row").first.click()
        page.wait_for_selector("#tradeTitle")
        self.assertIn("Magician of Dark Chaos", page.locator(".sheet").inner_text())
        page.keyboard.press("Escape")
        # (undone in one tap: as it was before)
        page.evaluate("location.hash = '#/trade'")
        page.wait_for_selector("section[aria-label='You give']")

    def test_undo_puts_it_all_back(self):
        page = self.open()
        before = self.items(page)
        page.locator("button", has_text="Add from your cards").click()
        page.locator(".trade-pick .show-result[aria-label^='Trade Chaos Dragon, in Binder A']").click()
        page.locator(".trade-pick .btn-ink", has_text="Done").click()
        self.theirs(page, "other card", "Other Card")
        page.locator(".trade-total .btn-ink", has_text="Make the trade").click()
        page.locator(".sheet .btn-ink", has_text="Make the trade").click()
        self.assertNotEqual(self.items(page), before)
        page.locator(".toast button", has_text="Undo").click()
        self.assertEqual(self.items(page), before)
        self.assertEqual(page.evaluate("window.cvn.store.db.trades"), [])

    def test_kept_while_you_go_and_no_more_than_you_have(self):
        page = self.open()
        page.locator("button", has_text="Add from your cards").click()
        pick = page.locator(".trade-pick .show-result[aria-label^='Trade Magician of Dark Chaos, in Binder A']")
        for _ in range(4):
            pick.click()
        self.assertTrue(page.locator(".trade-pick .show-result[aria-label*='4 on your side']").is_disabled())
        page.locator(".trade-pick .btn-ink", has_text="Done").click()
        self.assertIn("4 cards · $240.00", page.locator("section[aria-label='You give'] .section-h").inner_text())
        page.fill("input[aria-label='Cash you add']", "5")
        # (closed and opened again: still there)
        page.reload()
        page.wait_for_function("document.querySelector('.trade-total') && document.querySelector('.trade-total').innerText.includes('$245.00')")
        self.assertIn("You're giving $245.00 more", self.total(page))
        page.locator(".trade-total button", has_text="Clear").click()
        self.assertEqual(page.locator(".trade-total").count(), 0)
        page.locator(".toast button", has_text="Undo").click()
        page.wait_for_selector(".trade-total")

    def test_trade_it_from_a_card(self):
        page = self.open()
        page.evaluate("location.hash = '#/'")
        page.wait_for_selector(".cards a.tile[data-hold='21:d']")
        page.evaluate(TOUCH, [".cards a.tile[data-hold='21:d']", 0, 0, 600, True])
        page.locator(".quick-act", has_text="Trade it").click()
        page.wait_for_function("location.hash === '#/trade'")
        page.wait_for_selector("section[aria-label='You give'] .show-line")
        self.assertIn("Other Card", page.locator("section[aria-label='You give']").inner_text())

    def test_a_device_from_before_trades(self):
        # (a device with Card Vault's storage as it was before trades: it gets a place for them, and keeps them)
        ctx = self.browser.new_context(viewport={"width": 461, "height": 678})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        ctx.add_init_script("""if (!localStorage.getItem('oldDb')) { localStorage.setItem('oldDb', '1');
          const r = indexedDB.open('cardvault-next', 2);
          r.onupgradeneeded = () => { for (const s of ['items', 'lists', 'wants', 'sales', 'breaks']) r.result.createObjectStore(s, {keyPath: 'id'}); r.result.createObjectStore('meta', {keyPath: 'k'}); };
          r.onsuccess = () => r.result.close(); }""")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("() => { window.cvn.store.put('trades', {id: 't1', date: '2027-01-01', gave: 1, got: 2, give: [], get: []}); }")
        page.wait_for_timeout(300)
        page.reload()
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded", timeout=15000)
        self.assertEqual([t["id"] for t in page.evaluate("window.cvn.store.db.trades")], ["t1"])

    def test_side_by_side_on_the_unfolded_duo(self):
        page = self.open(size=(957, 673))
        a, b = page.locator("section[aria-label='You give']").bounding_box(), page.locator("section[aria-label='You get']").bounding_box()
        self.assertLess(a["x"] + a["width"], b["x"] + 1)
        self.assertAlmostEqual(a["y"], b["y"], delta=2)


if __name__ == "__main__":
    unittest.main()
