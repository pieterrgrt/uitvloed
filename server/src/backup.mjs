// Maakt een consistente kopie van de database, ook terwijl de server draait.
// Gebruik (op de server): docker compose exec web node server/src/backup.mjs
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function maakBackup({ bron, map = join(dirname(bron), 'backups') }) {
  const doel = join(map, `uitvloed-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.db`);
  mkdirSync(map, { recursive: true });
  const db = new DatabaseSync(bron);
  try {
    db.exec(`VACUUM INTO '${doel.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
  return doel;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bron = process.env.UV_DATABASE ?? '/data/uitvloed.db';
  console.log(maakBackup({ bron }));
}
