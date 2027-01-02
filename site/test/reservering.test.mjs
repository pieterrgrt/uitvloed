// Gereserveerd-label op kaarten en de einddatum op de accountpagina.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

await import('../statisch/reservering.js');
const { markeerGereserveerd, reserveerRegel } = globalThis;

function kaart(nummer) {
  const attrs = new Map([['data-nummer', String(nummer)]]);
  const label = { hidden: true };
  return {
    attrs, label,
    getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
    querySelector: () => label,
  };
}

test('markeerGereserveerd markeert alleen de gereserveerde kaarten', () => {
  const [a, b] = [kaart(1), kaart(2)];
  markeerGereserveerd({ querySelectorAll: () => [a, b] }, [2]);
  assert.equal(a.attrs.has('data-gereserveerd'), false);
  assert.equal(a.label.hidden, true);
  assert.equal(b.attrs.has('data-gereserveerd'), true);
  assert.equal(b.label.hidden, false);
});

test('reserveerRegel: einddatum in het Nederlands, gesloten of niets', () => {
  assert.equal(reserveerRegel('2027-03-15', '2027-01-02'), ' · reserveren kan tot 15 maart 2027');
  assert.equal(reserveerRegel('2027-03-15', '2027-03-15'), ' · reserveren kan tot 15 maart 2027');
  assert.equal(reserveerRegel('2027-03-15', '2027-03-16'), ' · reserveren is gesloten');
  assert.equal(reserveerRegel(null, '2027-01-02'), '');
});

const UITVOER = fileURLToPath(new URL('../_site/', import.meta.url));
test('de gebouwde reekspagina heeft data-nummer en een verborgen label, zonder data-gereserveerd', { skip: !existsSync(join(UITVOER, 'reeks', 'index.html')) }, () => {
  const html = readFileSync(join(UITVOER, 'reeks', 'index.html'), 'utf8');
  assert.match(html, /class="uv-item"[^>]*data-nummer="\d+"/);
  assert.match(html, /data-gereserveerd-label hidden/);
  assert.doesNotMatch(html, /data-gereserveerd(?!-label)/);
  assert.ok(html.indexOf('/reservering.js') !== -1 && html.indexOf('/reservering.js') < html.indexOf('/uitvloed.js'));
});
