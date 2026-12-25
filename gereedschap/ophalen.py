"""Haalt de brontekst van een boek op bij Project Gutenberg of bij DBNL.

Gebruik: python3 gereedschap/ophalen.py boeken/<titel> [--opnieuw] [--vers]

Met `gutenberg` (e-booknummer) in boek.json: downloadt de HTML-versie met
afbeeldingen (pg<nr>-images.html), omdat het tekstbestand beschadigde tekens
kan hebben. De Gutenberg-kop en -voet gaan eraf, net als paginanummeringen,
inhoudslinks en het colofon van de bewerker; de HTML wordt omgezet naar
platte tekst in bron.txt: koppen en alinea's worden eigen blokken, cursief
wordt _zo_, een nootverwijzing [1] en een horizontale lijn * * *.

Met `dbnl` (titel-id, bijv. wolf016hist01) in boek.json: downloadt de TEI-XML van
die ene titel en schrijft alleen de tekst van de auteur naar bron.txt. De kop met de
verantwoording van DBNL, voorwerk en nawerk van een editeur (front, back), noten,
paginanummers en afbeeldingen gaan eraf. Hoofdstukkoppen krijgen al `# ` (`## ` voor
een onderdeel binnen een hoofdstuk); bij een titel met delen krijgt ook het deel `# `,
met de hoofdstukken eronder. Een kop die DBNL zelf toevoegde, staat tussen [ ] en vervalt.
Verzen en blokcitaten springen in, net als een korte cursieve opdracht vóór de eerste kop;
cursief wordt _zo_. Een witregel in de druk (bij DBNL
een lege alinea) wordt een scènewissel `***`, behalve rond een ondertekening, datum of
aanhef in een brief. De XML blijft als `dbnl.xml` in de boekmap staan (niet onder
versiebeheer) en wordt bij een volgende run gebruikt; `--vers` downloadt opnieuw.
Altijd één titel per aanroep:
de KB heeft databankrecht op de collectie als geheel.

Soms staat werk van een editeur (een nawoord uit 1974) gewoon in de hoofdtekst; daar rust
nog auteursrecht op. Lijkt een kop daarop, dan stopt het script tot boek.json zegt wat
ermee moet: `weglaten` of `behouden`, elk een lijst met de letterlijke koppen.

In beide gevallen komt er ook herkomst.json bij: waar en wanneer de tekst vandaan kwam.
Het script stopt als de auteur volgens de bron niet overeenkomt met boek.json,
zodat een verkeerd nummer niet ongemerkt een ander boek oplevert.
Een bestaande bron.txt wordt alleen met --opnieuw overschreven.

De naam Project Gutenberg hoort niet in het gedrukte boek: wie de licentie weghaalt,
mag hun merknaam niet gebruiken. De herkomst staat daarom alleen in herkomst.json.
Bij DBNL hoort de bronvermelding juist wel in het colofon; bouw.py zet die erin.
"""

import datetime
import json
import re
import sys
import time
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

ADRES = "https://www.gutenberg.org/cache/epub/{nr}/pg{nr}-images.html"
DBNL_ADRES = "https://www.dbnl.org/nieuws/xml.php?id={id}"
DBNL_WEG = {"note", "pb", "figure", "interpGrp", "interp", "xptr", "ptr", "fw"}  # niet van de auteur
INSPRINGEN = "    "
KORTE_ALINEA = 30  # korter is bij een witregel een ondertekening, datum of aanhef
KORTE_OPDRACHT = 120  # langer is vóór de eerste kop een gewone alinea, zoals een voorrede
ZINSEINDE = re.compile(r"[.!?…][\s'\"’”»)_–—-]*$")  # ook met aanhalingsteken of streepje erachter
REGELEINDE = "\ue000"  # tijdelijk teken voor <lb/> in blokcitaten en niet-koppen
START = re.compile(r"^\*\*\* ?START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK.*\*\*\*\s*$", re.M)
EINDE = re.compile(r"^\*\*\* ?END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK.*\*\*\*\s*$", re.M)


HTML_BLOK = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "blockquote",
             "li", "dt", "dd", "tr", "td", "th", "ul", "ol", "table", "figure", "address"}
HTML_LEEG = {"br", "hr", "img", "meta", "link", "input", "area", "base", "col", "embed",
             "param", "source", "track", "wbr"}
HTML_OVERSLAAN = {"head", "script", "style", "footer"}


class _HtmlTekst(HTMLParser):
    """Zet Gutenberg-HTML om naar blokken platte tekst, zonder kop en voet."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blokken = []
        self.kopblokken = []
        self.regio = self.blokken
        self.buffer = []
        self.pre = 0
        self.cursief = 0
        self.overslaan = []  # open tags waarvan de inhoud wegvalt

    def _flush(self):
        if self.pre:
            return
        inhoud = "".join(self.buffer).replace("\u0001", "\n")
        self.buffer = []
        regels = [re.sub(r"[ \t]+", " ", regel).strip() for regel in inhoud.split("\n")]
        tekst = "\n".join(regel for regel in regels if regel).strip()
        if tekst:
            self.regio.append(tekst)

    def _flush_pre(self):
        regels = [regel.rstrip() for regel in "".join(self.buffer).split("\n")]
        self.buffer = []
        while regels and not regels[0].strip():
            regels.pop(0)
        while regels and not regels[-1].strip():
            regels.pop()
        if regels:
            self.regio.append("\n".join(regels))

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if self.overslaan:
            if tag not in HTML_LEEG:
                self.overslaan.append(tag)
            return
        if tag == "header":
            self._flush()
            self.regio = self.kopblokken
            return
        if (tag in HTML_OVERSLAAN or attr.get("id") == "pg-footer"
                or "transcribernote" in (attr.get("class") or "").split()):
            self._flush()
            self.overslaan.append(tag)
            return
        if tag == "span" and "pagenum" in (attr.get("class") or "").split():
            # Paginanummer of inhoudslink van de HTML-editie: niet van de auteur.
            self.overslaan.append(tag)
            return
        if tag == "pre":
            self._flush()
            self.pre += 1
            self.buffer = []
            return
        if tag == "hr":
            self._flush()
            self.regio.append("* * *")
            return
        if tag == "br":
            self.buffer.append("\n" if self.pre else "\u0001")
            return
        if tag in HTML_BLOK:
            self._flush()
            return
        if tag in ("i", "em"):
            if self.cursief == 0:
                self.buffer.append("_")
            self.cursief += 1
        elif tag == "sup":
            self.buffer.append("[")

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in HTML_LEEG:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.overslaan:
            if tag in HTML_LEEG:
                return
            if tag in self.overslaan:
                while self.overslaan and self.overslaan.pop() != tag:
                    pass
            return
        if tag == "header":
            self._flush()
            self.regio = self.blokken
            return
        if tag == "pre":
            if self.pre:
                self._flush_pre()
                self.pre -= 1
            return
        if tag in ("i", "em"):
            if self.cursief:
                self.cursief -= 1
                if self.cursief == 0:
                    self.buffer.append("_")
            return
        if tag == "sup":
            self.buffer.append("]")
            return
        if tag in HTML_BLOK:
            self._flush()

    def handle_data(self, data):
        if self.overslaan:
            return
        self.buffer.append(data if self.pre else re.sub(r"\s+", " ", data))

    def sluit_af(self):
        if self.pre:
            self._flush_pre()
        else:
            self._flush()


def uit_gutenberg_html(ruw):
    """Geeft (kop, tekst): de velden uit de Gutenberg-kop en de tekst uit de HTML."""
    parser = _HtmlTekst()
    parser.feed(ruw)
    parser.close()
    parser.sluit_af()
    tekst = "\n\n".join(parser.blokken) + "\n"
    if not parser.blokken:
        raise ValueError("geen tekst gevonden in de HTML")
    kop = {}
    for m in re.finditer(r"^([A-Za-z][\w ]*):\s*(.+)$", "\n".join(parser.kopblokken), re.M):
        kop[m.group(1).lower()] = re.sub(r"\s+", " ", m.group(2)).strip()
    return kop, tekst


def uit_gutenberg(ruw):
    """Geeft (kop, tekst): de velden uit de Gutenberg-kop en de tekst zonder kop en licentie."""
    if re.search(r"<html[\s>]|<!doctype\s+html", ruw, re.I):
        return uit_gutenberg_html(ruw)
    ruw = ruw.replace("\r\n", "\n").lstrip("﻿")
    start, einde = START.search(ruw), EINDE.search(ruw)
    if not start or not einde:
        raise ValueError("geen *** START/END OF THE PROJECT GUTENBERG EBOOK *** gevonden")
    kop = {}
    # Velden als "Title: …", met vervolgregels die inspringen (lange titels).
    for m in re.finditer(r"^(\w[\w ]*): (.*(?:\n[ \t]+\S.*)*)", ruw[:start.start()], re.M):
        kop[m.group(1).lower()] = re.sub(r"\s+", " ", m.group(2)).strip()
    tekst = ruw[start.end():einde.start()].strip("\n")
    # Soms staat de naam van de maker nog bovenaan: "Produced by … Distributed Proofreading …".
    tekst = re.sub(r"\A(?:Produced by|This e-?book was produced by).*?(?:\n\s*\n|\Z)", "", tekst, flags=re.S | re.I)
    # En onderaan soms nog "End of Project Gutenberg's …".
    tekst = re.sub(r"\n\s*End of (?:the )?Project Gutenberg.*\Z", "", tekst, flags=re.S | re.I)
    return kop, tekst.strip("\n") + "\n"


def _regel(el, cursief=False, lb=" "):
    """De tekst in een element als één regel: cursief als _zo_, noten en paginanummers eruit.

    Cursief binnen cursief krijgt geen eigen underscores: _a b c_, niet _a _b_ c_."""
    delen = [el.text or ""]
    for kind in el:
        if kind.tag in ("pb", "lb"):
            voor, staart = "".join(delen), (kind.tail or "").lstrip()
            m = re.search(r"(\w)[-¬]\s*\Z", voor)
            if m and staart[:1].islower():
                # Een woord dat over een paginawissel of regelafbreking is gesplitst;
                # het zachte afbreekstreepje heelt opschonen.py later.
                delen = [voor[:m.start()] + m.group(1) + "\u00ad", staart]
                continue
        if kind.tag in DBNL_WEG:
            pass
        elif kind.tag == "lb":
            delen.append(lb)
        elif kind.tag == "hi" and "i" in (kind.get("rend") or "").split(";")[0].split():
            if cursief:
                delen.append(_regel(kind, True, lb))
            else:
                binnen = _regel(kind, True, lb).strip()
                delen.append(f"_{binnen}_" if binnen else "")
        else:
            delen.append(_regel(kind, cursief, lb))
        delen.append(kind.tail or "")
    return re.sub(r"\s+", " ", "".join(delen))


# Koppen waaronder vaak een editeur aan het woord is; het kan ook de auteur zelf zijn.
EDITEUR = re.compile(r"\W*(?:inleiding|voorwoord|woord vooraf|ten geleide|nawoord|verantwoording|"
                     r"aantee?kening(?:en)?|commentaar|toelichting|bibliografie|literatuuropgave)\b", re.I)


def _kop(div):
    """De eerste kop van een div als kale tekst, zonder cursief."""
    kop = div.find("head")
    return _regel(kop).replace("_", "").strip() if kop is not None else ""


def zonder_editeur(tekst, weglaten=(), behouden=()):
    """Haalt de divs met een kop uit `weglaten` uit de tekst.

    Geeft (verdacht, niet_gevonden): koppen die op werk van een editeur lijken en waarover
    boek.json niets zegt, en koppen uit `weglaten` die niet in de tekst staan. Een keuze
    geldt voor het hele onderdeel, dus ook voor de koppen eronder."""
    gevonden, verdacht = set(), []

    def loop(el):
        for kind in list(el):
            if kind.tag in ("front", "back"):
                continue  # vervalt toch al
            kop = _kop(kind) if kind.tag == "div" else ""
            if kop and kop in weglaten:
                gevonden.add(kop)
                el.remove(kind)
                continue
            if EDITEUR.match(kop) and kop not in behouden:
                verdacht.append(kop)
            elif not kop or kop not in behouden:
                loop(kind)

    loop(tekst)
    return verdacht, [k for k in weglaten if k not in gevonden]


DEEL = {"part", "book", "volume"}  # boven het hoofdstuk


def _is_deel(div):
    """Een div boven het hoofdstuk: een deel, of een div zonder type met hoofdstukken erin."""
    soort = div.get("type")
    if soort in DEEL:
        return True
    return soort != "chapter" and any(d.get("type") == "chapter" for d in div.iter("div") if d is not div)


def _kopniveau(div):
    """Het niveau van de eerste eigen kop van een div: 3 voor rend="h3", None zonder kop of niveau."""
    kop = div.find("head")
    m = re.match(r"h(\d)", kop.get("rend") or "") if kop is not None else None
    return int(m.group(1)) if m else None


def _markeer_hoofdkoppen(body):
    """Markeert onderdelen die de kop van hun hoofdstuk dragen en geeft het hoofdstukniveau terug.

    Soms heeft een hoofdstuk zelf geen kop en staat die in het eerste onderdeel: een proloog,
    of hoofdstuk I na de opdracht. Zo'n kop heeft hetzelfde niveau (rend) als de koppen van
    de andere hoofdstukken; de genummerde onderdelen daarna staan een niveau lager. Een deelkop
    boven het eerste hoofdstuk heeft een hoger niveau en valt daardoor buiten de meerderheid."""
    hoofdstukken = [d for d in body.iter("div") if d.get("type") == "chapter"]
    niveaus = [n for d in hoofdstukken if (n := _kopniveau(d))]
    hoofdstukniveau = max(set(niveaus), key=lambda n: (niveaus.count(n), n)) if niveaus else None
    for hoofdstuk in hoofdstukken:
        if hoofdstuk.find("head") is None:
            for onderdeel in hoofdstuk.findall("div"):
                if hoofdstukniveau is not None and _kopniveau(onderdeel) == hoofdstukniveau:
                    onderdeel.set("hoofdkop", "ja")
    return hoofdstukniveau


def _strofen(regels):
    """Versregels als ingesprongen blokken; een lege regel begint een nieuwe strofe."""
    strofen = [[]]
    for r in (_regel(l).strip() for l in regels):
        if r:
            strofen[-1].append(INSPRINGEN + r)
        elif strofen[-1]:
            strofen.append([])
    return ["\n".join(s) for s in strofen if s]


def _is_witregel(el):
    """Een lege alinea is een witregel in de druk; een alinea met alleen een afbeelding niet."""
    return el.tag == "p" and not _regel(el).strip() and el.find(".//figure") is None


def _scenewissels(el):
    """De witregels direct in `el` die een scènewissel zijn.

    In een roman scheidt een witregel twee scènes. In een brievenroman staat hij ook om een
    ondertekening, een datum of een aanhef heen. Het verschil zit in de buren: bij een
    scènewissel zijn dat twee echte alinea's, en sluit de eerste een zin af. Een slotgroet
    loopt door ("ik ben" / "Uwe liefhebbende Vriendin," / de naam)."""
    kinderen = [k for k in el if k.tag not in DBNL_WEG]
    wissels = set()
    for i, kind in enumerate(kinderen):
        if not _is_witregel(kind) or i == 0 or kinderen[i - 1].tag != "p":
            continue
        na = next((k for k in kinderen[i:] if not _is_witregel(k)), None)
        if na is None or na.tag != "p":
            continue
        voor, na = _regel(kinderen[i - 1]).strip(), _regel(na).strip()
        if min(len(voor), len(na)) >= KORTE_ALINEA and ZINSEINDE.search(voor) and not na.endswith(","):
            wissels.add(kind)
    return wissels


def _blokken(el, uit, kop=None, hoofdstukniveau=None):
    """Loopt door de tekst en zet koppen, alinea's en verzen als blokken in `uit`.

    `kop` is het kopteken van de div waarin we zitten: `# ` voor een deel of hoofdstuk,
    `## ` voor een onderdeel van een hoofdstuk, None buiten een div. Het niveau volgt
    het soort div, niet de diepte: bij deel > hoofdstuk blijft het hoofdstuk `# `.
    `hoofdstukniveau` is het gewone rend-niveau van de eerste kop van een hoofdstuk."""
    kop_gehad = False
    wissels = _scenewissels(el)
    losse_regels = []  # opeenvolgende <l> buiten een <lg> zijn samen één gedicht
    for kind in el:
        if kind.tag in DBNL_WEG or kind.tag in ("front", "back"):
            continue
        if kind.tag == "l":
            losse_regels.append(kind)
            continue
        uit.extend(_strofen(losse_regels))
        losse_regels = []
        if kind.tag == "div":
            if kind.get("hoofdkop"):
                _blokken(kind, uit, "# ", hoofdstukniveau)
            elif kop is None or (kop == "# " and _is_deel(kind)):
                _blokken(kind, uit, "# ", hoofdstukniveau)
            elif kop == "# " and _is_deel(el):
                _blokken(kind, uit, "# ", hoofdstukniveau)  # hoofdstuk in een deel
            else:
                _blokken(kind, uit, "## ", hoofdstukniveau)
        elif kind.tag == "head":
            regel = _regel(kind).strip()
            if not regel:
                continue
            if not kop_gehad and re.fullmatch(r"\[[^\[\]]*\]", regel):
                continue  # door DBNL toegevoegd, niet van de auteur
            eerste_niveau = _kopniveau(el)
            m = re.match(r"h(\d)", kind.get("rend") or "")
            dit_niveau = int(m.group(1)) if m else None
            tweede_hoofdstuk = (
                kop_gehad and kop == "# " and el.get("type") == "chapter"
                and hoofdstukniveau is not None and dit_niveau == hoofdstukniveau
                and eerste_niveau is not None and eerste_niveau < hoofdstukniveau)
            # Na een deelkop kan de eerste brief ook een hoofdstukkop zijn. Andere volgende
            # koppen (plaats en datum, aanhef van een brief) blijven gewone tekst.
            if kop and (not kop_gehad or tweede_hoofdstuk):
                uit.append(kop + regel)
            else:
                regels = [r.strip() for r in _regel(kind, lb=REGELEINDE).split(REGELEINDE)]
                uit.extend(r for r in regels if r)
            kop_gehad = True
        elif kind.tag == "lg":
            uit.extend(_strofen(kind.iter("l")))
        elif kind.tag in ("q", "quote") and kind.get("rend") == "bq":
            regels = [r.strip() for r in _regel(kind, lb=REGELEINDE).split(REGELEINDE)]
            if any(regels):
                uit.append("\n".join(INSPRINGEN + r for r in regels if r))
        elif kind.tag in ("p", "q", "quote", "item", "cell"):
            if kind in wissels:
                uit.append("***")
            elif (r := _regel(kind).strip()):
                if (kind.tag == "p" and len(r) < KORTE_OPDRACHT
                        and r.startswith("_") and r.endswith("_") and r.count("_") == 2
                        and not any(b.startswith("#") for b in uit)):
                    uit.append(INSPRINGEN + r)  # korte cursieve opdracht vóór de eerste kop
                else:
                    uit.append(r)
        else:
            _blokken(kind, uit, kop, hoofdstukniveau)
    uit.extend(_strofen(losse_regels))


def uit_dbnl(xml, weglaten=(), behouden=()):
    """Geeft (kop, tekst): titel, auteur en gebruikt exemplaar uit de TEI-kop, en de tekst van de auteur.

    Stopt met een ValueError als er werk van een editeur in de tekst lijkt te staan."""
    # Geen DTD inlezen: alleen de elementen zelf tellen.
    xml = re.sub(r"<!DOCTYPE[^>]*>", "", xml, count=1)
    wortel = ET.fromstring(xml.encode("utf-8"))
    kop = {}
    if (titel := wortel.find("teiHeader/fileDesc/titleStmt/title")) is not None:
        kop["title"] = _regel(titel).strip()
    if (auteur := wortel.find("teiHeader/fileDesc/titleStmt/author")) is not None:
        kop["author"] = _regel(auteur).strip()
    if (editie := wortel.find("teiHeader/fileDesc/editionStmt")) is not None:
        kop["edition"] = " · ".join(r for p in editie.iter("p") if (r := _regel(p).strip()))[:2000]
    tekst = wortel.find("text")
    if tekst is None:
        raise ValueError("geen <text> in de DBNL-XML")
    verdacht, niet_gevonden = zonder_editeur(tekst, weglaten, behouden)
    if niet_gevonden:
        raise ValueError(f"deze koppen uit 'weglaten' staan niet in de tekst: {niet_gevonden}")
    if verdacht:
        raise ValueError(f"misschien werk van een editeur: {verdacht}. Zet elke kop in boek.json bij "
                         "'weglaten' (niet van de auteur) of 'behouden' (wel van de auteur)")
    blokken = []
    for deel in tekst.iter("body"):
        hoofdstukniveau = _markeer_hoofdkoppen(deel)
        _blokken(deel, blokken, hoofdstukniveau=hoofdstukniveau)
    if not blokken:
        raise ValueError("geen tekst gevonden in <body>")
    return kop, "\n\n".join(blokken) + "\n"


def letters(tekst):
    """Kleine letters zonder accenten, voor het vergelijken van namen."""
    return unicodedata.normalize("NFKD", tekst).encode("ascii", "ignore").decode().lower()


def zelfde_auteur(volgens_boek, volgens_gutenberg):
    """Komt de achternaam uit boek.json voor in de auteur volgens Gutenberg?"""
    achternaam = letters(volgens_boek).split()[-1]
    return achternaam in re.findall(r"\w+", letters(volgens_gutenberg))


def download(adres, pogingen=4, wacht=2):
    for poging in range(pogingen):
        try:
            verzoek = urllib.request.Request(adres, headers={"User-Agent": "uitvloed-werkplaats"})
            with urllib.request.urlopen(verzoek, timeout=60) as antwoord:
                return antwoord.read().decode("utf-8")
        except OSError as fout:
            if poging == pogingen - 1:
                raise
            # DBNL geeft 429 bij te veel verzoeken: dan ruim wachten.
            pauze = wacht * 2 ** (poging + 1)
            print(f"  {fout}; opnieuw over {pauze} s")
            time.sleep(pauze)


def dbnl_xml(map_, adres, opnieuw_downloaden=False):
    """Geeft de ruwe DBNL-XML uit de boekmap, of downloadt en bewaart hem daar."""
    pad = map_ / "dbnl.xml"
    if pad.exists() and not opnieuw_downloaden:
        print(f"  DBNL-XML uit {pad} (opnieuw downloaden: --vers)")
        return pad.read_text("utf-8")
    xml = download(adres, wacht=6)
    pad.write_text(xml, "utf-8")
    return xml


def main(argv):
    mappen = [a for a in argv[1:] if a not in ("--opnieuw", "--vers")]
    if len(mappen) != 1:
        sys.exit(__doc__)
    map_ = Path(mappen[0])
    boek = json.loads((map_ / "boek.json").read_text("utf-8"))
    if "gutenberg" not in boek and "dbnl" not in boek:
        sys.exit(f"Zet het e-booknummer als 'gutenberg' of de titel-id als 'dbnl' in {map_ / 'boek.json'}.")
    if (map_ / "bron.txt").exists() and "--opnieuw" not in argv:
        sys.exit(f"{map_ / 'bron.txt'} bestaat al. Gebruik --opnieuw om hem te vervangen.")

    if "dbnl" in boek:
        if not re.fullmatch(r"[a-z0-9_]+", boek["dbnl"]):
            sys.exit(f"'dbnl' in {map_ / 'boek.json'} moet één titel-id zijn, zoals wolf016hist01.")
        adres = DBNL_ADRES.format(id=boek["dbnl"])
        bron, sleutel = "DBNL", {"dbnl": boek["dbnl"]}
        velden = ("title", "author", "edition")
        print(f"Ophalen: {adres}")
        try:
            kop, tekst = uit_dbnl(dbnl_xml(map_, adres, "--vers" in argv),
                                  boek.get("weglaten", ()), boek.get("behouden", ()))
        except ValueError as fout:
            sys.exit(f"{boek['dbnl']}: {fout}.")
    else:
        adres = ADRES.format(nr=boek["gutenberg"])
        bron, sleutel = f"Gutenberg #{boek['gutenberg']}", {"gutenberg": boek["gutenberg"]}
        velden = ("title", "author", "language", "release date", "credits")
        print(f"Ophalen: {adres}")
        kop, tekst = uit_gutenberg(download(adres))
    if "auteur" in boek and not zelfde_auteur(boek["auteur"], kop.get("author", "")):
        sys.exit(f"{bron} is van {kop.get('author', 'onbekend')!r}, "
                 f"niet van {boek['auteur']!r}. Klopt het nummer?")

    (map_ / "bron.txt").write_text(tekst, "utf-8")
    herkomst = {"bron": adres, **sleutel, "opgehaald": datetime.date.today().isoformat(),
                **{k: kop[k] for k in velden if k in kop}}
    (map_ / "herkomst.json").write_text(json.dumps(herkomst, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(f"  {kop.get('title')} — {kop.get('author')}: {len(tekst.splitlines())} regels in {map_ / 'bron.txt'}")

if __name__ == "__main__":
    main(sys.argv)
