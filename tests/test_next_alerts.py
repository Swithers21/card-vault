"""The nightly price alerts for the new Card Vault (cloud_alerts.py reading its locked alerts file): wants at or under
your price, by the app's own prices (Japanese cards too), once each until the price goes back over; Forbidden &
Limited changes for cards you own or want; turned off; no card names or topic in the log; and the old Card Vault's file
still read as before.
Run: python -m unittest discover -s tests
"""
import base64
import contextlib
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except ImportError:  # (the workflow installs it only with the secret set)
    AESGCM = None

import cloud_alerts  # noqa: E402

KEY = bytes(range(32))
KEY_TEXT = base64.urlsafe_b64encode(KEY).decode().rstrip("=")
FILE_ID = "file_abcdefghij"


def locked(data):
    iv = os.urandom(12)
    box = AESGCM(KEY).encrypt(iv, json.dumps(data).encode(), None)
    return json.dumps({"app": "Card Vault (new)", "kind": "alerts", "v": 2, "iv": base64.b64encode(iv).decode(), "data": base64.b64encode(box).decode()}).encode()


def prices(rows, generated="2027-01-02T01:00:00Z", editions=("1st Edition", "Unlimited")):
    return {"format": 1, "generated": generated, "editions": list(editions), "prices": {"id": [r[0] for r in rows], "p": [r[1] for r in rows]}}


@unittest.skipIf(AESGCM is None, "the cryptography package isn't installed")
class NextAlerts(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)
        self.data = os.path.join(self.dir, "next-data")
        self.cache = os.path.join(self.dir, "cache")
        os.makedirs(self.data)
        self.file = None
        self.sent = []
        self.ban = os.path.join(self.dir, "banlist.json")
        for k, v in {"CARDVAULT_ALERTS": FILE_ID + "." + KEY_TEXT, "CARDVAULT_NOW": "2027-01-02T12:00:00+00:00"}.items():
            p = mock.patch.dict(os.environ, {k: v})
            p.start()
            self.addCleanup(p.stop)
        for name, value in (("NEXT_DATA", self.data), ("CACHE", self.cache), ("BANLIST", self.ban)):
            p = mock.patch.object(cloud_alerts, name, value)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.object(cloud_alerts, "download", lambda fid: self.file if fid == FILE_ID else None)
        p.start()
        self.addCleanup(p.stop)
        p = mock.patch.object(cloud_alerts.up, "send_phone_alert", lambda s, title, lines, tags=None: self.sent.append((s.get("ntfyTopic"), s.get("siteUrl"), title, list(lines))) or True)
        p.start()
        self.addCleanup(p.stop)

    def setting(self, **kw):
        s = {"ntfyTopic": "cardvault-testtopic1", "siteUrl": "https://swithers21.github.io/card-vault/next/", "wants": True, "bans": True}
        s.update(kw)
        return s

    def write(self, name, value):
        with open(os.path.join(self.data, name), "w") as f:
            json.dump(value, f)

    def night(self, data, tcg, ocg=None):
        self.file = locked(data)
        self.write("prices.json", tcg)
        if ocg is not None:
            self.write("ocg-prices.json", ocg)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cloud_alerts.main()
        status = json.load(open(os.path.join(self.cache, "alerts-status.json")))
        return code, status, out.getvalue()

    def test_wants_at_your_price(self):
        wants = [{"pid": 11, "name": "Magician of Dark Chaos", "number": "CORI-EN027", "target": 55},
                 {"pid": 12, "name": "Chaos Dragon", "number": "CORI-EN001", "target": 5},
                 {"pid": 13, "name": "Dark Spell", "number": "CORI-EN002", "target": None},
                 {"pid": 14, "name": "Token: Chaos Sheep", "number": "", "target": 3},
                 {"pid": 900001, "name": "Blue-Eyes White Dragon", "number": "QCCU-JP001", "target": 20}]
        data = {"app": "next", "settings": self.setting(), "wants": wants, "cards": []}
        # (Magician: 1st Edition $50, the app's price, under $55 (Unlimited's $70 doesn't count); Chaos Dragon $6 over $5;
        # the Japanese Blue-Eyes $18 under $20, from its own price file)
        # (Unlimited listed first: the 1st Edition price is still the one that counts; the token exactly at its price counts)
        tcg = prices([[11, [1, 70, 68, 70, 70, 70, 0, 50, 48, 60, 60, 60]], [12, [0, 6, 5.5, 6, 6, 6]], [13, [0, 0.4, 0.3, 0.4, 0.4, 0.4]], [14, [1, 3, 2.5, 3.5, 3.5, 3.5]]])
        ocg = prices([[900001, [0, 18, 17, 25, 25, 25]]], editions=("Japanese", "Korean"))
        code, status, log = self.night(data, tcg, ocg)
        self.assertEqual(code, 0)
        self.assertEqual(status["app"], "next")
        self.assertTrue(status["ok"])
        self.assertEqual(len(self.sent), 1)
        topic, click, title, lines = self.sent[0]
        self.assertEqual((topic, click, title), ("cardvault-testtopic1", "https://swithers21.github.io/card-vault/next/#/hunt", "Card Vault: 3 wants are at your price"))
        self.assertEqual(sorted(lines), ["Blue-Eyes White Dragon (QCCU-JP001): $18.00, your price $20.00", "Magician of Dark Chaos (CORI-EN027): $50.00, your price $55.00",
                                         "Token: Chaos Sheep: $3.00, your price $3.00"])
        # (the log is public: no card names, no topic)
        for secret in ("Magician", "Blue-Eyes", "cardvault-testtopic1", FILE_ID):
            self.assertNotIn(secret, log)
        # (the same night again, or the next night still under: not told again)
        self.sent.clear()
        self.night(data, tcg, ocg)
        self.night(data, prices(tcg["prices"]["id"] and [[11, [0, 49, 48, 50, 60, 60]]], generated="2027-01-03T01:00:00Z"), ocg)
        self.assertEqual(self.sent, [])
        # (over your price, then under it again: told again)
        self.night(data, prices([[11, [0, 57, 56, 49, 60, 60]]], generated="2027-01-04T01:00:00Z"), ocg)
        self.assertEqual(self.sent, [])
        self.night(data, prices([[11, [0, 54, 53, 57, 60, 60]]], generated="2027-01-05T01:00:00Z"), ocg)
        self.assertEqual([s[2] for s in self.sent], ["Card Vault: Magician of Dark Chaos is at your price"])

    def test_wants_can_be_turned_off_and_a_change_of_price_tells_again(self):
        wants = [{"pid": 12, "name": "Chaos Dragon", "number": "CORI-EN001", "target": 7}]
        tcg = prices([[12, [0, 6, 5.5, 6, 6, 6]]])
        self.night({"app": "next", "settings": self.setting(wants=False), "wants": wants, "cards": []}, tcg)
        self.assertEqual(self.sent, [])
        self.night({"app": "next", "settings": self.setting(), "wants": wants, "cards": []}, prices([[12, [0, 6, 5.5, 6, 6, 6]]], generated="2027-01-03T01:00:00Z"))
        self.assertEqual(len(self.sent), 1)
        # (a new price set on it: its own alert)
        wants[0]["target"] = 6.5
        self.night({"app": "next", "settings": self.setting(), "wants": wants, "cards": []}, prices([[12, [0, 6, 5.5, 6, 6, 6]]], generated="2027-01-04T01:00:00Z"))
        self.assertEqual(len(self.sent), 2)

    def test_ban_list_changes_for_your_cards(self):
        with open(self.ban, "w") as f:
            json.dump({"changes": [
                {"day": "2027-01-01", "list": "tcg", "name": "Chaos Dragon", "now": "Limited", "was": "Unlimited"},
                {"day": "2027-01-01", "list": "tcg", "name": "Someone Else's Card", "now": "Forbidden", "was": "Limited"},
                {"day": "2027-01-01", "list": "ocg", "name": "Dark Magician", "now": "Semi-Limited", "was": "Unlimited"},
                {"day": "2026-12-01", "list": "tcg", "name": "Dark Spell", "now": "Forbidden", "was": "Limited"}]}, f)
        data = {"app": "next", "settings": self.setting(), "wants": [{"pid": 14, "name": "Dark Spell", "number": "CORI-EN002", "target": None}],
                "cards": [{"name": "Chaos Dragon", "lang": "English"}, {"name": "Dark Magician", "lang": "Japanese"}]}
        self.night(data, prices([]))
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.sent[0][2], "Card Vault: the ban list changed for 2 of your cards")
        self.assertEqual(sorted(self.sent[0][3]), ["Chaos Dragon is now Limited in the TCG (was Unlimited)", "Dark Magician is now Semi-Limited in the OCG (was Unlimited)"])
        self.sent.clear()
        self.night(data, prices([], generated="2027-01-03T01:00:00Z"))
        self.assertEqual(self.sent, [])

    def test_turned_off(self):
        code, status, log = self.night({"app": "next", "off": True, "settings": {"ntfyTopic": "cardvault-testtopic1"}}, prices([]))
        self.assertEqual((code, status.get("off"), status.get("app")), (0, True, "next"))
        self.assertEqual(self.sent, [])

    def test_the_old_card_vaults_file_as_before(self):
        # (no "app": "next": the old way, and the status doesn't say it's the new app's)
        data = {"app": "Card Vault", "kind": "alerts", "v": 1, "settings": {"ntfyTopic": "cardvault-testtopic1"}, "collection": [], "wants": []}
        with mock.patch.object(cloud_alerts, "read_prices", lambda: ({}, {}, "2027-01-02")):
            code, status, log = self.night(data, prices([]))
        self.assertEqual(code, 0)
        self.assertNotIn("app", status)
        self.assertTrue(status["ok"])


if __name__ == "__main__":
    unittest.main()
