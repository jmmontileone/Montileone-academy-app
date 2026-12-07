// Montileone Academy — Grades 2, 3, and 4
// Real app: parent signup, per-student logins, per-student progress/grades,
// lessons/quizzes/tests from the per-grade exported content, PayPal $14.99/student/month.
// Stripe is NOT used (account locked out Dec 2026). Free tier: Render web service,
// SQLite file database (data/app.db). Sessions are in-memory in this MVP —
// a server restart logs everyone out (they just sign in again); move to a
// persistent session store before scaling.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || 'montileone-academy-dev-only-change-me';
const PRICE_CENTS = 1499;
const PRICE_LABEL = '$14.99';
const TRIAL_DAYS = 3; // free trial per student, from the export's studentTracking.billing.freeDays
const PASS_PERCENT = 70;
const MASTERY_PERCENT = 80;

// ---- content ----
// One content file per grade. Every content lookup is keyed by the
// signed-in student's grade, so a student only ever sees their own grade.
const GRADES = ['2', '3', '4'];
const CONTENTS = {};
for (const g of GRADES) CONTENTS[g] = JSON.parse(fs.readFileSync(path.join(__dirname, 'server', 'grade' + g + '-content.json'), 'utf8'));
function contentFor(grade) { return CONTENTS[GRADES.includes(String(grade)) ? String(grade) : '2']; }
function gradeLabel(grade) { return contentFor(grade).gradeLabel; }
const SUBJECT_LABELS = { math: 'Math', ela: 'Reading & Writing', science: 'Science', social: 'Social Studies' };
function getUnit(subject, unitNo, grade) {
  const s = contentFor(grade).subjects.find(x => x.subject === subject);
  if (!s) return null;
  return s.units.find(u => u.unit === Number(unitNo)) || null;
}
function studentGrade(studentId) {
  const s = db.prepare('SELECT grade FROM students WHERE id = ?').get(studentId);
  return s ? s.grade : '2';
}
function letterGrade(pct) {
  if (pct >= 90) return 'A';
  if (pct >= 80) return 'B';
  if (pct >= 70) return 'C';
  if (pct >= 60) return 'D';
  return 'Keep practicing';
}

// ---- Day 1–180 plan (honest mapping, no invented lessons) ----
// The content has 36 units (9 per subject), and every unit covers exactly
// 20 school days: Unit n = Days (n-1)*20+1 … n*20, taught over 4 weeks
// (weeklyTeach[0..3], one entry per 5-day week). A school day therefore
// shows one lesson per subject — the unit active on that day, at that
// week's teaching — and shares that unit's practice/quiz/tap/test sets.
// There are no separate per-day question sets in the content.
function dayInfo(day, grade) {
  const d = Number(day);
  const unit = Math.ceil(d / 20);
  const inUnit = ((d - 1) % 20) + 1; // 1–20 within the unit
  const weekInUnit = Math.ceil(inUnit / 5); // 1–4
  const weekday = ((d - 1) % 5) + 1; // 1–5 (Mon–Fri)
  const week = Math.ceil(d / 5); // 1–36, week of the school year
  const lessons = contentFor(grade).subjects.map(s => {
    const u = s.units.find(x => x.unit === unit);
    return { subject: s.subject, label: SUBJECT_LABELS[s.subject], unit, title: u.title, strand: u.strand, weeks: u.weeks, days: u.days };
  });
  return { day: d, unit, weekInUnit, weekday, week, lessons };
}
function daysPlan(grade) {
  const out = [];
  for (let d = 1; d <= 180; d++) out.push(dayInfo(d, grade));
  return out;
}
function dayCompletionsFor(studentId) {
  return db.prepare('SELECT day, completed_at FROM day_completions WHERE student_id = ? ORDER BY day').all(studentId);
}

// ---- database ----
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec(`
CREATE TABLE IF NOT EXISTS parents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER NOT NULL REFERENCES parents(id),
  name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL, password_hash TEXT NOT NULL,
  grade TEXT NOT NULL DEFAULT '2', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL UNIQUE REFERENCES students(id),
  paypal_subscription_id TEXT, status TEXT NOT NULL DEFAULT 'trial',
  amount_cents INTEGER NOT NULL DEFAULT 1499,
  started_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  first_charge_at TEXT
);
CREATE TABLE IF NOT EXISTS completions (
  student_id INTEGER NOT NULL, subject TEXT NOT NULL, unit INTEGER NOT NULL,
  completed_at TEXT NOT NULL, PRIMARY KEY (student_id, subject, unit)
);
CREATE TABLE IF NOT EXISTS day_completions (
  student_id INTEGER NOT NULL, day INTEGER NOT NULL,
  completed_at TEXT NOT NULL, PRIMARY KEY (student_id, day)
);
CREATE TABLE IF NOT EXISTS activity_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL, subject TEXT NOT NULL, unit INTEGER NOT NULL,
  activity TEXT NOT NULL, score INTEGER NOT NULL, total INTEGER NOT NULL,
  percent INTEGER NOT NULL, letter TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (student_id, subject, unit, activity)
);
CREATE TABLE IF NOT EXISTS test_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL, subject TEXT NOT NULL, unit INTEGER NOT NULL,
  score INTEGER NOT NULL, total INTEGER NOT NULL,
  percent INTEGER NOT NULL, letter TEXT NOT NULL, passed INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (student_id, subject, unit)
);
CREATE TABLE IF NOT EXISTS reading_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL, item_key TEXT NOT NULL, title TEXT NOT NULL,
  logged_at TEXT NOT NULL, UNIQUE (student_id, item_key)
);
`);
// Migration for databases created before the early-subscribe change:
// record the first PayPal charge date on a subscription, so a parent who
// subscribes during the trial can see (and keep) the trial end date.
try { db.exec(`ALTER TABLE subscriptions ADD COLUMN first_charge_at TEXT`); } catch (e) { /* column already exists */ }

// ---- passwords (scrypt, no extra dependency) ----
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function checkPassword(password, salt, hash) {
  return crypto.timingSafeEqual(
    Buffer.from(crypto.scryptSync(password, salt, 64).toString('hex')),
    Buffer.from(hash));
}
const nowIso = () => new Date().toISOString();

// ---- app ----
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 30 },
}));
const asyncH = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function requireParent(req, res, next) {
  if (req.session.role === 'parent' && req.session.parentId) return next();
  return res.status(401).json({ error: 'Please sign in as a parent.' });
}
function requireStudent(req, res, next) {
  if (req.session.role === 'student' && req.session.studentId) return next();
  return res.status(401).json({ error: 'Please sign in as a student.' });
}
function trialEndsAt(student) {
  return new Date(new Date(student.created_at).getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
}
function studentAccess(studentId) {
  // Is this student inside their 3-day free trial, or do they have an active subscription?
  const sub = db.prepare('SELECT * FROM subscriptions WHERE student_id = ?').get(studentId);
  if (sub && sub.status === 'active') return { allowed: true, reason: 'subscribed', subscription: sub };
  // A parent who subscribes DURING the trial has a PayPal subscription that
  // is APPROVED with a future first-charge date (the trial end). PayPal does
  // not flip it to ACTIVE until that first charge, so the app must count it
  // as subscribed once the trial ends — otherwise the student would be
  // locked out even though the parent already paid/approved. The trial
  // itself still covers access until the trial end, so an approved
  // subscription never cuts the free days short.
  if (sub && sub.status === 'approved') return { allowed: true, reason: 'subscribed', subscription: sub };
  const st = db.prepare('SELECT created_at FROM students WHERE id = ?').get(studentId);
  if (!st) return { allowed: false, reason: 'no-student' };
  const trialEnds = trialEndsAt(st);
  if (Date.now() < trialEnds.getTime()) return { allowed: true, reason: 'trial', trialEndsAt: trialEnds.toISOString(), subscription: sub || null };
  return { allowed: false, reason: 'trial-ended', subscription: sub || null };
}

// ---- auth: parent ----
app.post('/api/parent/signup', asyncH(async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password || String(password).length < 6)
    return res.status(400).json({ error: 'Name, email, and a password of at least 6 characters are required.' });
  const { salt, hash } = hashPassword(String(password));
  try {
    const r = db.prepare('INSERT INTO parents (name, email, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(String(name).trim(), String(email).trim().toLowerCase(), salt, hash, nowIso());
    req.session.role = 'parent'; req.session.parentId = Number(r.lastInsertRowid);
    res.json({ ok: true, parentId: req.session.parentId, name: String(name).trim() });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(400).json({ error: 'That email already has a parent account. Try signing in.' });
    throw e;
  }
}));
app.post('/api/parent/login', asyncH(async (req, res) => {
  const { email, password } = req.body || {};
  const p = db.prepare('SELECT * FROM parents WHERE email = ?').get(String(email || '').trim().toLowerCase());
  if (!p || !checkPassword(String(password || ''), p.salt, p.password_hash))
    return res.status(401).json({ error: 'Email or password did not match.' });
  req.session.role = 'parent'; req.session.parentId = p.id;
  res.json({ ok: true, parentId: p.id, name: p.name });
}));
app.post('/api/logout', (req, res) => { req.session.destroy(() => res.json({ ok: true })); });
app.get('/api/me', (req, res) => {
  if (req.session.role === 'parent') {
    const p = db.prepare('SELECT id, name, email FROM parents WHERE id = ?').get(req.session.parentId);
    return res.json({ role: 'parent', parent: p || null });
  }
  if (req.session.role === 'student') {
    const s = db.prepare('SELECT id, name, username, grade, parent_id FROM students WHERE id = ?').get(req.session.studentId);
    return res.json({ role: 'student', student: s || null, access: s ? studentAccess(s.id) : null });
  }
  res.json({ role: null });
});

// ---- auth: student (own login, separate from parent) ----
app.post('/api/student/login', asyncH(async (req, res) => {
  const { username, password } = req.body || {};
  const s = db.prepare('SELECT * FROM students WHERE username = ?').get(String(username || '').trim().toLowerCase());
  if (!s || !checkPassword(String(password || ''), s.salt, s.password_hash))
    return res.status(401).json({ error: 'Username or password did not match.' });
  req.session.role = 'student'; req.session.studentId = s.id;
  res.json({ ok: true, student: { id: s.id, name: s.name, username: s.username, grade: s.grade }, access: studentAccess(s.id) });
}));

// ---- parent: manage students (one login + one subscription per student) ----
app.get('/api/parent/students', requireParent, (req, res) => {
  const rows = db.prepare('SELECT id, name, username, grade, created_at FROM students WHERE parent_id = ? ORDER BY name').all(req.session.parentId);
  const out = rows.map(s => {
    const sub = db.prepare('SELECT status, paypal_subscription_id, first_charge_at, started_at FROM subscriptions WHERE student_id = ?').get(s.id);
    return { ...s, subscription: sub || null, access: studentAccess(s.id) };
  });
  res.json({ students: out, price: PRICE_LABEL, priceCents: PRICE_CENTS });
});
app.post('/api/parent/students', requireParent, asyncH(async (req, res) => {
  const { name, username, password, grade } = req.body || {};
  if (!name || !username || !password || String(password).length < 4)
    return res.status(400).json({ error: 'Each student needs a name, a username, and a password (at least 4 characters).' });
  // Grade must be one we have content for; anything missing/invalid falls
  // back to '2' so older clients keep working.
  const studentGradeValue = GRADES.includes(String(grade)) ? String(grade) : '2';
  const { salt, hash } = hashPassword(String(password));
  try {
    const r = db.prepare('INSERT INTO students (parent_id, name, username, salt, password_hash, grade, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(req.session.parentId, String(name).trim(), String(username).trim().toLowerCase(), salt, hash, studentGradeValue, nowIso());
    const studentId = Number(r.lastInsertRowid);
    db.prepare('INSERT INTO subscriptions (student_id, status, amount_cents, started_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(studentId, 'trial', PRICE_CENTS, nowIso(), nowIso());
    res.json({ ok: true, student: { id: studentId, name: String(name).trim(), username: String(username).trim().toLowerCase(), grade: studentGradeValue } });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(400).json({ error: 'That student username is already taken. Pick a different one.' });
    throw e;
  }
}));
app.delete('/api/parent/students/:id', requireParent, (req, res) => {
  const id = Number(req.params.id);
  const s = db.prepare('SELECT * FROM students WHERE id = ? AND parent_id = ?').get(id, req.session.parentId);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  // Deleting a student deletes only that student's records — never a sibling's.
  db.prepare('DELETE FROM reading_log WHERE student_id = ?').run(id);
  db.prepare('DELETE FROM test_results WHERE student_id = ?').run(id);
  db.prepare('DELETE FROM activity_results WHERE student_id = ?').run(id);
  db.prepare('DELETE FROM completions WHERE student_id = ?').run(id);
  db.prepare('DELETE FROM day_completions WHERE student_id = ?').run(id);
  db.prepare('DELETE FROM subscriptions WHERE student_id = ?').run(id);
  db.prepare('DELETE FROM students WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ---- parent: view one student's progress/grades ----
function progressFor(studentId) {
  const completions = db.prepare('SELECT subject, unit, completed_at FROM completions WHERE student_id = ? ORDER BY subject, unit').all(studentId);
  const activities = db.prepare('SELECT subject, unit, activity, score, total, percent, letter, created_at FROM activity_results WHERE student_id = ? ORDER BY subject, unit, activity').all(studentId);
  const tests = db.prepare('SELECT subject, unit, score, total, percent, letter, passed, created_at FROM test_results WHERE student_id = ? ORDER BY subject, unit').all(studentId);
  const reading = db.prepare('SELECT item_key, title, logged_at FROM reading_log WHERE student_id = ? ORDER BY logged_at DESC').all(studentId);
  const dayCompletions = dayCompletionsFor(studentId);
  const totalUnits = 36;
  const doneUnits = new Set(completions.map(c => c.subject + ':' + c.unit)).size;
  return { completions, activities, tests, reading, unitsCompleted: doneUnits, totalUnits, dayCompletions, daysCompleted: dayCompletions.length, totalDays: 180 };
}
app.get('/api/parent/students/:id/progress', requireParent, (req, res) => {
  const id = Number(req.params.id);
  const s = db.prepare('SELECT id, name, username, grade FROM students WHERE id = ? AND parent_id = ?').get(id, req.session.parentId);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  res.json({ student: s, ...progressFor(id) });
});
// Parent view of one student's Day 1–180 plan (read-only: only the student marks days done).
app.get('/api/parent/students/:id/days', requireParent, (req, res) => {
  const id = Number(req.params.id);
  const s = db.prepare('SELECT id, name, username, grade FROM students WHERE id = ? AND parent_id = ?').get(id, req.session.parentId);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  res.json({ student: s, days: daysPlan(s.grade), dayCompletions: dayCompletionsFor(id), daysCompleted: dayCompletionsFor(id).length, totalDays: 180 });
});

// ---- student: lessons, quizzes, tests (answers never leave the server) ----
function stripQuiz(activity) {
  return {
    title: activity.title, intro: activity.intro, kind: activity.kind, role: activity.role,
    questions: (activity.questions || []).map(q => ({ prompt: q.prompt, choices: q.choices })),
    tapItems: (activity.tapItems || []).map(t => ({ label: t.label })),
    tapPrompt: activity.tapPrompt || null,
  };
}
app.get('/api/content/overview', requireStudent, (req, res) => {
  const content = contentFor(studentGrade(req.session.studentId));
  res.json({
    grade: content.gradeLabel,
    subjects: content.subjects.map(s => ({
      subject: s.subject, label: s.label,
      units: s.units.map(u => ({ unit: u.unit, title: u.title, strand: u.strand, days: u.days, weeks: u.weeks, focus: u.focus })),
    })),
    readingShelf: content.readingShelf,
    handwriting: content.handwriting,
    price: PRICE_LABEL,
  });
});
app.get('/api/unit/:subject/:unit', requireStudent, (req, res) => {
  const u = getUnit(req.params.subject, req.params.unit, studentGrade(req.session.studentId));
  if (!u) return res.status(404).json({ error: 'Unit not found.' });
  const access = studentAccess(req.session.studentId);
  if (!access.allowed) return res.status(402).json({ error: 'This student’s free trial has ended. A parent needs to subscribe ($14.99/month) to keep going.', reason: access.reason });
  res.json({
    subject: req.params.subject, label: SUBJECT_LABELS[req.params.subject],
    unit: u.unit, title: u.title, strand: u.strand, days: u.days, weeks: u.weeks, focus: u.focus,
    teach: u.teach,
    practice: stripQuiz(u.practice),
    tapActivity: stripQuiz(u.tapActivity),
    fridayQuiz: stripQuiz(u.fridayQuiz),
    reteachPractice: stripQuiz(u.reteachPractice),
    unitTest: { title: u.unitTest.title, intro: u.unitTest.intro, passPercent: u.unitTest.passPercent, questions: u.unitTest.questions.map(q => ({ prompt: q.prompt, choices: q.choices })) },
  });
});
app.post('/api/unit/:subject/:unit/complete', requireStudent, (req, res) => {
  const u = getUnit(req.params.subject, req.params.unit, studentGrade(req.session.studentId));
  if (!u) return res.status(404).json({ error: 'Unit not found.' });
  db.prepare('INSERT OR IGNORE INTO completions (student_id, subject, unit, completed_at) VALUES (?, ?, ?, ?)')
    .run(req.session.studentId, req.params.subject, u.unit, nowIso());
  res.json({ ok: true });
});
// Grade an activity server-side; best attempt is kept, retakes always allowed.
app.post('/api/unit/:subject/:unit/submit', requireStudent, (req, res) => {
  const u = getUnit(req.params.subject, req.params.unit, studentGrade(req.session.studentId));
  if (!u) return res.status(404).json({ error: 'Unit not found.' });
  const { activity, answers, selected } = req.body || {};
  const map = { practice: u.practice, fridayQuiz: u.fridayQuiz, tapActivity: u.tapActivity, reteachPractice: u.reteachPractice, unitTest: u.unitTest };
  const act = map[activity];
  if (!act) return res.status(400).json({ error: 'Unknown activity.' });
  let score = 0, total = 0, feedback = [];
  if (act.kind === 'tap' || activity === 'tapActivity') {
    const correct = new Set((act.tapItems || []).filter(t => t.correct).map(t => t.label));
    const picked = new Set(Array.isArray(selected) ? selected : []);
    total = correct.size;
    let right = 0, wrong = 0;
    for (const p of picked) { if (correct.has(p)) right++; else wrong++; }
    score = Math.max(0, right - wrong);
    feedback = [...correct].map(label => ({ label, picked: picked.has(label) }));
  } else {
    const qs = act.questions || [];
    total = qs.length;
    const ans = Array.isArray(answers) ? answers : [];
    qs.forEach((q, i) => {
      const ok = ans[i] === q.answer;
      if (ok) score++;
      feedback.push({ prompt: q.prompt, correct: ok, why: q.why || '', correctChoice: q.choices[q.answer] });
    });
  }
  const percent = total ? Math.round((score / total) * 100) : 0;
  const letter = letterGrade(percent);
  const sid = req.session.studentId;
  if (activity === 'unitTest') {
    const passed = percent >= PASS_PERCENT ? 1 : 0;
    db.prepare(`INSERT INTO test_results (student_id, subject, unit, score, total, percent, letter, passed, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(student_id, subject, unit) DO UPDATE SET
        score = excluded.score, total = excluded.total, percent = excluded.percent,
        letter = excluded.letter, passed = excluded.passed, created_at = excluded.created_at
      WHERE excluded.percent > test_results.percent`)
      .run(sid, req.params.subject, u.unit, score, total, percent, letter, passed, nowIso());
    const saved = db.prepare('SELECT percent FROM test_results WHERE student_id = ? AND subject = ? AND unit = ?').get(sid, req.params.subject, u.unit);
    return res.json({ ok: true, score, total, percent, letter, passed: !!passed, bestPercent: saved.percent, mastery: percent >= MASTERY_PERCENT, feedback });
  }
  db.prepare(`INSERT INTO activity_results (student_id, subject, unit, activity, score, total, percent, letter, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, subject, unit, activity) DO UPDATE SET
      score = excluded.score, total = excluded.total, percent = excluded.percent,
      letter = excluded.letter, created_at = excluded.created_at
    WHERE excluded.percent > activity_results.percent`)
    .run(sid, req.params.subject, u.unit, activity, score, total, percent, letter, nowIso());
  const saved = db.prepare('SELECT percent FROM activity_results WHERE student_id = ? AND subject = ? AND unit = ? AND activity = ?').get(sid, req.params.subject, u.unit, activity);
  res.json({ ok: true, score, total, percent, letter, bestPercent: saved.percent, feedback });
});
app.get('/api/me/progress', requireStudent, (req, res) => {
  const g = studentGrade(req.session.studentId);
  res.json({ studentId: req.session.studentId, grade: g, gradeLabel: gradeLabel(g), access: studentAccess(req.session.studentId), ...progressFor(req.session.studentId) });
});
// Day 1–180 plan for the signed-in student. Every day is open —
// no sequential lock: a student may open any day not yet marked complete.
app.get('/api/days', requireStudent, (req, res) => {
  res.json({ days: daysPlan(studentGrade(req.session.studentId)), dayCompletions: dayCompletionsFor(req.session.studentId), daysCompleted: dayCompletionsFor(req.session.studentId).length, totalDays: 180 });
});
// Mark one school day done for the signed-in student. Completed days stay
// marked and can still be revisited and retaken — this only records the day.
app.post('/api/day/:day/complete', requireStudent, (req, res) => {
  const day = Number(req.params.day);
  if (!Number.isInteger(day) || day < 1 || day > 180) return res.status(400).json({ error: 'Day must be between 1 and 180.' });
  const access = studentAccess(req.session.studentId);
  if (!access.allowed) return res.status(402).json({ error: 'This student’s free trial has ended. A parent needs to subscribe ($14.99/month) to keep going.', reason: access.reason });
  db.prepare('INSERT OR IGNORE INTO day_completions (student_id, day, completed_at) VALUES (?, ?, ?)')
    .run(req.session.studentId, day, nowIso());
  res.json({ ok: true, day });
});
app.post('/api/me/reading', requireStudent, (req, res) => {
  const { itemKey, title } = req.body || {};
  if (!itemKey || !title) return res.status(400).json({ error: 'Book is required.' });
  db.prepare('INSERT OR IGNORE INTO reading_log (student_id, item_key, title, logged_at) VALUES (?, ?, ?, ?)')
    .run(req.session.studentId, String(itemKey), String(title), nowIso());
  res.json({ ok: true });
});

// ---- PayPal ($14.99/student/month). No Stripe anywhere in this app. ----
function paypalBase() {
  return (process.env.PAYPAL_MODE || 'sandbox').toLowerCase() === 'live'
    ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
}
async function paypalToken() {
  const id = process.env.PAYPAL_CLIENT_ID, secret = process.env.PAYPAL_CLIENT_SECRET;
  if (!id || !secret) return null;
  const r = await fetch(paypalBase() + '/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) return null;
  return (await r.json()).access_token;
}
app.get('/api/paypal/config', (req, res) => {
  res.json({
    configured: !!(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET),
    hasPlan: !!process.env.PAYPAL_PLAN_ID,
    hasLink: !!process.env.PAYPAL_SUBSCRIBE_URL,
    subscribeUrl: process.env.PAYPAL_SUBSCRIBE_URL || null,
    mode: (process.env.PAYPAL_MODE || 'sandbox').toLowerCase(),
    price: PRICE_LABEL, priceCents: PRICE_CENTS,
  });
});
// Parent creates a PayPal subscription for ONE student (per-student billing).
app.post('/api/paypal/create-subscription', requireParent, asyncH(async (req, res) => {
  const { studentId } = req.body || {};
  const s = db.prepare('SELECT * FROM students WHERE id = ? AND parent_id = ?').get(Number(studentId), req.session.parentId);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  if (!process.env.PAYPAL_PLAN_ID) {
    return res.json({ needsSetup: true, message: 'PayPal is not fully connected yet. Set PAYPAL_SUBSCRIBE_URL (a PayPal Subscriptions link) or PAYPAL_PLAN_ID + API credentials in the hosting settings, then try again.' });
  }
  const token = await paypalToken();
  if (!token) return res.status(500).json({ error: 'PayPal credentials are missing or were rejected. Check PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET.' });
  // A parent who subscribes DURING the trial must not lose the free days:
  // tell PayPal to start billing at the trial end, not right now. PayPal
  // requires start_time to be a future date, so only send it when the
  // trial still has more than a few minutes left; after the trial, bill
  // immediately, as before.
  const existing = db.prepare('SELECT * FROM subscriptions WHERE student_id = ?').get(s.id);
  if (existing && (existing.status === 'active' || existing.status === 'approved') && existing.paypal_subscription_id)
    return res.json({ ok: true, alreadySubscribed: true, subscriptionId: existing.paypal_subscription_id, firstChargeAt: existing.first_charge_at || null, trialEndsAt: trialEndsAt(s).toISOString() });
  const trialEnds = trialEndsAt(s);
  const inTrial = Date.now() < trialEnds.getTime();
  const firstChargeAt = (inTrial && trialEnds.getTime() - Date.now() > 5 * 60 * 1000) ? trialEnds.toISOString() : null;
  const body = { plan_id: process.env.PAYPAL_PLAN_ID, custom_id: 'student-' + s.id, application_context: { return_url: (process.env.PUBLIC_URL || '') + '/?paypal=success', cancel_url: (process.env.PUBLIC_URL || '') + '/?paypal=cancelled' } };
  if (firstChargeAt) body.start_time = firstChargeAt;
  const r = await fetch(paypalBase() + '/v1/billing/subscriptions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) return res.status(502).json({ error: 'PayPal could not create the subscription.', detail: data });
  const approve = (data.links || []).find(l => l.rel === 'approve');
  res.json({ ok: true, subscriptionId: data.id, approveUrl: approve ? approve.href : null, firstChargeAt, trialEndsAt: trialEnds.toISOString() });
}));
// After the parent approves in PayPal, confirm it and activate that ONE student.
app.post('/api/paypal/confirm-subscription', requireParent, asyncH(async (req, res) => {
  const { studentId, subscriptionId } = req.body || {};
  const s = db.prepare('SELECT * FROM students WHERE id = ? AND parent_id = ?').get(Number(studentId), req.session.parentId);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  if (!subscriptionId) return res.status(400).json({ error: 'PayPal subscription ID is required.' });
  // Verify with PayPal before recording anything as subscribed. A
  // subscription approved during the trial comes back from PayPal as
  // APPROVED (not ACTIVE) with a future start_time — that is a real,
  // approved subscription whose first charge waits until the trial ends,
  // so record it as 'approved' and keep its first-charge date. It is
  // NOT marked 'active' unless PayPal says ACTIVE. If PayPal cannot be
  // reached or has not approved it, it stays 'pending' — never 'active'.
  let status = 'pending';
  let firstChargeAt = null;
  let verified = false;
  const token = await paypalToken();
  if (token) {
    const r = await fetch(paypalBase() + '/v1/billing/subscriptions/' + encodeURIComponent(subscriptionId), { headers: { Authorization: 'Bearer ' + token } });
    if (r.ok) {
      verified = true;
      const d = await r.json();
      const ps = String(d.status || '').toUpperCase();
      status = ps === 'ACTIVE' ? 'active' : ps === 'APPROVED' ? 'approved' : 'pending';
      firstChargeAt = d.start_time || (d.billing_info && d.billing_info.next_billing_time) || null;
    }
  }
  if (!verified) {
    // PayPal could not be checked, so do not overwrite (or invent) a
    // subscription state. Keep whatever was already recorded, if anything.
    const existing = db.prepare('SELECT status, first_charge_at FROM subscriptions WHERE student_id = ?').get(s.id);
    return res.json({ ok: true, status: existing ? existing.status : 'pending', firstChargeAt: existing ? existing.first_charge_at : null, verified: false, warning: 'PayPal could not be reached to verify this subscription. It has not been marked active.' });
  }
  // If PayPal gave no first-charge date, fall back to the trial end when
  // the student is still in their trial — that is when billing starts.
  if (!firstChargeAt && status === 'approved') {
    const trialEnds = trialEndsAt(s);
    if (Date.now() < trialEnds.getTime()) firstChargeAt = trialEnds.toISOString();
  }
  db.prepare(`INSERT INTO subscriptions (student_id, paypal_subscription_id, status, amount_cents, started_at, updated_at, first_charge_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id) DO UPDATE SET paypal_subscription_id = excluded.paypal_subscription_id, status = excluded.status, updated_at = excluded.updated_at, first_charge_at = excluded.first_charge_at`)
    .run(s.id, String(subscriptionId), status, PRICE_CENTS, nowIso(), nowIso(), firstChargeAt);
  res.json({ ok: true, status, firstChargeAt, verified: true });
}));

app.get('/api/health', (req, res) => res.json({ ok: true, grades: ['2', '3', '4'], price: PRICE_LABEL }));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Something went wrong. Please try again.' }); });

app.listen(PORT, () => console.log('Montileone Academy (Grades 2-4) listening on port ' + PORT));
