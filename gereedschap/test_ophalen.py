"""Tests voor ophalen.py. Draaien: python3 -m unittest discover gereedschap"""

import unittest

from ophalen import uit_dbnl, uit_gutenberg, zelfde_auteur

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

    def test_proloog_in_hoofdstuk_zonder_kop(self):
        _, tekst = uit_dbnl(_tei(
            '<div type="chapter"><div type="section"><head rend="h3">Proloog</head></div>'
            '<div type="section"><head rend="h4">I</head><p>Een.</p></div></div>'
            '<div type="chapter"><head rend="h3">Eerste hoofdstuk</head>'
            '<div type="section"><head rend="h4">I</head><p>Twee.</p></div></div>'))
        self.assertEqual(tekst, "# Proloog\n\n## I\n\nEen.\n\n# Eerste hoofdstuk\n\n## I\n\nTwee.\n")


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


if __name__ == "__main__":
    unittest.main()
