// Maakt de omslagbeelden (1200×630) voor de voorpagina en elke boekpagina.
// De kaft links is dezelfde vorm als op de site; de kleur komt uit uitvloed.css.
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { laadReeks } from './reeks.mjs';

const HIER = fileURLToPath(new URL('.', import.meta.url));
const CSS = join(HIER, 'statisch/uitvloed.css');
const LETTERS = join(HIER, '../sjablonen/letters');
const FONT_REGULAR = join(LETTERS, 'texgyreheros-regular.otf');
const FONT_BOLD = join(LETTERS, 'texgyreheros-bold.otf');

const PAPER = '#e3e2de';
const INK = '#121211';
const MUTED = '#55544f';
const ONREEKS = '#f6f2e9';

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

export function maakSvg(boek, kleur) {
  const titelKaft = afbreken(boek.titel, 16);
  const titelRechts = afbreken(boek.titel, 22, 4);
  const nummer = '№ ' + String(boek.nummer).padStart(2, '0');
  const jaarNummer = `${boek.jaar} · ${nummer}`;
  const font = 'TeX Gyre Heros, sans-serif';

  const kaftTitel = titelKaft.map((regel, i) =>
    `<text x="300" y="${196 + i * 44}" text-anchor="middle" font-family="${font}" font-size="40" fill="${ONREEKS}">${ontsnap(regel)}</text>`).join('\n  ');
  const kaftAuteur = `<text x="300" y="531" text-anchor="middle" font-family="${font}" font-size="22" font-weight="700" fill="${ONREEKS}">${ontsnap(boek.auteur)}</text>`;

  const eersteRegel = 200;
  const rechtsTitel = titelRechts.map((regel, i) =>
    `<text x="540" y="${eersteRegel + i * 61.6}" font-family="${font}" font-size="56" letter-spacing="-2.24" fill="${INK}">${ontsnap(regel)}</text>`).join('\n  ');
  const auteurY = eersteRegel + (titelRechts.length - 1) * 61.6 + 74;
  const rechtsAuteur = `<text x="540" y="${auteurY}" font-family="${font}" font-size="28" fill="${MUTED}">${ontsnap(boek.auteur)}</text>`;
  const rechtsJaar = `<text x="540" y="${auteurY + 48}" font-family="${font}" font-size="22" fill="${MUTED}">${ontsnap(jaarNummer)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${PAPER}"/>
  <rect x="120" y="63" width="360" height="504" fill="${kleur}"/>
  <text x="142" y="95" font-family="${font}" font-size="22" font-weight="700" fill="${ONREEKS}">uitvloed</text>
  <text x="458" y="95" text-anchor="end" font-family="${font}" font-size="22" font-weight="700" fill="${ONREEKS}">${nummer}</text>
  ${kaftTitel}
  ${kaftAuteur}
  ${rechtsTitel}
  ${rechtsAuteur}
  ${rechtsJaar}
</svg>`;
}

export async function maakPng(boek, tokens) {
  const svg = maakSvg(boek, kleurcode(tokens, boek.kleur));
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: {
      fontFiles: [FONT_REGULAR, FONT_BOLD],
      loadSystemFonts: false,
      defaultFontFamily: 'TeX Gyre Heros',
    },
  });
  return resvg.render().asPng();
}

// Schrijft _site/og/<nummer>.png voor elk boek en _site/og/index.png voor het uitgelichte boek.
export async function bouwOg(uitvoerMap = '_site') {
  const map = resolve(HIER, uitvoerMap, 'og');
  await mkdir(map, { recursive: true });
  const bestanden = await readdir(join(HIER, 'boeken')).catch(() => []);
  if (!bestanden.some((f) => f.endsWith('.json'))) return;
  const reeks = laadReeks();
  const tokens = await leesKleuren();
  for (const boek of reeks.boeken) {
    await writeFile(join(map, `${boek.nummer}.png`), await maakPng(boek, tokens));
  }
  const uitgelicht = reeks.boeken.find((b) => b.nummer === reeks.uitgelicht);
  if (uitgelicht) {
    await writeFile(join(map, 'index.png'), await maakPng(uitgelicht, tokens));
  }
  return reeks;
}
