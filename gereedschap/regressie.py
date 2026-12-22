"""Regressiecontrole: zet de drie echte boeken en vergelijk paginatal, rugdikte en omslagmaat.

Gebruik: python3 gereedschap/regressie.py [--bijwerken]

Zet elk boek uit BOEKEN met bouw.py in een tijdelijke kopie (de map uit/ van de werkmap
verandert niet) en vergelijkt gegevens.json met gereedschap/verwacht-gegevens.json.
Bij een afwijking volgt een tabel (boek, veld, verwacht, gevonden) en exitcode 1.
--bijwerken schrijft de gevonden waarden naar verwacht-gegevens.json; zonder die vlag
verandert dat bestand nooit.
"""

import io
import json
import shutil
import sys
import tempfile
from contextlib import redirect_stdout
from pathlib import Path

WERKPLAATS = Path(__file__).resolve().parent.parent
VERWACHT = Path(__file__).resolve().parent / "verwacht-gegevens.json"
BOEKEN = ["max-havelaar", "de-kleine-johannes", "eline-vere"]
VELDEN = ["paginas", "rug_mm", "omslag_mm"]


def vergelijk(verwacht, gevonden, boeken=BOEKEN):
    """Geeft een lijst (boek, veld, verwacht, gevonden) van alle afwijkingen."""
    afwijkingen = []
    for boek in boeken:
        if boek not in gevonden:
            afwijkingen.append((boek, "(boek)", verwacht.get(boek, "-"), "niet gezet"))
            continue
        if boek not in verwacht:
            afwijkingen.append((boek, "(boek)", "ontbreekt in verwacht-gegevens.json", "gezet"))
            continue
        for veld in VELDEN:
            if verwacht[boek].get(veld) != gevonden[boek].get(veld):
                afwijkingen.append((boek, veld, verwacht[boek].get(veld), gevonden[boek].get(veld)))
    return afwijkingen


def tabel(afwijkingen):
    rijen = [("boek", "veld", "verwacht", "gevonden")] + [tuple(str(x) for x in a) for a in afwijkingen]
    breed = [max(len(r[i]) for r in rijen) for i in range(4)]
    return "\n".join("  ".join(c.ljust(b) for c, b in zip(r, breed)).rstrip() for r in rijen)


def zet_boeken(boeken=BOEKEN):
    """Zet elk boek in een tijdelijke kopie en geeft per boek de velden uit gegevens.json."""
    import bouw
    gevonden = {}
    with tempfile.TemporaryDirectory() as tmp:
        werk = Path(tmp)
        for naam in ("sjablonen", "site"):
            shutil.copytree(WERKPLAATS / naam, werk / naam)
        (werk / "boeken").mkdir()
        bouw.WERKPLAATS, bouw.SJABLONEN = werk, werk / "sjablonen"
        bouw.LETTERS = [str(bouw.SJABLONEN / "letters")]
        for boek in boeken:
            kopie = werk / "boeken" / boek
            shutil.copytree(WERKPLAATS / "boeken" / boek, kopie, ignore=shutil.ignore_patterns("uit"))
            print(f"zetten: {boek} …", flush=True)
            with redirect_stdout(io.StringIO()):
                bouw.main(["bouw.py", str(kopie)])
            data = json.loads((kopie / "uit" / "gegevens.json").read_text("utf-8"))
            gevonden[boek] = {veld: data[veld] for veld in VELDEN}
    return gevonden


def main(argv):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    gevonden = zet_boeken()
    if "--bijwerken" in argv:
        VERWACHT.write_text(json.dumps(gevonden, ensure_ascii=False, indent=2) + "\n", "utf-8")
        print(f"bijgewerkt: {VERWACHT.relative_to(WERKPLAATS)}")
        return 0
    verwacht = json.loads(VERWACHT.read_text("utf-8"))
    afwijkingen = vergelijk(verwacht, gevonden)
    if afwijkingen:
        print(tabel(afwijkingen))
        return 1
    for boek in BOEKEN:
        print(f"{boek}: gelijk")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
