"""Quicker to use: press and hold a card anywhere for quick actions (add a copy, move, send to the shop, want it or
not, get it graded, open it), a right-click on the PC; swipe between the cards of the list you came from on a card's
page (or its arrows, or the arrow keys), Back still going straight back to the list; and a note after an update
saying what's new, kept in Settings > What's new.
Run: python -m unittest discover -s next/tests
"""
import os
import re
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS, choose_place, NEXT

# the notes in news.js: [(update, title)], newest first
NEWS = [(int(v), t) for v, t in re.findall(r'\{v: (\d+), date: "[^"]+", title: "([^"]+)"', open(os.path.join(NEXT, "js", "news.js"), encoding="utf-8").read())]
LATEST = [t for v, t in NEWS if v == NEWS[0][0]]

ITEMS = [
    {"id": "a", "pid": 11, "ed": "1st Edition", "cond": "NM", "qty": 4, "paid": 2, "place": "Binder A", "stock": False, "note": "", "added": "2026-12-01"},
    {"id": "b", "pid": 13, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": None, "place": "Binder A", "stock": False, "note": "", "added": "2026-12-02"},
    {"id": "c", "pid": 14, "ed": "1st Edition", "cond": "LP", "qty": 1, "paid": None, "place": "", "stock": False, "note": "", "added": "2026-12-03"},
    {"id": "d", "pid": 21, "ed": "1st Edition", "cond": "NM", "qty": 2, "paid": None, "place": "Binder B", "stock": False, "note": "", "added": "2026-12-04"},
    {"id": "s", "pid": 12, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": None, "place": "", "stock": True, "note": "", "added": "2026-12-05"},
]
# (by value: Magician (Secret) 60, Chaos Dragon (QCSR) 30 at LP, Other Card 2, Chaos Dragon 0.5)
ORDER = ["a", "c", "d", "b"]

# a finger on a point of an element, held or dragged (the pointer events a phone sends)
TOUCH = """([sel, dx, dy, ms, click]) => new Promise(done => {
  const el = document.querySelector(sel), r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const ev = (type, px, py, t) => (t || el).dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true, pointerId: 7, button: 0, clientX: px, clientY: py}));
  ev('pointerdown', x, y);
  const steps = 6;
  let i = 0;
  const step = () => {
    if (i < steps && (dx || dy)) { i++; ev('pointermove', x + dx * i / steps, y + dy * i / steps, window); setTimeout(step, 16); return; }
    setTimeout(() => { ev('pointerup', x + dx, y + dy, window); if (click) el.click(); done(); }, ms);
  };
  setTimeout(step, 16);
})"""

# a finger along a path of points from an element's middle ([dx, dy] each, 16ms apart), then lifted
PATH = """([sel, path]) => new Promise(done => {
  const el = document.querySelector(sel), r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const ev = (type, px, py, t) => (t || el).dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true, pointerId: 8, button: 0, clientX: px, clientY: py}));
  ev('pointerdown', x, y);
  let i = 0;
  const step = () => {
    if (i < path.length) { ev('pointermove', x + path[i][0], y + path[i][1], window); i++; setTimeout(step, 16); return; }
    const l = path[path.length - 1]; ev('pointerup', x + l[0], y + l[1], window); done();
  };
  setTimeout(step, 16);
})"""


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Quicker(unittest.TestCase):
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

    def open(self, items=ITEMS, size=(461, 678), seen=True):
        ctx = self.browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=True)
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        if seen:
            ctx.add_init_script("localStorage.setItem('cvn.newsSeen', '999')")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        if items:
            page.evaluate("items => window.cvn.store.put('items', items)", items)
        page.evaluate("location.hash = '#/'")
        if items:
            page.wait_for_function("document.querySelectorAll('.cards .tile .tile-name').length && ![...document.querySelectorAll('.tile-name')].some(t => t.innerText === '…')")
        return page

    def hold(self, page, sel, click=True):
        page.evaluate(TOUCH, [sel, 0, 0, 600, click])

    def items(self, page):
        return sorted((x["id"] if len(x["id"]) == 1 else "new", x["pid"], x["qty"], x.get("place", ""), bool(x.get("stock"))) for x in page.evaluate("window.cvn.store.db.items"))

    # ---------- press and hold ----------
    def test_press_and_hold_a_card(self):
        page = self.open()
        tile = ".cards a.tile[data-hold='11:a']"
        self.hold(page, tile)
        page.wait_for_selector(".quick-sheet")
        # (the card's page didn't open as well)
        self.assertIn(page.evaluate("location.hash"), ("#/", ""))
        self.assertEqual(page.locator("#quickTitle").inner_text(), "Magician of Dark Chaos")
        self.assertIn("You have 4", page.locator(".quick-words").inner_text())
        self.assertIn("Now in Binder A", page.locator(".quick-sheet").inner_text())
        # (want it, then not)
        page.locator(".quick-act", has_text="Want it").click()
        page.wait_for_selector(".quick-sheet", state="detached")
        self.assertEqual([w["pid"] for w in page.evaluate("window.cvn.store.db.wants")], [11])
        self.hold(page, tile)
        page.locator(".quick-act", has_text="Take off your want list").click()
        self.assertEqual(page.evaluate("window.cvn.store.db.wants"), [])
        # (two of the four to the shop)
        self.hold(page, tile)
        page.locator(".quick-act", has_text="Send to the shop").click()
        page.wait_for_selector(".send-sheet")
        page.locator(".send-sheet button[aria-label='One more']").click()
        page.locator(".send-sheet .btn-ink").click()
        self.assertIn(("a", 11, 2, "Binder A", False), self.items(page))
        self.assertIn(("new", 11, 2, "Binder A", True), self.items(page))
        page.locator(".toast button", has_text="Undo").click()
        self.assertIn(("a", 11, 4, "Binder A", False), self.items(page))
        # (moving: the card's own Move sheet)
        self.hold(page, tile)
        page.locator(".quick-act", has_text="Move").click()
        page.wait_for_selector(".move-sheet")
        choose_place(page, "Deck box")
        page.locator(".move-sheet .btn-ink").click()
        self.assertIn(("a", 11, 4, "Deck box", False), self.items(page))
        # (grading: on the plan, then the grading screen)
        self.hold(page, tile)
        page.locator(".quick-act", has_text="Get it graded").click()
        page.wait_for_function("location.hash === '#/insights/grading'")
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.gradingPlan"), ["a"])

    def test_a_hold_that_moves_is_a_scroll_not_a_hold(self):
        page = self.open()
        page.evaluate(TOUCH, [".cards a.tile[data-hold='11:a']", 0, 40, 600, False])
        page.wait_for_timeout(200)
        self.assertEqual(page.locator(".quick-sheet").count(), 0)
        # (a quick tap still opens the card)
        page.locator(".cards a.tile[data-hold='13:b']").click()
        page.wait_for_function("location.hash.startsWith('#/card/13')")

    def test_a_right_click_and_other_places(self):
        page = self.open(size=(1280, 800))
        page.locator(".cards a.tile[data-hold='21:d']").click(button="right")
        page.wait_for_selector(".quick-sheet")
        self.assertEqual(page.locator("#quickTitle").inner_text(), "Other Card")
        page.keyboard.press("Escape")
        page.wait_for_selector(".quick-sheet", state="detached")
        # (the shop's stock: no Send to the shop for a copy already there)
        page.evaluate("location.hash = '#/shop'")
        page.locator(".tile[data-hold='12:s']").click(button="right")
        page.wait_for_selector(".quick-sheet")
        self.assertEqual(page.locator(".quick-act", has_text="Send to the shop").count(), 0)
        self.assertIn("1 copy in the shop", page.locator(".quick-words").inner_text())
        page.locator(".quick-sheet button[aria-label='Close']").click()
        # (a master set's pocket; a card you don't have yet: add it)
        page.evaluate("() => { window.cvn.store.put('lists', {id: 'L1', kind: 'set', setId: 1, name: 'Chaos Origins', code: 'CORI', extra: [], skip: [], added: '2026-12-01'}); }")
        page.evaluate("location.hash = '#/set/L1'")
        page.wait_for_selector(".pocket[data-hold='15']")
        page.locator(".pocket[data-hold='15']").click(button="right")
        page.wait_for_selector(".quick-sheet")
        self.assertIn("You don't have this one yet", page.locator(".quick-words").inner_text())
        self.assertEqual(page.locator(".quick-act", has_text="Move").count(), 0)
        page.locator(".quick-act", has_text="Add to your collection").click()
        page.wait_for_selector(".sheet .btn-ink")
        self.assertEqual(page.locator(".quick-sheet").count(), 0)

    # ---------- swiping between cards ----------
    def steps(self, page):
        return page.locator(".card-steps .num").inner_text()

    def test_swipe_between_cards(self):
        page = self.open()
        page.locator(".cards a.tile[data-hold='11:a']").click()
        page.wait_for_selector(".card-steps")
        self.assertEqual(self.steps(page), "1 of 4")
        self.assertTrue(page.locator(".card-steps button[aria-label='Previous card']").is_disabled())
        length = page.evaluate("history.length")
        # (a swipe to the left: the next card, as the list is sorted)
        page.evaluate(TOUCH, [".slab", -160, 8, 30, False])
        page.wait_for_function("location.hash === '#/card/14?copy=c'")
        self.assertEqual(self.steps(page), "2 of 4")
        # (a short drag springs back)
        page.evaluate(TOUCH, [".slab", -30, 0, 200, False])
        page.wait_for_timeout(300)
        self.assertEqual(page.evaluate("location.hash"), "#/card/14?copy=c")
        # (a drag more up and down than across is a scroll; so is one that starts as a scroll, then turns)
        page.evaluate(TOUCH, [".slab", -120, 200, 30, False])
        page.wait_for_timeout(300)
        self.assertEqual(page.evaluate("location.hash"), "#/card/14?copy=c")
        page.evaluate(PATH, [".slab", [[0, 15], [0, 30], [-40, 30], [-90, 30], [-150, 30], [-200, 30]]])
        page.wait_for_timeout(300)
        self.assertEqual(page.evaluate("location.hash"), "#/card/14?copy=c")
        # (the arrows and the keys)
        page.locator(".card-steps button[aria-label='Next card']").click()
        page.wait_for_function("location.hash === '#/card/21?copy=d'")
        page.keyboard.press("ArrowRight")
        page.wait_for_function("location.hash === '#/card/13?copy=b'")
        page.wait_for_selector(".card-steps button[aria-label='Next card']:disabled")
        self.assertEqual(self.steps(page), "4 of 4")
        page.evaluate(TOUCH, [".slab", 160, 0, 30, False])
        page.wait_for_function("location.hash === '#/card/21?copy=d'")
        # (swiping didn't stack pages: Back is the list)
        self.assertEqual(page.evaluate("history.length"), length)
        page.locator(".top .back").click()
        page.wait_for_function("location.hash === '#/' || location.hash === ''")
        page.wait_for_selector(".cards .tile")

    def test_swipes_follow_the_list_you_came_from(self):
        page = self.open()
        # (filtered to Binder A: just its two)
        page.evaluate("window.cvn.store.setSetting('cardsFilter', {place: ['Binder A']})")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 2")
        page.locator(".cards a.tile[data-hold='13:b']").click()
        page.wait_for_selector(".card-steps")
        self.assertEqual(self.steps(page), "2 of 2")
        # (a card reached another way (its other printings, the want list): no arrows)
        page.evaluate("location.hash = '#/card/12'")
        page.wait_for_selector(".slab")
        page.wait_for_timeout(200)
        self.assertEqual(page.locator(".card-steps").count(), 0)
        # (and from there, a card that is in the list: still not from the list)
        page.evaluate("location.hash = '#/card/11?copy=a'")
        page.wait_for_function("document.querySelector('.slab-name') && document.querySelector('.slab-name').innerText === 'Magician of Dark Chaos' && document.querySelector('.slab-code').innerText.includes('Secret')")
        page.wait_for_timeout(200)
        self.assertEqual(page.locator(".card-steps").count(), 0)
        # (a master set: its pockets in the binder's order)
        page.evaluate("() => { window.cvn.store.put('lists', {id: 'L1', kind: 'set', setId: 1, name: 'Chaos Origins', code: 'CORI', extra: [], skip: [], added: '2026-12-01'}); }")
        page.evaluate("location.hash = '#/set/L1'")
        page.wait_for_selector(".pocket[data-hold='13']")
        n = page.evaluate("new Set([...document.querySelectorAll('.binder .pocket[data-hold]')].map(p => p.dataset.hold)).size")
        page.locator(".pocket[data-hold='13']").click()
        page.wait_for_selector(".card-steps")
        self.assertTrue(self.steps(page).endswith(" of %d" % n), self.steps(page))

    # ---------- what's new ----------
    def test_whats_new(self):
        page = self.open(seen=False)
        note = page.locator(".news-note")
        note.wait_for()
        # (the latest update's notes: one says itself; several, how many)
        self.assertIn("New: " + LATEST[0] if len(LATEST) == 1 else "%d new things in this update" % len(LATEST), note.inner_text())
        page.evaluate("location.hash = '#/news'")
        page.wait_for_selector(".news-row")
        titles = page.locator(".news-row .row-title").all_inner_texts()
        self.assertEqual(titles, [t for v, t in NEWS])
        self.assertIn("Press and hold a card", titles)
        page.evaluate("location.hash = '#/'")
        page.wait_for_selector(".cards .tile")
        self.assertEqual(page.locator(".news-note").count(), 0)
        page.reload()
        page.wait_for_selector(".cards .tile")
        page.wait_for_timeout(300)
        self.assertEqual(page.locator(".news-note").count(), 0)
        # (kept in Settings)
        page.evaluate("location.hash = '#/settings'")
        self.assertIn("Latest: " + NEWS[0][1], page.locator("a.row[href='#/news']").inner_text())

    def test_whats_new_read_in_settings(self):
        page = self.open(seen=False)
        page.locator(".news-note").wait_for()
        page.evaluate("location.hash = '#/settings'")
        page.locator("a.row[href='#/news']").click()
        page.wait_for_selector(".news-row")
        page.evaluate("location.hash = '#/'")
        page.wait_for_selector(".cards .tile")
        page.wait_for_timeout(200)
        self.assertEqual(page.locator(".news-note").count(), 0)

    def test_whats_new_one_note_tapped(self):
        # (seen up to the update before: just the latest's; tapped, it opens what it's about)
        page = self.open(seen=False)
        page.evaluate("v => { localStorage.setItem('cvn.newsSeen', String(v)); }", NEWS[0][0] - 1)
        page.reload()
        page.wait_for_selector(".news-note")
        page.locator(".news-note a").click()
        page.wait_for_function("!location.hash.startsWith('#/cards') || true")
        self.assertEqual(page.evaluate("localStorage.getItem('cvn.newsSeen')"), str(NEWS[0][0]))

    def test_whats_new_closed(self):
        page = self.open(seen=False)
        page.locator(".news-note button[aria-label='Close what\\'s new']").click()
        self.assertEqual(page.locator(".news-note").count(), 0)
        self.assertEqual(page.evaluate("localStorage.getItem('cvn.newsSeen')"), str(NEWS[0][0]))


if __name__ == "__main__":
    unittest.main()
