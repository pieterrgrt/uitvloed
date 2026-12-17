"""Tests voor controle.py. Draaien: python3 -m unittest discover gereedschap"""

import io
import json
import tempfile
import unittest
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from pypdf.generic import DictionaryObject, NameObject

from controle import MM, binnenwerk, lettertypes, omslag, paginagegevens, rechten, tekst


def pdf(*maten, letter=None):
    """Een PDF met lege pagina's van de gegeven maten in mm, eventueel met een lettertype."""
    schrijver = PdfWriter()
    for breedte, hoogte in maten:
        pagina = schrijver.add_blank_page(breedte * MM, hoogte * MM)
        if letter:
            pagina[NameObject("/Resources")] = DictionaryObject({
                NameObject("/Font"): DictionaryObject({NameObject("/F1"): schrijver._add_object(letter)})})
    buffer = io.BytesIO()
    schrijver.write(buffer)
    return PdfReader(buffer)


def tekens(meldingen):
    return [teken for teken, _ in meldingen]


class Rechten(unittest.TestCase):
    def test_zeventig_jaar_na_het_sterfjaar(self):
        self.assertEqual(tekens(rechten({"sterfjaar": 1955}, jaar=2026)), ["✓"])
        self.assertEqual(tekens(rechten({"sterfjaar": 1956}, jaar=2026)), ["✗"])

    def test_laatste_sterfjaar_telt(self):
        self.assertEqual(tekens(rechten({"sterfjaar": [1887, 1970]}, jaar=2026)), ["✗"])

    def test_zonder_sterfjaar_geen_druk(self):
        self.assertEqual(tekens(rechten({}, jaar=2026)), ["✗"])
        self.assertEqual(tekens(rechten({"rechtenvrij": "eigen tekst"}, jaar=2026)), ["✓"])


class Maten(unittest.TestCase):
    def test_goed_binnenwerk(self):
        self.assertEqual(tekens(binnenwerk(pdf(*[(105, 148)] * 8))), ["✓", "✓"])

    def test_verkeerd_formaat_en_paginatal(self):
        self.assertEqual(tekens(binnenwerk(pdf((105, 148), (148, 210), (105, 148)))), ["✗", "✗"])

    def test_omslag_past_bij_rug(self):
        self.assertEqual(tekens(omslag(pdf((2 * 105 + 8 + 6, 154)), 8)), ["✓"])
        self.assertEqual(tekens(omslag(pdf((2 * 105 + 8 + 6, 154)), 10)), ["✗"])
        self.assertEqual(tekens(omslag(pdf((216, 154), (216, 154)), 0)), ["✗"])


class Paginagegevens(unittest.TestCase):
    def test_afwijkend_paginatal_in_gegevens_json(self):
        with tempfile.TemporaryDirectory() as map_:
            map_ = Path(map_)
            (map_ / "gegevens.json").write_text(json.dumps({"paginas": 268}), "utf-8")
            schrijver = PdfWriter()
            schrijver.add_blank_page(width=297.6, height=419.5)
            route = map_ / "binnenwerk.pdf"
            with route.open("wb") as bestand:
                schrijver.write(bestand)
            meldingen = paginagegevens(map_, PdfReader(route))
            self.assertEqual(tekens(meldingen), ["!"])
            self.assertIn("uit/gegevens.json: 268 pagina's, binnenwerk.pdf heeft er 1", meldingen[0][1])

    def test_zonder_gegevens_json_geen_melding(self):
        with tempfile.TemporaryDirectory() as map_:
            self.assertEqual(paginagegevens(Path(map_), pdf((105, 148))), [])


class Lettertypes(unittest.TestCase):
    def test_niet_ingebed(self):
        helvetica = DictionaryObject({NameObject("/Type"): NameObject("/Font"),
                                      NameObject("/Subtype"): NameObject("/Type1"),
                                      NameObject("/BaseFont"): NameObject("/Helvetica")})
        self.assertEqual(lettertypes(pdf((105, 148), letter=helvetica)), {"Helvetica"})

    def test_zonder_lettertypes(self):
        self.assertEqual(lettertypes(pdf((105, 148))), set())


class Tekst(unittest.TestCase):
    def test_resten_van_opschonen(self):
        meldingen = tekst("Een zin.\n\n12\n\n'Ja,' zei hij.\n")
        self.assertEqual(len(meldingen), 2)

    def test_schone_tekst(self):
        self.assertEqual(tekst("# I\n\n‘Ja,’ zei hij _zacht_.\n"), [])

    def test_cursief_dat_niet_sluit(self):
        self.assertEqual(len(tekst("Een _open zin.\n\nGoed _dicht_.\n")), 1)

    def test_aantekening_van_de_digitaliseerder_is_een_fout(self):
        for regel in ("Zie blz. 319. (Zie de alinea die begint met: “En toen”, M.D.)", "Zie blz.[xxx]."):
            self.assertEqual(tekens(tekst(regel + "\n")), ["✗"])
        self.assertEqual(tekst("De heer M. D. (een vriend) kwam.\n"), [])

    def test_afgebroken_woord_midden_in_een_regel(self):
        meldingen = tekst("Ik heb met mijn ken- nissen gepraat.\n")
        self.assertEqual(tekens(meldingen), ["!"])
        self.assertIn("ken- nissen", meldingen[0][1])

    def test_geen_waarschuwing_voor_weglating_en_plaatsnaam(self):
        self.assertEqual(tekst("zon- en maanlicht\n"), [])
        self.assertEqual(tekst("Noord- Holland\n"), [])
        self.assertEqual(tekst("een acht- à tienduizend gulden\n"), [])
        self.assertEqual(tekst("vijf- a zesmaal\n"), [])

    def test_kop_met_tekst_tussen_haken(self):
        meldingen = tekst("# Historie. [Eerste deel]\n")
        self.assertEqual(tekens(meldingen), ["!"])
        self.assertIn("[Eerste deel]", meldingen[0][1])

    def test_geen_waarschuwing_voor_notenverwijzing_of_alinea(self):
        self.assertEqual(tekst("# EERSTE HOOFDSTUK[1]\n"), [])
        self.assertEqual(tekst("Een zin [sic].\n"), [])




if __name__ == "__main__":
    unittest.main()
