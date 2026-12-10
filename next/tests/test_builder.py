"""The deck builder (Decks > Deck builder): each deck type winning a format's tournaments, its usual list made from your
cards (the most of it yours first), short of 40 filled with staples (cards more than one deck type plays) you have,
today's ban list kept to; built around one of your checklists (its printings you have: the chibi cards, say). And
Claude's deck, with your own Anthropic API key (put in Settings, kept on this device only, sent only to Anthropic in its
header): sent only what it needs (your cards the format plays, none Forbidden; the cards you're building around and
their archetypes; text only for cards newer than Claude knows), the same part first and marked for caching; held
against your cards and the ban list, with one go for Claude at fixing what didn't check out; what it cost counted down
from the Console credit you typed. Anthropic's answers are made up here: nothing is sent anywhere.
Run: python -m unittest discover -s next/tests
"""
import json
import os
import tempfile
import unittest

from test_next import site, sync_playwright, price
import build_banlist
import build_themes

GROUPS = [[1, "Chaos Origins", "CORI", "2025-01-01"], [2, "Battles of Legend: Monster Mayhem", "BLMM", "2025-06-01"]]
NAMES = ["Snake-Eye Ash", "Snake-Eyes Poplar", "Ash Blossom & Joyous Spring", "Called by the Grave", "Infinite Impermanence", "S:P Little Knight",
         "Tenpai Dragon Paidra", "Tenpai Dragon Chundra", "Pot of Prosperity", "Promethean Princess, Bestower of Flames", "Forbidden Card", "Sangen Summoning",
         "Branded Fusion", "Branded Opening"]
PRODUCTS = [[101 + i, 0, n, "CORI-EN%03d" % (i + 1), 0, price(1 + i)] for i, n in enumerate(NAMES)] + [
    # (the chibi printings: their own numbers)
    [205, 1, "Infinite Impermanence", "BLMM-EN005", 1, price(9)], [210, 1, "Promethean Princess, Bestower of Flames", "BLMM-EN010", 1, price(12)],
    [213, 1, "Branded Fusion", "BLMM-EN013", 1, price(15)], [299, 1, "Dark Magician Girl", "BLMM-EN099", 1, price(30)]]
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
             [0, "Branded", "YCS C", 9, "2026-11-14", "ypd", "br-1", cards(("Branded Fusion", 3), ("Called by the Grave", 1), ("Infinite Impermanence", 3),
                                                                          ("Ash Blossom & Joyous Spring", 3)), []],
             [1, "Pot Deck", "Goat Champs", 1, "2026-10-01", "fl", "601", cards(("Pot of Prosperity", 3), ("Called by the Grave", 1)), []],
         ]}
BAN = {"tcg": {"Called by the Grave": "Limited", "Forbidden Card": "Forbidden", "Pot of Prosperity": "Semi-Limited"}, "ocg": {}}
# (which cards belong to which archetype: Branded Opening is a Branded card no tournament deck here plays; new, so its text)
TERMS = ["Branded", "Snake-Eye", "Tenpai Dragon"]
THEMES = {"terms": TERMS, "cards": [["Branded Fusion", 0, [], [], "s"], ["Branded Opening", 0, [], [], "s"], ["Snake-Eye Ash", 1, [], [], "m"],
                                    ["Tenpai Dragon Paidra", 2, [], [], "m"], ["S:P Little Knight", -1, [], [], "e"], ["Pot of Prosperity", -1, [], [], "s"]],
          "texts": {"Branded Opening": "Discard 1 card; add 1 Branded card from your Deck to your hand."}}
OWN = {"Snake-Eye Ash": 2, "Snake-Eyes Poplar": 3, "Ash Blossom & Joyous Spring": 1, "Called by the Grave": 2, "S:P Little Knight": 1,
       "Tenpai Dragon Paidra": 3, "Tenpai Dragon Chundra": 3, "Pot of Prosperity": 3, "Forbidden Card": 3, "Branded Opening": 1,
       "Promethean Princess, Bestower of Flames": 3}     # (and its chibi printing: shown as that one, though these are more)
CHIBI = {205: 1, 210: 2, 213: 1}       # (Infinite Impermanence, Promethean Princess and Branded Fusion: only these printings)
ITEMS = [{"id": "c%d" % PID[n], "pid": PID[n], "ed": "1st Edition", "cond": "NM", "qty": q, "place": "", "stock": False, "added": "2026-12-01"} for n, q in OWN.items()] + [
    {"id": "c%d" % p, "pid": p, "ed": "1st Edition", "cond": "NM", "qty": q, "place": "", "stock": False, "added": "2026-12-01"} for p, q in CHIBI.items()]
CHECKLIST = {"id": "chibi", "kind": "custom", "name": "Chibi art cards", "pids": [205, 210, 213, 299]}
KEY = "sk-ant-api03-" + "x" * 40
USAGE = {"input_tokens": 400, "cache_creation_input_tokens": 3000, "cache_read_input_tokens": 0, "output_tokens": 2000}
USAGE2 = {"input_tokens": 500, "cache_creation_input_tokens": 0, "cache_read_input_tokens": 3000, "output_tokens": 2000}


def answer(deck, usage=USAGE):
    """Anthropic's answer, as the Messages API sends it: thinking, then the deck as JSON text."""
    return {"id": "msg_test", "type": "message", "role": "assistant", "model": "claude-sonnet-5-5", "stop_reason": "end_turn",
            "content": [{"type": "thinking", "thinking": "Thinking it over.", "signature": "x"}, {"type": "text", "text": json.dumps(deck)}], "usage": usage}


def deck(main, extra=(), side=()):
    return {"name": "Dragon Ash", "archetype": "Tenpai Dragon", "strategy": "Summon Tenpai Dragons and attack fast.", "howToPlay": "Open Paidra.\nAttack.",
            "main": [{"name": n, "count": k} for n, k in main], "extra": [{"name": n, "count": k} for n, k in extra],
            "side": [{"name": n, "count": k} for n, k in side], "upgrades": [{"name": "Sangen Summoning", "count": 3, "why": "Finds your Dragons."}]}


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Builder(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS, decks=DECKS, banlist=BAN, themes=THEMES)
        cls.url_noban, cls.stop_noban = site(PRODUCTS, GROUPS, decks=DECKS)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()
        cls.stop_noban()

    def open(self, url=None, route=None, key=False, credit=None):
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
        page.evaluate("l => window.cvn.store.put('lists', l)", CHECKLIST)
        if key:
            page.evaluate("k => localStorage.setItem('cvn.aiKey', k)", KEY)
        if credit:
            page.evaluate("c => localStorage.setItem('cvn.aiCredit', JSON.stringify({amount: c, at: '2026-12-01T00:00:00Z'}))", credit)
        page.evaluate("location.hash = '#/decks/builder'")
        page.wait_for_selector(".built-row", timeout=15000)
        return page

    def around(self, page, name="Chibi art cards"):
        page.select_option("select[aria-label='Build around']", label=name)
        page.wait_for_selector(".built-around")

    def test_your_best_decks(self):
        page = self.open()
        self.assertIn("Building for Advanced, today's format", page.inner_text(".builder-for"))
        rows = page.locator(".built-row")
        # (Snake-Eye: 11 of its usual 16 yours, Called by the Grave counted once, being Limited; Tenpai Dragon 8 of 13; Branded 4 of 10)
        self.assertEqual(rows.locator(".row-title").all_inner_texts(), ["Snake-Eye", "Tenpai Dragon", "Branded"])
        self.assertEqual(rows.locator(".row-end .num").all_inner_texts(), ["69%", "62%", "40%"])
        self.assertIn("2 tournament lists · 31 short of 40 · 1 in the Extra Deck", rows.nth(1).inner_text())
        rows.nth(1).click()
        page.wait_for_selector(".deck-have")
        self.assertEqual(page.inner_text(".top h1"), "Tenpai Dragon")
        have = page.inner_text(".deck-have")
        self.assertIn("8 of the 13 cards in its usual list are yours", have.replace("\n", " "))
        self.assertIn("A Main Deck of 9: 31 short of 40, with 2 staples other decks play too filling it out. 1 in the Extra Deck.", have)
        main = page.locator(".section-h", has_text="Main Deck").locator("xpath=following-sibling::*[1]")
        got = {t.locator(".tile-name").inner_text(): (t.locator(".qty-badge").inner_text() if t.locator(".qty-badge").count() else "×1", t.locator(".tile-sub").inner_text())
               for t in main.locator(".tile").all()}
        # (staples: cards more than one deck type plays, not another deck's engine: no Snake-Eye cards in it)
        self.assertEqual(got, {"Tenpai Dragon Paidra": ("×3", "Usual list"), "Tenpai Dragon Chundra": ("×3", "Usual list"),
                               "Ash Blossom & Joyous Spring": ("×1", "Usual list"), "Called by the Grave": ("×1", "Format staple"),
                               "Infinite Impermanence": ("×1", "Format staple")})
        self.assertEqual(page.inner_text(".section-h:has-text('Main Deck') h2"), "Main Deck (9)")
        miss = page.locator(".section-h:has-text('more like the lists') + .rows .row")
        self.assertEqual(miss.locator(".row-title").all_inner_texts(), ["Ash Blossom & Joyous Spring", "Sangen Summoning"])
        self.assertIn("Need 2 more (you have 1 of 3) · in 100% of its lists", miss.nth(0).inner_text())
        page.locator("button", has_text="Add 2 missing cards to your want list").click()
        self.assertEqual(sorted(w["pid"] for w in page.evaluate("window.cvn.store.db.wants")), [PID["Ash Blossom & Joyous Spring"], PID["Sangen Summoning"]])
        self.assertIn("For Tenpai Dragon (Advanced)", page.evaluate("window.cvn.store.db.wants[0].note"))

    def test_built_around_your_chibi_cards(self):
        page = self.open()
        self.assertIn("Pick one of your checklists to build around it", page.inner_text("#main"))
        self.around(page)
        self.assertIn("Your 3 printings from Chibi art cards (4 copies)", page.inner_text("#main"))
        rows = page.locator(".built-row")
        # (the decks that play the most of them first: Branded plays 2 of them, Tenpai Dragon 1)
        self.assertEqual(rows.locator(".row-title").all_inner_texts(), ["Snake-Eye", "Branded", "Tenpai Dragon"])
        self.assertEqual(rows.locator(".built-around").all_inner_texts(), ["Plays 2 of your Chibi art cards", "Plays 2 of your Chibi art cards", "Plays 1 of your Chibi art cards"])
        rows.nth(1).click()
        page.wait_for_selector(".deck-have")
        self.assertIn("It plays 2 of your Chibi art cards.", page.inner_text(".deck-have"))
        # (shown as your chibi printing, and marked)
        tile = page.locator(".tile", has_text="Branded Fusion")
        self.assertEqual(tile.locator(".tile-sub").inner_text(), "Chibi art cards")
        self.assertIn("#/card/213", tile.get_attribute("href"))
        # (a card you have both ways: shown as your chibi printing, though you have more of the other)
        page.locator(".back").click()
        page.wait_for_selector(".built-around")
        page.locator(".built-row", has_text="Snake-Eye").click()
        page.wait_for_selector(".deck-have")
        prom = page.locator(".tile", has_text="Promethean Princess")
        self.assertIn("#/card/210", prom.get_attribute("href"))
        self.assertEqual(prom.locator(".tile-sub").inner_text(), "Chibi art cards")
        # (remembered on this phone)
        page.locator(".back").click()
        page.wait_for_selector(".built-around")
        self.assertEqual(page.locator("select[aria-label='Build around'] option:checked").inner_text(), "Chibi art cards")

    def test_the_ban_list_kept_to(self):
        page = self.open()
        page.locator(".built-row", has_text="Snake-Eye").click()
        page.wait_for_selector(".deck-have")
        self.assertNotIn("Forbidden Card", page.locator(".tile .tile-name").all_inner_texts())    # (Forbidden: never in it, though you have 3)
        self.assertEqual(page.locator(".tile", has_text="Called by the Grave").locator(".qty-badge").count(), 0)   # (Limited: 1 of your 2)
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
        self.assertEqual(page.locator(".tile", has_text="Pot of Prosperity").locator(".qty-badge").inner_text(), "×3")   # (today's ban list isn't Goat's)

    def claude(self, answers):
        """A made-up Anthropic: answers in turn; every request kept."""
        def route(r):
            if r.request.method == "OPTIONS":
                return r.fulfill(status=204, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST"})
            self.sent.append({"url": r.request.url, "headers": r.request.headers, "body": json.loads(r.request.post_data)})
            status, body = answers[min(len(self.sent), len(answers)) - 1]
            r.fulfill(status=status, body=json.dumps(body), headers={"access-control-allow-origin": "*", "content-type": "application/json"})
        return route

    def test_the_key_and_credit_in_settings(self):
        page = self.open()
        self.assertIn("put your Anthropic API key in Settings", page.inner_text(".ai-box"))
        page.locator(".ai-box a", has_text="Open Settings").click()
        page.wait_for_selector("input[aria-label='Your Anthropic API key']")
        page.fill("input[aria-label='Your Anthropic API key']", "not a key")
        self.assertTrue(page.locator("button", has_text="Save the key on this device").is_disabled())
        page.fill("input[aria-label='Your Anthropic API key']", KEY)
        page.locator("button", has_text="Save the key on this device").click()
        self.assertEqual(page.evaluate("localStorage.getItem('cvn.aiKey')"), KEY)
        self.assertNotIn(KEY, page.evaluate("JSON.stringify(window.cvn.store.db)"))          # (not synced)
        self.assertIn("ending xxxx", page.inner_text("#main"))
        page.fill("input[aria-label='Your Console credit']", "5")
        page.locator(".field:has(input[aria-label='Your Console credit']) button", has_text="Save").click()
        self.assertIn("About 33 decks left with Sonnet 5.5: $5.00 of the $5.00", page.inner_text(".ai-left"))   # ($5 at about 15¢ a deck, before any is built)
        page.locator("button", has_text="Remove the key").click()
        self.assertIsNone(page.evaluate("localStorage.getItem('cvn.aiKey')"))

    def test_claude_builds_one_around_your_chibi_cards(self):
        first = deck([("Tenpai Dragon Paidra", 3), ("Tenpai Dragon Chundra", 3), ("Snake-Eye Ash", 3), ("Called by the Grave", 2), ("Forbidden Card", 1), ("Made Up Card", 2),
                      ("Branded Fusion", 1)], [("S:P Little Knight", 1)], [("Ash Blossom & Joyous Spring", 1)])
        second = deck([("Tenpai Dragon Paidra", 3), ("Tenpai Dragon Chundra", 3), ("Snake-Eye Ash", 2), ("Snake-Eyes Poplar", 3), ("Called by the Grave", 2),
                       ("Ash Blossom & Joyous Spring", 1), ("Branded Fusion", 1), ("Branded Opening", 1), ("Promethean Princess, Bestower of Flames", 2)],
                      [("S:P Little Knight", 1)], [("Ash Blossom & Joyous Spring", 1)])
        page = self.open(route=self.claude([(200, answer(first)), (200, answer(second, USAGE2))]), key=True, credit=5)
        self.around(page)
        page.fill("input[aria-label='What kind of deck']", "fast dragons")
        page.locator("button", has_text="Build my best deck around my Chibi art cards").click()
        page.wait_for_function("location.hash === '#/built/claude'", timeout=20000)
        page.wait_for_selector(".deck-have")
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
        fixed, now = self.sent[0]["body"]["messages"][0]["content"]
        # (the same each time first, marked for caching; this time's after it)
        self.assertEqual(fixed["cache_control"], {"type": "ephemeral"})
        self.assertNotIn("cache_control", now)
        for bit in ("Format: Advanced", "Snake-Eye Ash ×2", "S:P Little Knight ×1 (Extra Deck)", "## Tenpai Dragon (2 tournament lists, 62% of it theirs)",
                    "Main: 3 Ash Blossom & Joyous Spring, 3 Tenpai Dragon Paidra, 3 Tenpai Dragon Chundra, 3 Sangen Summoning", "Forbidden: Forbidden Card",
                    "Limited: Called by the Grave", "Semi-Limited: Pot of Prosperity"):
            self.assertIn(bit, fixed["text"])
        # (sent only what it needs: not the cards no deck here plays, nor Forbidden ones; nothing of this time's in the cached part)
        for bit in ("Pot of Prosperity ×", "Forbidden Card ×", "Branded Opening", "fast dragons", "Chibi"):
            self.assertNotIn(bit, fixed["text"])
        for bit in ("Build around these: the player's Chibi art cards", "Branded Fusion: 1 of these", "Promethean Princess, Bestower of Flames: 2 of these",
                    "Branded Opening ×1", "Branded Opening: Discard 1 card; add 1 Branded card from your Deck to your hand.", "What the player asked for: fast dragons"):
            self.assertIn(bit, now["text"])
        self.assertNotIn("Pot of Prosperity", now["text"])
        # (Claude's second go: the same first message (read back from the cache), its first deck, what didn't check out)
        again = self.sent[1]["body"]["messages"]
        self.assertEqual([m["role"] for m in again], ["user", "assistant", "user"])
        self.assertEqual(again[0], self.sent[0]["body"]["messages"][0])
        self.assertEqual(json.loads(again[1]["content"])["name"], "Dragon Ash")
        for bit in ("You have 2 Snake-Eye Ash: 2 kept.", "Called by the Grave is Limited: 1 kept.", "Forbidden Card is Forbidden: left out.",
                    "Made Up Card isn't a card Card Vault knows, so it's left out.", "The Main Deck has 10 cards that check out; it needs at least 40."):
            self.assertIn(bit, again[2]["content"])
        # (the deck: every card yours, within the ban list; what still had to change; the chibi cards it plays, marked)
        self.assertEqual(page.inner_text(".top h1"), "Dragon Ash")
        self.assertIn("Summon Tenpai Dragons and attack fast.", page.inner_text(".ai-strategy"))
        self.assertEqual(page.locator(".ai-notes li").all_inner_texts(), ["Called by the Grave is Limited: 1 kept.",
                                                                          "You have 1 Ash Blossom & Joyous Spring and 1 is in the deck already: left out."])
        self.assertEqual(page.inner_text(".section-h:has-text('Main Deck') h2"), "Main Deck (17)")
        have = page.inner_text(".deck-have")
        self.assertIn("It plays 2 of your 3 Chibi art cards.", have)
        # (what it cost, from Anthropic's token counts at Sonnet 5.5's prices: 0.08¢ + 0.75¢ written to the cache + 2¢ out the
        # first time; 0.1¢ + 0.03¢ read back from the cache + 2¢ the second: about 5¢)
        self.assertIn("It cost about 5¢.", have)
        self.assertEqual(page.locator(".tile", has_text="Promethean Princess").locator(".tile-sub").inner_text(), "Chibi art cards")
        self.assertIn("#/card/210", page.locator(".tile", has_text="Promethean Princess").get_attribute("href"))
        self.assertIn("Finds your Dragons.", page.inner_text("#main"))
        # (counted down from your credit)
        page.evaluate("location.hash = '#/decks/builder'")
        page.wait_for_selector(".ai-last")
        self.assertIn("Dragon Ash", page.inner_text(".ai-last"))
        self.assertIn("About 99 decks left on your credit ($4.95); your last cost 5¢.", page.inner_text(".ai-budget"))

    def test_claude_in_an_older_format(self):
        goat = deck([("Pot of Prosperity", 3), ("Called by the Grave", 2)])
        page = self.open(route=self.claude([(200, answer(goat)), (200, answer(goat))]), key=True)
        page.locator(".format-pick").click()
        page.locator(".sheet .format-row", has_text="Goat").click()
        page.wait_for_function("document.querySelector('.builder-for').innerText.includes('Goat')")
        page.locator("button", has_text="Build my best deck with Claude").click()
        page.wait_for_function("location.hash === '#/built/claude'", timeout=20000)
        page.wait_for_selector(".deck-have")
        self.assertIn("No ban list for this format", self.sent[0]["body"]["messages"][0]["content"][0]["text"])
        self.assertEqual(page.locator(".ai-notes li").all_inner_texts(), ["Called by the Grave is played at most 1 in Goat decks: 1 kept."])
        self.assertEqual(page.locator(".tile", has_text="Pot of Prosperity").locator(".qty-badge").inner_text(), "×3")

    def test_claude_says_no(self):
        page = self.open(route=self.claude([(401, {"type": "error", "error": {"type": "authentication_error", "message": "invalid x-api-key"}})]), key=True)
        page.locator("button", has_text="Build my best deck with Claude").click()
        page.wait_for_selector(".ai-err")
        self.assertEqual(page.inner_text(".ai-err"), "Anthropic didn't accept your key. Check it, or remove it and put it in again.")
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(page.evaluate("location.hash"), "#/decks/builder")
        self.assertEqual(page.evaluate("localStorage.getItem('cvn.aiSpent')"), None)        # (nothing charged for a refused key)


class DataFiles(unittest.TestCase):
    """build_banlist.py and build_themes.py: the nightly lists, for the app."""
    def test_ban_lists(self):
        out = build_banlist.build({"checked": "2026-12-09T02:00:00+00:00", "lists": {
            "tcg": {"A": "Forbidden", "B": "Limited", "C": "Semi-Limited", "D": "Unlimited", " ": "Limited"}, "ocg": {"E": "Limited"}}})
        self.assertEqual(out, {"format": 1, "checked": "2026-12-09T02:00:00+00:00", "tcg": {"A": 0, "B": 1, "C": 2}, "ocg": {"E": 1}})

    def test_ban_list_written_with_a_stamp_and_never_empty(self):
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
            self.assertEqual(sorted(json.load(f)), ["banlist", "catalog"])
        with open(os.path.join(d, "banlist.json")) as f:
            self.assertEqual(json.load(f)["tcg"], {"A": 1})

    def test_themes_from_the_websites_file(self):
        d = tempfile.mkdtemp()
        with open(os.path.join(d, "version.json"), "w") as f:
            json.dump({"catalog": "x"}, f)
        js = os.path.join(d, "card-themes.js")
        with open(js, "w", encoding="utf-8") as f:
            f.write("/* Card Vault themes */\nwindow.CARD_THEMES = " + json.dumps(dict(THEMES, v=1, generated="x", arch=[0, 1, 2])) + ";\n")
        self.assertEqual(build_themes.main(["x", js, d]), 0)
        with open(os.path.join(d, "themes.json")) as f:
            out = json.load(f)
        self.assertEqual(out["terms"], TERMS)
        self.assertEqual(out["cards"][1], ["Branded Opening", 0, [], [], "s"])
        self.assertEqual(out["texts"], THEMES["texts"])
        with open(os.path.join(d, "version.json")) as f:
            self.assertIn("themes", json.load(f))


if __name__ == "__main__":
    unittest.main()
