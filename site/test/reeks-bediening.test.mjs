// Controleert op de gebouwde reekspagina dat de bediening zonder JavaScript verborgen is en dat de lege staat bestaat.
// Draai eerst `npm run build` in site/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UITVOER_MAP } from './hulp.mjs';

const pad = join(UITVOER_MAP, 'reeks', 'index.html');
const overslaan = existsSync(pad) ? false : 'site/_site/reeks/index.html ontbreekt; draai eerst `npm run build` in site/.';

test('filter-, thema- en sorteerbediening staan zonder JavaScript verborgen', { skip: overslaan }, () => {
  const html = readFileSync(pad, 'utf8');
  const groepen = html.match(/<div class="uv-chips"[^>]*>/g) || [];
  // Bij één status of één thema worden de groepen niet gerenderd; waar ze er zijn, moeten ze verborgen zijn.
  for (const g of groepen) assert.match(g, /\bhidden\b/, g);
  const sorteer = html.match(/<div class="uv-zoek uv-sorteer"[^>]*>/);
  assert.ok(sorteer, 'geen .uv-sorteer gevonden');
  assert.match(sorteer[0], /\bhidden\b/);
});

test('het lege-staatblok met "Alles tonen" bestaat', { skip: overslaan }, () => {
  const html = readFileSync(pad, 'utf8');
  assert.match(html, /<div class="uv-leeg" data-leeg hidden>/);
  assert.match(html, /<button[^>]*data-wis[^>]*>Alles tonen<\/button>/);
});
