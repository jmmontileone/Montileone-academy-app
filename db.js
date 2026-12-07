// Database layer for Montileone Academy.
//
// Two backends, one interface:
//   - Postgres (pg Pool) when DATABASE_URL is set — this is what Render
//     uses. Render's Postgres requires SSL, so the pool connects with
//     ssl: { rejectUnauthorized: false }.
//   - SQLite (node:sqlite file data/app.db) when DATABASE_URL is NOT set —
//     local development only, so the app still runs without a Postgres
//     server. Local data is NOT the live data; see scripts/migrate-sqlite-to-postgres.js
//     for the one-time copy from a local SQLite file into Postgres.
//
// All SQL in server.js uses Postgres-style $1, $2, ... placeholders. This
// module translates them to '?' for SQLite, so the same queries run on both
// backends. The upsert syntax used (INSERT ... ON CONFLICT ... DO UPDATE /
// DO NOTHING) is valid in both Postgres and SQLite.
//
// Every function here is async, even on SQLite — callers must await them.
'use strict';
const fs = require('fs');
const path = require('path');

const DATABASE_URL = process.env.DATABASE_URL || '';
const usePostgres = !!DATABASE_URL;

let pool = null;      // pg Pool (Postgres mode)
let sqliteDb = null;  // DatabaseSync (SQLite fallback mode)

function toSqlite(sql) { return sql.replace(/\$\d+/g, '?'); }

// DDL differs only in the id columns: Postgres SERIAL, SQLite AUTOINCREMENT.
// All other columns are TEXT / INTEGER in both, and timestamps are stored
// as ISO text in both, so the app code never has to convert dates.
const PG_DDL = [
  `CREATE TABLE IF NOT EXISTS parents (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS students (
    id SERIAL PRIMARY KEY,
    parent_id INTEGER NOT NULL REFERENCES parents(id),
    name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL, password_hash TEXT NOT NULL,
    grade TEXT NOT NULL DEFAULT '2', created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS subscriptions (
    id SERIAL PRIMARY KEY,
    student_id INTEGER NOT NULL UNIQUE REFERENCES students(id),
    paypal_subscription_id TEXT, status TEXT NOT NULL DEFAULT 'trial',
    amount_cents INTEGER NOT NULL DEFAULT 1499,
    started_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    first_charge_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS completions (
    student_id INTEGER NOT NULL, subject TEXT NOT NULL, unit INTEGER NOT NULL,
    completed_at TEXT NOT NULL, PRIMARY KEY (student_id, subject, unit)
  )`,
  `CREATE TABLE IF NOT EXISTS day_completions (
    student_id INTEGER NOT NULL, day INTEGER NOT NULL,
    completed_at TEXT NOT NULL, PRIMARY KEY (student_id, day)
  )`,
  `CREATE TABLE IF NOT EXISTS activity_results (
    id SERIAL PRIMARY KEY,
    student_id INTEGER NOT NULL, subject TEXT NOT NULL, unit INTEGER NOT NULL,
    activity TEXT NOT NULL, score INTEGER NOT NULL, total INTEGER NOT NULL,
    percent INTEGER NOT NULL, letter TEXT NOT NULL, created_at TEXT NOT NULL,
    response TEXT,
    UNIQUE (student_id, subject, unit, activity)
  )`,
  `CREATE TABLE IF NOT EXISTS test_results (
    id SERIAL PRIMARY KEY,
    student_id INTEGER NOT NULL, subject TEXT NOT NULL, unit INTEGER NOT NULL,
    score INTEGER NOT NULL, total INTEGER NOT NULL,
    percent INTEGER NOT NULL, letter TEXT NOT NULL, passed INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (student_id, subject, unit)
  )`,
  `CREATE TABLE IF NOT EXISTS reading_log (
    id SERIAL PRIMARY KEY,
    student_id INTEGER NOT NULL, item_key TEXT NOT NULL, title TEXT NOT NULL,
    logged_at TEXT NOT NULL, UNIQUE (student_id, item_key)
  )`,
  // Owner blog: Joanie posts updates for families. Public can read;
  // only the admin can write (see /api/admin/blog in server.js).
  `CREATE TABLE IF NOT EXISTS blog_posts (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL, body TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  )`,
];

const SQLITE_DDL = PG_DDL.map(s => s.replace('SERIAL PRIMARY KEY', 'INTEGER PRIMARY KEY AUTOINCREMENT'));

async function init() {
  if (usePostgres) {
    const { Pool } = require('pg');
    // Render's Postgres requires SSL; a local Postgres (localhost) usually
    // does not use it, so only enable SSL for non-local URLs.
    const isLocalDb = /localhost|127\.0\.0\.1/.test(DATABASE_URL);
    pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: isLocalDb ? false : { rejectUnauthorized: false },
      max: 5,
    });
    await pool.query('SELECT 1');
    for (const sql of PG_DDL) await pool.query(sql);
    // Defensive: a Postgres database created before first_charge_at existed.
    await pool.query('ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS first_charge_at TEXT');
    // Defensive: a Postgres database created before writing text was saved.
    await pool.query('ALTER TABLE activity_results ADD COLUMN IF NOT EXISTS response TEXT');
  } else {
    const { DatabaseSync } = require('node:sqlite');
    const dataDir = path.join(__dirname, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    sqliteDb = new DatabaseSync(path.join(dataDir, 'app.db'));
    for (const sql of SQLITE_DDL) sqliteDb.exec(sql);
    // Migration for SQLite files created before the early-subscribe change.
    try { sqliteDb.exec('ALTER TABLE subscriptions ADD COLUMN first_charge_at TEXT'); } catch (e) { /* column already exists */ }
    // Migration for SQLite files created before writing text was saved.
    try { sqliteDb.exec('ALTER TABLE activity_results ADD COLUMN response TEXT'); } catch (e) { /* column already exists */ }
  }
}

// Run a statement and return its rows (SELECT / INSERT...RETURNING /
// UPDATE...RETURNING). For plain INSERT/UPDATE/DELETE the rows are [].
async function query(sql, params = []) {
  if (usePostgres) {
    const res = await pool.query(sql, params);
    return res.rows;
  }
  const stmt = sqliteDb.prepare(toSqlite(sql));
  const head = sql.trim().toUpperCase();
  if (head.startsWith('SELECT') || head.startsWith('WITH') || /RETURNING/i.test(sql)) {
    return stmt.all(...params);
  }
  stmt.run(...params);
  return [];
}

async function get(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0];
}

async function all(sql, params = []) {
  return query(sql, params);
}

// Run a statement; returns { id } when the statement has RETURNING id.
async function run(sql, params = []) {
  const rows = await query(sql, params);
  return { id: rows[0] ? rows[0].id : undefined, rows };
}

async function close() {
  if (pool) { const p = pool; pool = null; await p.end(); }
  if (sqliteDb) { sqliteDb.close(); sqliteDb = null; }
}

module.exports = { init, query, get, all, run, close, usePostgres };
