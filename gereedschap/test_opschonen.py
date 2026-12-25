"""Tests voor opschonen.py. Draaien: python3 -m unittest discover gereedschap"""

import unittest

from opschonen import opschonen


def schoon(ruw, **instellingen):
    return opschonen(ruw, instellingen)[0]


class Opschonen(unittest.TestCase):
    def test_koppen_uit_de_bron_blijven_koppen(self):
        tekst, verslag, _ = opschonen("# Eerste brief.\n\nParys.\n\n## Een onderdeel\n\nzo begint het.\n")
        self.assertEqual(tekst, "# Eerste brief.\n\nParys.\n\n## Een onderdeel\n\nzo begint het.\n")
        self.assertEqual((verslag["hoofdstukken"], verslag["onderkoppen"]), (1, 1))

    def test_regels_worden_alineas(self):
        self.assertEqual(schoon("Het was stil\nop de kade.\n\nAnne wachtte.\n"),
                         "Het was stil op de kade.\n\nAnne wachtte.\n")

    def test_paginanummers_verdwijnen(self):
        for nummer in ("12", "- 12 -", "— 12 —", "[12]", "  7  "):
            with self.subTest(nummer=nummer):
                self.assertEqual(schoon(f"Een zin.\n\n{nummer}\n\nNog een zin.\n"),
                                 "Een zin.\n\nNog een zin.\n")

    def test_jaartal_in_een_zin_blijft(self):
        self.assertEqual(schoon("Het was 1887\nen koud.\n"), "Het was 1887 en koud.\n")

    def test_afgebroken_woord_wordt_heel(self):
        tekst, verslag, woorden = opschonen("Hij liep lang-\nzaam weg.\n")
        self.assertEqual(tekst, "Hij liep langzaam weg.\n")
        self.assertEqual(woorden, ["langzaam"])
        self.assertEqual(verslag["afbrekingen"], 1)

    def test_samenstelling_houdt_streepje(self):
        self.assertEqual(schoon("Ze reisde naar Noord-\nHolland.\n"), "Ze reisde naar Noord-Holland.\n")

    def test_streepje_blijft_als_de_auteur_het_zo_schrijft(self):
        ruw = "De gouverneur-generaal kwam.\n\nToen zei de gouverneur-\ngeneraal niets.\n"
        self.assertEqual(schoon(ruw), "De gouverneur-generaal kwam.\n\nToen zei de gouverneur-generaal niets.\n")

    def test_keten_met_streepjes_blijft(self):
        self.assertEqual(schoon("Om-den-\nwille der grap.\n"), "Om-den-wille der grap.\n")

    def test_gedachtestreepje_blijft(self):
        self.assertEqual(schoon("Hij zweeg —\nen ging.\n"), "Hij zweeg — en ging.\n")

    def test_alinea_over_paginawissel(self):
        ruw = "De brief kwam\nniet, en zij\n\n\n14\n\n\nwachtte nog een dag.\n"
        self.assertEqual(schoon(ruw), "De brief kwam niet, en zij wachtte nog een dag.\n")

    def test_afbreking_over_paginawissel(self):
        ruw = "Het water ver-\n\n15\n\nroerde zich niet.\n"
        self.assertEqual(schoon(ruw), "Het water verroerde zich niet.\n")

    def test_afgeronde_alinea_blijft_los(self):
        self.assertEqual(schoon("Zij sliep.\n\nen de nacht viel.\n"), "Zij sliep.\n\nen de nacht viel.\n")

    def test_hoofdstukken_en_scenewissels(self):
        ruw = "HOOFDSTUK I\n\nBegin.\n\n* * *\n\nVerder.\n\nII.\n\nEinde.\n"
        self.assertEqual(schoon(ruw), "# HOOFDSTUK I\n\nBegin.\n\n***\n\nVerder.\n\n# II.\n\nEinde.\n")

    def test_eigen_hoofdstukpatroon(self):
        ruw = "Eerste deel\n\nTekst.\n"
        self.assertEqual(schoon(ruw, hoofdstukpatroon=r"^\w+ deel$"), "# Eerste deel\n\nTekst.\n")

    def test_kopregels_via_weg(self):
        ruw = "Een zin die\n\nDE STILLE KADE\n\n12\n\ndoorloopt.\n"
        self.assertEqual(schoon(ruw, weg=[r"^DE STILLE KADE$"]), "Een zin die doorloopt.\n")

    def test_aanhalingstekens_krullen(self):
        self.assertEqual(schoon("'Wie?' vroeg Anne. \"Nee,\" zei hij.\n"),
                         "‘Wie?’ vroeg Anne. “Nee,” zei hij.\n")

    def test_apostroffen(self):
        self.assertEqual(schoon("Het is Anne's brief, zei 'k, en 't regent.\n"),
                         "Het is Anne’s brief, zei ’k, en ’t regent.\n")

    def test_krullen_uit_te_zetten(self):
        self.assertEqual(schoon("'Ja.'\n", aanhalingstekens_krullen=False), "'Ja.'\n")

    def test_dubbel_streepje_wordt_gedachtestreep(self):
        self.assertEqual(schoon("--Haast je, Paul! zei ze.\n\nIn myn vak--ik ben makelaar.\n"),
                         "—Haast je, Paul! zei ze.\n\nIn myn vak—ik ben makelaar.\n")

    def test_los_streepje_wordt_gedachtestreep(self):
        self.assertEqual(schoon("- Ja, - zei hij – en zeide: kamperfoelie-struiken.\n"),
                         "— Ja, — zei hij — en zeide: kamperfoelie-struiken.\n")

    def test_los_streepje_voor_leesteken_wordt_gedachtestreep(self):
        self.assertEqual(schoon("hij heeft zich laten zakken -, de sneeuw.\n"),
                         "hij heeft zich laten zakken —, de sneeuw.\n")
        self.assertEqual(schoon("de stad hiet -. Hare zuster -; dan -! of -? en -: zo.\n"),
                         "de stad hiet —. Hare zuster —; dan —! of —? en —: zo.\n")
        self.assertEqual(schoon("acht- à tien, Noord-Holland, -1 graad.\n"),
                         "acht- à tien, Noord-Holland, -1 graad.\n")
        self.assertEqual(schoon("zakken -, de\n", streepjes=False), "zakken -, de\n")

    def test_streepjes_uit_te_zetten(self):
        self.assertEqual(schoon("a--b - c\n", streepjes=False), "a--b - c\n")

    def test_cursief_blijft(self):
        self.assertEqual(schoon("Ik zeg: _waarheid_.\n"), "Ik zeg: _waarheid_.\n")

    def test_onderkoppen(self):
        ruw = "Hoofdstuk I.\n\nI.\n\nBegin.\n\nII.\n\nVerder.\n"
        self.assertEqual(schoon(ruw, hoofdstukpatroon=r"^Hoofdstuk [IVXLC]+\.$", onderkoppatroon=r"^[IVXLC]+\.$"),
                         "# Hoofdstuk I.\n\n## I.\n\nBegin.\n\n## II.\n\nVerder.\n")

    def test_vers_blijft_in_regels(self):
        ruw = "Hij stond op\nen zong:\n\n     't Is zoeter hier\n         te loven...\n\nEn zweeg\nlang.\n"
        self.assertEqual(schoon(ruw), "Hij stond op en zong:\n\n> ’t Is zoeter hier\n> te loven...\n\nEn zweeg lang.\n")

    def test_ingesprongen_proza_wordt_citaat(self):
        lang = "dit is een lange regel proza die veel langer is dan een versregel ooit"
        ruw = f"Hij nam\nde pen\nen schreef:\n\n   {lang}\n   en nog wat.\n\nEinde.\n"
        self.assertEqual(schoon(ruw), f"Hij nam de pen en schreef:\n\n> {lang} en nog wat.\n\nEinde.\n")

    def test_alles_ingesprongen_telt_niet(self):
        self.assertEqual(schoon("  Een zin\n  loopt door.\n"), "Een zin loopt door.\n")

    def test_zacht_afbreekstreepje_uit_dbnl_wordt_heel(self):
        tekst, verslag, woorden = opschonen("Hij kende zijn ken\u00adnissen.\n",
                                            {"dbnl": "eman001nage01"})
        self.assertEqual(tekst, "Hij kende zijn kennissen.\n")
        self.assertEqual(woorden, ["kennissen"])
        self.assertEqual(verslag["afbrekingen"], 1)

    def test_zacht_afbreekstreepje_in_samenstelling_behoudt_streepje(self):
        ruw = "De gouverneur-generaal kwam.\n\nToen zei de gouverneur\u00adgeneraal niets.\n"
        tekst, verslag, woorden = opschonen(ruw, {"dbnl": "eman001nage01"})
        self.assertEqual(tekst, "De gouverneur-generaal kwam.\n\n"
                                "Toen zei de gouverneur-generaal niets.\n")
        self.assertEqual(verslag["streepjes behouden"], 1)
        self.assertEqual(woorden, [])

    def test_dichtbundel_uit_dbnl_houdt_zijn_regels(self):
        lang = "een versregel die veel langer is dan zestig tekens, zoals in een vrij vers"
        ruw = f"# I\n\n    Een nieuwe lente\n    en een nieuw geluid:\n\n    {lang}\n    en nog een.\n"
        self.assertEqual(schoon(ruw, dbnl="gort004mei_01"),
                         f"# I\n\n> Een nieuwe lente\n> en een nieuw geluid:\n\n> {lang}\n> en nog een.\n")

    def test_windows_regeleinden_en_formfeed(self):
        self.assertEqual(schoon("Een\r\nzin.\f2\fNieuw.\r\n"), "Een zin.\n\nNieuw.\n")

    def test_replica_en_regieaanwijzing_blijven_los(self):
        ruw = ("Een zin loopt\n"
               "@Kniertje: Jan, 'k heb je nog eens\n"
               "willen zien.\n"
               "(Kniertje komt binnen; Jan staat bij het raam.)\n"
               "De volgende alinea.\n")
        self.assertEqual(schoon(ruw),
                         "Een zin loopt\n\n"
                         "@Kniertje: Jan, ’k heb je nog eens willen zien.\n\n"
                         "(Kniertje komt binnen; Jan staat bij het raam.)\n\n"
                         "De volgende alinea.\n")

    def test_replica_met_lege_regel_blijft_ongemoeid(self):
        ruw = "@Jan: Kom hier. (Hij wacht.)\n\n@Kniertje: Ik kom.\n"
        self.assertEqual(schoon(ruw), ruw)


    def test_kader_wordt_gewone_regels(self):
        ruw = ("   ____________________________\n"
               "   |                          |\n"
               "   |         LAST & Co        |\n"
               "   |                          |\n"
               "   |       MAKELAARS IN KOFFI |\n"
               "   |__________________________|\n\n"
               "Een.\n\nTwee.\n\nDrie.\n\nVier.\n\nVijf.\n\nZes.\n\nZeven.\n")
        self.assertEqual(schoon(ruw), "> LAST & Co\n> MAKELAARS IN KOFFI\n\n"
                                      "Een.\n\nTwee.\n\nDrie.\n\nVier.\n\nVijf.\n\nZes.\n\nZeven.\n")

    def test_schrap_haalt_alineas_voor_de_eerste_kop_weg(self):
        ruw = "   TITEL\n\nGeschreven door\n\n# Eerste hoofdstuk\n\nTITEL\n\nTekst.\n\nNog een.\n"
        tekst, verslag, _ = opschonen(ruw, {"schrap": [r"TITEL", r"Geschreven door"]})
        self.assertEqual(tekst, "# Eerste hoofdstuk\n\nTITEL\n\nTekst.\n\nNog een.\n")
        self.assertEqual(verslag["geschrapt"], 2)

    def test_schrap_patroon_niet_gevonden(self):
        with self.assertRaises(ValueError):
            schoon("Een zin.\n", schrap=[r"ontbreekt"])
        with self.assertRaises(ValueError):
            schoon("# Kop\n\nTITEL\n", schrap=[r"TITEL"])

    def test_vanaf_en_tot_knippen_voor_en_nawerk(self):
        ruw = "VOORWERK\n\nDE TITEL\n\nTekst.\n\nNOOT.\n\nNAWERK.\n"
        tekst, _, _ = opschonen(ruw, {"vanaf": r"DE TITEL\n\nTekst\.", "tot": r"NOOT\."})
        self.assertEqual(tekst, "DE TITEL\n\nTekst.\n")

    def test_vanaf_of_tot_niet_gevonden(self):
        with self.assertRaises(ValueError):
            schoon("Tekst.\n", vanaf=r"ontbreekt")
        with self.assertRaises(ValueError):
            schoon("Tekst.\n", tot=r"ontbreekt")

    def test_vervangen(self):
        self.assertEqual(schoon("# Historie. [Eerste deel]\n\nTekst.\n",
                                vervangen=[["Historie. [Eerste deel]", "Historie."]]),
                         "# Historie.\n\nTekst.\n")

    def test_vervangen_werkt_op_de_opgemaakte_tekst(self):
        self.assertEqual(schoon('Hij zei "ja".\n', vervangen=[["“ja”", "“nee”"]]),
                         "Hij zei “nee”.\n")

    def test_vervangen_tekst_niet_gevonden(self):
        with self.assertRaises(ValueError):
            schoon("Tekst.\n", vervangen=[["ontbreekt", "iets"]])

    def test_vervangen_verkeerde_vorm(self):
        with self.assertRaises(ValueError):
            schoon("Tekst.\n", vervangen=[["alleen één"]])

    def test_toneel_uit_gutenberg(self):
        ruw = ("EERSTE BEDRIJF.\n\nEen kamer. Middag.\n\nEERSTE TOONEEL.\n\nAnna. Piet.\n\n"
               "ANNA (kijkt op). Dag Piet!\n\nPIET... Dag.\n\nDE BODE, ANNA. Hallo.\n")
        self.assertEqual(
            schoon(ruw, toneel=True),
            "# Eerste bedrijf\n\n(Een kamer. Middag.)\n\n## Eerste tooneel\n\n(Anna. Piet.)\n\n"
            "@Anna: (kijkt op) Dag Piet!\n\n@Piet: ... Dag.\n\n@De bode, Anna: Hallo.\n")

    def test_toneel_alleen_met_instelling(self):
        self.assertNotIn("@", schoon("ANNA. Dag Piet!\n"))


if __name__ == "__main__":
    unittest.main()
