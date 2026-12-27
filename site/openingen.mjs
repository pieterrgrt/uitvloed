// Legt de eerste bladzijden van elk boek vast in statisch/openingen/<nummer>.txt, voor de hoofdpagina.
// De boekteksten staan buiten site/ en zijn er bij de bouw op de server niet; daarom staan de openingen in git.
// Draai `node openingen.mjs` na een wijziging in boeken/<titel>/tekst.txt; de test vergelijkt ze.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { laadReeks } from './reeks.mjs';

const HIER = fileURLToPath(new URL('.', import.meta.url));
export const TEKSTEN = join(HIER, '../boeken');
const LENGTE = 14000;

export const openingPad = (nummer) => join(HIER, 'statisch/openingen', `${nummer}.txt`);

// Lopende tekst vanaf `begin`: zonder koppen, spreker-@ bij toneel, scènewissels, cursiefstreepjes en nootnummers, tot een hele zin.
export function maakOpening(tekst, begin, lengte = LENGTE) {
  const start = tekst.indexOf(begin);
  if (start < 0) throw new Error(`"${begin}" staat niet in de tekst.`);
  const loop = tekst.slice(start, start + lengte * 2).split('\n')
    .filter((r) => !/^(#|\*\*\*\s*$)/.test(r))
    .map((r) => r.replace(/^>\s?/, '').replace(/^@/, ''))
    .join(' ')
    .replace(/_/g, '')
    .replace(/\[\d+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (loop.length <= lengte) return loop;
  const einde = Math.max(...['. ', '! ', '? '].map((t) => loop.lastIndexOf(t, lengte)));
  return loop.slice(0, einde + 1);
}

// Boeknummer → map in boeken/. Mappen met _ zijn proeven.
function boekMappen() {
  return new Map(readdirSync(TEKSTEN).filter((m) => !m.startsWith('_') && existsSync(join(TEKSTEN, m, 'boek.json')))
    .map((m) => [JSON.parse(readFileSync(join(TEKSTEN, m, 'boek.json'), 'utf8')).nummer, m]));
}

export function maakOpeningen() {
  const mappen = boekMappen();
  return laadReeks().boeken.filter((b) => b.opening).map((b) => {
    const map = mappen.get(b.nummer);
    if (!map) throw new Error(`Geen boekmap met nummer ${b.nummer}.`);
    return { nummer: b.nummer, tekst: maakOpening(readFileSync(join(TEKSTEN, map, 'tekst.txt'), 'utf8'), b.opening) };
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  mkdirSync(join(HIER, 'statisch/openingen'), { recursive: true });
  for (const { nummer, tekst } of maakOpeningen()) {
    writeFileSync(openingPad(nummer), tekst + '\n');
    console.log(`№ ${nummer}: ${tekst.length} tekens`);
  }
}
