# Uitvloed

uitvloed geeft Nederlandse klassiekers opnieuw uit als pocket, maar drukt een boek pas als genoeg lezers het hebben besteld: elk boek krijgt een nummer in één doorlopende reeks, is gratis te reserveren en gaat naar de pers zodra er na de reserveringen genoeg bestellingen zijn. In deze werkplaats staan de teksten in `boeken/`, de Typst-sjablonen voor de A6-pocket in `sjablonen/`, de scripts die er drukklare PDF's van maken in `gereedschap/` en de website voor uitvloed.nl in `site/` — alles onder versiebeheer, zodat elke wijziging bewaard blijft.

## De website

De site staat in `site/` en is een [Eleventy](https://www.11ty.dev/)-project. Elk boek heeft een eigen gegevensbestand in `site/boeken/`; daaruit maakt Eleventy de homepage, de catalogus (`/reeks/`) en per titel een boekpagina (`/reeks/10-max-havelaar/`). De server in `server/` levert die pagina's en regelt het inloggen (met een link per e-mail) en de pre-orders.

```sh
cd site && npm install
npm start               # bouwt en ververst bij elke wijziging: http://localhost:8080
npm run build           # bouwt de pagina's naar site/_site/
npm run build && npm test  # bouwt en controleert de gebouwde site in site/_site/
cd ../server && npm install && npm start    # site + inloggen + pre-orders: http://localhost:3000
```

Wat waar staat:

| pad | inhoud |
| --- | --- |
| `site/boeken/<nr>-<titel>.json` | één bestand per boek |
| `site/reeks.json` | instellingen van de reeks: het uitgelichte boek op de homepage, het doel (500) en de thema's |
| `site/src/` | sjablonen: `_includes/basis.njk` (kop en voet), `_includes/bouwstenen.njk` (kopveld, kaft, gegevens, vraagmeter, catalogusitem), `index.njk`, `reeks/index.njk` (catalogus), `reeks/boek.njk` (boekpagina) |
| `site/statisch/` | vaste bestanden (stylesheet, scripts, letters), komen ongewijzigd in de site |
| `site/statisch/openingen/` | de eerste bladzijden van elk boek, voor de hoofdpagina; `node openingen.mjs` in `site/` maakt ze uit `boeken/<titel>/tekst.txt` |
| `site/og.mjs` | maakt bij de build de omslagbeelden van 1200×630 voor de og-tags (`_site/og/`); de letters daarvoor staan in `site/letters/` |

**Een boek toevoegen:** kopieer een bestand in `site/boeken/`, geef het het volgende nummer en pas de velden aan. De bestandsnaam is vrij, maar houd `<nr>-<titel>.json` aan zodat de map op volgorde staat. Het adres van de boekpagina volgt uit nummer en titel.

| veld | betekenis |
| --- | --- |
| `nummer` | nummer in de reeks (verplicht, uniek) |
| `titel`, `auteur` | verplicht |
| `jaar` | jaar van de eerste druk (verplicht); komt ook in het colofon als „Eerste druk: …” |
| `tekstnaar` | welke druk de tekst volgt, bijv. „vijfde druk, 1881”; staat bij de gegevens op de boekpagina |
| `opening` | eerste woorden van het verhaal; een boek met dit veld staat op de hoofdpagina. Draai daarna `node openingen.mjs` |
| `letter` | de grote beginletter als die niet de eerste letter van de titel is |
| `thema` | `slug` van een thema uit `reeks.json`; het boek komt dan op `/verkennen/<slug>/` |
| `kort` | één zin over het boek, voor de homepage, de boekpagina en zoekmachines (verplicht) |
| `tekst` | langere tekst in alinea's (lijst); ook de achterflap van het gedrukte boek |
| `status` | `pre-order`, `binnenkort`, `verschenen` of `uitverkocht` |
| `prijs`, `drempel`, `einddatum` | prijs in euro's (standaard 10), aantal reserveringen waarbij bestellen opengaat (standaard `doel` uit `reeks.json`) en de laatste dag om te reserveren (`2027-03-31`). Alle drie verplicht bij status `pre-order` |
| `prijsbekend` | `false` als de prijs nog niet vaststaat; de site toont dan „nog niet bekend” in plaats van € 10. Alleen bij `binnenkort` |
| `preorders` | bestellingen van vóór de server; de server telt de echte reserveringen erbij op |
| `bestellink` | waar een verschenen boek te bestellen is; zonder link toont de pagina alleen de status. Pre-orders lopen via de eigen knop op de boekpagina |
| `kleur` | kleur van de kaft, een token uit `uitvloed.css` (`reeks-07`) |
| `genre`, `gegevens` | optioneel: genre boven de titel en een tabel met formaat, pagina's enz. |

Klopt er iets niet (veld vergeten, nummer dubbel, onbekende status), dan stopt de bouw met een melding welk bestand het is. Bij elke pull request bouwt GitHub de site en draait de servertests.

## Een boek zetten

Van brontekst naar drukklare PDF's. Eenmalig: `pip install -r gereedschap/requirements.txt` (Typst, pypdf en de overige Python-pakketten; de lettertypes staan in `sjablonen/letters/`). Alles in één keer, zonder stap 3: `python3 gereedschap/maak.py boeken/<titel>`; het slaat ophalen en opschonen over als `bron.txt` of `tekst.txt` al bestaan.

Na een wijziging aan `sjablonen/` of `bouw.py`: `python3 gereedschap/regressie.py` zet de drie echte boeken in een tijdelijke kopie en vergelijkt paginatal, rugdikte en omslagmaat met `gereedschap/verwacht-gegevens.json` (exitcode 1 met een tabel bij een afwijking; duurt even, daarom niet in `unittest discover`). Is de verschuiving bedoeld, dan legt `--bijwerken` de nieuwe waarden vast.

Overzicht van alle boeken en hoe ver ze zijn: `python3 gereedschap/stand.py`; met `--json` komen dezelfde gegevens als JSON, met `--schrijf` schrijft het de tabel naar `boeken/STAND.md`. Met `--naar-site` zet het per boek het paginatal uit `uit/gegevens.json` (of bouwt het binnenwerk als dat ontbreekt) als `paginas` in `site/boeken/*.json`; de rest van het bestand blijft staan.

1. **Brontekst ophalen.** Maak `boeken/<titel>/boek.json` met titel, auteur, nummer, kleur, `sterfjaar` en de bron: het e-booknummer als `gutenberg` (zie `boeken/max-havelaar/`) of de titel-id van DBNL als `dbnl` (bijv. `wolf016hist01`, uit het adres van de titelpagina). `python3 gereedschap/ophalen.py boeken/<titel>` downloadt de tekst en schrijft `bron.txt` en `herkomst.json`. Klopt de auteur niet met boek.json, dan stopt het.
   - **Gutenberg:** `ophalen.py` downloadt de HTML-versie met afbeeldingen (`pg<nr>-images.html`), omdat het tekstbestand beschadigde tekens kan hebben. De HTML wordt omgezet naar platte tekst: koppen en alinea's worden blokken, cursief wordt `_zo_`, nootverwijzingen worden `[1]`. De kop, licentie en paginanummeringen (en het colofon van de bewerker) gaan eraf. De naam Project Gutenberg hoort niet in het gedrukte boek; de herkomst staat in `herkomst.json`.
   - **DBNL:** het script haalt de TEI-XML van die ene titel op en houdt alleen de tekst van de auteur over: de verantwoording van DBNL, voorwerk en nawerk van een editeur, noten en paginanummers gaan eraf. Staat er een inleiding, nawoord of verantwoording in de hoofdtekst zelf, dan stopt het script: op werk van een editeur rust vaak nog auteursrecht. Zet de kop dan in `boek.json` bij `weglaten` (van een editeur) of `behouden` (van de auteur). Koppen staan al als `# ` en `## ` in `bron.txt`. Een witregel in de druk wordt een scènewissel (`***`), behalve rond een ondertekening, datum of aanhef in een brief; versregels blijven onder elkaar, ook als het hele boek uit verzen bestaat. De XML blijft als `dbnl.xml` in de boekmap staan (niet onder versiebeheer) en wordt bij een volgende run gebruikt; `--vers` downloadt opnieuw. Haal nooit meer dan één titel tegelijk op: de KB heeft databankrecht op de collectie als geheel. Het colofon krijgt vanzelf de regel „Geraadpleegd via DBNL (KB, nationale bibliotheek).”

   Een tekst van elders (scan) zet je zelf als `bron.txt` neer.
2. **Opschonen.** `python3 gereedschap/opschonen.py boeken/<titel>` haalt paginanummers, afbreekstreepjes en losse witregels weg, maakt van `--`, van een los streepje tussen spaties en van een los streepje vóór een leesteken een gedachtestreep, krult aanhalingstekens, herkent verzen en citaten aan het inspringen en schrijft `tekst.txt`. Een afgebroken samenstelling houdt haar streepje als de auteur het elders zo schrijft (gouverneur-generaal). Controleer `afbrekingen.txt` en corrigeer daarna in `tekst.txt`; die wordt niet meer overschreven, tenzij je `--opnieuw` meegeeft. Een correctie die bij `--opnieuw` moet blijven, zet je in `boek.json` bij `vervangen`.
3. **Nakijken.** `python3 gereedschap/agent.py boeken/<titel>` doet het oordeelswerk: hoofdstukpatroon zoeken, titelpagina van de bron weghalen, opdracht en motto's opmaken, afbrekingen en cursief nakijken, kennelijke fouten herstellen, een concept-achterflap schrijven, en zetten en controleren tot er geen fouten meer zijn. Ontbreekt `bron.txt` of `tekst.txt`, dan doet het script stap 1 en 2 eerst. Het werkt alleen in de boekmap, moderniseert geen spelling en blijft van rechten, ISBN, nummer, titel en auteur af. Wat er veranderde en wat nog beslist moet worden, staat in `werkverslag.md` in de boekmap (niet onder versiebeheer); de wijzigingen zie je met `git diff boeken/<titel>`. Nodig: een API-sleutel in de omgeving (zie de kop van `gereedschap/agent.py`). Met `--stappen` begrens je het aantal rondes (standaard 80).
4. **Zetten.** `python3 gereedschap/bouw.py boeken/<titel>` schrijft naar `boeken/<titel>/uit/`:
   - `binnenwerk.pdf` — A6 (105 × 148 mm), EB Garamond, aangevuld tot een veelvoud van vier pagina's;
   - `omslag.pdf` — achterkant, rug en voorkant met 3 mm afloop; de rugdikte volgt uit het aantal pagina's × `papierdikte_mm`;
   - `gegevens.json` — paginatal, rugdikte en maat van het omslagvel, voor andere scripts.

   Met `--hulplijnen` komt er een omslag met snijrand en rug erbij, met `--voorbeeld` PNG's om snel te kijken.
5. **Controleren.** `python3 gereedschap/controle.py boeken/<titel>` kijkt of het boek de drukker in mag: zijn de rechten vrij (`sterfjaar` of `rechtenvrij` in `boek.json`), hebben binnenwerk en omslag de juiste maten, past de rug bij het paginatal, zijn alle lettertypes ingebed, en staan er nog paginanummers, rechte aanhalingstekens of open cursief in `tekst.txt`. Ook wijst het waarschijnlijke zetfouten aan (herhaalde letters, hoofdletter na komma, punt en kleine letter, spatie vóór leesteken, dubbel leesteken, aanhalingsteken dat niet sluit, los streepje aan een woord, `rn` voor `m`): per soort één waarschuwing met het aantal en een voorbeeld met regelnummer. Daarnaast controleert het de zetkwaliteit van het binnenwerk: kale pagina's (minder dan 8 tekstregels), weduwen (een korte laatste regel van een alinea bovenaan een pagina) en woorden die met een afbreekstreepje over een paginawissel lopen, elk als waarschuwing met aantal en voorbeeld (paginanummer en regel). Met `--rapport` komen alle plekken in `boeken/<titel>/uit/nalezen.txt`. Een aantekening van wie de tekst digitaliseerde is een fout, want die is niet van de auteur. Bij een fout (✗) eindigt het script met code 1; waarschuwingen (!) zijn om na te kijken. Ook vergelijkt het `boek.json` met het sitebestand met hetzelfde `nummer` in `site/boeken/`: verschilt `titel`, `auteur` of `kleur`, of hebben twee boekmappen of twee sitebestanden hetzelfde nummer, dan is dat een fout; een boek zonder sitebestand is een waarschuwing (een fout als `boek.json` een `status` heeft). Heeft het sitebestand `paginas`, dan moet dat gelijk zijn aan het paginatal in `uit/gegevens.json` (een verschil is een fout); ontbreekt `paginas` bij een gezet boek, dan is dat een waarschuwing. Mappen die met `_` beginnen worden overgeslagen. Het vervangt de proefdruk niet: lees de PDF altijd zelf voordat er iets naar de drukker gaat.

Opmaak in `tekst.txt` (het sjabloon zet die om):

| in tekst.txt | wordt |
| --- | --- |
| `# Kop` | hoofdstuk, begint op een nieuwe pagina |
| `## Kop` | onderdeel binnen een hoofdstuk |
| `@Naam: tekst` | replica in toneel: naam in kleine kapitalen, tekst erachter; meer regels in één blok blijven erbij |
| `( … )` | regieaanwijzing: los gecentreerd en cursief; in een replica wordt elk `( … )` zonder haakjes erin cursief gezet |
| `***` | scènewissel |
| `> tekst` | motto, opdracht, citaat of vers, ingesprongen en kleiner; meer regels (elk met `> `) blijven onder elkaar. Vóór het eerste hoofdstuk krijgen ze een eigen pagina in het voorwerk |
| `_cursief_` | cursief, binnen één alinea |
| `[12]` | verwijzing naar een noot, verhoogd |

Instellingen in `boek.json`:

| veld | betekenis |
| --- | --- |
| `nummer` | nummer in de reeks; koppelt aan het boekbestand in `site/boeken/` |
| `titel`, `auteur`, `kleur`, `achterflap` | overschrijven wat de site zegt (`kleur` is een token uit `uitvloed.css`, bijv. `reeks-07`) |
| `oorspronkelijk` | regel voor het colofon, bijv. „Eerste druk: Amsterdam, 1887.”; standaard „Eerste druk: <jaar van de site>.” |
| `sterfjaar` | jaar waarin de auteur overleed; een lijst als ook vertaler of illustrator meetellen. Rechtenvrij vanaf 1 januari van het 71e jaar daarna |
| `rechtenvrij` | in plaats van `sterfjaar`: waarom het boek gedrukt mag worden (eigen tekst, toestemming van de erven) |
| `isbn` | komt in colofon en op de achterkant |
| `gutenberg` | e-booknummer bij Project Gutenberg, voor `ophalen.py` |
| `dbnl` | titel-id bij DBNL, voor `ophalen.py` (in plaats van `gutenberg`) |
| `weglaten`, `behouden` | bij DBNL: lijsten met letterlijke koppen van onderdelen die niet van de auteur zijn en eruit moeten, of die wel van de auteur zijn en blijven |
| `bronvermelding` | regel in het colofon over de herkomst van de tekst; bij DBNL standaard „Geraadpleegd via DBNL (KB, nationale bibliotheek).” |
| `toneel` | `true` zet toneel uit Gutenberg (`NAAM (regie). tekst`, `EERSTE BEDRIJF.`, `EERSTE TOONEEL.`) om naar `@Naam: tekst`, `# Bedrijf` en `## Toneel`; decor en optredende personen onder een kop worden een regieaanwijzing |
| `hoofdstukpatroon` | reguliere expressie voor hoofdstukkoppen in de bron |
| `onderkoppatroon` | reguliere expressie voor onderkoppen binnen een hoofdstuk (`## `) |
| `streepjes`, `aanhalingstekens_krullen`, `citaten` | `false` zet het omzetten van `--` en losse streepjes, het krullen van aanhalingstekens of het herkennen van citaten uit |
| `weg` | lijst reguliere expressies voor regels die weg moeten (kopregels met titel of auteur) |
| `schrap` | lijst reguliere expressies voor alinea's vóór de eerste `# `-kop (zonder `> `) die weg moeten, zoals de titelpagina van de bron; past een patroon nergens, dan stopt het script |
| `vanaf`, `tot` | reguliere expressies in `bron.txt`: alles vóór het eerste stuk dat bij `vanaf` past blijft staan vanaf dat stuk, en alles vanaf het eerste stuk dat bij `tot` past vervalt; past een patroon nergens, dan stopt het script |
| `vervangen` | lijst van paren `["oud", "nieuw"]`: letterlijke vervangingen die `opschonen.py` als laatste doet, ook bij `--opnieuw`; staat `oud` nergens, dan stopt het script |
| `papierdikte_mm` | dikte van één vel (twee pagina's), op te vragen bij de drukker; standaard 0,1 |
| `rug_mm` | vaste rugdikte als de drukker die zelf opgeeft |
| `hoofdstukken_doorlopend` | `true`: een hoofdstuk begint niet op een nieuwe pagina maar na witruimte (voor brieven of korte hoofdstukken); standaard `false` |

`python3 -m unittest discover gereedschap` test de scripts (zonder netwerk); GitHub draait die tests en zet en controleert het proefboek bij elke wijziging.

In `boeken/` staan de eerste drie: *Max Havelaar* (№ 10), *De kleine Johannes* (№ 11) en *Eline Vere* (№ 12), en de proefboeken `_proef` en `_proef-lang` (lange titel) die GitHub bij elke wijziging zet en controleert.

## Proefdruk bestellen

Vraag bij de drukpartij na, en pas zo nodig `boek.json` of de sjablonen aan:

- **Formaat**: A6, 105 × 148 mm bijgesneden. Willen ze het binnenwerk met of zonder afloop? (Het binnenwerk heeft geen afloop nodig: niets loopt tot de rand.)
- **Paginatal**: veelvoud van vier is standaard; sommige drukkers willen 8 of 16.
- **Rug**: hun papierdikte of rekenformule, en of de omslag als één vel (zoals nu) of als losse voor- en achterkant moet.
- **Kleur**: Typst levert RGB. De meeste printing-on-demand-drukkers zetten dat zelf om naar CMYK; vraag of ze een PDF/X-bestand of een kleurprofiel eisen.
- **ISBN**: de achterkant houdt rechtsonder 36 × 22 mm vrij voor de streepjescode.

Bestel altijd eerst één proefdruk en controleer: marges bij de rug, rugtekst gecentreerd, kleur van de strook, afbrekingen.
Een boek toevoegen of een teller aanpassen doe je in `site/boeken/`. Hoe de server werkt en hoe je hem online zet staat in `server/README.md`. Bij elke pull request bouwt GitHub de site en draait de servertests.
