// Leest de reeks van uitvloed: instellingen uit reeks.json en één bestand per boek uit boeken/.
// Gebruikt door de site (src/_data/reeks.mjs) en door de server.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = fileURLToPath(new URL('.', import.meta.url));
const VERPLICHT = ['nummer', 'titel', 'auteur', 'jaar', 'kort', 'status', 'kleur'];
// Zonder deze drie kan een boek niet open voor reserveren.
const VOOR_PREORDER = ['prijs', 'drempel', 'einddatum'];
const STANDAARDPRIJS = 10;
const STATUSSEN = ['pre-order', 'verschenen', 'binnenkort', 'uitverkocht'];

// /reeks/07-de-stille-kade/
export const boekSlug = (b) => String(b.nummer).padStart(2, '0') + '-' + b.titel.toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const boekPad = (b) => `/reeks/${boekSlug(b)}/`;
export const auteurSlug = (naam) => String(naam).toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const auteurPad = (auteur) => `/reeks/auteur/${auteurSlug(auteur)}/`;

// Een bestaande dag als jjjj-mm-dd; 2027-02-30 valt af.
function isDatum(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

// Reserveren kan tot en met de einddatum, Nederlandse tijd.
export function reserverenOpen(b, nu = new Date()) {
  if (b.status !== 'pre-order') return false;
  return !b.einddatum || nu.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' }) <= b.einddatum;
}

// Vouwt een regel van het agendabestand op 75 bytes, zoals RFC 5545 vraagt.
function vouw(regel) {
  const delen = [];
  let rest = regel;
  let max = 75;
  while (Buffer.byteLength(rest) > max) {
    let n = max;
    while (Buffer.byteLength(rest.slice(0, n)) > max) n--;
    delen.push(rest.slice(0, n));
    rest = rest.slice(n);
    max = 74;
  }
  delen.push(rest);
  return delen.join('\r\n ');
}

const tekstEscape = (t) => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// Eén hele dag in de agenda op de einddatum van het reserveren (.ics, CRLF).
export function agendaBestand(b, gemaakt = new Date(), site = 'https://uitvloed.nl') {
  const dag = b.einddatum.replaceAll('-', '');
  const volgende = new Date(`${b.einddatum}T00:00:00Z`);
  volgende.setUTCDate(volgende.getUTCDate() + 1);
  const stamp = gemaakt.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const slug = b.slug ?? boekSlug(b);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//uitvloed//reeks//NL', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${slug}-einddatum@uitvloed.nl`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${dag}`,
    `DTEND;VALUE=DATE:${volgende.toISOString().slice(0, 10).replaceAll('-', '')}`,
    `SUMMARY:${tekstEscape(`Laatste dag om te reserveren: ${b.titel}`)}`,
    `URL:${site}${b.pad ?? boekPad(b)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].map(vouw).join('\r\n') + '\r\n';
}

export function laadReeks(map = HIER) {
  const reeks = JSON.parse(readFileSync(join(map, 'reeks.json'), 'utf8'));
  const themas = reeks.themas ?? [];
  const zonder = themas.find((t) => !t.slug);
  if (zonder) throw new Error(`reeks.json: thema ${zonder.titel} heeft geen slug.`);
  const boekenMap = join(map, 'boeken');
  const boeken = readdirSync(boekenMap).filter((f) => f.endsWith('.json')).map((f) => {
    const b = JSON.parse(readFileSync(join(boekenMap, f), 'utf8'));
    const mist = VERPLICHT.filter((v) => b[v] === undefined || b[v] === '');
    if (mist.length) throw new Error(`boeken/${f}: ${mist.join(', ')} ontbreekt.`);
    if (b.thema && !themas.some((t) => t.slug === b.thema)) throw new Error(`boeken/${f}: thema ${b.thema} staat niet in reeks.json.`);
    if (!STATUSSEN.includes(b.status)) throw new Error(`boeken/${f}: status moet een van ${STATUSSEN.join(', ')} zijn.`);
    if (b.prijsbekend === false && b.status !== 'binnenkort') throw new Error(`boeken/${f}: zonder prijs kan alleen bij status binnenkort.`);
    for (const v of ['prijs', 'drempel']) {
      if (b[v] !== undefined && !(typeof b[v] === 'number' && b[v] > 0)) throw new Error(`boeken/${f}: ${v} moet een getal boven 0 zijn.`);
    }
    if (b.drempel !== undefined && !Number.isInteger(b.drempel)) throw new Error(`boeken/${f}: drempel moet een heel getal zijn.`);
    if (b.paginas !== undefined) {
      if (!(typeof b.paginas === 'number' && b.paginas > 0)) throw new Error(`boeken/${f}: paginas moet een getal boven 0 zijn.`);
      if (!Number.isInteger(b.paginas)) throw new Error(`boeken/${f}: paginas moet een heel getal zijn.`);
      if (b.paginas % 4) throw new Error(`boeken/${f}: paginas moet een veelvoud van vier zijn.`);
    }
    if (b.einddatum !== undefined && !isDatum(b.einddatum)) throw new Error(`boeken/${f}: einddatum moet een datum als 2027-03-31 zijn.`);
    if (b.status === 'pre-order') {
      const open = VOOR_PREORDER.filter((v) => b[v] === undefined);
      if (open.length) throw new Error(`boeken/${f}: status pre-order kan pas met ${open.join(', ')}.`);
    }
    const pad = boekPad(b);
    return {
      ...b, prijs: b.prijs ?? STANDAARDPRIJS, drempel: b.drempel ?? reeks.doel, slug: boekSlug(b), pad, auteurPad: auteurPad(b.auteur),
      agendaPad: b.status === 'pre-order' && b.einddatum && reserverenOpen(b) ? `${pad}einddatum.ics` : undefined,
    };
  }).sort((a, b) => b.nummer - a.nummer);

  const dubbel = boeken.find((b, i) => boeken.findIndex((c) => c.nummer === b.nummer) !== i);
  if (dubbel) throw new Error(`Nummer ${dubbel.nummer} komt twee keer voor in boeken/.`);
  if (reeks.uitgelicht !== undefined && !boeken.some((b) => b.nummer === reeks.uitgelicht)) {
    throw new Error(`reeks.json: uitgelicht boek ${reeks.uitgelicht} staat niet in boeken/.`);
  }
  if (boeken.some((b) => b.opening) && !boeken.some((b) => b.opening && b.nummer === reeks.uitgelicht)) {
    throw new Error('reeks.json: het uitgelichte boek heeft een `opening` nodig; het staat als eerste op de hoofdpagina.');
  }
  return {
    ...reeks,
    boeken: vulAan(boeken, themas),
    agenda: boeken.filter((b) => b.agendaPad),
    inPreorder: boeken.filter((b) => b.status === 'pre-order').length,
    themas: themas.map((t) => ({ ...t, pad: `/verkennen/${t.slug}/`, boeken: boeken.filter((b) => b.thema === t.slug) })),
    auteurs: lijstAuteurs(boeken),
  };
}

// Eén pagina per auteursnaam zoals die in boeken/ staat; meerdere namen in één veld blijven één pagina.
function lijstAuteurs(boeken) {
  const perSlug = new Map();
  for (const b of [...boeken].sort((a, b) => a.nummer - b.nummer)) {
    const slug = auteurSlug(b.auteur);
    if (!perSlug.has(slug)) perSlug.set(slug, { slug, naam: b.auteur, pad: b.auteurPad, boeken: [] });
    perSlug.get(slug).boeken.push(b);
  }
  return [...perSlug.values()].sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
}

// Buren op nummer (vorige = lager nummer) en hooguit drie andere boeken voor „Meer”:
// eerst dezelfde auteur, dan hetzelfde thema. De verwezen boeken blijven kaal, zodat er geen kring ontstaat.
function vulAan(boeken, themas) {
  const opNummer = [...boeken].sort((a, b) => a.nummer - b.nummer);
  const kaal = opNummer.map((b) => ({ ...b }));
  const themaTitels = new Map(themas.map((t) => [t.slug, t.titel]));
  const door = kaal.map((b, i) => {
    const zelfdeAuteur = kaal.filter((x) => x !== b && x.auteur === b.auteur);
    const zelfdeThema = b.thema ? kaal.filter((x) => x !== b && x.thema === b.thema && x.auteur !== b.auteur) : [];
    const meer = [...zelfdeAuteur, ...zelfdeThema].slice(0, 3);
    let meerKop = null;
    if (meer.length) {
      meerKop = zelfdeAuteur.length ? `Meer van ${b.auteur}` : `Meer in ${themaTitels.get(b.thema)}`;
    }
    return {
      ...b,
      vorige: i > 0 ? kaal[i - 1] : null,
      volgende: i + 1 < kaal.length ? kaal[i + 1] : null,
      meer,
      meerKop,
    };
  });
  return door.sort((a, b) => b.nummer - a.nummer);
}
