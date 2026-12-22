// Exports the development SQLite database as a MySQL/MariaDB import file.
// Usage (from the server folder): node scripts/sqlite-to-mysql.mjs [sqlitePath] [outputSql] [databaseName]
// Tables, columns, primary keys, indexes, foreign keys and all rows are converted.
// SQLite triggers and CHECK constraints are NOT converted; they are listed in the file header.
import Database from 'better-sqlite3';
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';

const source = resolve(process.argv[2] || 'data/finora.sqlite');
const output = resolve(process.argv[3] || '../database/nidhi_db.sql');
const database = process.argv[4] || 'nidhi_db';
const db = new Database(source, {readonly: true, fileMustExist: true});
const q = name => '`' + String(name).replace(/`/g, '``') + '`';
const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
const info = Object.fromEntries(tables.map(t => [t.name, db.prepare(`PRAGMA table_info("${t.name}")`).all()]));
const pkOf = table => info[table].filter(c => c.pk).sort((a, b) => a.pk - b.pk).map(c => c.name);

// Foreign keys, grouped per constraint.
const foreignKeys = {};
for (const t of tables) {
  const groups = new Map();
  for (const row of db.prepare(`PRAGMA foreign_key_list("${t.name}")`).all()) {
    if (!groups.has(row.id)) groups.set(row.id, {parent: row.table, from: [], to: [], onDelete: row.on_delete, onUpdate: row.on_update});
    const g = groups.get(row.id); g.from.push(row.from); g.to.push(row.to);
  }
  foreignKeys[t.name] = [...groups.values()].map(g => ({...g, to: g.to.every(x => x === null) ? pkOf(g.parent) : g.to}));
}

// Indexes (primary-key indexes are expressed on the table itself).
const indexes = {};
const skippedIndexes = [];
for (const t of tables) {
  indexes[t.name] = [];
  for (const ix of db.prepare(`PRAGMA index_list("${t.name}")`).all()) {
    if (ix.origin === 'pk') continue;
    const columns = db.prepare(`PRAGMA index_info("${ix.name}")`).all().sort((a, b) => a.seqno - b.seqno).map(c => c.name);
    if (columns.some(c => c === null)) { skippedIndexes.push(`${ix.name} on ${t.name} (expression index)`); continue; }
    // A partial unique index cannot be expressed in MySQL; keep it as a plain index so lookups stay fast.
    if (ix.partial) skippedIndexes.push(`${ix.name} on ${t.name} (partial UNIQUE index imported as a non-unique index)`);
    indexes[t.name].push({name: ix.name, unique: !!ix.unique && !ix.partial, columns});
  }
}

// Text columns that take part in a key must be VARCHAR so MySQL can index them.
const keyColumns = new Set();
const mark = (table, column) => keyColumns.add(table + '.' + column);
for (const t of tables) {
  for (const c of pkOf(t.name)) mark(t.name, c);
  for (const ix of indexes[t.name]) for (const c of ix.columns) mark(t.name, c);
  for (const fk of foreignKeys[t.name]) { fk.from.forEach(c => mark(t.name, c)); fk.to.forEach(c => mark(fk.parent, c)); }
}

const dateTime = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
function columnType(table, c) {
  const type = c.type.toUpperCase();
  if (type === 'INTEGER') return 'BIGINT';
  if (type === 'REAL') return 'DOUBLE';
  if (type === 'BLOB') return 'LONGBLOB';
  if (c.dflt_value === 'CURRENT_TIMESTAMP') {
    const bad = db.prepare(`SELECT ${JSON.stringify(c.name)} AS v FROM "${table}" WHERE ${JSON.stringify(c.name)} IS NOT NULL`).all().some(r => !dateTime.test(String(r.v)));
    return bad ? 'VARCHAR(40)' : 'DATETIME';
  }
  if (keyColumns.has(table + '.' + c.name)) {
    const longest = db.prepare(`SELECT max(length(${JSON.stringify(c.name)})) AS n FROM "${table}"`).get().n || 0;
    if (longest > 255) throw new Error(`Key column ${table}.${c.name} holds a value longer than 255 characters`);
    return 'VARCHAR(255)';
  }
  return 'LONGTEXT';
}
function literal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (Buffer.isBuffer(v)) return v.length ? '0x' + v.toString('hex') : "''";
  return "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\0/g, '\\0').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\x1a/g, '\\Z') + "'";
}

const triggers = db.prepare("SELECT name, tbl_name AS tableName FROM sqlite_master WHERE type='trigger' ORDER BY tbl_name, name").all();
const checks = tables.filter(t => /\bCHECK\s*\(/i.test(t.sql)).map(t => t.name);
const version = db.pragma('user_version', {simple: true});
const out = [];
out.push(`-- ${database}: MySQL/MariaDB import generated from the Nidhi development SQLite database.`);
out.push(`-- Source schema version (SQLite user_version): ${version}. Tables: ${tables.length}.`);
out.push('-- NOT converted, because SQLite and MySQL syntax differ:');
out.push(`--   ${triggers.length} triggers (immutability and cross-table guards): ${triggers.map(t => t.name).join(', ') || 'none'}`);
out.push(`--   CHECK constraints on ${checks.length} tables: ${checks.join(', ') || 'none'}`);
for (const s of skippedIndexes) out.push(`--   index ${s}`);
out.push('-- The application itself still reads and writes SQLite; this database is a copy of its data.');
out.push('');
out.push(`CREATE DATABASE IF NOT EXISTS ${q(database)} CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;`);
out.push(`USE ${q(database)};`);
out.push('SET NAMES utf8mb4;');
out.push('SET FOREIGN_KEY_CHECKS=0;');
out.push("SET SQL_MODE='NO_AUTO_VALUE_ON_ZERO';");
out.push('');

let totalRows = 0;
const counts = {};
for (const t of tables) {
  const columns = info[t.name];
  const pk = pkOf(t.name);
  const types = Object.fromEntries(columns.map(c => [c.name, columnType(t.name, c)]));
  const autoIncrement = pk.length === 1 && types[pk[0]] === 'BIGINT' && /AUTOINCREMENT/i.test(t.sql) ? pk[0]
    : pk.length === 1 && types[pk[0]] === 'BIGINT' && !foreignKeys[t.name].some(fk => fk.from.length === 1 && fk.from[0] === pk[0]) ? pk[0] : null;
  const lines = columns.map(c => {
    const type = types[c.name];
    let line = `  ${q(c.name)} ${type}`;
    if (c.notnull || c.pk) line += ' NOT NULL';
    if (c.name === autoIncrement) line += ' AUTO_INCREMENT';
    else if (c.dflt_value !== null) {
      if (c.dflt_value === 'CURRENT_TIMESTAMP') line += type === 'DATETIME' ? ' DEFAULT CURRENT_TIMESTAMP' : " DEFAULT (DATE_FORMAT(CURRENT_TIMESTAMP,'%Y-%m-%d %H:%i:%s'))";
      else line += ' DEFAULT ' + c.dflt_value;
    }
    return line;
  });
  if (pk.length) lines.push(`  PRIMARY KEY (${pk.map(q).join(',')})`);
  for (const ix of indexes[t.name]) lines.push(`  ${ix.unique ? 'UNIQUE KEY' : 'KEY'} ${q(ix.name.slice(0, 64))} (${ix.columns.map(q).join(',')})`);
  out.push(`DROP TABLE IF EXISTS ${q(t.name)};`);
  out.push(`CREATE TABLE ${q(t.name)} (\n${lines.join(',\n')}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;`);
  const rows = db.prepare(`SELECT * FROM "${t.name}"`).all();
  counts[t.name] = rows.length; totalRows += rows.length;
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    out.push(`INSERT INTO ${q(t.name)} (${columns.map(c => q(c.name)).join(',')}) VALUES\n${chunk.map(r => '  (' + columns.map(c => literal(r[c.name])).join(',') + ')').join(',\n')};`);
  }
  out.push('');
}

out.push('-- Foreign keys are added after all tables and rows exist.');
const action = a => (a && a !== 'NO ACTION' ? a : null);
for (const t of tables) foreignKeys[t.name].forEach((fk, i) => {
  let sql = `ALTER TABLE ${q(t.name)} ADD CONSTRAINT ${q(('fk_' + t.name + '_' + i).slice(0, 64))} FOREIGN KEY (${fk.from.map(q).join(',')}) REFERENCES ${q(fk.parent)} (${fk.to.map(q).join(',')})`;
  if (action(fk.onDelete)) sql += ' ON DELETE ' + fk.onDelete;
  if (action(fk.onUpdate)) sql += ' ON UPDATE ' + fk.onUpdate;
  out.push(sql + ';');
});
out.push('');
out.push('SET FOREIGN_KEY_CHECKS=1;');
out.push('');

mkdirSync(dirname(output), {recursive: true});
writeFileSync(output, out.join('\n'), 'utf8');
writeFileSync(output.replace(/\.sql$/, '') + '.counts.json', JSON.stringify({version, tables: tables.length, totalRows, counts}, null, 1));
console.log(`Wrote ${output}: ${tables.length} tables, ${totalRows} rows, ${Object.values(foreignKeys).flat().length} foreign keys, ${Object.values(indexes).flat().length} indexes.`);
