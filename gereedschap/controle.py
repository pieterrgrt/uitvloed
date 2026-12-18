"""Controleert een gezet boek voordat het naar de drukker gaat.

Gebruik: python3 gereedschap/controle.py boeken/<titel>

Draai eerst gereedschap/bouw.py. Het script kijkt naar:
- rechten:     is de auteur langer dan 70 jaar dood (`sterfjaar` in boek.json),
               of staat er in `rechtenvrij` waarom het boek gedrukt mag worden;
- binnenwerk:  elke pagina 105 × 148 mm, paginatal een veelvoud van vier, en
               gelijk aan `paginas` in uit/gegevens.json als dat bestaat;
- omslag:      één pagina, zo groot als achterkant + rug + voorkant met 3 mm afloop,
               en de rug past bij het paginatal van het binnenwerk;
- lettertypes: alle lettertypes in beide PDF's ingebed;
- tekst.txt:   wat het opschonen kan hebben laten staan (paginanummers, rechte
               aanhalingstekens, zachte afbreekstreepjes) en alinea's met een
               oneven aantal _ (cursief dat niet sluit). Aantekeningen van wie de tekst
               digitaliseerde zijn een fout: die zijn niet van de auteur.
               Ook waarschijnlijke zetfouten (zie `verdacht()`); met `--rapport`
               komen alle plekken in uit/nalezen.txt met regelnummer.

Fouten (✗) houden het boek tegen; waarschuwingen (!) zijn om na te kijken.
Komt er een fout uit, dan eindigt het script met code 1.
Een geslaagde controle vervangt de proefdruk niet.
"""

import collections
import datetime
import json
import re
import sys
from pathlib import Path

from pypdf import PdfReader

from bouw import gegevens, rugdikte

MM = 72 / 25.4  # PDF-punten per millimeter
BREEDTE, HOOGTE, AFLOOP = 105, 148, 3  # zoals in sjablonen/uitvloed.typ
VEELVOUD = 4  # binnenwerk.typ vult aan tot een veelvoud van vier
SPELING = 0.3  # mm


# Sporen van de digitaliseerder: initialen aan het eind van een toevoeging tussen haakjes,
# een opengelaten bladzijnummer, of de naam van de bron.
DIGITALISEERDER = re.compile(r"\([^()]*\bM\.\s?D\.\)|\[xxx\]|Transcriber['’]s note|Project Gutenberg", re.I)

# Afkortingen waarop een punt geen zinseinde is (zonder punt, kleine letters).
AFKORTINGEN = {
    "afd", "art", "bijv", "blz", "bv", "byv", "ca", "dhr", "dr", "dwz", "ed", "enz", "etc",
    "fig", "hs", "ind", "jr", "mevr", "mr", "ned", "nederl", "nl", "no", "nr", "p", "pp",
    "prof", "resp", "sr", "st", "t.w", "t.a.v", "uitg", "vgl", "vlgg", "vs", "zgn", "zg",
}

# Woorden die met ‘ beginnen maar eigenlijk een apostrof zijn (’t, ’s, oude spelling).
CONTRACTIES = {"t", "s", "n", "m", "k", "d", "r", "et", "es", "en", "nen",
               "tgeen", "tzelfde", "tzy", "twelk", "savends", "slands"}

SOORTEN = (
    "herhaalde letters",
    "hoofdletter na komma",
    "punt en kleine letter",
    "spatie voor leesteken",
    "dubbel leesteken",
    "aanhalingsteken sluit niet",
    "los streepje aan woord",
    "rn voor m",
    "replica zonder naam",
)


def is_toneel(alinea):
    """Een replica (@Naam: …) of losse regieaanwijzing ((…))."""
    kaal = alinea.strip()
    return kaal.startswith("@") or (kaal.startswith("(") and kaal.endswith(")"))


def regelnummer(inhoud, positie):
    return inhoud.count("\n", 0, positie) + 1


def fragment(inhoud, begin, eind, extra=25):
    """Kort stukje tekst rond een plek, op één regel."""
    stuk = inhoud[max(0, begin - extra):min(len(inhoud), eind + extra)]
    return re.sub(r"\s+", " ", stuk).strip()


def contractie(alinea, i):
    """Staat er na een ‘ een apostrofwoord zoals ‘t of ‘tgeen?"""
    nxt = alinea[i + 1] if i + 1 < len(alinea) else ""
    if nxt.isdigit():
        return True
    woord = re.match(r"[A-Za-z]+", alinea[i + 1:])
    return bool(woord) and woord.group().lower() in CONTRACTIES


def tel_aanhalingstekens(alinea, zonder_contracties=False):
    """Openingen en sluitingen van ‘…’, zonder apostroffen zoals ’t, zoo’n en Max’."""
    diepte = openingen = sluitingen = 0
    for i, teken in enumerate(alinea):
        if teken == "‘":
            if zonder_contracties and contractie(alinea, i):
                continue
            openingen += 1
            diepte += 1
        elif teken == "’":
            nxt = alinea[i + 1] if i + 1 < len(alinea) else ""
            if nxt.isalpha():  # zoo’n, ’t, da’s
                continue
            if diepte > 0:
                sluitingen += 1
                diepte -= 1
            # anders een apostrof aan het eind (Max’)
    return openingen, sluitingen


def verdacht(inhoud):
    """Waarschijnlijke zetfouten: (regelnummer, soort, fragment), op volgorde van regel."""
    uit = []
    # Drie dezelfde letters, of twee dubbele medeklinkers na elkaar (russtte).
    # Woorden die op een reeks dezelfde letters eindigen (III, brrr) slaan we over.
    for m in re.finditer(r"[A-Za-zÀ-ÿ]+", inhoud):
        woord = m.group()
        if re.fullmatch(r"[IVXLCDM]+", woord):  # Romeinse getallen
            continue
        plek = None
        for t in re.finditer(r"([A-Za-zÀ-ÿ])\1\1", woord):
            if t.end() < len(woord):
                plek = plek if plek is not None else m.start() + t.start()
        t = re.search(r"([bcdfghjklmnpqrstvwxz])\1([bcdfghjklmnpqrstvwxz])\2", woord, re.I)
        if t and plek is None:
            plek = m.start() + t.start()
        if plek is not None:
            uit.append((regelnummer(inhoud, plek), "herhaalde letters", woord))

    # Komma gevolgd door een hoofdletterwoord dat elders vrijwel altijd een zin begint.
    hoofdletters = collections.defaultdict(lambda: [0, 0])
    for m in re.finditer(r"[A-ZÀ-ÖØ-Þ][a-zà-ÿ]+", inhoud):
        j = m.start() - 1
        while j >= 0 and inhoud[j] in " \t\n":
            j -= 1
        k = j
        while k >= 0 and inhoud[k] in "’\"'»)]":
            k -= 1
        voor = inhoud[k] if k >= 0 else "\n"
        hoofdletters[m.group()][0] += 1
        if k < 0 or voor in "\n.!?…:;—–-‘«»\"":
            hoofdletters[m.group()][1] += 1
    for m in re.finditer(r",[ \t]+([A-ZÀ-ÖØ-Þ][a-zà-ÿ]+)", inhoud):
        woord = m.group(1)
        totaal, vooraan = hoofdletters[woord]
        if totaal >= 3 and vooraan / totaal >= 0.85:
            uit.append((regelnummer(inhoud, m.start()), "hoofdletter na komma",
                        fragment(inhoud, m.start(), m.end(), 15)))

    # Punt gevolgd door een kleine letter, niet na een afkorting of ...
    def token_voor(tekst, i):
        j = i
        while j > 0 and (tekst[j - 1].isalpha() or tekst[j - 1] == "."):
            j -= 1
        return tekst[j:i]

    for m in re.finditer(r"(?<!\.)\.[ \t]+([a-zà-ÿ])", inhoud):
        token = token_voor(inhoud, m.start()).lower()
        if not token or token in AFKORTINGEN or all(len(deel) <= 1 for deel in token.split(".")):
            continue
        uit.append((regelnummer(inhoud, m.start()), "punt en kleine letter",
                    fragment(inhoud, m.start(), m.end(), 15)))

    # Plekken van replicas en regieaanwijzingen: daarin gelden sommige controles niet.
    toneel = []
    positie = 0
    for alinea in inhoud.split("\n\n"):
        if is_toneel(alinea):
            toneel.append((positie, positie + len(alinea)))
        positie += len(alinea) + 2

    # Spatie vóór los leesteken (niet vóór ...).
    for m in re.finditer(r"[ \t]+([,.;:!?])", inhoud):
        if any(begin <= m.start() < eind for begin, eind in toneel):
            continue
        if m.group(1) == "." and m.end() < len(inhoud) and inhoud[m.end()] == ".":
            continue
        uit.append((regelnummer(inhoud, m.start()), "spatie voor leesteken",
                    fragment(inhoud, m.start(), m.end(), 15)))

    # Dubbele leestekens (,, of ,.); ellipsis en ?! tellen niet.
    for m in re.finditer(r"[,.;:!?]{2,}", inhoud):
        reeks = m.group()
        if ".." in reeks or reeks in ("?!", "!?", ".,"):
            continue
        uit.append((regelnummer(inhoud, m.start()), "dubbel leesteken",
                    fragment(inhoud, m.start(), m.end(), 15)))

    # Alinea met ongelijke aantallen ‘ en ’.
    positie = 0
    for alinea in inhoud.split("\n\n"):
        if not is_toneel(alinea):
            openingen, sluitingen = tel_aanhalingstekens(alinea)
            if openingen != sluitingen:
                zonder = tel_aanhalingstekens(alinea, zonder_contracties=True)
                if zonder[0] != zonder[1]:
                    uit.append((regelnummer(inhoud, positie), "aanhalingsteken sluit niet",
                                fragment(alinea, 0, min(len(alinea), 45), 0)))
        positie += len(alinea) + 2

    # Los streepje dat aan een woord vastzit (zagen -muren).
    for m in re.finditer(r"(?:^|\s)-([A-Za-zÀ-ÿ]\w*)", inhoud):
        ervoor = inhoud[max(0, m.start() - 15):m.start()].split()
        if ervoor and ervoor[-1].lower() in ("en", "of", "noch", "tot", "als", "dan", "à", "a"):
            continue
        uit.append((regelnummer(inhoud, m.start() + 1), "los streepje aan woord",
                    fragment(inhoud, m.start(), m.end(), 15)))

    # Woord dat één keer voorkomt en door rn → m een veelvoorkomend woord wordt.
    woorden = list(re.finditer(r"[A-Za-zÀ-ÿ]+", inhoud))
    telling = collections.Counter(m.group().lower() for m in woorden)
    for m in woorden:
        woord = m.group().lower()
        if telling[woord] == 1 and "rn" in woord:
            met_m = woord.replace("rn", "m")
            if telling[met_m] >= 5:
                uit.append((regelnummer(inhoud, m.start()), "rn voor m", f"{woord} ({met_m})"))

    # Een replica begint met @Naam: ; ontbreekt ": " op de eerste regel, dan is er geen naam.
    for m in re.finditer(r"(?m)^[ \t]*@", inhoud):
        eind = inhoud.find("\n", m.start())
        regel = inhoud[m.start():eind if eind != -1 else len(inhoud)]
        if ": " not in regel[regel.index("@"):]:
            uit.append((regelnummer(inhoud, m.start()), "replica zonder naam",
                        fragment(inhoud, m.start(), m.start() + len(regel), 15)))

    uit.sort(key=lambda x: (x[0], SOORTEN.index(x[1])))
    return uit


def schrijf_nalezen(map_, inhoud):
    """Alle verdachte plekken met regelnummer naar uit/nalezen.txt."""
    pad = map_ / "uit" / "nalezen.txt"
    pad.parent.mkdir(parents=True, exist_ok=True)
    plekken = verdacht(inhoud)
    regels = [f"{regel}: {soort} — {stuk}" for regel, soort, stuk in plekken]
    pad.write_text("\n".join(regels) + ("\n" if regels else ""), "utf-8")
    return pad


def fout(melding):
    return ("✗", melding)


def waarschuwing(melding):
    return ("!", melding)


def goed(melding):
    return ("✓", melding)


def rechten(boek, jaar=None):
    """Auteursrecht loopt tot 1 januari van het 71e jaar na de dood (Auteurswet, art. 37–38).

    `sterfjaar` mag een lijst zijn (auteur, vertaler, illustrator): het laatste jaar telt.
    """
    jaar = jaar or datetime.date.today().year
    if boek.get("rechtenvrij"):
        return [goed(f"rechten: {boek['rechtenvrij']}")]
    sterfjaar = boek.get("sterfjaar")
    if sterfjaar is None:
        return [fout("rechten: zet 'sterfjaar' (of 'rechtenvrij' met een reden) in boek.json")]
    laatste = max(sterfjaar) if isinstance(sterfjaar, list) else sterfjaar
    vrij = laatste + 71
    if jaar < vrij:
        return [fout(f"rechten: overleden in {laatste}, rechtenvrij pas op 1 januari {vrij}")]
    return [goed(f"rechten: overleden in {laatste}, rechtenvrij sinds 1 januari {vrij}")]


def maat(pagina):
    """Breedte en hoogte van een pagina in mm."""
    vak = pagina.mediabox
    return float(vak.width) / MM, float(vak.height) / MM


def klopt(gemeten, verwacht):
    return abs(gemeten - verwacht) <= SPELING


def binnenwerk(pdf):
    meldingen = []
    afwijkend = [i for i, p in enumerate(pdf.pages, 1)
                 if not all(map(klopt, maat(p), (BREEDTE, HOOGTE)))]
    if afwijkend:
        b, h = maat(pdf.pages[afwijkend[0] - 1])
        meldingen.append(fout(f"binnenwerk: {len(afwijkend)} pagina('s) niet {BREEDTE} × {HOOGTE} mm, "
                              f"te beginnen bij pagina {afwijkend[0]} ({b:.1f} × {h:.1f} mm)"))
    else:
        meldingen.append(goed(f"binnenwerk: alle pagina's {BREEDTE} × {HOOGTE} mm"))
    paginas = len(pdf.pages)
    if paginas % VEELVOUD:
        meldingen.append(fout(f"binnenwerk: {paginas} pagina's, geen veelvoud van {VEELVOUD}"))
    else:
        meldingen.append(goed(f"binnenwerk: {paginas} pagina's"))
    return meldingen


def paginagegevens(uit, pdf):
    pad = uit / "gegevens.json"
    if not pad.exists():
        return []
    in_gegevens = json.loads(pad.read_text("utf-8")).get("paginas")
    paginas = len(pdf.pages)
    if in_gegevens != paginas:
        return [waarschuwing(f"uit/gegevens.json: {in_gegevens} pagina's, binnenwerk.pdf heeft er {paginas}; "
                             f"bouw opnieuw")]
    return [goed(f"gegevens: {paginas} pagina's, gelijk aan binnenwerk.pdf")]


def omslag(pdf, rug):
    if len(pdf.pages) != 1:
        return [fout(f"omslag: {len(pdf.pages)} pagina's, verwacht één vel")]
    verwacht = (2 * BREEDTE + rug + 2 * AFLOOP, HOOGTE + 2 * AFLOOP)
    gemeten = maat(pdf.pages[0])
    tekst = f"{gemeten[0]:.1f} × {gemeten[1]:.1f} mm"
    if not all(map(klopt, gemeten, verwacht)):
        return [fout(f"omslag: {tekst}, verwacht {verwacht[0]:.1f} × {verwacht[1]:.1f} mm "
                     f"bij een rug van {rug} mm; zet het boek opnieuw met bouw.py")]
    meldingen = [goed(f"omslag: {tekst}, rug {rug} mm")]
    if rug < 5:
        meldingen.append(waarschuwing(f"omslag: rug {rug} mm is te smal voor rugtekst en blijft leeg"))
    return meldingen


def lettertypes(pdf):
    """Namen van lettertypes zonder ingebed letterbestand, ook in formulieren (XObjects)."""
    missend, gezien = set(), set()

    def bekijk(bronnen):
        if not bronnen or id(bronnen) in gezien:
            return
        gezien.add(id(bronnen))
        for letter in (bronnen.get("/Font") or {}).values():
            letter = letter.get_object()
            if letter.get("/Subtype") == "/Type3":
                continue  # Type 3 bestaat uit tekenopdrachten in de PDF zelf
            if letter.get("/Subtype") == "/Type0":
                letter = letter["/DescendantFonts"][0].get_object()
            beschrijving = (letter.get("/FontDescriptor") or {})
            if not any(k in beschrijving for k in ("/FontFile", "/FontFile2", "/FontFile3")):
                missend.add(str(letter.get("/BaseFont", "?")).lstrip("/"))
        for object_ in (bronnen.get("/XObject") or {}).values():
            object_ = object_.get_object()
            if object_.get("/Subtype") == "/Form":
                bekijk(object_.get("/Resources"))

    for pagina in pdf.pages:
        bekijk(pagina.get("/Resources"))
    return missend


def tekst(inhoud):
    """Resten die het opschonen kan hebben laten staan; waarschuwingen, behalve bij tekst die niet van de auteur is."""
    alineas = inhoud.split("\n\n")
    meldingen = []
    if (sporen := DIGITALISEERDER.findall(inhoud)):
        meldingen.append(fout(f"tekst.txt: {len(sporen)} aantekening(en) van de digitaliseerder, "
                              f"bijv. „{sporen[0][:60]}”"))
    nummers = [a for a in alineas if re.fullmatch(r"\s*\d{1,4}\s*", a)]
    if nummers:
        meldingen.append(waarschuwing(f"tekst.txt: {len(nummers)} alinea('s) met alleen een getal "
                                      f"(paginanummer?), bijv. {nummers[0].strip()}"))
    open_cursief = [a for a in alineas if a.count("_") % 2]
    if open_cursief:
        meldingen.append(waarschuwing(f"tekst.txt: {len(open_cursief)} alinea('s) met cursief dat niet sluit "
                                      f"(oneven aantal _), bijv. „{open_cursief[0][:60]}”"))
    for teken, naam in (("'", "rechte enkele aanhalingstekens"), ('"', "rechte dubbele aanhalingstekens"),
                        ("­", "zachte afbreekstreepjes"), ("¬", "afbreektekens ¬")):
        if (aantal := inhoud.count(teken)):
            meldingen.append(waarschuwing(f"tekst.txt: {aantal} {naam}"))
    afgebroken = [(a, b) for a, b in re.findall(r"\b(\w+)- ([a-zà-ÿ]\w*)", inhoud)
                  if b not in ("en", "of", "noch", "tot", "als", "dan", "à", "a")]
    if afgebroken:
        meldingen.append(waarschuwing(f"tekst.txt: {len(afgebroken)} afgebroken woord(en) midden in een regel, "
                                      f"bijv. „{afgebroken[0][0]}- {afgebroken[0][1]}”"))
    koppen = []
    for regel in inhoud.splitlines():
        if regel.startswith(("# ", "## ")) and any(not re.fullmatch(r"\[\d+\]", h)
                                                    for h in re.findall(r"\[[^\]]*\]", regel)):
            koppen.append(regel)
    if koppen:
        meldingen.append(waarschuwing(f"tekst.txt: {len(koppen)} kop(pen) met tekst tussen haken "
                                      f"(van de digitaliseerder?), bijv. „{koppen[0][:60]}”"))
    plekken = verdacht(inhoud)
    for soort in SOORTEN:
        gevonden = [p for p in plekken if p[1] == soort]
        if gevonden:
            regel, _, stuk = gevonden[0]
            meldingen.append(waarschuwing(f"tekst.txt: {len(gevonden)} × {soort}, "
                                          f"bijv. regel {regel}: „{stuk}”"))
    return meldingen


def controleer(map_):
    boek = gegevens(map_)
    meldingen = rechten(boek)
    uit = map_ / "uit"
    pdfs = {naam: uit / f"{naam}.pdf" for naam in ("binnenwerk", "omslag")}
    for naam, pad in pdfs.items():
        if not pad.exists():
            return meldingen + [fout(f"{naam}: {pad} bestaat niet; draai eerst gereedschap/bouw.py")]
    binnen, kaft = (PdfReader(p) for p in pdfs.values())
    meldingen += binnenwerk(binnen)
    meldingen += paginagegevens(uit, binnen)
    meldingen += omslag(kaft, rugdikte(boek, len(binnen.pages)))
    for naam, pdf in (("binnenwerk", binnen), ("omslag", kaft)):
        if (missend := lettertypes(pdf)):
            meldingen.append(fout(f"{naam}: niet ingebed: {', '.join(sorted(missend))}"))
        else:
            meldingen.append(goed(f"{naam}: alle lettertypes ingebed"))
    meldingen += tekst((map_ / "tekst.txt").read_text("utf-8"))
    return meldingen


def main(argv):
    opties = argv[1:]
    rapport = "--rapport" in opties
    overige = [a for a in opties if a != "--rapport"]
    if len(overige) != 1:
        sys.exit(__doc__)
    map_ = Path(overige[0]).resolve()
    meldingen = controleer(map_)
    if rapport and (map_ / "tekst.txt").exists():
        pad = schrijf_nalezen(map_, (map_ / "tekst.txt").read_text("utf-8"))
        print(f"Alle plekken staan in {pad}.")
    for teken, melding in meldingen:
        print(f"{teken} {melding}")
    fouten = sum(teken == "✗" for teken, _ in meldingen)
    print(f"\n{fouten} fout(en). " + ("Niet naar de drukker." if fouten else "Klaar voor een proefdruk."))
    sys.exit(1 if fouten else 0)


if __name__ == "__main__":
    main(sys.argv)
