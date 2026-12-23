// Controles van laadReeks op thema's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { laadReeks } from '../reeks.mjs';

const boek = (nummer, extra = {}) => ({ nummer, titel: `Boek ${nummer}`, auteur: 'A', jaar: 1900, kort: 'k', status: 'binnenkort', kleur: 'reeks-04', ...extra });

function metReeks(t, reeks, boeken) {
  const map = mkdtempSync(join(tmpdir(), 'reeks-'));
  t.after(() => rmSync(map, { recursive: true }));
  mkdirSync(join(map, 'boeken'));
  writeFileSync(join(map, 'reeks.json'), JSON.stringify(reeks));
  for (const b of boeken) writeFileSync(join(map, 'boeken', `${b.nummer}.json`), JSON.stringify(b));
  return () => laadReeks(map);
}

test('onbekend thema geeft een fout', (t) => {
  assert.throws(metReeks(t, { themas: [{ slug: 'een', titel: 'Een' }] }, [boek(1, { thema: 'twee' })]), /thema twee staat niet in reeks\.json/);
});

test('thema zonder slug geeft een fout', (t) => {
  assert.throws(metReeks(t, { themas: [{ titel: 'Een' }] }, [boek(1)]), /geen slug/);
});

test('het uitgelichte boek heeft een opening nodig', (t) => {
  assert.throws(metReeks(t, { uitgelicht: 1 }, [boek(1), boek(2, { opening: 'Er was' })]), /opening/);
});

test('een boek zonder prijs kan alleen binnenkort zijn', (t) => {
  assert.throws(metReeks(t, {}, [boek(1, { prijsbekend: false, status: 'pre-order' })]), /zonder prijs/);
  assert.equal(metReeks(t, {}, [boek(1, { prijsbekend: false })])().boeken.length, 1);
});

test('een thema bevat precies de boeken met dat thema', (t) => {
  const reeks = metReeks(t, { themas: [{ slug: 'een', titel: 'Een' }] }, [boek(1, { thema: 'een' }), boek(2), boek(3, { thema: 'een', status: 'pre-order' })])();
  assert.deepEqual(reeks.themas[0].boeken.map((b) => b.nummer), [3, 1]);
  assert.equal(reeks.themas[0].pad, '/verkennen/een/');
  assert.equal(reeks.inPreorder, 1);
});
