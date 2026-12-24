"""Tests voor bouw.py. Draaien: python3 -m unittest discover gereedschap"""

import datetime
import io
import json
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

try:
    import typst  # noqa: F401
    from pypdf import PdfReader
    import bouw
    ROOKTEST_MOGELIJK = True
except ImportError:
    bouw = None
    ROOKTEST_MOGELIJK = False

ROOT = Path(__file__).resolve().parent.parent
BOEKEN = ROOT / "boeken"


def maak_werkplaats(tmp, site_boek, boek_json, css=None, herkomst=None):
    """Tijdelijke werkplaats met site/boeken, uitvloed.css, boek.json en eventueel herkomst.json."""
    werk = Path(tmp)
    (werk / "site" / "boeken").mkdir(parents=True)
    (werk / "site" / "statisch").mkdir(parents=True)
    (werk / "site" / "statisch" / "uitvloed.css").write_text(
        css or ":root { --reeks-07: #b26b4e; }\n", "utf-8")
    (werk / "site" / "boeken" / "00-x.json").write_text(json.dumps(site_boek), "utf-8")
    boekmap = werk / "boeken" / "x"
    boekmap.mkdir(parents=True)
    (boekmap / "boek.json").write_text(json.dumps(boek_json), "utf-8")
    if herkomst is not None:
        (boekmap / "herkomst.json").write_text(json.dumps(herkomst), "utf-8")
    return werk, boekmap


class Kleurcode(unittest.TestCase):
    def test_hexwaarde_uit_stylesheet(self):
        self.assertEqual(bouw.kleurcode("reeks-07"), "#b26b4e")

    def test_volgt_var_verwijzing(self):
        self.assertEqual(bouw.kleurcode("reeks-05"), "#4f7457")

    def test_onbekend_token_stopt(self):
        with self.assertRaises(SystemExit) as fout:
            bouw.kleurcode("bestaat-niet")
        self.assertIn("bestaat-niet", fout.exception.code)


class Rugdikte(unittest.TestCase):
    def test_vaste_rug_mm_wint(self):
        self.assertEqual(bouw.rugdikte({"rug_mm": 12.5}, 160), 12.5)

    def test_standaard_papierdikte(self):
        self.assertEqual(bouw.rugdikte({}, 160), 8.0)

    def test_eigen_papierdikte(self):
        self.assertEqual(bouw.rugdikte({"papierdikte_mm": 0.09}, 164), 7.4)


class Gegevens(unittest.TestCase):
    def test_site_en_boek_json_samen(self):
        with tempfile.TemporaryDirectory() as tmp:
            werk, boekmap = maak_werkplaats(
                tmp,
                {"nummer": 0, "titel": "Van de site", "auteur": "Auteur", "kleur": "reeks-07",
                 "jaar": 1899, "tekst": ["flaptekst"]},
                {"nummer": 0, "titel": "Eigen titel"})
            with patch("bouw.WERKPLAATS", werk):
                gegevens = bouw.gegevens(boekmap)
            self.assertEqual(gegevens["titel"], "Eigen titel")
            self.assertEqual(gegevens["auteur"], "Auteur")
            self.assertEqual(gegevens["nummer"], 0)
            self.assertEqual(gegevens["kleur"], "reeks-07")
            self.assertEqual(gegevens["kleurcode"], "#b26b4e")
            self.assertEqual(gegevens["oorspronkelijk"], "Eerste druk: 1899.")
            self.assertEqual(gegevens["jaar"], datetime.date.today().year)

    def test_achterflap_valt_terug_op_tekst_van_site(self):
        with tempfile.TemporaryDirectory() as tmp:
            werk, boekmap = maak_werkplaats(
                tmp,
                {"nummer": 0, "titel": "Titel", "auteur": "Auteur", "kleur": "reeks-07",
                 "tekst": ["regel een", "regel twee"]},
                {"nummer": 0})
            with patch("bouw.WERKPLAATS", werk):
                gegevens = bouw.gegevens(boekmap)
            self.assertEqual(gegevens["achterflap"], ["regel een", "regel twee"])

    def test_herkomst_met_dbnl_geeft_bronvermelding(self):
        with tempfile.TemporaryDirectory() as tmp:
            werk, boekmap = maak_werkplaats(
                tmp,
                {"nummer": 0, "titel": "Titel", "auteur": "Auteur", "kleur": "reeks-07"},
                {"nummer": 0},
                herkomst={"dbnl": "https://www.dbnl.org/tekst/x"})
            with patch("bouw.WERKPLAATS", werk):
                gegevens = bouw.gegevens(boekmap)
            self.assertIn("DBNL", gegevens["bronvermelding"])

    def test_ontbrekend_veld_stopt_met_veldnaam(self):
        gevallen = [
            ("titel", {"nummer": 0, "auteur": "Auteur", "kleur": "reeks-07"}, {"nummer": 0}),
            ("kleur", {"nummer": 0, "titel": "Titel", "auteur": "Auteur"}, {"nummer": 0}),
        ]
        for veld, site_boek, boek_json in gevallen:
            with self.subTest(veld=veld), tempfile.TemporaryDirectory() as tmp:
                werk, boekmap = maak_werkplaats(tmp, site_boek, boek_json)
                with patch("bouw.WERKPLAATS", werk):
                    with self.assertRaises(SystemExit) as fout:
                        bouw.gegevens(boekmap)
                self.assertIn(veld, fout.exception.code)


@unittest.skipUnless(ROOKTEST_MOGELIJK, "typst of pypdf niet te importeren")
class Rooktest(unittest.TestCase):
    def test_omslag_zonder_waarschuwingen(self):
        """Typst valt stil terug op een andere letter als een lettertype ontbreekt; dat meldt het alleen als waarschuwing."""
        import typst
        boek = {**bouw.gegevens(BOEKEN / "_proef"), "rug_mm": 8}
        _, waarschuwingen = typst.compile_with_warnings(
            str(bouw.SJABLONEN / "omslag.typ"), root=str(bouw.WERKPLAATS), font_paths=bouw.LETTERS,
            ignore_system_fonts=True, sys_inputs={"boek": json.dumps(boek)}, format="pdf")
        self.assertEqual([str(w) for w in waarschuwingen], [])

    def test_lange_titel_breekt_niet_af_in_het_voorwerk(self):
        boek = bouw.gegevens(BOEKEN / "_proef-lang")
        invoer = {"boek": json.dumps(boek), "tekst": "/boeken/_proef-lang/tekst.txt"}
        lezer = PdfReader(io.BytesIO(bouw.zet("binnenwerk.typ", None, invoer)))
        for pagina in (lezer.pages[0], lezer.pages[2]):
            tekst = pagina.extract_text()
            self.assertNotIn("\u00ad", tekst)
            self.assertIn("voorbijgaan", tekst)

    def test_proefboek_zetten(self):
        tmp = Path(tempfile.mkdtemp(prefix="_proef-", dir=BOEKEN))
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        pad = tmp / "boek"
        shutil.copytree(BOEKEN / "_proef", pad)

        with redirect_stdout(io.StringIO()):
            bouw.main(["bouw.py", str(pad)])

        uit = pad / "uit"
        self.assertTrue((uit / "binnenwerk.pdf").exists())
        self.assertTrue((uit / "omslag.pdf").exists())
        gegevens = json.loads((uit / "gegevens.json").read_text("utf-8"))
        lezer = PdfReader(str(uit / "binnenwerk.pdf"))
        paginas = len(lezer.pages)
        self.assertEqual(paginas % 4, 0)
        self.assertEqual(paginas, gegevens["paginas"])
        self.assertAlmostEqual(gegevens["omslag_mm"][0],
                               2 * 105 + gegevens["rug_mm"] + 6, places=1)
        for pagina in lezer.pages:
            breedte = float(pagina.mediabox.width) * 25.4 / 72
            hoogte = float(pagina.mediabox.height) * 25.4 / 72
            self.assertAlmostEqual(breedte, 105, delta=0.5)
            self.assertAlmostEqual(hoogte, 148, delta=0.5)


if __name__ == "__main__":
    unittest.main()
