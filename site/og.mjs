// Maakt de omslagbeelden (1200×630) voor de voorpagina en elke boekpagina.
// De kleuren komen uit uitvloed.css, de letters uit letters/.
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { laadReeks } from './reeks.mjs';

const HIER = fileURLToPath(new URL('.', import.meta.url));
const CSS = join(HIER, 'statisch/uitvloed.css');
// Eigen kopie binnen site/: bij de bouw op de server zijn er geen andere mappen.
const LETTERS = join(HIER, 'letters');
export const FONTS = ['texgyreheros-regular.otf', 'texgyreheros-bold.otf', 'EBGaramond-Regular.ttf', 'EBGaramond-Italic.ttf', 'EBGaramond-ItalicExtraBold.ttf']
  .map((f) => join(LETTERS, f));
const SANS = 'TeX Gyre Heros';
const SERIF = 'EB Garamond';
const ZWAAR = 'EB Garamond Zwaar';

// Zoekt de kleur (bijv. reeks-07) op in de stylesheet en volgt var(--…).
export async function leesKleuren() {
  const css = await readFile(CSS, 'utf8');
  return Object.fromEntries([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

export function kleurcode(tokens, naam) {
  let waarde = tokens[naam];
  if (!waarde) throw new Error(`Kleur --${naam} staat niet in uitvloed.css.`);
  while (true) {
    const m = /^var\(--([\w-]+)\)$/.exec(waarde);
    if (!m) return waarde;
    waarde = tokens[m[1]];
    if (!waarde) throw new Error(`Kleur --${m[1]} staat niet in uitvloed.css.`);
  }
}

const ontsnap = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Breekt een titel per woord af op ongeveer `breedte` tekens per regel.
export function afbreken(tekst, breedte, maxRegels = Infinity) {
  const regels = [];
  for (const woord of String(tekst).split(/\s+/).filter(Boolean)) {
    const laatste = regels[regels.length - 1];
    if (laatste && (laatste + ' ' + woord).length <= breedte) {
      regels[regels.length - 1] = laatste + ' ' + woord;
    } else {
      regels.push(woord);
    }
  }
  if (regels.length > maxRegels) {
    return [...regels.slice(0, maxRegels - 1), regels.slice(maxRegels - 1).join(' ')];
  }
  return regels;
}

// Eén regel tekst op het beeld.
const regel = (x, y, corps, kleur, tekst, extra = '') =>
  `<text x="${x}" y="${y}" font-size="${corps}" fill="${kleur}" ${extra}>${ontsnap(tekst)}</text>`;
const sans = (dik = true) => `font-family="${SANS}"${dik ? ' font-weight="700"' : ''}`;
const veld = (k, inhoud) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="${k('goud')}"/>
${inhoud.join('\n')}
</svg>`;
const grote = (k, letter, x, y, corps) =>
  regel(x, y, corps, k('goud-licht'), letter, `font-family="${ZWAAR}" font-style="italic" text-anchor="middle"`);

// Een boek: de kaft links, zoals op de site, en rechts de titel over de beginletter.
export function maakSvg(boek, tokens) {
  const k = (naam) => kleurcode(tokens, naam);
  const nummer = '№ ' + String(boek.nummer).padStart(2, '0');
  const kaftTitel = afbreken(boek.titel, 18);
  const titel = afbreken(boek.titel, 12, 4);
  const corps = Math.min(104, 610 / (Math.max(...titel.map((r) => r.length)) * 0.52), 380 / titel.length);
  const onder = 500;
  return veld(k, [
    grote(k, boek.letter ?? boek.titel[0], 930, 610, 720),
    `<rect x="90" y="70" width="348" height="490" fill="${k('cover')}"/><rect x="90" y="70" width="348" height="47" fill="${k(boek.kleur)}"/>`,
    `<rect x="438" y="72" width="6" height="488" fill="${k('page')}"/>`,
    regel(111, 100, 19, k('on-reeks'), 'uitvloed', sans()),
    regel(417, 100, 19, k('on-reeks'), nummer, `${sans()} text-anchor="end"`),
    `<rect x="238" y="162" width="52" height="2" fill="${k(boek.kleur)}"/>`,
    ...kaftTitel.map((r, i) => regel(264, 220 + i * 43, 38, k('cover-ink'), r, `font-family="${SERIF}" font-style="italic" text-anchor="middle"`)),
    regel(264, 522, 16, k('cover-ink'), boek.auteur.toUpperCase(), `${sans()} letter-spacing="1.3" text-anchor="middle"`),
    ...titel.map((r, i) => regel(510, onder - 62 - (titel.length - 1 - i) * corps * 0.9, corps, k('wijn'), r, `${sans()} letter-spacing="${-corps * 0.055}"`)),
    regel(512, onder, 40, k('wijn'), boek.auteur, `font-family="${SERIF}"`),
    regel(512, onder + 50, 26, k('wijn'), `${boek.jaar} · ${nummer}`, sans()),
  ]);
}

// De voorpagina: het woordmerk over de beginletter, met de titels in de rug.
export function maakIndexSvg(boeken, uitgelicht, tokens) {
  const k = (naam) => kleurcode(tokens, naam);
  const rug = boeken.filter((b) => b.opening).sort((a, b) => a.nummer - b.nummer).slice(0, 3);
  const breed = 1200 / rug.length;
  return veld(k, [
    grote(k, uitgelicht.letter ?? uitgelicht.titel[0], 740, 470, 700),
    regel(52, 440, 300, k('wijn'), 'uitvloed', `${sans()} letter-spacing="-18"`),
    `<rect y="490" width="1200" height="140" fill="${k('wijn')}"/>`,
    ...rug.flatMap((b, i) => [
      i ? `<rect x="${i * breed}" y="490" width="1" height="140" fill="${k('wijn-lijn')}"/>` : '',
      regel(i * breed + 60, 556, 42, k('goud-tekst'), b.titel, `font-family="${SERIF}" font-style="italic" letter-spacing="-0.8"`),
      regel(i * breed + 60, 594, 25, k('goud-tekst'), b.auteur, `font-family="${SERIF}"`),
    ]),
  ]);
}

export function maakPng(svg) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: SANS },
  });
  return resvg.render().asPng();
}

// Schrijft _site/og/<nummer>.png voor elk boek en _site/og/index.png voor de voorpagina.
export async function bouwOg(uitvoerMap = '_site') {
  const map = resolve(HIER, uitvoerMap, 'og');
  await mkdir(map, { recursive: true });
  const bestanden = await readdir(join(HIER, 'boeken')).catch(() => []);
  if (!bestanden.some((f) => f.endsWith('.json'))) return;
  const reeks = laadReeks();
  const tokens = await leesKleuren();
  for (const boek of reeks.boeken) {
    await writeFile(join(map, `${boek.nummer}.png`), maakPng(maakSvg(boek, tokens)));
  }
  const uitgelicht = reeks.boeken.find((b) => b.nummer === reeks.uitgelicht);
  if (uitgelicht) {
    await writeFile(join(map, 'index.png'), maakPng(maakIndexSvg(reeks.boeken, uitgelicht, tokens)));
  }
  return reeks;
}
