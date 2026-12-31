"""Tests voor controle.py. Draaien: python3 -m unittest discover gereedschap"""

import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from pypdf import PdfReader, PdfWriter
from pypdf.generic import DictionaryObject, NameObject

from controle import (MM, binnenwerk, consistentie, lettertypes, omslag, paginagegevens, rechten,
                      schrijf_nalezen, tekst, verdacht, zetkwaliteit)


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


def nep_pdf(*paginas, titel="Titel", auteur="Auteur"):
    """Nabootsing van een PdfReader met alleen de pagina's die zetkwaliteit leest."""
    pdf = Mock()
    pdf.metadata = Mock(title=titel, author=auteur)
    pdf.pages = []
    for inhoud in paginas:
        pagina = Mock()
        pagina.extract_text.return_value = inhoud
        pdf.pages.append(pagina)
    return pdf


def blad(regels, kop=None, nummer=None):
    """Pagina's als tekst: optionele lopende kop, regels en paginanummer onderaan."""
    return "\n".join(([kop] if kop else []) + list(regels) + ([str(nummer)] if nummer is not None else []))


VOL = [
    "Een lange regel met genoeg tekst om de breedte te vullen.",
    "De tweede regel is ook net zo lang als de eerste regel.",
    "De derde regel vult de pagina voor de zetkwaliteit.",
    "De vierde regel staat er met een punt aan het eind.",
    "De vijfde regel hoort erbij en is even lang.",
    "De zesde regel maakt het aantal regels ruim voldoende.",
    "De zevende regel zorgt dat er geen kale pagina is.",
    "De achtste regel sluit dit blad af.",
]


def boek(*bladen):
    voorwerk = ["Eerste pagina", "", "Derde pagina", "Colofon"]
    return nep_pdf(*(voorwerk + list(bladen) + ["", "uitvloed"]))


class Zetkwaliteit(unittest.TestCase):
    def test_kale_pagina(self):
        pdf = boek(
            blad(["Eerste hoofdstuk"], nummer=1),  # hoofdstukpagina telt niet mee
            blad(["Een korte pagina met zeven regels."] + VOL[:6], kop="Titel", nummer=2),
            blad(VOL, kop="Auteur", nummer=3),
        )
        meldingen = zetkwaliteit(pdf)
        self.assertEqual(tekens(meldingen), ["!"])
        self.assertIn("1 kale pagina('s)", meldingen[0][1])
        self.assertIn("pagina 6", meldingen[0][1])
        self.assertIn("Een korte pagina met zeven regels.", meldingen[0][1])

    def test_geen_kale_pagina_voor_hoofdstuk_en_slot(self):
        pdf = boek(
            blad(["Eerste hoofdstuk", "Eén regel op de hoofdstukpagina."], nummer=1),
            blad(VOL[:3], kop="Titel", nummer=2),  # laatste pagina van hoofdstuk
            blad(["Tweede hoofdstuk", "Ook kort."], nummer=3),
            blad(["Laatste regel van het boek."], kop="Auteur", nummer=4),
        )
        self.assertEqual(zetkwaliteit(pdf), [("✓", "binnenwerk: zetkwaliteit in orde")])

    def test_weduwe(self):
        vorige = VOL.copy()
        vorige[-1] = "De vorige pagina eindigt midden in een"
        eerste = ["zin."] + VOL[1:]
        pdf = boek(
            blad(vorige, kop="Titel", nummer=1),
            blad(eerste, kop="Auteur", nummer=2),
        )
        meldingen = zetkwaliteit(pdf)
        self.assertEqual(tekens(meldingen), ["!"])
        self.assertIn("1 weduwe(s)", meldingen[0][1])
        self.assertIn("pagina 6", meldingen[0][1])
        self.assertIn("„zin.”", meldingen[0][1])

    def test_geen_weduwe_na_zinseinde_of_lang_of_ingesprongen(self):
        vorige = VOL.copy()
        vorige[-1] = "De vorige pagina eindigt wel met een punt."
        for eerste in (["zin."] + VOL[1:],
                       ["Een lange eerste regel die net zo breed is als de langste regel op de pagina.", *VOL[1:]],
                       ["        versregel."] + VOL[1:]):
            with self.subTest(eerste=eerste[0]):
                pdf = boek(
                    blad(vorige, kop="Titel", nummer=1),
                    blad(eerste, kop="Auteur", nummer=2),
                )
                self.assertEqual(zetkwaliteit(pdf), [("✓", "binnenwerk: zetkwaliteit in orde")])

    def test_afbreking_over_paginawissel(self):
        for streepje in ("-", "\u00ad"):
            with self.subTest(streepje=repr(streepje)):
                laatste = "een afgebroken woord" + streepje
                pagina = VOL.copy()
                pagina[-1] = laatste
                pdf = boek(
                    blad(pagina, kop="Titel", nummer=1),
                    blad(VOL, kop="Auteur", nummer=2),
                )
                meldingen = zetkwaliteit(pdf)
                self.assertEqual(tekens(meldingen), ["!"])
                self.assertIn("1 afbreking(en) over een paginawissel", meldingen[0][1])
                self.assertIn("pagina 5", meldingen[0][1])
                self.assertIn(laatste, meldingen[0][1])

    def test_geen_afbreking_over_paginawissel(self):
        for laatste in ("hij schreef iets—", "hij schreef iets -", "hij schreef iets."):
            with self.subTest(laatste=laatste):
                pagina = VOL.copy()
                pagina[-1] = laatste
                pdf = boek(
                    blad(pagina, kop="Titel", nummer=1),
                    blad(VOL, kop="Auteur", nummer=2),
                )
                self.assertEqual(zetkwaliteit(pdf), [("✓", "binnenwerk: zetkwaliteit in orde")])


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

    def test_replica_en_regieaanwijzing_geven_geen_spatie_of_aanhaling(self):
        inhoud = ("@Kniertje : Jan, ‘k heb je gezien.\n\n"
                  "(Kniertje komt binnen ; Jan staat bij het raam.)\n\n"
                  "@Jan: ‘Hij komt.\n")
        self.assertEqual(tekst(inhoud), [])

    def test_replica_zonder_naam_is_een_waarschuwing(self):
        for regel in ("@Kniertje Jan, kom hier.\n", "@Kniertje:\n"):
            with self.subTest(regel=regel):
                meldingen = tekst(regel)
                self.assertEqual(tekens(meldingen), ["!"])
                self.assertIn("replica zonder naam", meldingen[0][1])


def soorten(inhoud):
    return [soort for _, soort, _ in verdacht(inhoud)]


class Verdacht(unittest.TestCase):
    def test_herhaalde_letters(self):
        for woord in ("Johannnes", "Johannss", "russtte"):
            self.assertIn("herhaalde letters", soorten(f"{woord} liep.\n"))
        self.assertNotIn("herhaalde letters", soorten("Johannes liep met III en brrr.\n"))

    def test_hoofdletter_na_komma(self):
        beginselen = "Hij kwam. Hij ging. Hij bleef. Hij won. Hij sliep. Hij at. Hij las. Hij zweeg. "
        self.assertIn("hoofdletter na komma", soorten(beginselen + "De meid hem zoo geleerd, Hij bad.\n"))
        self.assertNotIn("hoofdletter na komma",
                         soorten("Johannes kwam. Johannes ging. De meester zei, Johannes bad.\n"))
        self.assertNotIn("hoofdletter na komma", soorten("Hij kwam moe, maar hij ging.\n"))

    def test_punt_en_kleine_letter(self):
        self.assertIn("punt en kleine letter", soorten("Het was stil. toen kwam hij.\n"))
        self.assertNotIn("punt en kleine letter",
                         soorten("Zie blz. 319 enz. en meer. Hij kwam ... en d.w.z. iets.\n"))

    def test_spatie_voor_leesteken(self):
        self.assertIn("spatie voor leesteken", soorten("Hier , daar !\n"))
        self.assertNotIn("spatie voor leesteken", soorten("Hier, daar. Wacht ... even.\n"))

    def test_dubbel_leesteken(self):
        self.assertIn("dubbel leesteken", soorten("Ja,, nee.\n"))
        self.assertIn("dubbel leesteken", soorten("Klaar,. Nu.\n"))
        self.assertNotIn("dubbel leesteken", soorten("Wacht... even. Wat?! De heer J., Van W.\n"))

    def test_aanhalingsteken_sluit_niet(self):
        self.assertIn("aanhalingsteken sluit niet", soorten("‘Hij kwam\n"))
        self.assertNotIn("aanhalingsteken sluit niet",
                         soorten("‘Hij kwam,’ zei hij. ’s Morgens ging Max’ vader naar zoo’n huis.\n"))
        self.assertNotIn("aanhalingsteken sluit niet",
                         soorten("De trap op, ‘tgeen hem goed deed, en na ‘et eerste perron.\n"))

    def test_aanhalingsteken_rede_over_strofen(self):
        # Een rede in een gedicht mag over de strofegrens doorlopen.
        vers = "> Hij zei: ‘Kom mee,\n> de zon is op.\n\n> Het is al laat.’ Toen ging hij.\n"
        self.assertNotIn("aanhalingsteken sluit niet", soorten(vers))
        open_vers = "> Hij zei: ‘Kom mee,\n\n> de zon is op.\n"
        self.assertIn("aanhalingsteken sluit niet", soorten(open_vers))

    def test_los_streepje_aan_woord(self):
        self.assertIn("los streepje aan woord", soorten("zwart zagen -muren en bodem.\n"))
        self.assertNotIn("los streepje aan woord", soorten("een lepel en -vork.\n"))
        self.assertNotIn("los streepje aan woord", soorten("Ik heb met mijn ken- nissen gepraat.\n"))

    def test_rn_voor_m(self):
        self.assertIn("rn voor m", soorten("met met met met met rnet hem.\n"))
        self.assertNotIn("rn voor m", soorten("met rnet.\n"))
        self.assertNotIn("rn voor m", soorten("met met met met met bernard.\n"))

    def test_regelnummer_en_soort_voor_waarschuwing_niet_fout(self):
        inhoud = "Johannnes liep.\n\nzwart zagen -muren.\n"
        self.assertEqual([(r, s) for r, s, _ in verdacht(inhoud)],
                         [(1, "herhaalde letters"), (3, "los streepje aan woord")])
        meldingen = tekst(inhoud)
        self.assertTrue(all(teken == "!" for teken, _ in meldingen))
        self.assertTrue(any("1 × herhaalde letters" in m for _, m in meldingen))

    def test_rapport_schrijft_alle_plekken(self):
        with tempfile.TemporaryDirectory() as map_:
            map_ = Path(map_)
            pad = schrijf_nalezen(map_, "Johannnes liep.\n\nzwart zagen -muren.\n")
            self.assertEqual(pad, map_ / "uit" / "nalezen.txt")
            regels = pad.read_text("utf-8").splitlines()
            self.assertEqual(regels[0], "1: herhaalde letters — Johannnes")
            self.assertTrue(regels[1].startswith("3: los streepje aan woord — "))


if __name__ == "__main__":
    unittest.main()


class Consistentie(unittest.TestCase):
    def maak(self, boeken, sites):
        """Tijdelijke repo met boeken/<map>/boek.json en site/boeken/<bestand>.json."""
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        (root / "site" / "boeken").mkdir(parents=True)
        for naam, data in boeken.items():
            (root / "boeken" / naam).mkdir(parents=True)
            (root / "boeken" / naam / "boek.json").write_text(json.dumps(data), "utf-8")
        for naam, data in sites.items():
            (root / "site" / "boeken" / naam).write_text(json.dumps(data), "utf-8")
        return root

    BOEK = {"nummer": 1, "titel": "A", "auteur": "X", "kleur": "reeks-01"}

    def test_gelijk(self):
        root = self.maak({"a": self.BOEK}, {"1-a.json": {**self.BOEK, "jaar": 1900, "status": "binnenkort"}})
        self.assertEqual(tekens(consistentie(root / "boeken" / "a")), ["✓"])

    def test_titel_anders(self):
        root = self.maak({"a": self.BOEK}, {"1-a.json": {**self.BOEK, "titel": "B"}})
        self.assertEqual(tekens(consistentie(root / "boeken" / "a")), ["✗"])

    def test_kleur_anders(self):
        root = self.maak({"a": self.BOEK}, {"1-a.json": {**self.BOEK, "kleur": "reeks-02"}})
        self.assertEqual(tekens(consistentie(root / "boeken" / "a")), ["✗"])

    def test_nummer_dubbel(self):
        root = self.maak({"a": self.BOEK, "b": {**self.BOEK, "titel": "B"}}, {"1-a.json": self.BOEK})
        self.assertIn("✗", tekens(consistentie(root / "boeken" / "a")))
        root = self.maak({"a": self.BOEK}, {"1-a.json": self.BOEK, "1-b.json": self.BOEK})
        self.assertIn("✗", tekens(consistentie(root / "boeken" / "a")))

    def test_ontbrekend_sitebestand(self):
        root = self.maak({"a": self.BOEK}, {})
        self.assertEqual(tekens(consistentie(root / "boeken" / "a")), ["!"])
        root = self.maak({"a": {**self.BOEK, "status": "binnenkort"}}, {})
        self.assertEqual(tekens(consistentie(root / "boeken" / "a")), ["✗"])

    def test_proefmap_wordt_overgeslagen(self):
        root = self.maak({"_proef": self.BOEK}, {})
        self.assertEqual(consistentie(root / "boeken" / "_proef"), [])

    def _met_gegevens(self, root, paginas):
        uit = root / "boeken" / "a" / "uit"
        uit.mkdir(parents=True, exist_ok=True)
        (uit / "gegevens.json").write_text(json.dumps({"paginas": paginas}), "utf-8")

    def test_paginas_gelijk(self):
        root = self.maak({"a": self.BOEK}, {"1-a.json": {**self.BOEK, "paginas": 8}})
        self._met_gegevens(root, 8)
        self.assertEqual(tekens(consistentie(root / "boeken" / "a")), ["✓", "✓"])

    def test_paginas_anders_is_fout(self):
        root = self.maak({"a": self.BOEK}, {"1-a.json": {**self.BOEK, "paginas": 12}})
        self._met_gegevens(root, 8)
        meldingen = consistentie(root / "boeken" / "a")
        self.assertEqual(tekens(meldingen), ["✓", "✗"])
        self.assertIn("paginas: site 12, uit/gegevens.json 8", meldingen[1][1])

    def test_paginas_ontbreekt_bij_gezet_boek_is_waarschuwing(self):
        root = self.maak({"a": self.BOEK}, {"1-a.json": self.BOEK})
        self._met_gegevens(root, 8)
        meldingen = consistentie(root / "boeken" / "a")
        self.assertEqual(tekens(meldingen), ["✓", "!"])
        self.assertIn("paginas ontbreekt", meldingen[1][1])
