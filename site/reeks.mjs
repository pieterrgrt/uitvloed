// Leest de reeks van uitvloed: instellingen uit reeks.json en één bestand per boek uit boeken/.
// Gebruikt door de site (src/_data/reeks.mjs) en door de server.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = fileURLToPath(new URL('.', import.meta.url));
const VERPLICHT = ['nummer', 'titel', 'auteur', 'jaar', 'kort', 'status', 'kleur'];
const STATUSSEN = ['pre-order', 'verschenen', 'binnenkort', 'uitverkocht'];

// /reeks/07-de-stille-kade/
export const boekSlug = (b) => String(b.nummer).padStart(2, '0') + '-' + b.titel.toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const boekPad = (b) => `/reeks/${boekSlug(b)}/`;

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
    return { ...b, slug: boekSlug(b), pad: boekPad(b) };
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
    inPreorder: boeken.filter((b) => b.status === 'pre-order').length,
    themas: themas.map((t) => ({ ...t, pad: `/verkennen/${t.slug}/`, boeken: boeken.filter((b) => b.thema === t.slug) })),
  };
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
