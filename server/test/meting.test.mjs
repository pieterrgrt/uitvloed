import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db.mjs';
import { meet } from '../src/meting.mjs';

const vandaag = new Date().toISOString().slice(0, 10);

test('een lege database geeft nullen', () => {
  const db = openDatabase(':memory:');
  assert.deepEqual(meet(db), { datum: vandaag, reserveringen: 0, per_boek: {}, lezers: 0 });
  db.sluiten();
});

test('telt reserveringen per boek en het aantal lezers', () => {
  const db = openDatabase(':memory:');
  const een = db.gebruikerVoor('een@voorbeeld.nl').id;
  const twee = db.gebruikerVoor('twee@voorbeeld.nl').id;
  db.preorderPlaatsen(een, 7);
  db.preorderPlaatsen(een, 8);
  db.preorderPlaatsen(twee, 7);
  assert.deepEqual(meet(db), { datum: vandaag, reserveringen: 3, per_boek: { 7: 2, 8: 1 }, lezers: 2 });
  db.sluiten();
});

test('na annuleren daalt het aantal', () => {
  const db = openDatabase(':memory:');
  const een = db.gebruikerVoor('een@voorbeeld.nl').id;
  const twee = db.gebruikerVoor('twee@voorbeeld.nl').id;
  db.preorderPlaatsen(een, 7);
  db.preorderPlaatsen(een, 8);
  db.preorderPlaatsen(twee, 7);

  db.preorderAnnuleren(een, 8);
  assert.deepEqual(meet(db), { datum: vandaag, reserveringen: 2, per_boek: { 7: 2 }, lezers: 2 });

  db.preorderAnnuleren(twee, 7);
  assert.deepEqual(meet(db), { datum: vandaag, reserveringen: 1, per_boek: { 7: 1 }, lezers: 1 });
  db.sluiten();
});

test('de uitvoer bevat geen e-mailadressen', () => {
  const db = openDatabase(':memory:');
  const id = db.gebruikerVoor('geheim@voorbeeld.nl').id;
  db.preorderPlaatsen(id, 7);
  const tekst = JSON.stringify(meet(db));
  assert.ok(!tekst.includes('geheim@voorbeeld.nl'));
  assert.ok(!tekst.includes('voorbeeld.nl'));
  db.sluiten();
});

test('de meting draait als commando op een tijdelijke database', () => {
  const map = mkdtempSync(join(tmpdir(), 'uv-meting-'));
  const pad = join(map, 'uitvloed.db');
  const db = openDatabase(pad);
  const id = db.gebruikerVoor('commando@voorbeeld.nl').id;
  db.preorderPlaatsen(id, 7);
  db.sluiten();

  const script = fileURLToPath(new URL('../src/meting.mjs', import.meta.url));
  const uitvoer = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', script], {
    env: { ...process.env, UV_DATABASE: pad },
    encoding: 'utf8',
  });
  const meting = JSON.parse(uitvoer);
  assert.deepEqual(meting, { datum: vandaag, reserveringen: 1, per_boek: { 7: 1 }, lezers: 1 });
  assert.ok(!uitvoer.includes('commando@voorbeeld.nl'));
});
