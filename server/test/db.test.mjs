import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db.mjs';

test('opruimen wist verlopen inloglinks en sessies maar laat geldige staan', () => {
  const db = openDatabase(':memory:');
  const nu = Date.now();
  const gebruiker = db.gebruikerVoor('lezer@voorbeeld.nl').id;
  db.linkOpslaan('verlopen-link', 'lezer@voorbeeld.nl', '/account/', nu - 1000);
  db.linkOpslaan('geldige-link', 'lezer@voorbeeld.nl', '/account/', nu + 60_000);
  db.sessieOpslaan('verlopen-sessie', gebruiker, nu - 1000);
  db.sessieOpslaan('geldige-sessie', gebruiker, nu + 60_000);

  db.opruimen();

  assert.equal(db.linkPakken('verlopen-link'), undefined);
  assert.equal(db.linkPakken('geldige-link').email, 'lezer@voorbeeld.nl');
  assert.equal(db.sessieZoeken('verlopen-sessie'), undefined);
  assert.equal(db.sessieZoeken('geldige-sessie').id, gebruiker);
  db.sluiten();
});

test('een inloglink is maar één keer te gebruiken', () => {
  const db = openDatabase(':memory:');
  db.linkOpslaan('hash', 'lezer@voorbeeld.nl', '/reeks/', Date.now() + 60_000);
  assert.equal(db.linkPakken('hash').terug, '/reeks/');
  assert.equal(db.linkPakken('hash'), undefined);
  db.sluiten();
});

test('sessieZoeken geeft niets voor een verlopen sessie', () => {
  const db = openDatabase(':memory:');
  const gebruiker = db.gebruikerVoor('lezer@voorbeeld.nl').id;
  db.sessieOpslaan('verlopen', gebruiker, Date.now() - 1);
  assert.equal(db.sessieZoeken('verlopen'), undefined);
  db.sessieOpslaan('geldig', gebruiker, Date.now() + 60_000);
  assert.equal(db.sessieZoeken('geldig').email, 'lezer@voorbeeld.nl');
  db.sluiten();
});

test('verwijderen van een gebruiker wist zijn sessies en pre-orders', () => {
  const map = mkdtempSync(join(tmpdir(), 'uv-db-'));
  const pad = join(map, 'uitvloed.db');
  let db = openDatabase(pad);
  const gebruiker = db.gebruikerVoor('weg@voorbeeld.nl').id;
  db.sessieOpslaan('sessie', gebruiker, Date.now() + 60_000);
  db.preorderPlaatsen(gebruiker, 7);
  db.sluiten();

  const ruw = new DatabaseSync(pad);
  ruw.exec('PRAGMA foreign_keys = ON');
  const tel = (tabel) => ruw.prepare(`SELECT COUNT(*) AS aantal FROM ${tabel}`).get().aantal;
  assert.equal(tel('sessies'), 1);
  assert.equal(tel('preorders'), 1);

  ruw.prepare('DELETE FROM gebruikers WHERE id = ?').run(gebruiker);
  assert.equal(tel('sessies'), 0);
  assert.equal(tel('preorders'), 0);
  ruw.close();

  db = openDatabase(pad);
  assert.equal(db.sessieZoeken('sessie'), undefined);
  assert.deepEqual(db.preordersVan(gebruiker), []);
  db.sluiten();
});

test('gebruikerWissen ruimt sessies en pre-orders op en laat andere gebruikers staan', () => {
  const db = openDatabase(':memory:');
  const a = db.gebruikerVoor('a@voorbeeld.nl').id;
  const b = db.gebruikerVoor('b@voorbeeld.nl').id;
  db.sessieOpslaan('sessie-a', a, Date.now() + 60_000);
  db.preorderPlaatsen(a, 7);
  db.preorderPlaatsen(b, 7);
  assert.equal(db.gebruikerWissen(a), true);
  assert.equal(db.sessieZoeken('sessie-a'), undefined);
  assert.deepEqual(db.preordersVan(a), []);
  assert.equal(db.tellers()[7], 1);
  assert.equal(db.gebruikerWissen(a), false);
  db.sluiten();
});
