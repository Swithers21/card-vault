"""Settings > Appearance: how the app looks on this device. Light or dark; a theme (Classic, ones inspired by Yu-Gi-Oh!'s
card types, attributes and rarity finishes, or your own), every one readable (WCAG AA or better) in light and dark; its
pattern; your own picture behind everything (from the phone or one of your card photos), dimmed, blurred and placed; a
theme from your picture's colours, or one you make; kept on this device only, and sent to your other devices through
Google Drive when you choose (its picture with your photos), to use there.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import sync_playwright
import test_own_photos as own
from test_own_photos import PhotoDrive, picture, SAVE
from test_photos import Image

# (every theme, and 48 made-up ones, against WCAG: [theme, light or dark, what, how well it reads] for any that falls short)
READS = """() => {
  const L = window.cvn.looks, bad = [];
  const made = Array.from({length: 48}, (_, i) => ({id: 'm' + i, name: 'made ' + i, hue: (i * 37) % 360, tint: 0.2 + (i % 8) * 0.2,
    accentHue: (i * 71) % 360, accentChroma: 0.06 + (i % 8) * 0.02, pattern: ''}));
  for (const t of L.THEMES.concat(made)) for (const dark of [false, true]) {
    const p = L.palette(t, dark), c = L.contrast;
    const need = [['ink', c(p.ink, p.case), 7], ['ink on the page', c(p.ink, p.acrylic), 7], ['ink-2', c(p.ink2, p.case), 4.5], ['ink-2 pressed', c(p.ink2, p.case2), 4.5],
      ['ink-3', c(p.ink3, p.case), 4.5], ['ink-3 on the page', c(p.ink3, p.acrylic), 4.5], ['accent', c(p.accent, p.case), 4.5], ['on the accent', c(p.onAccent, p.accent), 4.5],
      ['on the ink', c(p.onInk, p.ink), 7], ['gain', c(p.gain, p.case), 4.5], ['loss', c(p.loss, p.case), 4.5]];
    for (const [what, got, min] of need) if (got < min) bad.push([t.id, dark ? 'dark' : 'light', what, Math.round(got * 100) / 100]);
  }
  return bad;
}"""
VAR = "name => getComputedStyle(document.documentElement).getPropertyValue(name).trim().toUpperCase()"
PAL = "([id, dark, k]) => window.cvn.looks.palette(window.cvn.looks.themeOf(id), dark)[k]"
LOOK = "JSON.parse(localStorage.getItem('cvn.look') || '{}')"


@unittest.skipIf(sync_playwright is None or Image is None, "Playwright or Pillow isn't installed")
class Looks(own.OwnPhotos):
    """(OwnPhotos for its pretend devices and Drive; its own tests aren't run twice)"""
    def appearance(self, page):
        page.evaluate("location.hash = '#/appearance'")
        page.wait_for_selector(".look-swatch")

    def test_every_theme_reads(self):
        page = self.device()
        self.assertEqual(page.evaluate(READS), [])
        self.assertEqual(len(page.evaluate("window.cvn.looks.THEMES")), 21)

    def test_a_theme_on_this_device(self):
        page = self.device()
        page.evaluate("location.hash = '#/settings'")
        row = page.locator("a.row", has_text="Themes, colours and your background")
        self.assertIn("Classic · Matching your phone", row.inner_text())
        row.click()
        page.wait_for_selector(".look-swatch")
        self.assertEqual(page.locator(".look-family h3").all_inner_texts(), ["Card types", "Attributes", "Rarity finishes"])
        page.locator(".look-swatch[aria-label='Spell']").click()
        self.assertEqual(page.evaluate(VAR, "--case"), page.evaluate(PAL, ["spell", False, "case"]))
        self.assertEqual(page.evaluate(VAR, "--accent"), page.evaluate(PAL, ["spell", False, "accent"]))
        self.assertIn("data:image/svg+xml", page.evaluate("getComputedStyle(document.body).backgroundImage"))
        self.assertEqual(page.locator(".look-swatch[aria-pressed=true]").get_attribute("aria-label"), "Spell")
        # (the tab you're on, in the accent)
        self.assertEqual(page.evaluate("getComputedStyle(document.querySelector('.tab[aria-current=page]')).color"),
                         page.evaluate("h => { const d = document.createElement('i'); d.style.color = h; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }",
                                       page.evaluate(PAL, ["spell", False, "accent"])))
        # (kept on this device only: nothing of it in what's synced)
        self.assertEqual(page.evaluate(LOOK)["scheme"], "spell")
        self.assertNotIn("spell", page.evaluate("JSON.stringify(window.cvn.store.db)"))
        page.locator("[aria-label='Light or dark'] .chip", has_text="Dark").click()
        self.assertEqual(page.evaluate("document.documentElement.dataset.theme"), "dark")
        self.assertEqual(page.evaluate(VAR, "--case"), page.evaluate(PAL, ["spell", True, "case"]))
        page.locator(".chip", has_text="Pattern off").click()
        self.assertEqual(page.evaluate("getComputedStyle(document.body).backgroundImage"), "none")
        # (opened again: the theme's colours there before anything is drawn)
        page.context.add_init_script("document.addEventListener('readystatechange', () => { if (document.readyState === 'interactive') window.__case = getComputedStyle(document.documentElement).getPropertyValue('--case').trim().toUpperCase(); });")
        page.reload()
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded", timeout=15000)
        self.assertEqual(page.evaluate("window.__case"), page.evaluate(PAL, ["spell", True, "case"]))
        # (Classic: the app's own colours again)
        self.appearance(page)
        page.locator(".look-swatch[aria-label='Classic']").click()
        self.assertEqual(page.evaluate("document.getElementById('cvn-look').textContent"), "")
        self.assertEqual(page.evaluate(VAR, "--case"), "#252932")

    def test_your_own_picture(self):
        page = self.device()
        self.appearance(page)
        page.locator("input[aria-label='Choose a picture']").set_input_files(files=[{"name": "art.png", "mimeType": "image/png", "buffer": picture(400, 600)}])
        page.wait_for_selector("html[data-bg=picture] .look-bg")
        self.assertTrue(page.evaluate("getComputedStyle(document.querySelector('.look-bg')).backgroundImage").startswith('url("blob:'))
        page.fill("input[aria-label='Dim the picture']", "70")
        self.assertEqual(page.evaluate(VAR, "--bg-dim"), "0.7")
        page.fill("input[aria-label='Blur the picture']", "8")
        self.assertEqual(page.evaluate(VAR, "--bg-blur"), "8PX")
        box = page.locator(".look-frame").bounding_box()
        page.mouse.click(box["x"] + box["width"] * 0.1, box["y"] + box["height"] * 0.8)
        self.assertEqual((page.evaluate(LOOK)["bg"]["x"], page.evaluate(LOOK)["bg"]["y"]), (10, 80))
        self.assertIn("10% 80%", page.evaluate("document.querySelector('.look-bg').style.backgroundPosition"))
        # (all the way to the left edge: 0 is a place, not "not set", so the wallpaper stays where the preview shows it)
        page.mouse.click(box["x"] + 0.5, box["y"] + box["height"] * 0.8)
        self.assertEqual((page.evaluate(LOOK)["bg"]["x"], page.evaluate(LOOK)["bg"]["y"]), (0, 80))
        self.assertEqual(page.evaluate("document.querySelector('.look-frame').style.backgroundPosition"), "0% 80%")
        self.assertEqual(page.evaluate("document.querySelector('.look-bg').style.backgroundPosition"), "0% 80%")
        # (a theme from its colours: the blue half is the boldest)
        page.locator("button", has_text="Make a theme from my picture").click()
        page.wait_for_function("(" + LOOK + ".mine || []).length === 1")
        mine = page.evaluate(LOOK)["mine"]
        self.assertEqual([t["name"] for t in mine], ["From my picture"])
        self.assertEqual(page.evaluate(LOOK)["scheme"], mine[0]["id"])
        self.assertTrue(250 <= mine[0]["accentHue"] <= 280, mine[0]["accentHue"])
        self.assertEqual(page.locator(".look-swatch[aria-pressed=true]").get_attribute("aria-label"), "From my picture")
        # (opened again: the picture back, from this device)
        page.reload()
        page.wait_for_selector("html[data-bg=picture] .look-bg", timeout=15000)
        self.assertEqual(page.evaluate(VAR, "--bg-dim"), "0.7")
        self.assertEqual(page.evaluate("document.querySelector('.look-bg').style.backgroundPosition"), "0% 80%")
        self.appearance(page)
        page.locator("button", has_text="Remove picture").click()
        page.wait_for_function("!document.documentElement.dataset.bg && !document.querySelector('.look-bg')")
        self.assertFalse(page.evaluate(LOOK)["bg"]["on"])
        # (one of your card photos instead)
        page.evaluate(SAVE, [102, "CORI-EN027", "#d01818"])
        page.locator("button", has_text="Use one of my card photos").click()
        page.locator(".look-photo").first.click()
        page.wait_for_selector("html[data-bg=picture] .look-bg")

    def test_make_your_own_theme(self):
        page = self.device()
        self.appearance(page)
        page.locator("button", has_text="Make a theme").click()
        page.fill("input[aria-label='Theme name']", "Withering")
        page.fill("input[aria-label='Main colour']", "#5a2a82")
        page.fill("input[aria-label='Accent colour']", "#e0a020")
        page.locator("select[aria-label='Pattern']").select_option("stars")
        page.locator("button", has_text="Save and use it").click()
        mine = page.evaluate(LOOK)["mine"]
        self.assertEqual([(t["name"], t["pattern"]) for t in mine], [("Withering", "stars")])
        self.assertTrue(280 <= mine[0]["hue"] <= 320, mine[0]["hue"])
        self.assertEqual(page.locator(".look-swatch[aria-pressed=true]").get_attribute("aria-label"), "Withering")
        self.assertEqual(page.evaluate(VAR, "--case"), page.evaluate("t => window.cvn.looks.palette(t, false).case", mine[0]))
        page.locator("button", has_text="Delete Withering").click()
        self.assertEqual(page.evaluate(LOOK)["mine"], [])
        self.assertEqual(page.locator(".look-swatch[aria-pressed=true]").get_attribute("aria-label"), "Classic")

    def test_the_top_and_bottom_bars(self):
        # (see-through to start: frosted, reaching the screen's edges, unfolded with the tabs at the side and folded)
        ctx = self.browser.new_context(viewport={"width": 957, "height": 673})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("() => window.cvn.looks.setLook({scheme: 'starlight', theme: 'dark'})")
        bar = "([sel, k]) => getComputedStyle(document.querySelector(sel), '::before')[k]"
        self.assertEqual(page.evaluate(bar, [".top", "width"]), "869px")                    # (957, less the tabs' 88)
        self.assertIn("blur", page.evaluate(bar, [".top", "backdropFilter"]))
        self.assertRegex(page.evaluate(bar, [".top", "backgroundColor"]), r"(rgba\(|color\(srgb .* / 0\.7)")
        self.assertEqual(page.evaluate("getComputedStyle(document.querySelector('.top'), '::after').display"), "block")   # (its soft edge)
        # (to the screen's edges exactly: from the tabs to the right edge, whatever the phone keeps at its sides (the Duo's time
        # and Wi-Fi strip on the right, made up here as 60px) and however wide)
        edges = """() => { const t = document.querySelector('.top').getBoundingClientRect(), cs = getComputedStyle(document.querySelector('.top'), '::before');
          return [Math.round(t.left - parseFloat(cs.left) * -1), Math.round(t.right + parseFloat(cs.right) * -1)]; }"""
        for w, h, side in ((957, 673, 0), (957, 673, 60), (461, 678, 0), (461, 678, 60), (1600, 900, 0), (1600, 900, 44)):
            page.set_viewport_size({"width": w, "height": h})
            page.evaluate("px => document.documentElement.style.setProperty('--sa-r', px + 'px')", side)
            page.wait_for_timeout(50)
            self.assertEqual(page.evaluate(edges), [88 if w >= 900 else 0, w], (w, side))
        page.evaluate("document.documentElement.style.removeProperty('--sa-r')")
        # (solid, and in the theme's accent: the words on it readable)
        self.appearance(page)
        page.locator("[aria-label='Bar style'] .chip", has_text="Solid").click()
        self.assertEqual(page.evaluate("document.documentElement.dataset.bars"), "solid")
        self.assertEqual(page.evaluate("getComputedStyle(document.querySelector('.top'), '::after').display"), "none")
        page.locator("[aria-label='Bar colour'] .chip", has_text="Accent").click()
        accent, on = page.evaluate(PAL, ["starlight", True, "accent"]), page.evaluate(PAL, ["starlight", True, "onAccent"])
        self.assertEqual(page.evaluate(VAR, "--bar-top"), accent)
        rgb = "h => { const d = document.createElement('i'); d.style.color = h; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }"
        self.assertEqual(page.evaluate("getComputedStyle(document.querySelector('.top h1')).color"), page.evaluate(rgb, on))
        self.assertEqual(page.evaluate("getComputedStyle(document.querySelector('.tab[aria-current=page]')).color"), page.evaluate(rgb, on))
        # (your own colour: a middling grey nudged until the words read; a bright yellow gets dark words)
        page.locator("[aria-label='Bar colour'] .chip", has_text="Your colour").click()
        for colour, words in (("#7a7a7a", None), ("#ffd000", "#14161B"), ("#1a237e", "#FFFFFF")):
            page.fill("input[aria-label='Bar colour']", colour)
            b, w = page.evaluate(VAR, "--bar-top"), page.evaluate(VAR, "--on-bar-top")
            self.assertGreaterEqual(page.evaluate("([a, b]) => window.cvn.looks.contrast(a, b)", [b, w]), 4.5, colour)
            if words:
                self.assertEqual(w, words)
        self.assertEqual(page.evaluate(LOOK)["bars"], {"style": "solid", "color": "#1a237e", "mine": "#1a237e"})
        # (opened again: solid before anything is drawn)
        page.context.add_init_script("document.addEventListener('readystatechange', () => { if (document.readyState === 'interactive') window.__bars = document.documentElement.dataset.bars; });")
        page.reload()
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded", timeout=15000)
        self.assertEqual(page.evaluate("window.__bars"), "solid")
        # (the theme's own colours again, with Classic too)
        self.appearance(page)
        page.locator(".look-swatch[aria-label='Classic']").click()
        page.locator("[aria-label='Bar colour'] .chip", has_text="Theme's").click()
        self.assertEqual(page.evaluate("document.getElementById('cvn-look').textContent"), "")

    def test_a_look_sent_to_your_other_devices(self):
        drive = PhotoDrive()
        duo, pc = self.device(drive), self.device(drive)
        self.appearance(duo)
        duo.locator(".look-swatch[aria-label='Trap']").click()
        duo.locator("input[aria-label='Choose a picture']").set_input_files(files=[{"name": "art.png", "mimeType": "image/png", "buffer": picture(300, 500)}])
        duo.wait_for_selector("html[data-bg=picture] .look-bg")
        duo.locator("[aria-label='Bar colour'] .chip", has_text="Accent").click()
        duo.fill("input[aria-label='Name for this look']", "Duo look")
        duo.locator("button", has_text="Send to my other devices").click()
        duo.wait_for_function("(window.cvn.store.db.settings.looks || []).length === 1 && window.cvn.store.db.photos.length === 1")
        duo.evaluate("() => window.cvn.sync.syncNow()")
        self.assertIn("Card Vault photo look Duo look.jpg", [f["name"] for f in drive.kinds("image/jpeg").values()])
        self.assertEqual([x["name"] for x in drive.data()["settings"]["looks"]], ["Duo look"])
        # (the PC: there to use, with its picture)
        pc.evaluate("() => window.cvn.sync.syncNow()")
        self.appearance(pc)
        row = pc.locator(".look-shared .row", has_text="Duo look")
        self.assertIn("Trap · with a picture", row.inner_text())
        self.assertNotEqual(pc.evaluate(LOOK).get("scheme"), "trap")              # (until you choose to use it)
        row.locator("button", has_text="Use here").click()
        pc.wait_for_selector("html[data-bg=picture] .look-bg")
        self.assertEqual(pc.evaluate(LOOK)["scheme"], "trap")
        self.assertEqual(pc.evaluate(VAR, "--case"), pc.evaluate(PAL, ["trap", False, "case"]))
        self.assertEqual(pc.evaluate(LOOK)["bars"]["color"], "accent")
        # (removed on the PC: off the Duo too, its picture in the bin)
        pc.locator(".look-shared .row button[aria-label='Remove Duo look']").click()
        pc.evaluate("() => window.cvn.sync.syncNow()")
        duo.evaluate("() => window.cvn.sync.syncNow()")
        self.assertEqual(duo.evaluate("window.cvn.store.db.settings.looks"), [])
        self.assertTrue(all(f.get("trashed") for f in drive.kinds("image/jpeg").values()))
        # (and each kept its own look)
        self.assertEqual(duo.evaluate(LOOK)["scheme"], "trap")


# (OwnPhotos' own tests run in test_own_photos, not again here)
for name in [n for n in dir(own.OwnPhotos) if n.startswith("test_")]:
    setattr(Looks, name, None)

if __name__ == "__main__":
    unittest.main()
