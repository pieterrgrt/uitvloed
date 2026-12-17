"""Tests voor maak.py (zonder boek te bouwen). Draaien: python3 -m unittest discover gereedschap"""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from maak import main, stappen


class Stappen(unittest.TestCase):
    def test_lege_map(self):
        with tempfile.TemporaryDirectory() as tmp:
            map_ = Path(tmp)
            (map_ / "boek.json").write_text("{}", "utf-8")
            namen = [naam for naam, _ in stappen(map_)]
            self.assertEqual(namen, ["ophalen", "opschonen", "bouwen", "controleren"])

    def test_met_bron(self):
        with tempfile.TemporaryDirectory() as tmp:
            map_ = Path(tmp)
            (map_ / "boek.json").write_text("{}", "utf-8")
            (map_ / "bron.txt").write_text("", "utf-8")
            namen = [naam for naam, _ in stappen(map_)]
            self.assertEqual(namen, ["opschonen", "bouwen", "controleren"])

    def test_met_bron_en_tekst(self):
        with tempfile.TemporaryDirectory() as tmp:
            map_ = Path(tmp)
            (map_ / "boek.json").write_text("{}", "utf-8")
            (map_ / "bron.txt").write_text("", "utf-8")
            (map_ / "tekst.txt").write_text("", "utf-8")
            namen = [naam for naam, _ in stappen(map_)]
            self.assertEqual(namen, ["bouwen", "controleren"])


class Main(unittest.TestCase):
    def test_stopt_bij_eerste_fout(self):
        with tempfile.TemporaryDirectory() as tmp:
            map_ = Path(tmp)
            (map_ / "boek.json").write_text("{}", "utf-8")
            with patch("maak.subprocess.run") as run:
                run.side_effect = [Mock(returncode=0), Mock(returncode=1), Mock(returncode=0)]
                with self.assertRaises(SystemExit) as fout:
                    main(["maak.py", str(map_)])
                self.assertEqual(fout.exception.code, 1)
                self.assertEqual(run.call_count, 2)


if __name__ == "__main__":
    unittest.main()
