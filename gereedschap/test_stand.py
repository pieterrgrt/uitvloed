"""Tests voor stand.py. Draaien: python3 -m unittest discover gereedschap"""

import io
import json
import tempfile
import unittest
import unittest.mock
from contextlib import redirect_stdout
from pathlib import Path

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject

from controle import MM
import stand

ROOT = Path(__file__).resolve().parent.parent
BOEKEN = ROOT / "boeken"

BOEK = {"titel": "Een boek", "auteur": "Een auteur", "nummer": 99, "kleur": "reeks-07",
        "rug_mm": 5, "rechtenvrij": "proeftekst"}


def maak_pdf(pad, *maten):
    """Een PDF met lege pagina's van de gegeven maten in mm."""
    schrijver = PdfWriter()
    for breedte, hoogte in maten:
        pagina = schrijver.add_blank_page(breedte * MM, hoogte * MM)
        # Zonder /Contents faalt tekstuittreking in pypdf 6.1.3 (de versie van de CI).
        inhoud = DecodedStreamObject()
        inhoud.set_data(b" ")
        pagina[NameObject("/Contents")] = schrijver._add_object(inhoud)
    pad.parent.mkdir(parents=True, exist_ok=True)
    with pad.open("wb") as bestand:
        schrijver.write(bestand)


def maak_boek(map_, naam, *, boek=BOEK, bron=False, tekst=False, pdf=None, gegevens=None):
    """Een boekmap in de fase die bij de meegegeven bestanden hoort."""
    boekmap = Path(map_) / naam
    boekmap.mkdir()
    (boekmap / "boek.json").write_text(json.dumps(boek), "utf-8")
    if bron:
        (boekmap / "bron.txt").write_text("Een tekst.\n", "utf-8")
    if tekst:
        (boekmap / "tekst.txt").write_text("Een tekst.\n", "utf-8")
    if pdf == "goed":
        maak_pdf(boekmap / "uit" / "binnenwerk.pdf", *[(105, 148)] * 8)
        maak_pdf(boekmap / "uit" / "omslag.pdf", (221, 154))
    elif pdf == "fout":
        maak_pdf(boekmap / "uit" / "binnenwerk.pdf", *[(100, 148)] * 6)
        maak_pdf(boekmap / "uit" / "omslag.pdf", (200, 154))
    if gegevens is not None:
        (boekmap / "uit" / "gegevens.json").write_text(json.dumps(gegevens), "utf-8")
    return boekmap


def standen(map_):
    return {stand["map"]: stand for stand in stand.overzicht(Path(map_))}


class Fasen(unittest.TestCase):
    def test_elke_fase(self):
        with tempfile.TemporaryDirectory() as tmp:
            maak_boek(tmp, "alleen-boek")
            maak_boek(tmp, "met-bron", bron=True)
            maak_boek(tmp, "met-tekst", bron=True, tekst=True)
            maak_boek(tmp, "gezet", bron=True, tekst=True, pdf="fout")
            maak_boek(tmp, "klaar", bron=True, tekst=True, pdf="goed",
                      gegevens={"paginas": 8, "rug_mm": 5})
            gevonden = standen(tmp)
            self.assertEqual(gevonden["alleen-boek"]["fase"], "boek.json")
            self.assertEqual(gevonden["met-bron"]["fase"], "bron.txt")
            self.assertEqual(gevonden["met-tekst"]["fase"], "tekst.txt")
            self.assertEqual(gevonden["gezet"]["fase"], "pdf")
            self.assertEqual(gevonden["klaar"]["fase"], "klaar")

    def test_paginas_uit_gegevens(self):
        with tempfile.TemporaryDirectory() as tmp:
            maak_boek(tmp, "klaar", bron=True, tekst=True, pdf="goed",
                      gegevens={"paginas": 8, "rug_mm": 5})
            gevonden = standen(tmp)["klaar"]
            self.assertEqual(gevonden["paginas"], 8)
            self.assertEqual(gevonden["rug_mm"], 5)

    def test_gezet_met_fouten_noemt_de_eerste_fout(self):
        with tempfile.TemporaryDirectory() as tmp:
            maak_boek(tmp, "gezet", bron=True, tekst=True, pdf="fout")
            gevonden = standen(tmp)["gezet"]
            self.assertGreater(gevonden["fouten"], 0)
            self.assertTrue(gevonden["reden"])

    def test_klaar_heeft_geen_fouten(self):
        with tempfile.TemporaryDirectory() as tmp:
            maak_boek(tmp, "klaar", bron=True, tekst=True, pdf="goed",
                      gegevens={"paginas": 8, "rug_mm": 5})
            gevonden = standen(tmp)["klaar"]
            self.assertEqual(gevonden["fouten"], 0)
            self.assertIsNone(gevonden["reden"])


class KapotBoek(unittest.TestCase):
    def test_onleesbare_boek_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            kapot = Path(tmp) / "kapot"
            kapot.mkdir()
            (kapot / "boek.json").write_text("{ geen json", "utf-8")
            maak_boek(tmp, "goed")
            gevonden = standen(tmp)
            self.assertEqual(gevonden["kapot"]["fase"], "fout")
            self.assertIn("boek.json", gevonden["kapot"]["reden"])
            self.assertEqual(gevonden["goed"]["fase"], "boek.json")

    def test_onvolledige_boek_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            maak_boek(tmp, "onvolledig", boek={"titel": "Zonder auteur", "nummer": 1, "kleur": "reeks-07"})
            gevonden = standen(tmp)["onvolledig"]
            self.assertEqual(gevonden["fase"], "fout")
            self.assertIn("auteur", gevonden["reden"])

    def test_proefmappen_worden_overgeslagen(self):
        with tempfile.TemporaryDirectory() as tmp:
            maak_boek(tmp, "_proef")
            maak_boek(tmp, "_proef-toneel")
            maak_boek(tmp, "echt")
            self.assertEqual(list(standen(tmp)), ["echt"])


class Uitvoer(unittest.TestCase):
    def test_json_is_geldig(self):
        with tempfile.TemporaryDirectory() as tmp:
            maak_boek(tmp, "een")
            uit = io.StringIO()
            with redirect_stdout(uit):
                stand.main(["stand.py", "--boeken", tmp, "--json"])
            gegevens = json.loads(uit.getvalue())
            self.assertEqual([boek["map"] for boek in gegevens["boeken"]], ["een"])
            self.assertEqual(gegevens["boeken"][0]["fase"], "boek.json")

    def test_zonder_schrijf_geen_bestand(self):
        with tempfile.TemporaryDirectory() as tmp:
            maak_boek(tmp, "een")
            with redirect_stdout(io.StringIO()):
                stand.main(["stand.py", "--boeken", tmp])
            self.assertFalse((Path(tmp) / "STAND.md").exists())

    def test_schrijf_maakt_stand_md(self):
        with tempfile.TemporaryDirectory() as tmp:
            maak_boek(tmp, "een")
            with redirect_stdout(io.StringIO()):
                stand.main(["stand.py", "--boeken", tmp, "--schrijf"])
            inhoud = (Path(tmp) / "STAND.md").read_text("utf-8")
            self.assertIn("Een boek", inhoud)
            self.assertIn(stand.vandaag(), inhoud)


class NaarSite(unittest.TestCase):
    def maak(self, tmp, gegevens_paginas=8):
        """boekmap met of zonder uit/gegevens.json en een sitebestand met eigen inspringing."""
        root = Path(tmp)
        boekmap = root / "boeken" / "een"
        boekmap.mkdir(parents=True)
        (boekmap / "boek.json").write_text(json.dumps(
            {"titel": "Een boek", "auteur": "A", "nummer": 1, "kleur": "reeks-07"}), "utf-8")
        if gegevens_paginas is not None:
            (boekmap / "uit").mkdir()
            (boekmap / "uit" / "gegevens.json").write_text(
                json.dumps({"paginas": gegevens_paginas}), "utf-8")
        (root / "site" / "boeken").mkdir(parents=True)
        site = root / "site" / "boeken" / "1-een-boek.json"
        site.write_text('{\n  "nummer": 1,\n  "titel":  "Een boek",\n  "jaar": 1900,\n'
                        '  "status": "binnenkort"\n}\n', "utf-8")
        return boekmap, site

    def test_paginas_invoegen_laat_de_rest_staan(self):
        with tempfile.TemporaryDirectory() as tmp:
            boekmap, site = self.maak(tmp)
            stand.naar_site(boekmap.parent)
            tekst = site.read_text("utf-8")
            self.assertIn('  "titel":  "Een boek",\n  "jaar": 1900,\n  "paginas": 8,\n'
                          '  "status": "binnenkort"\n', tekst)
            # Nog een keer: niets te veranderen.
            self.assertEqual(stand.naar_site(boekmap.parent)[0][3], "al gelijk")
            self.assertEqual(site.read_text("utf-8"), tekst)

    def test_zonder_gegevens_wordt_het_binnenwerk_gebouwd(self):
        with tempfile.TemporaryDirectory() as tmp:
            boekmap, site = self.maak(tmp, gegevens_paginas=None)
            with unittest.mock.patch("stand.bouw_binnenwerk", return_value=16):
                stand.naar_site(boekmap.parent)
            self.assertEqual(json.loads(site.read_text("utf-8"))["paginas"], 16)

    def test_bouwfout_slaat_het_boek_over(self):
        with tempfile.TemporaryDirectory() as tmp:
            boekmap, site = self.maak(tmp, gegevens_paginas=None)
            voor = site.read_text("utf-8")
            with unittest.mock.patch("stand.bouw_binnenwerk", side_effect=ValueError("geen tekst.txt")):
                resultaat = stand.naar_site(boekmap.parent)
            self.assertIn("overgeslagen", resultaat[0][3])
            self.assertEqual(site.read_text("utf-8"), voor)


class EchteBoeken(unittest.TestCase):
    def test_overzicht_gaat_over_de_drie_boeken(self):
        gevonden = {stand["map"] for stand in stand.overzicht(BOEKEN)}
        self.assertTrue({"max-havelaar", "de-kleine-johannes", "eline-vere"} <= gevonden)
        self.assertFalse([naam for naam in gevonden if naam.startswith("_")])


if __name__ == "__main__":
    unittest.main()
