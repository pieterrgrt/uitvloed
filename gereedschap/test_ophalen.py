"""Tests voor ophalen.py. Draaien: python3 -m unittest discover gereedschap"""

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from ophalen import dbnl_xml, uit_dbnl, uit_gutenberg, zelfde_auteur

GUTENBERG = """﻿The Project Gutenberg eBook of Eline Vere\r
\r
Title: Eline Vere\r
        Een Haagsche roman\r
\r
Author: Louis Couperus\r
\r
Language: Dutch\r
\r
*** START OF THE PROJECT GUTENBERG EBOOK ELINE VERE ***\r
Produced by Jeroen Hellingman and the Online Distributed\r
Proofreading Team at http://www.pgdp.net/\r
\r
\r
Hoofdstuk I.\r
\r
Men verdrong zich.\r
\r
End of Project Gutenberg's Eline Vere, by Louis Couperus\r
\r
*** END OF THE PROJECT GUTENBERG EBOOK ELINE VERE ***\r
Updated editions will replace the previous one.\r
"""


class Ophalen(unittest.TestCase):
    def test_kop_en_licentie_gaan_eraf(self):
        kop, tekst = uit_gutenberg(GUTENBERG)
        self.assertEqual(tekst, "Hoofdstuk I.\n\nMen verdrong zich.\n")
        self.assertEqual(kop["title"], "Eline Vere Een Haagsche roman")
        self.assertEqual(kop["author"], "Louis Couperus")

    def test_zonder_markeringen_geen_tekst(self):
        with self.assertRaises(ValueError):
            uit_gutenberg("Gewoon een tekst.\n")

    def test_auteur_vergelijken(self):
        self.assertTrue(zelfde_auteur("Frederik van Eeden", "Eeden, Frederik van"))
        self.assertTrue(zelfde_auteur("Louis Couperus", "Couperus, Louis"))
        self.assertFalse(zelfde_auteur("Multatuli", "Couperus, Louis"))


HTML = """<!DOCTYPE html>
<html><head><title>Voorbeeld</title><style>p { text-align: justify }</style></head>
<body><header class="pg-boilerplate pgheader" id="pg-header">
<h2>The Project Gutenberg eBook of Het voorbeeld</h2>
<div class="container">
<p><strong>Title</strong>: Het voorbeeld</p>
<p><strong>Author</strong>: Een schrijver</p>
<p><strong>Release date</strong>: 1 januari 2020<br>Most recently updated: 2 januari 2020</p>
<p><strong>Language</strong>: Dutch</p>
<p><strong>Credits</strong>: Iemand</p>
</div><div id="pg-start-separator"><span>*** START OF THE PROJECT GUTENBERG EBOOK ***</span></div>
</header>
<div class="fig"><img alt="kaft" src="images/kaft.jpg"></div>
<h2>EERSTE HOOFDSTUK</h2>
<p>Een <a href="#x" class="pginternal">woord</a> in <i>cursief</i>.<a id="p1"></a></p>
<pre>
    Regel een
    Regel twee
</pre>
<hr>
<p>Een <sup>1</sup>noot en<br>een nieuwe regel.</p>
<footer class="pg-boilerplate" id="pg-footer"><div>*** END OF THE PROJECT GUTENBERG EBOOK ***</div>
<p>De licentie.</p></footer>
</body></html>
"""


class GutenbergHtml(unittest.TestCase):
    def test_html_wordt_platte_tekst(self):
        kop, tekst = uit_gutenberg(HTML)
        self.assertEqual(kop["title"], "Het voorbeeld")
        self.assertEqual(kop["author"], "Een schrijver")
        self.assertEqual(kop["language"], "Dutch")
        self.assertEqual(kop["release date"], "1 januari 2020")
        self.assertEqual(kop["credits"], "Iemand")
        self.assertEqual(tekst, (
            "EERSTE HOOFDSTUK\n\n"
            "Een woord in _cursief_.\n\n"
            "    Regel een\n"
            "    Regel twee\n\n"
            "* * *\n\n"
            "Een [1]noot en\n"
            "een nieuwe regel.\n"))
        for weg in ("Project Gutenberg", "START OF", "END OF", "licentie", "kaft"):
            self.assertNotIn(weg, tekst)

    def test_paginanummer_en_inhoudslink_verdwijnen(self):
        html = ('<html><body><div class="chapter"><span class="pagenum">'
                '[<a href="#toc">Inhoud</a>]</span><h2>Eerste</h2>'
                '<p>Een zin. <span class="pagenum">[<a href="#p2">2</a>]</span>De volgende.</p>'
                '</div></body></html>')
        _, tekst = uit_gutenberg(html)
        self.assertEqual(tekst, "Eerste\n\nEen zin. De volgende.\n")

    def test_colofon_van_de_bewerker_vervalt(self):
        html = ('<html><body><div class="chapter"><p>De tekst.</p></div>'
                '<div class="transcribernote"><h2>Colofon</h2>'
                '<p>Met licentie en verbeteringen.</p></div></body></html>')
        _, tekst = uit_gutenberg(html)
        self.assertEqual(tekst, "De tekst.\n")
        for weg in ("Colofon", "licentie", "verbeteringen"):
            self.assertNotIn(weg, tekst)

    def test_html_zonder_tekst_geeft_fout(self):
        with self.assertRaises(ValueError):
            uit_gutenberg("<!DOCTYPE html><html><body><footer>Einde</footer></body></html>")


DBNL = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE TEI.2 PUBLIC "-//DBNL//DTD TEI.2 XML//NL" "https://www.dbnl.org/xml/dtd/teixlite.dtd">
<TEI.2>
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title type="main">Historie van mejuffrouw Sara Burgerhart</title>
        <author>Betje Wolff en Aagje Deken</author>
      </titleStmt>
      <editionStmt><p>GEBRUIKT EXEMPLAAR</p><p>exemplaar UB Leiden</p></editionStmt>
    </fileDesc>
  </teiHeader>
  <text>
    <interpGrp><interp type="primair" value="x"/></interpGrp>
    <front><div><head>Inleiding van de editeur</head><p>Niet overnemen.</p></div></front>
    <body>
      <div type="chapter">
        <pb n="1"/>
        <head rend="h3">Eerste brief.<lb/> </head>
        <head rend="h4">Parys.</head>
        <p>Het is <hi rend="i">waar</hi>, lieve<note n="1">Een noot.</note> vriendin,
<pb n="2"/>
ik schryf u.</p>
        <lg type="poem"><l>Eerste regel,</l><l rend="; 1tab">tweede regel.</l></lg>
        <div type="section"><head>Een onderdeel</head><p>Slot.</p></div>
      </div>
    </body>
    <back><div><p>Verantwoording.</p></div></back>
  </text>
</TEI.2>
"""


class Dbnl(unittest.TestCase):
    def setUp(self):
        self.kop, self.tekst = uit_dbnl(DBNL)

    def test_kop(self):
        self.assertEqual(self.kop["title"], "Historie van mejuffrouw Sara Burgerhart")
        self.assertEqual(self.kop["author"], "Betje Wolff en Aagje Deken")
        self.assertIn("UB Leiden", self.kop["edition"])
        self.assertTrue(zelfde_auteur("Betje Wolff en Aagje Deken", self.kop["author"]))

    def test_alleen_tekst_van_de_auteur(self):
        self.assertEqual(self.tekst, (
            "# Eerste brief.\n\n"
            "Parys.\n\n"
            "Het is _waar_, lieve vriendin, ik schryf u.\n\n"
            "    Eerste regel,\n    tweede regel.\n\n"
            "## Een onderdeel\n\n"
            "Slot.\n"))
        for weg in ("editeur", "Niet overnemen", "Een noot", "Verantwoording", "GEBRUIKT"):
            self.assertNotIn(weg, self.tekst)

    def test_zonder_tekst_een_fout(self):
        with self.assertRaises(ValueError):
            uit_dbnl("<TEI.2><teiHeader/></TEI.2>")


def _tei(body):
    return f"<TEI.2><teiHeader/><text><body>{body}</body></text></TEI.2>"


class DbnlKoppen(unittest.TestCase):
    def test_hoofdstukken_in_delen_blijven_hoofdstuk(self):
        _, tekst = uit_dbnl(_tei(
            '<div type="part"><head>Eerste deel</head>'
            '<div type="chapter"><head>I</head><p>Een.</p>'
            '<div type="section"><head>Onderdeel</head><p>Twee.</p></div></div>'
            '<div type="chapter"><head>II</head><p>Drie.</p></div></div>'))
        self.assertEqual(tekst, "# Eerste deel\n\n# I\n\nEen.\n\n## Onderdeel\n\nTwee.\n\n# II\n\nDrie.\n")

    def test_deel_zonder_type_met_hoofdstukken(self):
        _, tekst = uit_dbnl(_tei(
            '<div><head>Boek een</head><div type="chapter"><head>I</head><p>Een.</p></div></div>'))
        self.assertEqual(tekst, "# Boek een\n\n# I\n\nEen.\n")

    def test_div_zonder_type_in_div_zonder_type(self):
        _, tekst = uit_dbnl(_tei('<div><head>A</head><div><head>B</head><p>Een.</p></div></div>'))
        self.assertEqual(tekst, "# A\n\n## B\n\nEen.\n")

    def test_cursief_binnen_cursief(self):
        _, tekst = uit_dbnl(_tei('<div><p>Zo <hi rend="i">a <hi rend="i">b</hi> c</hi> d.</p></div>'))
        self.assertEqual(tekst, "Zo _a b c_ d.\n")

    def test_toegevoegde_kop_vervalt(self):
        _, tekst = uit_dbnl(_tei('<div type="chapter"><head>[Een titel]</head><p>Een.</p></div>'))
        self.assertEqual(tekst, "Een.\n")

    def test_regel_tussen_haken_onder_een_kop_blijft(self):
        _, tekst = uit_dbnl(_tei(
            '<div type="chapter"><head>Brief 2</head><head>[Vervolg.]</head><p>Een.</p></div>'))
        self.assertEqual(tekst, "# Brief 2\n\n[Vervolg.]\n\nEen.\n")

    def test_deelkop_en_eerste_brief_zijn_hoofdstukken(self):
        _, tekst = uit_dbnl(_tei(
            '<div type="chapter"><head rend="h2">Historie van mejuffrouw '
            '<hi rend="i">Sara Burgerhart</hi>.<lb/> [Eerste deel]</head>'
            '<head rend="h3">Eerste brief.<lb/> De Heer Abraham Blankaart aan '
            'Mejuffrouw Sara Burgerhart.</head>'
            '<head rend="h4">Parys.<lb/> Lieve jonge juffrouw!</head><p>Nu ja, dat is waar.</p></div>'
            '<div type="chapter"><head rend="h3">Tweede brief.<lb/> Mejuffrouw Aletta de Brunier aan '
            'Mejuffrouw Sara Burgerhart.</head><head rend="h4">Mejuffrouw!</head></div>'))
        self.assertEqual(tekst, (
            "# Historie van mejuffrouw _Sara Burgerhart_. [Eerste deel]\n\n"
            "# Eerste brief. De Heer Abraham Blankaart aan Mejuffrouw Sara Burgerhart.\n\n"
            "Parys.\n\n"
            "Lieve jonge juffrouw!\n\n"
            "Nu ja, dat is waar.\n\n"
            "# Tweede brief. Mejuffrouw Aletta de Brunier aan Mejuffrouw Sara Burgerhart.\n\n"
            "Mejuffrouw!\n"))

    def test_plaats_en_aanhef_worden_aparte_alineas(self):
        _, tekst = uit_dbnl(_tei(
            '<div type="chapter"><head rend="h3">Eerste brief.</head>'
            '<head rend="h4">Parys.<lb/> Lieve jonge juffrouw!</head><p>Nu ja.</p></div>'))
        self.assertEqual(tekst, "# Eerste brief.\n\nParys.\n\nLieve jonge juffrouw!\n\nNu ja.\n")

    def test_proloog_in_hoofdstuk_zonder_kop(self):
        _, tekst = uit_dbnl(_tei(
            '<div type="chapter"><div type="section"><head rend="h3">Proloog</head></div>'
            '<div type="section"><head rend="h4">I</head><p>Een.</p></div></div>'
            '<div type="chapter"><head rend="h3">Eerste hoofdstuk</head>'
            '<div type="section"><head rend="h4">I</head><p>Twee.</p></div></div>'))
        self.assertEqual(tekst, "# Proloog\n\n## I\n\nEen.\n\n# Eerste hoofdstuk\n\n## I\n\nTwee.\n")


class DbnlAfbrekingen(unittest.TestCase):
    def test_afgebroken_woord_over_paginawissel(self):
        _, tekst = uit_dbnl(_tei('<div><p>mijn ken-\n<pb n="2"/>nissen of</p></div>'))
        self.assertEqual(tekst, "mijn ken\u00adnissen of\n")

    def test_hoofdletter_blijft_samenstelling(self):
        _, tekst = uit_dbnl(_tei('<div><p>Noord-\n<pb n="2"/>Holland</p></div>'))
        self.assertEqual(tekst, "Noord- Holland\n")

    def test_streepje_niet_aan_het_eind_blijft(self):
        _, tekst = uit_dbnl(_tei('<div><p>zon- en<pb n="2"/> maan</p></div>'))
        self.assertEqual(tekst, "zon- en maan\n")


class DbnlVerzen(unittest.TestCase):
    def test_losse_versregels_zijn_een_blok(self):
        _, tekst = uit_dbnl(_tei(
            '<div><l>Een,</l><pb n="2"/><l>twee.</l><l>\xa0</l><l>Drie.</l><p>Proza.</p><l>Vier.</l></div>'))
        self.assertEqual(tekst, "    Een,\n    twee.\n\n    Drie.\n\nProza.\n\n    Vier.\n")

    def test_lege_regel_in_gedicht_begint_een_strofe(self):
        _, tekst = uit_dbnl(_tei('<div><lg><l>Een,</l><l>twee.</l><l> </l><l>Drie.</l></lg></div>'))
        self.assertEqual(tekst, "    Een,\n    twee.\n\n    Drie.\n")

    def test_blokcitaat_springt_in_en_houdt_zijn_regels(self):
        _, tekst = uit_dbnl(_tei(
            '<div><q rend="bq">\n  <hi rend="i">Een,</hi><lb/><hi rend="i">twee.</hi>\n</q><p>Drie.</p></div>'))
        self.assertEqual(tekst, "    _Een,_\n    _twee._\n\nDrie.\n")


class DbnlOpdracht(unittest.TestCase):
    def test_korte_cursieve_opdracht_voor_de_eerste_kop_springt_in(self):
        _, tekst = uit_dbnl(_tei(
            '<div type="chapter"><p><hi rend="i">Voor D.</hi></p>'
            '<div type="section"><head rend="h3">Proloog</head><p>Een.</p></div></div>'
            '<div type="chapter"><head rend="h3">Eerste hoofdstuk</head><p>Twee.</p></div>'))
        self.assertEqual(tekst, "    _Voor D._\n\n# Proloog\n\nEen.\n\n# Eerste hoofdstuk\n\nTwee.\n")

    def test_lange_cursieve_alinea_voor_de_kop_blijft_gewoon(self):
        lang = "_" + "a" * 121 + "_"
        _, tekst = uit_dbnl(_tei(
            f'<div type="chapter"><p><hi rend="i">{"a" * 121}</hi></p>'
            '<div type="section"><head rend="h3">Proloog</head><p>Een.</p></div></div>'
            '<div type="chapter"><head rend="h3">Eerste hoofdstuk</head><p>Twee.</p></div>'))
        self.assertEqual(tekst, f"{lang}\n\n# Proloog\n\nEen.\n\n# Eerste hoofdstuk\n\nTwee.\n")

    def test_korte_cursieve_alinea_na_de_eerste_kop_blijft_gewoon(self):
        _, tekst = uit_dbnl(_tei(
            '<div type="chapter"><head rend="h3">Proloog</head>'
            '<p><hi rend="i">Voor D.</hi></p><p>Een.</p></div>'))
        self.assertEqual(tekst, "# Proloog\n\n_Voor D._\n\nEen.\n")


class DbnlWitregels(unittest.TestCase):
    EEN = "Op de Burgerschool bleef ik zes jaren."
    TWEE = "Eindelijk was de groote dag van het examen daar."

    def wissel(self, voor, tussen, na):
        return "***" in uit_dbnl(_tei(f"<div><p>{voor}</p>{tussen}<p>{na}</p></div>"))[1]

    def test_lege_alinea_wordt_een_scenewissel(self):
        _, tekst = uit_dbnl(_tei(f'<div><p>{self.EEN}</p><p>\xa0</p><pb n="2"/><p/><p>{self.TWEE}</p></div>'))
        self.assertEqual(tekst, f"{self.EEN}\n\n***\n\n{self.TWEE}\n")

    def test_rond_een_ondertekening_geen_scenewissel(self):
        self.assertFalse(self.wissel(self.EEN, "<p/>", "Sara Burgerhart."))
        self.assertFalse(self.wissel("Sara Burgerhart.", "<p/>", self.TWEE))
        self.assertFalse(self.wissel("ik ben met de grootste affectie uwe ware Vriendin,", "<p/>", self.TWEE))

    def test_slotgroet_is_geen_scenewissel(self):
        self.assertFalse(self.wissel("en geloof, dat ik altoos met achting ben", "<p/>", self.TWEE))
        self.assertFalse(self.wissel(self.EEN, "<p/>", "Denk aan uwen tederbeminnenden Vriend,"))

    def test_zinseinde_met_aanhalingsteken_of_streepje(self):
        self.assertTrue(self.wissel("‘dat jij toch niet meer verandert.’", "<p/>", self.TWEE))
        self.assertTrue(self.wissel("maar dat was dan ook werkelijk alles. -", "<p/>", self.TWEE))

    def test_afbeelding_is_geen_witregel(self):
        self.assertFalse(self.wissel(self.EEN, "<p><figure><xptr/></figure></p>", self.TWEE))

    def test_lege_alinea_aan_begin_of_eind_vervalt(self):
        _, tekst = uit_dbnl(_tei(f"<div><head>I</head><p/><p>{self.EEN}</p><p/></div>"))
        self.assertEqual(tekst, f"# I\n\n{self.EEN}\n")


class DbnlEditeur(unittest.TestCase):
    XML = _tei('<div type="chapter"><head>I.</head><p>Een.</p></div>'
               '<div type="chapter"><head><hi rend="i">Nawoord</hi> bij de herdruk.</head><p>Van de editeur.</p>'
               '<div type="section"><head>Aantekening.</head><p>Ook.</p></div></div>')

    def test_nawoord_in_de_hoofdtekst_stopt(self):
        with self.assertRaisesRegex(ValueError, "Nawoord bij de herdruk"):
            uit_dbnl(self.XML)

    def test_weglaten_haalt_het_hele_onderdeel_weg(self):
        _, tekst = uit_dbnl(self.XML, weglaten=["Nawoord bij de herdruk."])
        self.assertEqual(tekst, "# I.\n\nEen.\n")

    def test_behouden_laat_het_staan(self):
        _, tekst = uit_dbnl(self.XML, behouden=["Nawoord bij de herdruk."])
        self.assertIn("Van de editeur.", tekst)

    def test_weglaten_met_een_tikfout_stopt(self):
        with self.assertRaisesRegex(ValueError, "staan niet in de tekst"):
            uit_dbnl(self.XML, weglaten=["Nawoord"])


class DbnlXml(unittest.TestCase):
    def test_eerste_aanroep_downloadt_en_bewaart(self):
        with tempfile.TemporaryDirectory() as tmp:
            map_ = Path(tmp)
            with mock.patch("ophalen.download", return_value="<TEI.2/>") as dl:
                self.assertEqual(dbnl_xml(map_, "https://voorbeeld/dbnl"), "<TEI.2/>")
                dl.assert_called_once_with("https://voorbeeld/dbnl", wacht=6)
                self.assertEqual((map_ / "dbnl.xml").read_text("utf-8"), "<TEI.2/>")

    def test_tweede_aanroep_hergebruikt_het_bestand(self):
        with tempfile.TemporaryDirectory() as tmp:
            map_ = Path(tmp)
            (map_ / "dbnl.xml").write_text("<TEI.2/>", "utf-8")
            with mock.patch("ophalen.download") as dl:
                self.assertEqual(dbnl_xml(map_, "https://voorbeeld/dbnl"), "<TEI.2/>")
                dl.assert_not_called()

    def test_opnieuw_downloaden(self):
        with tempfile.TemporaryDirectory() as tmp:
            map_ = Path(tmp)
            (map_ / "dbnl.xml").write_text("<TEI.2/>", "utf-8")
            with mock.patch("ophalen.download", return_value="<TEI.2>nieuw</TEI.2>") as dl:
                self.assertEqual(dbnl_xml(map_, "https://voorbeeld/dbnl", True), "<TEI.2>nieuw</TEI.2>")
                dl.assert_called_once_with("https://voorbeeld/dbnl", wacht=6)
                self.assertEqual((map_ / "dbnl.xml").read_text("utf-8"), "<TEI.2>nieuw</TEI.2>")


if __name__ == "__main__":
    unittest.main()
