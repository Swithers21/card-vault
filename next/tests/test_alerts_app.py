"""Settings > Price alerts on your phone: your ntfy topic (the old Card Vault's, from this device, to start from), a test
alert (the topic in the message, never the address), what to alert about; set up, a locked file in your Drive shared
as anyone-with-the-link, readable only with the key shown for GitHub, holding just your wants with their prices, the
names of cards you own and the settings; written again when they change (and not when nothing did); turned off; the
nightly update's report shown.
Run: python -m unittest discover -s next/tests
"""
import base64
import json
import re
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS
from test_quicker import ITEMS

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except ImportError:
    AESGCM = None

SIGNED_IN = """localStorage.setItem('cardvault.v2.gdriveToken', JSON.stringify({token: 'tok', expiresAt: Date.now() + 36e5}));
localStorage.setItem('cvn.sync', JSON.stringify({on: true}));"""


def unlock(secret, body):
    fid, key = secret.split(".")
    box = json.loads(body)
    plain = AESGCM(base64.urlsafe_b64decode(key + "=" * (-len(key) % 4))).decrypt(base64.b64decode(box["iv"]), base64.b64decode(box["data"]), None)
    return json.loads(plain)


def media(body):
    """The file's own text from a multipart upload (its second part)."""
    parts = re.split(r"--cvn[a-z0-9]+(?:--)?(?:\r\n)?", body)
    return [p for p in parts if p.strip()][1].split("\r\n\r\n", 1)[1].strip()


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class AlertsApp(unittest.TestCase):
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

    def open(self, signed_in=True, nightly=None, old_topic="cardvault-oldtopic1234"):
        self.made, self.patched, self.shared, self.ntfy = [], [], [], []
        ctx = self.browser.new_context(viewport={"width": 461, "height": 678})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))

        def drive(route):
            req = route.request
            if req.method == "POST" and "/upload/drive/v3/files" in req.url and "Card Vault price alerts" in (req.post_data or ""):
                self.made.append(req.post_data)
                return route.fulfill(status=200, content_type="application/json", body='{"id": "alertsfile123"}')
            if req.method == "POST" and "/files/alertsfile123/permissions" in req.url:
                self.shared.append(req.post_data)
                return route.fulfill(status=200, content_type="application/json", body='{"id": "anyoneWithLink"}')
            if req.method == "PATCH" and "/upload/drive/v3/files/alertsfile123" in req.url:
                self.patched.append(req.post_data)
                return route.fulfill(status=200, content_type="application/json", body='{"id": "alertsfile123"}')
            route.fulfill(status=200, content_type="application/json", body='{"files": []}')
        ctx.route("https://www.googleapis.com/**", drive)

        def ntfy(route):
            self.ntfy.append((route.request.url, route.request.post_data))
            route.fulfill(status=200, content_type="application/json", body="{}", headers={"Access-Control-Allow-Origin": "*"})
        ctx.route("https://ntfy.sh/**", ntfy)
        ctx.route("**/update-status.json", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({"parts": {"alerts": nightly}})) if nightly else r.fulfill(status=404, body=""))
        ctx.add_init_script("localStorage.setItem('cvn.newsSeen', '999')")
        if old_topic:
            ctx.add_init_script("localStorage.setItem('cardvault.v2.settings', JSON.stringify({ntfyTopic: %s}))" % json.dumps(old_topic))
        if signed_in:
            ctx.add_init_script(SIGNED_IN)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("items => window.cvn.store.put('items', items)", ITEMS)
        page.evaluate("() => { window.cvn.store.put('wants', [{id: 'w1', pid: 15, target: 0.5, note: 'a note', added: '2026-12-01'}, {id: 'w2', pid: 21, target: null, note: '', added: '2026-12-02'}]); }")
        page.evaluate("location.hash = '#/settings'")
        page.wait_for_selector("text=Price alerts on your phone")
        return page

    def test_your_topic_and_a_test_alert(self):
        page = self.open(signed_in=False)
        self.assertEqual(page.input_value("input[aria-label='Your ntfy topic']"), "cardvault-oldtopic1234")
        self.assertIn("The old Card Vault's topic", page.locator(".alert-steps").inner_text())
        page.locator("button", has_text="Send a test alert").click()
        page.wait_for_selector("text=Sent. It should be on your phone")
        url, body = self.ntfy[0]
        self.assertEqual(url, "https://ntfy.sh/")
        self.assertEqual(json.loads(body)["topic"], "cardvault-oldtopic1234")
        # (a topic of your own; a bad one can't be tested)
        page.fill("input[aria-label='Your ntfy topic']", "short")
        self.assertTrue(page.locator("button", has_text="Send a test alert").is_disabled())
        page.locator("button", has_text="Make a new one").click()
        self.assertRegex(page.input_value("input[aria-label='Your ntfy topic']"), r"^cardvault-[a-z0-9]{16}$")
        self.assertRegex(page.evaluate("window.cvn.store.db.settings.alerts.topic"), r"^cardvault-[a-z0-9]{16}$")
        # (with sync off: turn it on first)
        self.assertIn("Turn on sync with Google Drive first", page.locator(".alert-steps").inner_text())
        self.assertEqual(page.locator("button", has_text="Set it up").count(), 0)

    @unittest.skipIf(AESGCM is None, "the cryptography package isn't installed")
    def test_set_up_kept_up_to_date_and_turned_off(self):
        page = self.open()
        page.locator("input[aria-label='Your ntfy topic']").fill("cardvault-mytopic5678")
        page.locator("button", has_text="Set it up").click()
        page.wait_for_selector(".alert-secret code")
        secret = page.locator(".alert-secret code").inner_text()
        self.assertRegex(secret, r"^alertsfile123\.[A-Za-z0-9_-]{43}$")
        # (the file: locked; nothing readable in it; shared with anyone with the link)
        self.assertEqual(len(self.made), 1)
        body = media(self.made[0])
        for plain in ("cardvault-mytopic5678", "Dark Spell", "Magician", "a note", "Binder A"):
            self.assertNotIn(plain, self.made[0])
        self.assertEqual(json.loads(self.shared[0]), {"role": "reader", "type": "anyone"})
        inside = unlock(secret, body)
        self.assertEqual(inside["app"], "next")
        self.assertEqual(inside["settings"], {"ntfyTopic": "cardvault-mytopic5678", "siteUrl": "https://swithers21.github.io/card-vault/next/", "wants": True, "bans": True})
        self.assertEqual(inside["wants"], [{"pid": 15, "name": "Dark Spell", "number": "CORI-EN002", "target": 0.5}, {"pid": 21, "name": "Other Card", "number": "SOME-EN001", "target": None}])
        self.assertEqual(sorted(c["name"] for c in inside["cards"]), ["Chaos Dragon", "Magician of Dark Chaos", "Other Card"])
        self.assertNotIn("a note", json.dumps(inside))
        self.assertNotIn("Binder A", json.dumps(inside))
        # (a want's price changed: written again a few seconds after)
        n = len(self.patched)
        page.evaluate("() => { window.cvn.store.put('wants', {id: 'w2', pid: 21, target: 1.5, note: '', added: '2026-12-02'}); }")
        page.wait_for_function("true", timeout=100)
        page.wait_for_timeout(5500)
        self.assertGreater(len(self.patched), n)
        self.assertEqual(unlock(secret, self.patched[-1])["wants"][1]["target"], 1.5)
        # (an edit that changes nothing it holds (a place): not written again)
        n = len(self.patched)
        page.evaluate("() => { const x = window.cvn.store.db.items.find(i => i.id === 'b'); window.cvn.store.put('items', Object.assign({}, x, {place: 'Binder Z'})); }")
        page.wait_for_timeout(5500)
        self.assertEqual(len(self.patched), n)
        # (what to alert about: into the file too)
        page.locator("label.check", has_text="Ban list changes").locator("input").uncheck()
        page.wait_for_timeout(5500)
        self.assertFalse(unlock(secret, self.patched[-1])["settings"]["bans"])
        # (turned off: the file says so, then it's forgotten)
        page.locator("button", has_text="Turn them off").click()
        page.wait_for_selector("button:has-text('Set it up')")
        self.assertTrue(unlock(secret, self.patched[-1])["off"])
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.alerts.fileId"), "")

    def test_the_nightly_updates_report(self):
        page = self.open(nightly={"configured": True, "ok": True, "checked": "2027-01-02T12:49:54+00:00"})
        page.evaluate("() => { window.cvn.store.setSetting('alerts', {topic: 'cardvault-mytopic5678', wants: true, bans: true, fileId: 'alertsfile123', key: 'A'.repeat(43)}); }")
        page.evaluate("location.hash = '#/'")
        page.evaluate("location.hash = '#/settings'")
        page.wait_for_selector(".alert-status")
        self.assertIn("still has the old Card Vault's key", page.locator(".alert-status").inner_text())
        self.assertEqual(page.locator(".alert-secret code").inner_text(), "alertsfile123." + "A" * 43)
        page2 = self.open(nightly={"configured": True, "ok": True, "app": "next", "checked": "2027-01-02T12:49:54+00:00"})
        page2.evaluate("() => { window.cvn.store.setSetting('alerts', {topic: 'cardvault-mytopic5678', wants: true, bans: true, fileId: 'alertsfile123', key: 'A'.repeat(43)}); }")
        page2.evaluate("location.hash = '#/'")
        page2.evaluate("location.hash = '#/settings'")
        page2.wait_for_selector(".alert-status")
        self.assertIn("Last night's update checked them", page2.locator(".alert-status").inner_text())


if __name__ == "__main__":
    unittest.main()
