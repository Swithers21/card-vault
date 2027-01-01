"""Spreadsheets of what you keep: your collection, the shop's stock, your want list, your trades and a master set's
checklist, each a CSV any spreadsheet app opens (UTF-8, so Japanese and Korean names come through), downloaded on the
PC and handed to the share sheet on the phone; or, with sync on, made straight into a Google Sheet in your Drive.
Run: python -m unittest discover -s next/tests
"""
import csv
import io
import json
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS
from test_quicker import ITEMS

SIGNED_IN = """localStorage.setItem('cardvault.v2.gdriveToken', JSON.stringify({token: 'tok', expiresAt: Date.now() + 36e5}));
localStorage.setItem('cvn.sync', JSON.stringify({on: true}));"""


def rows(text):
    return list(csv.reader(io.StringIO(text)))


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Export(unittest.TestCase):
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

    def open(self, phone=False, signed_in=False, drive=None):
        opts = {"viewport": {"width": 461, "height": 678}, "has_touch": True, "is_mobile": True} if phone else {"viewport": {"width": 1280, "height": 800}}
        ctx = self.browser.new_context(accept_downloads=True, **opts)
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        ctx.route("https://www.googleapis.com/**", drive or (lambda r: r.fulfill(status=200, content_type="application/json", body='{"files": []}')))
        ctx.add_init_script("localStorage.setItem('cvn.newsSeen', '999')")
        if signed_in:
            ctx.add_init_script(SIGNED_IN)
        if phone:
            ctx.add_init_script("""navigator.canShare = () => true;
              navigator.share = async d => { window.__shared = {name: d.files[0].name, type: d.files[0].type, text: await d.files[0].text()}; };""")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("items => window.cvn.store.put('items', items)", ITEMS + [
            {"id": "j", "pid": 12, "ed": "Unlimited", "cond": "LP", "qty": 2, "paid": None, "place": "Box, \"old\"", "stock": False, "note": "", "added": "2026-12-06"}])
        page.evaluate("location.hash = '#/settings'")
        page.wait_for_selector("text=Spreadsheets")
        return page

    def download(self, page, label):
        with page.expect_download() as d:
            page.locator("button", has_text=label).click()
        path = d.value.path()
        raw = open(path, "rb").read()
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"))   # (the UTF-8 mark)
        return d.value.suggested_filename, rows(raw.decode("utf-8-sig"))

    def test_your_collection(self):
        page = self.open()
        name, r = self.download(page, "Your collection (10)")
        self.assertRegex(name, r"^Card Vault collection \d{4}-\d{2}-\d{2}\.csv$")
        head = r[0]
        self.assertEqual(head[:11], ["Card", "Set", "Card number", "Code on the card", "Rarity", "Edition", "Condition", "Graded", "Language", "Quantity", "Place"])
        by = {(x[0], x[5], x[10]): dict(zip(head, x)) for x in r[1:]}
        self.assertEqual(len(r) - 1, 5)   # (four copies and the LP one; not the shop's)
        m = by[("Magician of Dark Chaos", "1st Edition", "Binder A")]
        self.assertEqual((m["Set"], m["Card number"], m["Rarity"], m["Condition"], m["Quantity"], m["Paid each"], m["Value each"], m["Value total"]),
                         ("Chaos Origins", "CORI-EN027", "Secret Rare", "Near Mint", "4", "2.00", "60.00", "240.00"))
        # (a place with a comma and quotes, and a lightly played copy's value: 85% of $4)
        lp = by[("Magician of Dark Chaos", "Unlimited", 'Box, "old"')]
        self.assertEqual((lp["Condition"], lp["Value each"], lp["Value total"]), ("Lightly Played", "3.40", "6.80"))
        self.assertEqual(page.locator(".export-done").inner_text(), "Downloaded " + name + ".")

    def test_the_shops_stock_wants_and_trades(self):
        page = self.open()
        page.evaluate("""() => { window.cvn.store.put('wants', [{id: 'w1', pid: 15, target: 0.5, note: '', added: '2026-12-01'}, {id: 'w2', pid: 14, target: 10, note: 'for the binder', added: '2026-12-02'}, {id: 'w3', pid: 13, target: 0.5, note: '', added: '2026-12-03'}]);
          window.cvn.store.put('trades', {id: 't1', date: '2026-12-20', note: 'at locals', cashOut: 0, cashIn: 5, gave: 60, got: 41,
            give: [{pid: 11, name: 'Magician of Dark Chaos', ed: '1st Edition', cond: 'NM', qty: 1, value: 60}],
            get: [{pid: 21, name: 'Other Card', ed: '1st Edition', cond: 'NM', qty: 3, value: 2}, {pid: 14, name: 'Chaos Dragon', ed: '1st Edition', cond: 'NM', qty: 1, value: 30}]}); }""")
        name, r = self.download(page, "The shop's stock (1)")
        self.assertNotIn("Place", r[0])
        self.assertNotIn("", r[0])
        self.assertTrue(all(len(x) == len(r[0]) for x in r))
        self.assertEqual([(x[0], x[r[0].index("Quantity")]) for x in r[1:]], [("Magician of Dark Chaos", "1")])
        name, r = self.download(page, "Your want list (3)")
        w = {x[0]: dict(zip(r[0], x)) for x in r[1:]}
        self.assertEqual((w["Dark Spell"]["Your price"], w["Dark Spell"]["Market price"], w["Dark Spell"]["At your price"]), ("0.50", "0.40", "Yes"))
        dragons = {x["Rarity"]: x for x in (dict(zip(r[0], y)) for y in r[1:]) if x["Card"] == "Chaos Dragon"}
        self.assertEqual((dragons["Quarter Century Secret Rare"]["At your price"], dragons["Quarter Century Secret Rare"]["Note"]), ("No", "for the binder"))
        # (at exactly your price counts)
        self.assertEqual((dragons["Common"]["Market price"], dragons["Common"]["At your price"]), ("0.50", "Yes"))
        name, r = self.download(page, "Your trades (1)")
        t = dict(zip(r[0], r[1]))
        self.assertEqual((t["Date"], t["You gave"], t["You got"], t["Their cash"], t["Up or down"], t["Note"]),
                         ("2026-12-20", "Magician of Dark Chaos (1st Edition, NM)", "Other Card ×3 (1st Edition, NM); Chaos Dragon (1st Edition, NM)", "5.00", "-19.00", "at locals"))

    def test_a_master_sets_checklist(self):
        page = self.open()
        page.evaluate("() => { window.cvn.store.put('lists', {id: 'L1', kind: 'set', setId: 1, name: 'Chaos Origins', code: 'CORI', extra: [], skip: [], added: '2026-12-01'}); }")
        page.evaluate("location.hash = '#/set/L1'")
        page.wait_for_selector(".pocket")
        name, r = self.download(page, "Download this checklist")
        self.assertRegex(name, r"^Card Vault Chaos Origins checklist \d{4}-\d{2}-\d{2}\.csv$")
        c = {(x[0], x[2]): dict(zip(r[0], x)) for x in r[1:]}
        self.assertEqual((c[("CORI-EN027", "Secret Rare")]["Have it"], c[("CORI-EN027", "Secret Rare")]["Copies"]), ("Yes", "4"))
        self.assertEqual(c[("CORI-EN002", "Common")]["Have it"], "No")
        # (the shop's copies aren't yours: two of this one in the collection, one more in the shop)
        self.assertEqual(c[("CORI-EN027", "Ultra Rare")]["Copies"], "2")
        self.assertEqual(len(r) - 1, page.evaluate("new Set([...document.querySelectorAll('.binder .pocket[data-hold]')].map(p => p.dataset.hold)).size"))

    def test_on_the_phone_the_share_sheet(self):
        page = self.open(phone=True)
        page.locator("button", has_text="Your collection (10)").click()
        page.wait_for_function("window.__shared")
        s = page.evaluate("window.__shared")
        self.assertRegex(s["name"], r"^Card Vault collection .*\.csv$")
        self.assertEqual(s["type"], "text/csv")
        self.assertIn("Magician of Dark Chaos,Chaos Origins,CORI-EN027", s["text"])
        self.assertEqual(page.locator(".export-done").count(), 0)

    def test_as_a_google_sheet(self):
        sent = []

        def drive(route):
            req = route.request
            if req.method == "POST" and "/upload/drive/v3/files" in req.url:
                sent.append((req.headers.get("authorization"), req.post_data))
                route.fulfill(status=200, content_type="application/json", body=json.dumps({"id": "abc", "webViewLink": "https://docs.google.com/spreadsheets/d/abc/edit"}))
            else:
                route.fulfill(status=200, content_type="application/json", body='{"files": []}')
        page = self.open(signed_in=True, drive=drive)
        page.locator("[aria-label='Make spreadsheets as'] .chip", has_text="A Google Sheet in your Drive").click()
        page.locator("button", has_text="Your collection (10)").click()
        page.wait_for_selector(".export-done a")
        self.assertEqual(page.locator(".export-done a").get_attribute("href"), "https://docs.google.com/spreadsheets/d/abc/edit")
        sheet = [s for s in sent if "vnd.google-apps.spreadsheet" in (s[1] or "")]
        self.assertEqual(len(sheet), 1)
        self.assertEqual(sheet[0][0], "Bearer tok")
        self.assertIn('"name":"Card Vault collection ', sheet[0][1])
        self.assertIn("Magician of Dark Chaos,Chaos Origins,CORI-EN027", sheet[0][1])
        # (kept as the choice on this device; with sync off, a file again)
        page.reload()
        page.wait_for_selector("text=Spreadsheets")
        self.assertEqual(page.locator("[aria-label='Make spreadsheets as'] .chip[aria-pressed=true]").inner_text(), "A Google Sheet in your Drive")
        page.wait_for_function("JSON.parse(localStorage.getItem('cvn.sync') || '{}').last")   # (its sync done first)
        page.evaluate("() => { window.cvn.sync.turnOff(); location.hash = '#/'; }")
        page.wait_for_selector(".cards .tile")
        page.evaluate("location.hash = '#/settings'")
        page.wait_for_selector("text=Spreadsheets")
        self.assertEqual(page.locator("[aria-label='Make spreadsheets as']").count(), 0)
        name, r = self.download(page, "Your collection (10)")
        self.assertTrue(name.endswith(".csv"))


if __name__ == "__main__":
    unittest.main()
