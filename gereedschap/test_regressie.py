"""Tests voor regressie.py (vergelijkingslogica, zonder Typst). Draaien: python3 -m unittest discover gereedschap"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import regressie

BOEK = {"paginas": 200, "rug_mm": 10.0, "omslag_mm": [216.0, 154]}
BOEKEN = ["a", "b"]


class Vergelijk(unittest.TestCase):
    def test_gelijk(self):
        data = {"a": dict(BOEK), "b": dict(BOEK)}
        self.assertEqual(regressie.vergelijk(data, {"a": dict(BOEK), "b": dict(BOEK)}, BOEKEN), [])

    def test_paginatal_anders(self):
        verwacht = {"a": dict(BOEK), "b": dict(BOEK)}
        gevonden = {"a": {**BOEK, "paginas": 204}, "b": dict(BOEK)}
        self.assertEqual(regressie.vergelijk(verwacht, gevonden, BOEKEN), [("a", "paginas", 200, 204)])

    def test_ontbrekend_boek(self):
        verwacht = {"a": dict(BOEK), "b": dict(BOEK)}
        afwijkingen = regressie.vergelijk(verwacht, {"a": dict(BOEK)}, BOEKEN)
        self.assertEqual(len(afwijkingen), 1)
        self.assertEqual(afwijkingen[0][0], "b")

    def test_boek_niet_vastgelegd(self):
        afwijkingen = regressie.vergelijk({"a": dict(BOEK)}, {"a": dict(BOEK), "b": dict(BOEK)}, BOEKEN)
        self.assertEqual(afwijkingen[0][:2], ("b", "(boek)"))

    def test_tabel_noemt_boek_en_veld(self):
        tekst = regressie.tabel([("a", "rug_mm", 10.0, 11.0)])
        self.assertIn("a", tekst)
        self.assertIn("rug_mm", tekst)


if __name__ == "__main__":
    unittest.main()
