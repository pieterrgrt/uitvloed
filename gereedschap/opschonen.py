"""Schoont een ruwe brontekst op tot een tekst die het Typst-sjabloon kan zetten.

Gebruik: python3 gereedschap/opschonen.py boeken/<titel> [--opnieuw]

Leest `bron.txt` (en `boek.json` voor instellingen) en schrijft `tekst.txt`.
Daarna is `tekst.txt` de tekst waarin je corrigeert; het script overschrijft hem
alleen met --opnieuw, zodat je correcties niet verloren gaan.

Wat het doet:
- paginanummers en losse koppen/voetregels verdwijnen;
- alinea's vóór de eerste `# `-kop die bij `schrap` passen verdwijnen (bijv. een titelpagina);
- alles vóór `vanaf` en vanaf `tot` (reguliere expressies in boek.json) verdwijnt:
  voorwerk met een herhaalde titel of nawerk van de bewerker;
- een tekenkader van `|` en `___` wordt gewone tekst;
- woorden die aan het eind van een regel zijn afgebroken worden weer heel, behalve als
  ze elders in de tekst met streepje staan (gouverneur-generaal) en nergens zonder,
  of als het al een keten met streepjes is (om-den-wille);
- regels binnen een alinea worden aan elkaar gezet;
- alinea's die door een paginawissel in tweeën zijn geknipt worden weer één;
- rechte aanhalingstekens worden gekrulde (' → ‘ ’, " → “ ”);
- een dubbel streepje (--, zo schrijven Gutenberg-teksten een gedachtestreep) wordt —,
  net als een los streepje tussen spaties en een los streepje vóór een leesteken
  (zo schrijft DBNL het);
- ingesprongen blokken worden citaten (`> `); zijn alle regels kort, dan is het een vers
  en blijven de regels onder elkaar staan (uit DBNL blijven ze dat altijd, want daar
  geeft de bron zelf aan wat een vers is, ook in een dichtbundel);
- hoofdstukkoppen krijgen een `# ` ervoor (een regel die al met `# ` of `## ` begint,
  zoals uit DBNL, blijft een kop), onderkoppen (`onderkoppatroon`) een `## `,
  scènewissels worden `***`;
- een replica (`@Naam: tekst`) en een losse regieaanwijzing (`( … )`) blijven eigen
  alinea's en worden niet met de vorige alinea samengevoegd.

Cursief als _woord_ (zoals in Gutenberg-teksten) blijft staan: het sjabloon zet het cursief.

Het resultaat bestaat uit alinea's gescheiden door één witregel.
"""

import json
import re
import sys
from collections import Counter
from pathlib import Path

# Een regel met alleen een paginanummer: "12", "- 12 -", "— 12 —", "[12]", "p. 12".
PAGINANUMMER = re.compile(r"^\s*(?:[-–—\[(]\s*)?(?:p\.\s*)?\d{1,4}(?:\s*[-–—\])])?\s*$")
# Een scènewissel: alleen sterretjes, streepjes of punten.
SCENEWISSEL = re.compile(r"^\s*(?:[*⁂]\s*){1,5}$|^\s*(?:[-–—.·]\s*){3,}$")
# Standaard hoofdstukkoppen: "HOOFDSTUK III", "Hoofdstuk 3", "III.", "3."
HOOFDSTUK_STANDAARD = r"^(?:HOOFDSTUK|Hoofdstuk)\s+[\wIVXLC]+\.?$|^[IVXLC]{1,7}\.?$|^\d{1,3}\.$"
# Tekens waarmee een alinea mag eindigen; eindigt ze anders, dan loopt ze waarschijnlijk door.
EINDTEKENS = ".!?…:;\"'»”’)]*"
INSPRINGING = " \t\xa0"
VERSREGEL = 60  # ingesprongen regels die allemaal korter zijn, zijn een vers
AFBREEKSTREEPJE = re.compile(r"(\w)[-¬\u00ad]$")  # gewoon, ¬ of zacht afbreekstreepje
LOS_STREEPJE = re.compile(r"(?<!\S)[-–](?=\s|$|[,;:.!?])")  # een los streepje vóór spatie, eind of leesteken is een gedachtestreep
# Na deze tekens (of aan het begin) opent een aanhalingsteken; anders sluit het.
OPENT_NA = " \t\n([—–-"
# Weggevallen letters aan het begin van een woord: 't, 'k, 's, 'n, 'm, 'r, 'ns.
AFKAPPING = re.compile(r"'(?=(?:t|k|s|n|m|r|ns)\b)")


# Toneel zoals Gutenberg het zet: "KNIERTJE (regie). tekst", "DAANTJE... tekst", "EERSTE BEDRIJF.",
# "TWEEDE TOONEEL." en daaronder de optredende personen ("Cobus. Clémentine.").
HOOFDLETTERS = "A-ZÀ-ÖØ-Þ"
BEDRIJFSKOP = re.compile(rf"^([{HOOFDLETTERS} ]+) (BEDRIJF|TOONEEL)\.$")
SPREKER = re.compile(rf"^([{HOOFDLETTERS}][{HOOFDLETTERS}’, ]*[{HOOFDLETTERS}])(?:\s*(\([^()]*\)))?(\.{{3}}|\.|:)?(?:\s+(.*))?$", re.S)


def toneel_omzetten(alineas, verslag):
    """Zet Gutenberg-toneel om naar `@Naam: tekst`, `# Bedrijf`, `## Toneel` en regieaanwijzingen."""
    uit, na_kop = [], False
    for soort, t in alineas:
        kop = BEDRIJFSKOP.match(t) if soort == "tekst" else None
        if kop:
            uit.append(("kop" if kop.group(2) == "BEDRIJF" else "onderkop", t[:-1].capitalize()))
            verslag["bedrijven en tonelen"] += 1
            na_kop = True
            continue
        spreker = SPREKER.match(t) if soort == "tekst" else None
        if spreker and (spreker.group(2) or spreker.group(3)) and not t.startswith("DRAMATIS"):
            naam, regie, punt, tekst = spreker.groups()
            tekst = ((regie + " ") if regie else "") + (("... " if punt == "..." else "") + (tekst or "")).strip()
            uit.append(("replica", f"@{", ".join(n.strip().capitalize() for n in naam.split(","))}: {tekst.strip()}"))
            verslag["replieken"] += 1
        elif soort == "tekst" and na_kop and not t.startswith("("):
            # Decor of optredende personen direct onder een kop: een regieaanwijzing.
            uit.append(("regie", f"({t})"))
            verslag["regieaanwijzingen"] += 1
        else:
            uit.append((soort, t))
        na_kop = False
    return uit


def lees_instellingen(map_):
    pad = map_ / "boek.json"
    return json.loads(pad.read_text("utf-8")) if pad.exists() else {}


def krul(tekst):
    """Vervangt rechte aanhalingstekens door gekrulde."""
    tekst = AFKAPPING.sub("’", tekst)
    uit = []
    for i, teken in enumerate(tekst):
        if teken in "'\"":
            opent = i == 0 or tekst[i - 1] in OPENT_NA
            teken = {"'": "‘’", '"': "“”"}[teken][0 if opent else 1]
        uit.append(teken)
    return "".join(uit)


def opschonen(ruw, instellingen=None):
    """Geeft (tekst, verslag) terug: de schone tekst en tellingen van wat er veranderde."""
    instellingen = instellingen or {}
    hoofdstuk = re.compile(instellingen.get("hoofdstukpatroon", HOOFDSTUK_STANDAARD))
    onderkop = re.compile(instellingen["onderkoppatroon"]) if instellingen.get("onderkoppatroon") else None
    weg = [re.compile(p) for p in instellingen.get("weg", [])]
    schrap = [re.compile(p) for p in instellingen.get("schrap", [])]
    uit_dbnl = "dbnl" in instellingen
    verslag = Counter()
    heelgemaakt = []

    tekst = ruw.replace("\r\n", "\n").replace("\r", "\n").replace("\f", "\n\n").replace("﻿", "")
    for sleutel, snij in (("vanaf", lambda t, m: t[m.start():]), ("tot", lambda t, m: t[:m.start()])):
        if patroon := instellingen.get(sleutel):
            m = re.search(patroon, tekst)
            if not m:
                raise ValueError(f"'{sleutel}' in boek.json past nergens in bron.txt: {patroon!r}")
            tekst = snij(tekst, m)
    regels = [r.rstrip() for r in tekst.split("\n")]

    # Hoe schrijft de auteur het binnen een regel? Zo weten we of een afgebroken
    # samenstelling haar streepje houdt (gouverneur-generaal) of heel wordt.
    met_streepje, zonder = set(), set()
    for r in regels:
        r = r.lower()
        met_streepje.update(re.findall(r"(?<![\w-])(\w+-\w+)(?![\w-])", r))
        zonder.update(re.findall(r"\w+", r))

    # Hetzelfde voor een zacht afbreekstreepje midden in een regel (uit DBNL).
    def streepje_blijft(voor, na, keten=False):
        """Houdt de afbreking het streepje (`voor-na`) of wordt het woord heel?"""
        return keten or (f"{voor}-{na}".lower() in met_streepje and (voor + na).lower() not in zonder)

    def heel_afbrekingen(regel):
        """Vervangt elk `voor\u00adna` in een regel door `voor-na` of `voor+na`."""
        def vervang(m):
            voor, na = m.group(1), m.group(2)
            if streepje_blijft(voor, na, bool(re.search(r"\w-\w+-$", regel[:m.end(1)] + "-"))):
                verslag["streepjes behouden"] += 1
                return f"{voor}-{na}"
            heelgemaakt.append(voor + na)
            verslag["afbrekingen"] += 1
            return voor + na
        return re.sub(r"(\w+)\u00ad(\w+)", vervang, regel)

    # Kop- en voetregels die op bijna elke pagina terugkomen (de titel, de auteur) staan
    # vaak tussen een witregel en een paginanummer. Ze worden alleen weggehaald als ze
    # in `weg` staan; automatisch raden is te riskant voor een roman met refreinen.
    schoon = []
    for r in regels:
        if PAGINANUMMER.match(r):
            verslag["paginanummers"] += 1
            schoon.append("")
        elif any(p.search(r) for p in weg):
            verslag["kopregels"] += 1
            schoon.append("")
        else:
            schoon.append(heel_afbrekingen(r) if uit_dbnl else r)

    # Regels groeperen tot blokken (gescheiden door één of meer witregels).
    # Een regel die met @ begint is een eigen replica; die wordt niet bij de vorige
    # alinea geplakt. Een losse regieaanwijzing midden in toneel krijgt ook een eigen blok.
    blokken, huidig = [], []
    for r in schoon:
        if r.strip():
            kaal = r.lstrip()
            vorige_start = huidig[0].lstrip() if huidig else ""
            vorige_richting = vorige_start.startswith("(") and vorige_start.rstrip().endswith(")")
            nieuwe_richting = kaal.startswith("(") and kaal.rstrip().endswith(")")
            if huidig and (kaal.startswith("@") or
                           (vorige_start.startswith(("@", "(")) and nieuwe_richting) or
                           vorige_richting):
                blokken.append(huidig)
                huidig = []
            huidig.append(r)
        elif huidig:
            blokken.append(huidig)
            huidig = []
    if huidig:
        blokken.append(huidig)

    def plak(links, rechts):
        """Plakt twee stukken tekst; heelt een afgebroken woord op de naad."""
        if AFBREEKSTREEPJE.search(links):
            if rechts[:1].islower():
                voor, na = re.search(r"\w+$", links[:-1]).group(), re.match(r"\w*", rechts).group()
                keten = re.search(r"\w-\w+-$", links)  # om-den-wille, flauwe-berichten-schryvers
                if links.endswith("-") and streepje_blijft(voor, na, bool(keten)):
                    verslag["streepjes behouden"] += 1
                    return links + rechts
                heelgemaakt.append(voor + na)
                verslag["afbrekingen"] += 1
                return links[:-1] + rechts
            if links.endswith("-") and rechts[:1].isupper():
                return links + rechts  # samenstelling als Noord-Holland: streepje blijft
        return links + " " + rechts

    # Ingesprongen blokken zijn verzen of citaten (zo staan ze in Gutenberg-teksten), tenzij
    # bijna alles inspringt: dan zegt inspringen niets. Uit DBNL springt alleen in wat de bron
    # als vers of citaat aangeeft (ophalen.py); daar klopt het ook als alles inspringt.
    gevuld = [r for blok in blokken for r in blok]
    inspringen_telt = instellingen.get("citaten", True) and \
        (uit_dbnl or sum(r[:1] in INSPRINGING for r in gevuld) < 0.5 * len(gevuld))

    def zonder_kader(regels):
        """Herken een tekenkader (`|` en `___`) en geeft de regels erbinnen terug."""
        if len(regels) < 3:
            return None
        rand = re.compile(r"[_|]+")
        if not all(rand.fullmatch(r) or re.fullmatch(r"\|.*\|", r) for r in regels):
            return None
        if not any(rand.fullmatch(r) for r in regels):
            return None
        inhoud = []
        for r in regels:
            if rand.fullmatch(r):
                continue
            binnen = r[1:-1].strip()
            if binnen:
                inhoud.append(binnen)
        return inhoud or None

    def opmaak(zin):
        zin = re.sub(r"[ \t\xa0]+", " ", zin)
        if instellingen.get("streepjes", True):
            zin = zin.replace("--", "—")
            zin = LOS_STREEPJE.sub("—", zin)
        if instellingen.get("aanhalingstekens_krullen", True):
            zin = krul(zin)
        return zin

    alineas = []  # lijst van (soort, tekst): soort is "kop", "onderkop", "wissel", "citaat",
                  # "replica", "regie" of "tekst"
    for blok in blokken:
        ingesprongen = inspringen_telt and all(r[:1] in INSPRINGING for r in blok)
        blok = [r.strip() for r in blok]
        if blok[0].startswith("@") or (not ingesprongen and blok[0].startswith("(")
                                       and blok[-1].endswith(")")):
            # Replica of losse regieaanwijzing: eigen alinea, niet samenvoegen met de vorige.
            zin = blok[0]
            for r in blok[1:]:
                zin = plak(zin, r)
            alineas.append(("replica" if blok[0].startswith("@") else "regie", opmaak(zin)))
            continue
        kader = zonder_kader(blok)
        if kader is not None:
            blok = kader
            verslag["kaders"] += 1
        if len(blok) == 1 and re.match(r"#{1,2} \S", blok[0]):
            # Een kop die de bron al aangeeft (ophalen.py uit DBNL-XML).
            soort = "kop" if blok[0].startswith("# ") else "onderkop"
            alineas.append((soort, opmaak(blok[0].split(" ", 1)[1])))
            continue
        if len(blok) == 1 and hoofdstuk.match(blok[0]):
            alineas.append(("kop", blok[0]))
            continue
        if len(blok) == 1 and onderkop and onderkop.match(blok[0]):
            alineas.append(("onderkop", blok[0]))
            continue
        if len(blok) == 1 and SCENEWISSEL.match(blok[0]):
            alineas.append(("wissel", "***"))
            continue
        if ingesprongen and len(blok) > 1 and (uit_dbnl or max(map(len, blok)) <= VERSREGEL):
            # Een vers: de regels blijven onder elkaar staan.
            alineas.append(("citaat", "\n".join("> " + opmaak(r) for r in blok)))
            verslag["verzen"] += 1
            continue
        zin = blok[0]
        for r in blok[1:]:
            zin = plak(zin, r)
        zin = opmaak(zin)
        if ingesprongen:
            alineas.append(("citaat", "> " + zin))
            verslag["citaten"] += 1
            continue
        # Een alinea die midden in een zin stopt, loopt door na de paginawissel.
        vorige = alineas[-1] if alineas else None
        if (vorige and vorige[0] == "tekst" and zin[:1].islower()
                and not vorige[1].endswith(tuple(EINDTEKENS))):
            alineas[-1] = ("tekst", plak(vorige[1], zin))
            verslag["alineas samengevoegd"] += 1
        else:
            alineas.append(("tekst", zin))

    if instellingen.get("toneel"):
        alineas = toneel_omzetten(alineas, verslag)
    uit = []
    for soort, t in alineas:
        if soort == "kop":
            verslag["hoofdstukken"] += 1
            uit.append("# " + t)
        elif soort == "citaat":
            uit.append(t)
        elif soort == "onderkop":
            verslag["onderkoppen"] += 1
            uit.append("## " + t)
        else:
            uit.append(t)
    verslag["alineas"] = sum(1 for s, _ in alineas if s == "tekst")
    if schrap:
        einde = next((i for i, alinea in enumerate(uit) if alinea.startswith("# ")), len(uit))
        gebruikt = [0] * len(schrap)
        over, geschrapt = [], 0
        for i, alinea in enumerate(uit):
            if i < einde:
                zonder = "\n".join(r[2:] if r.startswith("> ") else r for r in alinea.split("\n"))
                passend = [j for j, patroon in enumerate(schrap) if patroon.fullmatch(zonder)]
                if passend:
                    for j in passend:
                        gebruikt[j] += 1
                    geschrapt += 1
                    continue
            over.append(alinea)
        for j, patroon in enumerate(schrap):
            if gebruikt[j] == 0:
                raise ValueError(f"geen alinea vóór de eerste #-kop past bij patroon uit 'schrap': {patroon.pattern!r}")
        verslag["geschrapt"] += geschrapt
        uit = over
    tekst = "\n\n".join(uit) + "\n"
    for paar in instellingen.get("vervangen", []):
        if not (isinstance(paar, list) and len(paar) == 2 and all(isinstance(deel, str) for deel in paar)):
            raise ValueError("'vervangen' in boek.json: elk item moet [\"oud\", \"nieuw\"] zijn")
        oud, nieuw = paar
        aantal = tekst.count(oud)
        if aantal == 0:
            raise ValueError(f"deze tekst uit 'vervangen' staat niet in tekst.txt: {oud!r}")
        tekst = tekst.replace(oud, nieuw)
        verslag["vervangen"] += aantal
    return tekst, verslag, heelgemaakt


def main(argv):
    mappen = [a for a in argv[1:] if a != "--opnieuw"]
    if len(mappen) != 1:
        sys.exit("Gebruik: python3 gereedschap/opschonen.py boeken/<titel> [--opnieuw]")
    map_ = Path(mappen[0])
    bron = map_ / "bron.txt"
    if not bron.exists():
        sys.exit(f"{bron} bestaat niet: zet de ruwe tekst daar neer.")
    if (map_ / "tekst.txt").exists() and "--opnieuw" not in argv:
        sys.exit(f"{map_ / 'tekst.txt'} bestaat al en bevat misschien correcties. "
                 "Gebruik --opnieuw om hem te overschrijven.")
    try:
        tekst, verslag, heelgemaakt = opschonen(bron.read_text("utf-8"), lees_instellingen(map_))
    except ValueError as fout:
        sys.exit(f"{map_}: {fout}.")
    (map_ / "tekst.txt").write_text(tekst, "utf-8")
    print(f"{map_ / 'tekst.txt'} geschreven.")
    for sleutel in ("hoofdstukken", "onderkoppen", "alineas", "paginanummers", "kopregels", "kaders", "geschrapt",
                    "afbrekingen", "streepjes behouden", "verzen", "citaten", "alineas samengevoegd", "vervangen"):
        print(f"  {sleutel:22} {verslag[sleutel]}")
    if heelgemaakt:
        # Controleer deze lijst: "zee-en" hoort bijvoorbeeld niet "zeeen" te worden.
        (map_ / "afbrekingen.txt").write_text("\n".join(heelgemaakt) + "\n", "utf-8")
        print(f"  heelgemaakte woorden staan in {map_ / 'afbrekingen.txt'}")


if __name__ == "__main__":
    main(sys.argv)
