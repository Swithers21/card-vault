"""Each set's code on the Sets tab: TCGplayer's, or, where TCGplayer left it blank (Maze of Muertos, 2026), the code its
own card numbers start with (MZMU-EN001...), when most of them share one; a set numbered every which way stays without.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import build_data, price, tcg_data

GROUPS = [[24559, "Maze of Muertos", "", "2026-02-20"], [24000, "Chaos Origins", "CORI", "2025-11-07"],
          [352, "Yu-Gi-Oh! 5D's Manga Promotional Cards", "", "2011-07-05"], [148, "Capsule Monster Coliseum", "", "2004-11-26"],
          [303, "Storm of Ragnarok SE", "", "2011-03-22"], [302, "Storm of Ragnarok", "STOR", "2011-02-08"], [400, "Sneak Peek Promos", "", "2011-01-01"]]
PRODUCTS = [
    [900001, 0, "Muertos Card A", "MZMU-EN001", 0, price(1)], [900002, 0, "Muertos Card B", "MZMU-EN002", 1, price(2)],
    [900003, 0, "Muertos Card C", "MZMU-EN003", 1, price(3)], [900004, 0, "Maze of Muertos Booster Box", "", 4, price(90), 1],
    [900010, 1, "Chaos Card", "CORI-EN001", 0, price(1)],
    # (manga promos: numbered from different places, no one code)
    [900020, 2, "Promo A", "YF01-EN001", 1, price(5)], [900021, 2, "Promo B", "YG01-EN001", 1, price(5)], [900022, 2, "Promo C", "YR01-EN001", 1, price(5)],
    # (a video game's promos with no numbers at all)
    [900030, 3, "Game Promo", "", 1, price(5)],
    [900040, 4, "Storm Promo", "STOR-ENSE1", 1, price(4)], [900041, 5, "Storm Card", "STOR-EN001", 0, price(1)],
    [900050, 6, "Sneak Peek", "MZMU-ENSP1", 1, price(4)],
]


class SetCodes(unittest.TestCase):
    def test_codes(self):
        cat, _ = build_data.build(tcg_data(PRODUCTS, GROUPS))
        code = {s[1]: s[2] for s in cat["sets"]}
        self.assertEqual(code["Maze of Muertos"], "MZMU")            # (the sealed box, with no number, doesn't count against it)
        self.assertEqual(code["Chaos Origins"], "CORI")              # (TCGplayer's)
        self.assertEqual(code["Yu-Gi-Oh! 5D's Manga Promotional Cards"], "")
        self.assertEqual(code["Capsule Monster Coliseum"], "")
        self.assertEqual(code["Storm of Ragnarok SE"], "STOR")
        # (and its Sneak Preview promo, filed elsewhere, now goes with it; the SE set doesn't take Storm of Ragnarok's)
        self.assertEqual(cat["links"].get("24559"), [900050])
        self.assertEqual(cat["links"].get("302"), [900040])

    def test_most_but_not_all(self):
        groups = [[1, "Mostly One Code", "", "2020-01-01"]]
        rows = [[i, 0, "C%d" % i, ("ABCD-EN%03d" % i) if i < 4 else "WXYZ-EN001", 0, price(1)] for i in range(1, 6)]
        cat, _ = build_data.build(tcg_data(rows, groups))
        self.assertEqual(cat["sets"][0][2], "ABCD")                  # (3 of 5)
        rows[2][3] = "QRST-EN003"
        cat, _ = build_data.build(tcg_data(rows, groups))
        self.assertEqual(cat["sets"][0][2], "")                      # (2 of 5: not enough)


if __name__ == "__main__":
    unittest.main()
