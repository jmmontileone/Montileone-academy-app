// One-time copy of the local SQLite data into Postgres.
//
// Run this ONCE, after the paid Postgres is created on Render and its
// Database URL has been set as DATABASE_URL, and BEFORE the app is
// redeployed with DATABASE_URL set (or right after — the point is the
// Postgres database must end up with the same rows the SQLite file had).
//
//   DATABASE_URL=postgres://user:password@host:5432/dbname \
//     node scripts/migrate-sqlite-to-postgres.js
//
//   # or, from the app directory, with the SQLite file in its usual place:
//   DATABASE_URL=<the Render Postgres URL> npm run migrate
//
// What it does, in order: parents, students, subscriptions, completions,
// day_completions, activity_results, test_results, reading_log. Rows are
// copied with their original ids, and rows that are already in Postgres
// are skipped (ON CONFLICT DO NOTHING), so running it twice is safe —
// it will not duplicate anything. After copying, the id sequences are
// reset to just past the highest copied id, so new rows keep getting
// fresh ids. Nothing is deleted from the SQLite file, and no money or
// PayPal data is touched.
//
// Requires: DATABASE_URL set (Render Postgres URL). The SQLite file is
// read from data/app.db by default, or SQLITE_PATH if set.
'use strict';
const fs = require('fs');
const path = require('path');

const DATABASE_URL = process.env.DATABASE_URL || '';
if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set. Set it to the Render Postgres Database URL and run again.');
  process.exit(1);
}
const sqlitePath = process.env.SQLITE_PATH || path.join(__dirname, '..', 'data', 'app.db');
if (!fs.existsSync(sqlitePath)) {
  console.error('SQLite file not found: ' + sqlitePath);
  console.error('Copy the live data/app.db file from Render (or the local one) to that path, or set SQLITE_PATH.');
  process.exit(1);
}

// Tables in copy order (parents first — students reference them).
// columns: the columns to copy, in order. conflict: the ON CONFLICT target.
const TABLES = [
  { name: 'parents', columns: ['id', 'name', 'email', 'salt', 'password_hash', 'created_at'], conflict: '(email)' },
  { name: 'students', columns: ['id', 'parent_id', 'name', 'username', 'salt', 'password_hash', 'grade', 'created_at'], conflict: '(username)' },
  { name: 'subscriptions', columns: ['id', 'student_id', 'paypal_subscription_id', 'status', 'amount_cents', 'started_at', 'updated_at', 'first_charge_at'], conflict: '(student_id)' },
  { name: 'completions', columns: ['student_id', 'subject', 'unit', 'completed_at'], conflict: '(student_id, subject, unit)' },
  { name: 'day_completions', columns: ['student_id', 'day', 'completed_at'], conflict: '(student_id, day)' },
  { name: 'activity_results', columns: ['id', 'student_id', 'subject', 'unit', 'activity', 'score', 'total', 'percent', 'letter', 'response', 'created_at'], conflict: '(student_id, subject, unit, activity)' },
  { name: 'test_results', columns: ['id', 'student_id', 'subject', 'unit', 'score', 'total', 'percent', 'letter', 'passed', 'created_at'], conflict: '(student_id, subject, unit)' },
  { name: 'reading_log', columns: ['id', 'student_id', 'item_key', 'title', 'logged_at'], conflict: '(student_id, item_key)' },
];
// Tables whose id is a SERIAL sequence that must be reset after the copy.
const SEQUENCED = ['parents', 'students', 'subscriptions', 'activity_results', 'test_results', 'reading_log'];

async function main() {
  const { DatabaseSync } = require('node:sqlite');
  const { Pool } = require('pg');
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  const isLocalDb = /localhost|127\.0\.0\.1/.test(DATABASE_URL);
  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: isLocalDb ? false : { rejectUnauthorized: false },
    max: 2,
  });

  // The app's own schema must exist in Postgres first (db.js creates it on
  // server start, or create the tables by running the server once with
  // DATABASE_URL set before running this script).
  const tables = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
  const have = new Set(tables.rows.map(r => r.table_name));
  const missing = TABLES.map(t => t.name).filter(n => !have.has(n));
  if (missing.length) {
    console.error('Postgres is missing tables: ' + missing.join(', '));
    console.error('Start the app once with DATABASE_URL set (it creates the tables), then run this script again.');
    process.exit(1);
  }

  let totalCopied = 0, totalSkipped = 0;
  for (const t of TABLES) {
    const rows = sqlite.prepare(`SELECT ${t.columns.join(', ')} FROM ${t.name}`).all();
    let copied = 0;
    for (const row of rows) {
      const vals = t.columns.map(c => row[c] === undefined ? null : row[c]);
      const placeholders = vals.map((_, i) => '$' + (i + 1)).join(', ');
      const res = await pool.query(
        `INSERT INTO ${t.name} (${t.columns.join(', ')}) VALUES (${placeholders}) ON CONFLICT ${t.conflict} DO NOTHING`,
        vals);
      copied += res.rowCount;
    }
    const skipped = rows.length - copied;
    totalCopied += copied; totalSkipped += skipped;
    console.log(`${t.name}: ${rows.length} in SQLite, ${copied} copied, ${skipped} already in Postgres`);
  }

  for (const name of SEQUENCED) {
    await pool.query(`SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${name}), 1))`, [name]);
  }
  console.log(`Done. ${totalCopied} rows copied, ${totalSkipped} already present. Sequences reset.`);
  console.log('The SQLite file was not changed.');

  sqlite.close();
  await pool.end();
}

main().catch((err) => { console.error('Migration failed:', err.message); process.exit(1); });
