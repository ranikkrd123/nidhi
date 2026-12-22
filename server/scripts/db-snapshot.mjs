// Read-only evidence snapshot: schema version, foreign-key violations, and per-table row count + SHA-256 of sorted rows.
// Usage (from the server folder): node scripts/db-snapshot.mjs <output.json> [sqlitePath]
import Database from 'better-sqlite3';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const db = new Database(resolve(process.argv[3] || 'data/finora.sqlite'), {readonly: true, fileMustExist: true});
const tables = {};
for (const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
  const rows = db.prepare(`SELECT * FROM "${name}"`).all().map(r => JSON.stringify(r)).sort();
  tables[name] = {count: rows.length, sha256: createHash('sha256').update(rows.join('\n')).digest('hex')};
}
const out = {version: db.pragma('user_version', {simple: true}), fk_violations: db.pragma('foreign_key_check').length, table_count: Object.keys(tables).length, tables};
writeFileSync(resolve(process.argv[2]), JSON.stringify(out, null, 2));
console.log(`version ${out.version}, ${out.table_count} tables, ${out.fk_violations} foreign-key violations`);
