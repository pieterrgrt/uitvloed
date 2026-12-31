"""Overzicht van alle boeken in boeken/: hoe ver elk boek is en wat er nog ontbreekt.

Gebruik: python3 gereedschap/stand.py [--boeken MAP] [--json] [--schrijf] [--naar-site]

Zonder argument loopt het script door de mappen in boeken/ met een boek.json (mappen die
met _ beginnen worden overgeslagen) en zet per boek één regel in een Markdown-tabel:

- fase:     de laatste stap die klaar is — boek.json, bron.txt, tekst.txt of pdf — en
            klaar als de controle geen fout meer geeft; fout als boek.json onleesbaar of
            onvolledig is, of als de controle niet kon lopen;
- pagina's: paginatal en rugdikte uit uit/gegevens.json, als bouw.py dat heeft geschreven;
- fouten:   aantal fouten (✗) en waarschuwingen (!) uit dezelfde functies als controle.py;
- reden:    de eerste fout, of de stap die nog ontbreekt.

Met --json komt hetzelfde als JSON naar stdout. Met --schrijf schrijft het script de tabel
naar boeken/STAND.md met de datum erboven; zonder die optie wordt er niets geschreven.
Met --naar-site schrijft het script per boek het paginatal uit uit/gegevens.json (of bouwt
het binnenwerk als dat ontbreekt) als `paginas` in site/boeken/*.json; de rest van het
bestand blijft staan. Met --boeken wijst u een andere map aan (voor de tests).
"""

import datetime
import json
import re
import subprocess
import sys
from pathlib import Path

from controle import controleer

WERKPLAATS = Path(__file__).resolve().parent.parent
VERPLICHT = ("titel", "auteur", "nummer", "kleur")
KOPPEN = ("nr", "titel", "auteur", "fase", "pagina's", "rug", "fouten", "waarschuwingen", "reden")
MAANDEN = ("januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus",
           "september", "oktober", "november", "december")


def vandaag():
    """De datum zoals hij boven de tabel komt: 22 december 2026."""
    dag = datetime.date.today()
    return f"{dag.day} {MAANDEN[dag.month - 1]} {dag.year}"


def lees_boek(map_):
    """Wat de tabel van een boek nodig heeft; ValueError met een korte melding als dat niet kan."""
    try:
        boek = json.loads((map_ / "boek.json").read_text("utf-8"))
    except (OSError, ValueError) as fout:
        raise ValueError(f"boek.json onleesbaar: {fout}") from fout
    if not isinstance(boek, dict):
        raise ValueError("boek.json bevat geen object")
    if (missend := [veld for veld in VERPLICHT if boek.get(veld) in (None, "")]):
        raise ValueError("boek.json mist " + " en ".join(missend))
    return boek


def gegevens_uit(map_):
    """Paginatal en rugdikte uit uit/gegevens.json, of (None, None) als dat er niet is."""
    try:
        gegevens = json.loads((map_ / "uit" / "gegevens.json").read_text("utf-8"))
    except (OSError, ValueError):
        return None, None
    if not isinstance(gegevens, dict):
        return None, None
    return gegevens.get("paginas"), gegevens.get("rug_mm")


def stand_van(map_):
    """Fase, paginatal, rug, fouten, waarschuwingen en reden van één boek."""
    paginas, rug = gegevens_uit(map_)
    stand = {"map": map_.name, "nummer": None, "titel": None, "auteur": None,
             "fase": "fout", "paginas": paginas, "rug_mm": rug,
             "fouten": None, "waarschuwingen": None, "reden": None}
    try:
        boek = lees_boek(map_)
    except ValueError as fout:
        stand["reden"] = str(fout)
        return stand
    stand.update(nummer=boek.get("nummer"), titel=boek["titel"], auteur=boek["auteur"])
    if not (map_ / "bron.txt").exists():
        stand.update(fase="boek.json", reden="nog geen bron.txt")
        return stand
    if not (map_ / "tekst.txt").exists():
        stand.update(fase="bron.txt", reden="nog geen tekst.txt")
        return stand
    if not all((map_ / "uit" / f"{naam}.pdf").exists() for naam in ("binnenwerk", "omslag")):
        stand.update(fase="tekst.txt", reden="nog geen uit/binnenwerk.pdf en uit/omslag.pdf")
        return stand
    stand["fase"] = "pdf"
    try:
        meldingen = controleer(map_)
    except (Exception, SystemExit) as fout:  # één kapot boek mag de rest niet stoppen
        stand.update(fase="fout", reden=f"controle mislukt: {fout}")
        return stand
    stand["fouten"] = sum(teken == "✗" for teken, _ in meldingen)
    stand["waarschuwingen"] = sum(teken == "!" for teken, _ in meldingen)
    if stand["fouten"]:
        stand["reden"] = next(melding for teken, melding in meldingen if teken == "✗")
    else:
        stand["fase"] = "klaar"
    return stand


def bouw_binnenwerk(map_):
    """Bouwt het boek met bouw.py en geeft het paginatal terug; ValueError als dat niet lukt."""
    if not (map_ / "tekst.txt").exists():
        raise ValueError("geen tekst.txt om te bouwen")
    resultaat = subprocess.run([sys.executable, str(WERKPLAATS / "gereedschap" / "bouw.py"), str(map_)])
    if resultaat.returncode != 0:
        raise ValueError(f"bouwen mislukt (bouw.py gaf code {resultaat.returncode})")
    paginas, _ = gegevens_uit(map_)
    if not isinstance(paginas, int):
        raise ValueError("na het bouwen staat er geen paginatal in uit/gegevens.json")
    return paginas


def paginas_van(map_):
    """Paginatal uit uit/gegevens.json, of het binnenwerk wordt eerst gebouwd."""
    paginas, _ = gegevens_uit(map_)
    if isinstance(paginas, int):
        return paginas
    return bouw_binnenwerk(map_)


def schrijf_paginas(pad, paginas):
    """Zet `paginas` in een sitebestand zonder de rest te veranderen; geeft True als er iets veranderde."""
    tekst = pad.read_text("utf-8")
    data = json.loads(tekst)
    if data.get("paginas") == paginas:
        return False
    if "paginas" in data:
        nieuw = re.sub(r'("paginas"\s*:\s*)-?\d+', lambda m: f"{m.group(1)}{paginas}", tekst, count=1)
    else:
        # Tekstueel invoegen achter "jaar": de overige regels en inhoud blijven byte voor byte staan.
        regels = tekst.splitlines(keepends=True)
        start = next((i for i, r in enumerate(regels)
                      if re.match(r'^([ \t]*)"jaar"\s*:', r)), None)
        if start is None:
            data["paginas"] = paginas
            nieuw = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
        else:
            regel = regels[start]
            einde = "\r\n" if regel.endswith("\r\n") else "\n"
            inhoud = regel.rstrip("\r\n")
            indent = re.match(r"^([ \t]*)", regel).group(1)
            if not inhoud.rstrip().endswith(","):
                inhoud = inhoud.rstrip() + ","
            regels[start] = inhoud + einde
            regels.insert(start + 1, f'{indent}"paginas": {paginas},' + einde)
            nieuw = "".join(regels)
    if json.loads(nieuw).get("paginas") != paginas:
        raise ValueError(f"paginas niet ingesteld in {pad}")
    pad.write_text(nieuw, "utf-8")
    return True


def naar_site(map_):
    """Schrijft paginas van elk boek naar site/boeken/*.json; geeft per boek (map, sitebestand, paginas, melding)."""
    sitemap = map_.parent / "site" / "boeken"
    per_nummer = {}
    for pad in sorted(sitemap.glob("*.json")):
        try:
            data = json.loads(pad.read_text("utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and "nummer" in data:
            per_nummer[data["nummer"]] = pad
    mappen = sorted(p for p in map_.iterdir() if p.is_dir() and not p.name.startswith("_")
                    and heeft_boek_json(p))
    resultaat = []
    for map_ in mappen:
        try:
            boek = lees_boek(map_)
            pad = per_nummer.get(boek.get("nummer"))
            if pad is None:
                raise ValueError(f"geen sitebestand met nummer {boek.get('nummer')}")
            paginas = paginas_van(map_)
            geschreven = schrijf_paginas(pad, paginas)
            resultaat.append((map_.name, pad.name, paginas, "bijgewerkt" if geschreven else "al gelijk"))
        except (ValueError, SystemExit, OSError) as fout:
            resultaat.append((map_.name, None, None, f"overgeslagen: {fout}"))
    return resultaat


def heeft_boek_json(map_):
    """Of map_ een boek.json heeft; een map die niet te lezen is telt als zonder."""
    try:
        return (map_ / "boek.json").exists()
    except OSError:
        return False


def overzicht(map_):
    """De stand van alle boeken in map_, op nummer en anders op mapnaam gesorteerd."""
    mappen = sorted(p for p in map_.iterdir() if p.is_dir() and not p.name.startswith("_")
                    and heeft_boek_json(p))
    standen = [stand_van(map_) for map_ in mappen]
    oneindig = float("inf")
    return sorted(standen, key=lambda s: (s["nummer"] if isinstance(s["nummer"], int) else oneindig,
                                          s["map"]))


def cel(waarde):
    """Eén tabelcel; leeg wordt -, en een | in de tekst breekt de tabel niet."""
    if waarde is None or waarde == "":
        return "-"
    return " ".join(str(waarde).split()).replace("|", "\\|")


def tabel(standen):
    """De standen als Markdown-tabel."""
    if not standen:
        return "Geen boeken gevonden."
    regels = ["| " + " | ".join(KOPPEN) + " |",
              "| " + " | ".join("---" for _ in KOPPEN) + " |"]
    for stand in standen:
        waarden = (stand["nummer"], stand["titel"], stand["auteur"], stand["fase"],
                   stand["paginas"], None if stand["rug_mm"] is None else f"{stand['rug_mm']} mm",
                   stand["fouten"], stand["waarschuwingen"], stand["reden"])
        regels.append("| " + " | ".join(cel(waarde) for waarde in waarden) + " |")
    return "\n".join(regels)


def schrijf(standen, map_):
    """Schrijft de tabel naar map_/STAND.md met de datum bovenaan; geeft het pad terug."""
    pad = map_ / "STAND.md"
    pad.write_text(f"# Stand van de boeken\n\n{vandaag()}\n\n{tabel(standen)}\n", "utf-8")
    return pad


def main(argv):
    map_ = WERKPLAATS / "boeken"
    als_json = opslaan = naar_site_map = False
    rest = argv[1:]
    while rest:
        optie = rest.pop(0)
        if optie == "--boeken" and rest:
            map_ = Path(rest.pop(0)).resolve()
        elif optie == "--json":
            als_json = True
        elif optie == "--schrijf":
            opslaan = True
        elif optie == "--naar-site":
            naar_site_map = True
        else:
            sys.exit(__doc__)
    if not map_.is_dir():
        sys.exit(f"{map_} bestaat niet.")
    if naar_site_map:
        for naam, sitebestand, paginas, melding in naar_site(map_):
            if sitebestand is None:
                print(f"{naam}: {melding}")
            else:
                print(f"{naam}: {paginas} pagina's -> site/boeken/{sitebestand} ({melding})")
        return
    standen = overzicht(map_)
    if als_json:
        print(json.dumps({"datum": datetime.date.today().isoformat(), "boeken": standen},
                         ensure_ascii=False, indent=2))
    else:
        print(tabel(standen))
    if opslaan and not als_json:
        print(f"\nTabel staat in {schrijf(standen, map_)}.")
    elif opslaan:
        schrijf(standen, map_)


if __name__ == "__main__":
    main(sys.argv)
