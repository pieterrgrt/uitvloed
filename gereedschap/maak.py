"""Zet een boek in één keer: ophalen, opschonen, bouwen en controleren.

Gebruik: python3 gereedschap/maak.py boeken/<titel>

Slaat ophalen over als bron.txt bestaat en opschonen als tekst.txt bestaat; bouwen en controleren gebeuren altijd. Stopt bij de eerste stap die mislukt.
"""

import subprocess
import sys
from pathlib import Path

HIER = Path(__file__).resolve().parent


def stappen(map_):
    """De uit te voeren stappen als (naam, [script, ...args]), zonder wat al bestaat."""
    lijst = []
    if not (map_ / "bron.txt").exists():
        lijst.append(("ophalen", ["ophalen.py", str(map_)]))
    if not (map_ / "tekst.txt").exists():
        lijst.append(("opschonen", ["opschonen.py", str(map_)]))
    lijst.append(("bouwen", ["bouw.py", str(map_)]))
    lijst.append(("controleren", ["controle.py", str(map_)]))
    return lijst


def main(argv):
    if len(argv) != 2:
        sys.exit(__doc__)
    map_ = Path(argv[1]).resolve()
    if not (map_ / "boek.json").exists():
        sys.exit(f"{map_ / 'boek.json'} bestaat niet.")
    for naam, [script, *args] in stappen(map_):
        print(f"== {naam}")
        returncode = subprocess.run([sys.executable, str(HIER / script), *args]).returncode
        if returncode != 0:
            print(f"Gestopt bij {naam}.")
            sys.exit(returncode)


if __name__ == "__main__":
    main(sys.argv)
