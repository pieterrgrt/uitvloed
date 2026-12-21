// Meet de echte reserveringen in de database, zonder e-mailadressen of gebruikers-id's.
// Gebruik (op de server): npm run meting
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.mjs';

const standaard = (rel) => fileURLToPath(new URL(rel, import.meta.url));

export function meet(db) {
  const { reserveringen, per_boek, lezers } = db.meting();
  return { datum: new Date().toISOString().slice(0, 10), reserveringen, per_boek, lezers };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pad = process.env.UV_DATABASE ?? standaard('../data/uitvloed.db');
  let db;
  try {
    db = openDatabase(pad, { alleenLezen: true });
  } catch {
    console.error(`Kan de database niet lezen: ${pad}`);
    process.exit(1);
  }
  try {
    console.log(JSON.stringify(meet(db), null, 2));
  } finally {
    db.sluiten();
  }
}
