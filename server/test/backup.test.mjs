import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db.mjs';
import { maakBackup } from '../src/backup.mjs';

test('maakt een kopie van de database in de map backups', () => {
  const map = mkdtempSync(join(tmpdir(), 'uv-backup-'));
  const bron = join(map, 'uitvloed.db');
  const db = openDatabase(bron);
  db.gebruikerVoor('lezer@voorbeeld.nl');
  db.sluiten();

  const doel = maakBackup({ bron });

  assert.equal(dirname(doel), join(map, 'backups'));
  assert.match(doel, /uitvloed-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.db$/);
  assert.ok(existsSync(doel));
  assert.ok(statSync(doel).size > 0);

  const kopie = new DatabaseSync(doel);
  assert.equal(kopie.prepare('SELECT COUNT(*) AS aantal FROM gebruikers').get().aantal, 1);
  kopie.close();
});

test('gebruikt de opgegeven map en maakt die zo nodig aan', () => {
  const map = mkdtempSync(join(tmpdir(), 'uv-backup-'));
  const bron = join(map, 'uitvloed.db');
  const db = openDatabase(bron);
  db.sluiten();
  const andereMap = join(map, 'elders', 'kopieen');

  const doel = maakBackup({ bron, map: andereMap });

  assert.equal(dirname(doel), andereMap);
  assert.ok(existsSync(doel));
});
