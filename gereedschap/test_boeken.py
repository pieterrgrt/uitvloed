"""Test dat opschonen.py --opnieuw elke boekmap exact reproduceert."""

import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOEKEN = ROOT / "boeken"
OPSCHONEN = ROOT / "gereedschap" / "opschonen.py"


class Boeken(unittest.TestCase):
    def test_opnieuw_levert_vastgelegde_tekst(self):
        mappen = sorted(p for p in BOEKEN.iterdir() if (p / "bron.txt").exists() and (p / "tekst.txt").exists())
        self.assertTrue(mappen)
        for boek in mappen:
            with self.subTest(boek=boek.name), tempfile.TemporaryDirectory() as tmp:
                werk = Path(tmp) / boek.name
                shutil.copytree(boek, werk)
                gewenst = (boek / "tekst.txt").read_bytes()
                (werk / "tekst.txt").unlink()
                resultaat = subprocess.run(
                    [sys.executable, str(OPSCHONEN), str(werk), "--opnieuw"],
                    capture_output=True, text=True)
                self.assertEqual(resultaat.returncode, 0, resultaat.stderr)
                self.assertEqual((werk / "tekst.txt").read_bytes(), gewenst)


if __name__ == "__main__":
    unittest.main()
