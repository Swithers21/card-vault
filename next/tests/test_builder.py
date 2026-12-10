"""The deck builder (Decks > Deck builder): each deck type winning a format's tournaments, its usual list made from your
cards (the most of it yours first), short of 40 filled with the format's staples you have, today's ban list kept to;
and Claude's deck, built with your own Anthropic API key (kept on this phone only, sent only to Anthropic in its header),
held against your cards and the ban list, with one go for Claude at fixing what didn't check out. Anthropic's answers
are made up here: nothing is sent anywhere.
Run: python -m unittest discover -s next/tests
"""
import json
import os
import tempfile
import unittest

from test_next import site, sync_playwright, price
import build_banlist

GROUPS = [[1, "Chaos Origins", "CORI", "2025-01-01"]]
NAMES = ["Snake-Eye Ash", "Snake-Eyes Poplar", "Ash Blossom & Joyous Spring", "Called by the Grave", "Infinite Impermanence", "S:P Little Knight",
         "Tenpai Dragon Paidra", "Tenpai Dragon Chundra", "Pot of Prosperity", "Promethean Princess, Bestower of Flames", "Forbidden Card", "Sangen Summoning"]
PRODUCTS = [[101 + i, 0, n, "CORI-EN%03d" % (i + 1), 0, price(1 + i)] for i, n in enumerate(NAMES)]
PID = {n: 101 + i for i, n in enumerate(NAMES)}
N = {n: i for i, n in enumerate(NAMES)}


def cards(*pairs):
    out = []
    for name, k in pairs:
        out += [N[name], k]
    return out


DECKS = {"v": 1, "generated": "2026-12-06T02:44:03+00:00", "names": NAMES,
         "formats": [["Advanced", "TCG", "", 1, "", "YGOPRODeck"], ["Goat", "TCG", "2005-04-01", 1, "GX", "Format Library"]],
         "decks": [
             [0, "Snake-Eye", "YCS A", 1, "2026-11-28", "ypd", "se-1", cards(("Snake-Eye Ash", 3), ("Snake-Eyes Poplar", 3), ("Ash Blossom & Joyous Spring", 3),
                                                                            ("Called by the Grave", 2), ("Promethean Princess, Bestower of Flames", 2), ("Infinite Impermanence", 3)),
              cards(("S:P Little Knight", 1))],
             [0, "Snake-Eye", "YCS B", 2, "2026-11-21", "ypd", "se-2", cards(("Snake-Eye Ash", 3), ("Snake-Eyes Poplar", 3), ("Ash Blossom & Joyous Spring", 3),
                                                                            ("Called by the Grave", 1), ("Promethean Princess, Bestower of Flames", 2)), cards(("S:P Little Knight", 1))],
             [0, "Snake-Eye", "YCS C", 4, "2026-11-14", "ypd", "se-3", cards(("Snake-Eye Ash", 3), ("Snake-Eyes Poplar", 2), ("Ash Blossom & Joyous Spring", 3),
                                                                            ("Infinite Impermanence", 2), ("Forbidden Card", 1)), cards(("S:P Little Knight", 1))],
             [0, "Tenpai Dragon", "YCS A", 3, "2026-11-28", "ypd", "td-1", cards(("Tenpai Dragon Paidra", 3), ("Tenpai Dragon Chundra", 3), ("Ash Blossom & Joyous Spring", 3),
                                                                                ("Sangen Summoning", 3)), cards(("S:P Little Knight", 1))],
             [0, "Tenpai Dragon", "YCS B", 5, "2026-11-21", "ypd", "td-2", cards(("Tenpai Dragon Paidra", 3), ("Tenpai Dragon Chundra", 3), ("Ash Blossom & Joyous Spring", 3),
                                                                                ("Sangen Summoning", 3)), cards(("S:P Little Knight", 1))],
             [1, "Pot Deck", "Goat Champs", 1, "2026-10-01", "fl", "601", cards(("Pot of Prosperity", 3), ("Called by the Grave", 1)), []],
         ]}
BAN = {"tcg": {"Called by the Grave": "Limited", "Forbidden Card": "Forbidden", "Pot of Prosperity": "Semi-Limited"}, "ocg": {}}
OWN = {"Snake-Eye Ash": 2, "Snake-Eyes Poplar": 3, "Ash Blossom & Joyous Spring": 1, "Called by the Grave": 2, "S:P Little Knight": 1,
       "Tenpai Dragon Paidra": 3, "Tenpai Dragon Chundra": 3, "Pot of Prosperity": 3, "Forbidden Card": 3}
ITEMS = [{"id": "c%d" % PID[n], "pid": PID[n], "ed": "1st Edition", "cond": "NM", "qty": q, "place": "", "stock": False, "added": "2026-12-01"} for n, q in OWN.items()]
KEY = "sk-ant-api03-" + "x" * 40


def answer(deck):
    """Anthropic's answer, as the Messages API sends it: thinking, then the deck as JSON text."""
    return {"id": "msg_test", "type": "message", "role": "assistant", "model": "claude-sonnet-5-5", "stop_reason": "end_turn",
            "content": [{"type": "thinking", "thinking": "Thinking it over.", "signature": "x"}, {"type": "text", "text": json.dumps(deck)}],
            "usage": {"input_tokens": 1000, "output_tokens": 500}}


def deck(main, extra=(), side=()):
    return {"name": "Dragon Ash", "archetype": "Tenpai Dragon", "strategy": "Summon Tenpai Dragons and attack fast.", "howToPlay": "Open Paidra.\nAttack.",
            "main": [{"name": n, "count": k} for n, k in main], "extra": [{"name": n, "count": k} for n, k in extra],
            "side": [{"name": n, "count": k} for n, k in side], "upgrades": [{"name": "Sangen Summoning", "count": 3, "why": "Finds your Dragons."}]}


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Builder(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS, decks=DECKS, banlist=BAN)
        cls.url_noban, cls.stop_noban = site(PRODUCTS, GROUPS, decks=DECKS)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()
        cls.stop_noban()

    def open(self, url=None, route=None):
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        self.sent = []
        if route:
            ctx.route("https://api.anthropic.com/**", route)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(url or self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("items => window.cvn.store.put('items', items)", ITEMS)
        page.evaluate("location.hash = '#/decks/builder'")
        page.wait_for_selector(".built-row", timeout=15000)
        return page

    def test_your_best_decks(self):
        page = self.open()
        self.assertIn("Building for Advanced, today's format", page.inner_text(".builder-for"))
        rows = page.locator(".built-row")
        # (Tenpai Dragon: 8 of its usual 13 yours; Snake-Eye: 8 of 16, Called by the Grave counted once, being Limited)
        self.assertEqual(rows.locator(".row-title").all_inner_texts(), ["Tenpai Dragon", "Snake-Eye"])
        self.assertEqual(rows.locator(".row-end .num").all_inner_texts(), ["62%", "50%"])
        self.assertIn("2 tournament lists · 27 short of 40 · 1 in the Extra Deck", rows.nth(0).inner_text())
        rows.nth(0).click()
        page.wait_for_selector(".deck-have")
        self.assertEqual(page.inner_text(".top h1"), "Tenpai Dragon")
        have = page.inner_text(".deck-have")
        self.assertIn("8 of the 13 cards in its usual list are yours", have.replace("\n", " "))
        self.assertIn("A Main Deck of 13: 27 short of 40, with 6 cards the format plays a lot filling it out. 1 in the Extra Deck.", have)
        main = page.locator(".section-h", has_text="Main Deck").locator("xpath=following-sibling::*[1]")
        tiles = main.locator(".tile")
        got = {t.locator(".tile-name").inner_text(): (t.locator(".qty-badge").inner_text() if t.locator(".qty-badge").count() else "×1", t.locator(".tile-sub").inner_text()) for t in tiles.all()}
        self.assertEqual(got, {"Tenpai Dragon Paidra": ("×3", "Usual list"), "Tenpai Dragon Chundra": ("×3", "Usual list"),
                               "Ash Blossom & Joyous Spring": ("×1", "Usual list"), "Snake-Eye Ash": ("×2", "Format staple"),
                               "Snake-Eyes Poplar": ("×3", "Format staple"), "Called by the Grave": ("×1", "Format staple")})
        self.assertEqual(page.inner_text(".section-h:has-text('Main Deck') h2"), "Main Deck (13)")
        # (what would make it more like the lists, the most played first; onto the want list)
        miss = page.locator(".section-h:has-text('more like the lists') + .rows .row")
        self.assertEqual(miss.locator(".row-title").all_inner_texts(), ["Ash Blossom & Joyous Spring", "Sangen Summoning"])
        self.assertIn("Need 2 more (you have 1 of 3) · in 100% of its lists", miss.nth(0).inner_text())
        page.locator("button", has_text="Add 2 missing cards to your want list").click()
        self.assertEqual(sorted(w["pid"] for w in page.evaluate("window.cvn.store.db.wants")), [PID["Ash Blossom & Joyous Spring"], PID["Sangen Summoning"]])
        self.assertIn("For Tenpai Dragon (Advanced)", page.evaluate("window.cvn.store.db.wants[0].note"))

    def test_the_ban_list_kept_to(self):
        page = self.open()
        page.locator(".built-row", has_text="Snake-Eye").click()
        page.wait_for_selector(".deck-have")
        names = page.locator(".tile .tile-name").all_inner_texts()
        self.assertNotIn("Forbidden Card", names)                                          # (Forbidden: never in it, though you have 3)
        called = page.locator(".tile", has_text="Called by the Grave")
        self.assertEqual(called.locator(".qty-badge").count(), 0)                         # (Limited: 1 of your 2)
        # (no ban list yet: kept to what the format's decks play, and said so)
        page = self.open(self.url_noban)
        page.locator(".built-row", has_text="Snake-Eye").click()
        page.wait_for_selector(".deck-have")
        self.assertIn("Forbidden Card", page.locator(".tile .tile-name").all_inner_texts())
        self.assertEqual(page.locator(".tile", has_text="Called by the Grave").locator(".qty-badge").inner_text(), "×2")
        self.assertIn("The ban list hasn't arrived yet", page.inner_text(".deck-foot"))

    def test_another_format(self):
        page = self.open()
        page.locator(".format-pick").click()
        page.locator(".sheet .format-row", has_text="Goat").click()
        page.wait_for_function("document.querySelector('.builder-for').innerText.includes('Goat')")
        page.wait_for_selector(".built-row")
        self.assertEqual(page.locator(".built-row .row-title").all_inner_texts(), ["Pot Deck"])
        page.locator(".built-row").click()
        page.wait_for_selector(".deck-have")
        # (Goat isn't today's format: today's ban list doesn't apply; Goat decks play 3)
        self.assertEqual(page.locator(".tile", has_text="Pot of Prosperity").locator(".qty-badge").inner_text(), "×3")

    def claude(self, answers):
        """A made-up Anthropic: answers in turn; every request kept."""
        def route(r):
            if r.request.method == "OPTIONS":
                return r.fulfill(status=204, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST"})
            self.sent.append({"url": r.request.url, "headers": r.request.headers, "body": json.loads(r.request.post_data)})
            status, body = answers[min(len(self.sent), len(answers)) - 1]
            r.fulfill(status=status, body=json.dumps(body), headers={"access-control-allow-origin": "*", "content-type": "application/json"})
        return route

    def test_claude_builds_one(self):
        first = deck([("Tenpai Dragon Paidra", 3), ("Tenpai Dragon Chundra", 3), ("Snake-Eye Ash", 3), ("Called by the Grave", 2), ("Forbidden Card", 1), ("Made Up Card", 2)],
                     [("S:P Little Knight", 1)], [("Ash Blossom & Joyous Spring", 1)])
        second = deck([("Tenpai Dragon Paidra", 3), ("Tenpai Dragon Chundra", 3), ("Snake-Eye Ash", 2), ("Snake-Eyes Poplar", 3), ("Called by the Grave", 2),
                       ("Ash Blossom & Joyous Spring", 1)], [("S:P Little Knight", 1)], [("Ash Blossom & Joyous Spring", 1)])
        page = self.open(route=self.claude([(200, answer(first)), (200, answer(second))]))
        # (the key: kept on this phone only)
        page.fill("input[aria-label='Your Anthropic API key']", "not a key")
        self.assertTrue(page.locator("button", has_text="Save the key on this phone").is_disabled())
        page.fill("input[aria-label='Your Anthropic API key']", KEY)
        page.locator("button", has_text="Save the key on this phone").click()
        self.assertEqual(page.evaluate("localStorage.getItem('cvn.aiKey')"), KEY)
        self.assertNotIn(KEY, page.evaluate("JSON.stringify(window.cvn.store.db)"))
        page.fill("input[aria-label='What kind of deck']", "fast dragons")
        page.locator("button", has_text="Build my best deck with Claude").click()
        page.wait_for_function("location.hash === '#/built/claude'", timeout=20000)
        page.wait_for_selector(".deck-have")
        # (what was sent: to Anthropic only, the key in its header and nowhere else)
        self.assertEqual(len(self.sent), 2)
        for s in self.sent:
            self.assertEqual(s["url"], "https://api.anthropic.com/v1/messages")
            self.assertEqual(s["headers"]["x-api-key"], KEY)
            self.assertEqual(s["headers"]["anthropic-version"], "2026-10-21")
            self.assertEqual(s["headers"]["anthropic-dangerous-direct-browser-access"], "true")
            self.assertNotIn(KEY, json.dumps(s["body"]))
            self.assertEqual(s["body"]["model"], "claude-sonnet-5-5")
            self.assertEqual(s["body"]["output_config"]["format"]["type"], "json_schema")
            self.assertNotIn("temperature", s["body"])
        ask = self.sent[0]["body"]["messages"][0]["content"]
        for bit in ("Format: Advanced", "What the player asked for: fast dragons", "Snake-Eye Ash ×2", "Pot of Prosperity ×3", "## Tenpai Dragon (2 tournament lists, 62% of it theirs)",
                    "Main: 3 Ash Blossom & Joyous Spring, 3 Tenpai Dragon Paidra, 3 Tenpai Dragon Chundra, 3 Sangen Summoning", "Forbidden: Forbidden Card",
                    "Limited: Called by the Grave", "Semi-Limited: Pot of Prosperity"):
            self.assertIn(bit, ask)
        # (Claude's second go: its first deck and what didn't check out)
        again = self.sent[1]["body"]["messages"]
        self.assertEqual([m["role"] for m in again], ["user", "assistant", "user"])
        self.assertEqual(json.loads(again[1]["content"])["name"], "Dragon Ash")
        for bit in ("You have 2 Snake-Eye Ash: 2 kept.", "Called by the Grave is Limited: 1 kept.", "Forbidden Card is Forbidden: left out.",
                    "Made Up Card isn't a card Card Vault knows, so it's left out.", "The Main Deck has 9 cards that check out; it needs at least 40."):
            self.assertIn(bit, again[2]["content"])
        # (the deck shown: every card yours, within the ban list; what still had to change, in words)
        self.assertEqual(page.inner_text(".top h1"), "Dragon Ash")
        self.assertIn("Summon Tenpai Dragons and attack fast.", page.inner_text(".ai-strategy"))
        self.assertIn("You asked for: “fast dragons”", page.inner_text("#main"))
        self.assertEqual(page.locator(".ai-notes li").all_inner_texts(), ["Called by the Grave is Limited: 1 kept.",
                                                                          "You have 1 Ash Blossom & Joyous Spring and 1 is in the deck already: left out."])
        self.assertEqual(page.inner_text(".section-h:has-text('Main Deck') h2"), "Main Deck (13)")
        self.assertEqual(page.inner_text(".section-h:has-text('Extra Deck') h2"), "Extra Deck (1)")
        self.assertEqual(page.locator(".section-h:has-text('Side Deck')").count(), 0)
        self.assertIn("Open Paidra.", page.inner_text(".ai-howto"))
        self.assertIn("Finds your Dragons.", page.inner_text("#main"))
        # (kept for next time, on this phone)
        page.evaluate("location.hash = '#/decks/builder'")
        page.wait_for_selector(".ai-last")
        self.assertIn("Dragon Ash", page.inner_text(".ai-last"))
        # (the key removed)
        page.locator("button", has_text="Remove it").click()
        self.assertIsNone(page.evaluate("localStorage.getItem('cvn.aiKey')"))
        page.wait_for_selector("input[aria-label='Your Anthropic API key']")

    def test_claude_in_an_older_format(self):
        goat = deck([("Pot of Prosperity", 3), ("Called by the Grave", 2)])
        page = self.open(route=self.claude([(200, answer(goat)), (200, answer(goat))]))
        page.evaluate("k => localStorage.setItem('cvn.aiKey', k)", KEY)
        page.evaluate("location.hash = '#/decks/all'")
        page.evaluate("location.hash = '#/decks/builder'")
        page.wait_for_selector(".built-row")
        page.locator(".format-pick").click()
        page.locator(".sheet .format-row", has_text="Goat").click()
        page.wait_for_function("document.querySelector('.builder-for').innerText.includes('Goat')")
        page.locator("button", has_text="Build my best deck with Claude").click()
        page.wait_for_function("location.hash === '#/built/claude'", timeout=20000)
        page.wait_for_selector(".deck-have")
        # (no ban list for Goat: today's Semi-Limited Pot of Prosperity at 3; copies kept to what Goat decks play)
        self.assertIn("No ban list for this format", self.sent[0]["body"]["messages"][0]["content"])
        self.assertEqual(page.locator(".ai-notes li").all_inner_texts(), ["Called by the Grave is played at most 1 in Goat decks: 1 kept."])
        self.assertEqual(page.locator(".tile", has_text="Pot of Prosperity").locator(".qty-badge").inner_text(), "×3")

    def test_claude_says_no(self):
        page = self.open(route=self.claude([(401, {"type": "error", "error": {"type": "authentication_error", "message": "invalid x-api-key"}})]))
        page.evaluate("k => localStorage.setItem('cvn.aiKey', k)", KEY)
        page.evaluate("location.hash = '#/decks/all'")
        page.evaluate("location.hash = '#/decks/builder'")
        page.locator("button", has_text="Build my best deck with Claude").click()
        page.wait_for_selector(".ai-err")
        self.assertEqual(page.inner_text(".ai-err"), "Anthropic didn't accept your key. Check it, or remove it and put it in again.")
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(page.evaluate("location.hash"), "#/decks/builder")


class BanListFile(unittest.TestCase):
    """build_banlist.py: banlist.py's lists, as copies allowed, for the app."""
    def test_lists(self):
        out = build_banlist.build({"checked": "2026-12-09T02:00:00+00:00", "lists": {
            "tcg": {"A": "Forbidden", "B": "Limited", "C": "Semi-Limited", "D": "Unlimited", " ": "Limited"}, "ocg": {"E": "Limited"}}})
        self.assertEqual(out, {"format": 1, "checked": "2026-12-09T02:00:00+00:00", "tcg": {"A": 0, "B": 1, "C": 2}, "ocg": {"E": 1}})

    def test_written_with_a_stamp_and_never_empty(self):
        d = tempfile.mkdtemp()
        with open(os.path.join(d, "version.json"), "w") as f:
            json.dump({"catalog": "x"}, f)
        src = os.path.join(d, "src.json")
        with open(src, "w") as f:
            json.dump({"lists": {"tcg": {}, "ocg": {"E": "Limited"}}}, f)
        self.assertEqual(build_banlist.main(["x", src, d]), 1)                 # (no TCG list read yet: nothing written)
        self.assertFalse(os.path.exists(os.path.join(d, "banlist.json")))
        with open(src, "w") as f:
            json.dump({"lists": {"tcg": {"A": "Limited"}}}, f)
        self.assertEqual(build_banlist.main(["x", src, d]), 0)
        with open(os.path.join(d, "version.json")) as f:
            v = json.load(f)
        self.assertEqual(sorted(v), ["banlist", "catalog"])
        with open(os.path.join(d, "banlist.json")) as f:
            self.assertEqual(json.load(f)["tcg"], {"A": 1})


if __name__ == "__main__":
    unittest.main()
