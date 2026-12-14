// Montileone Academy Online Homeschool — Grades 2, 3, 4, 5, and 6
// Real app: parent signup, per-student logins, per-student progress/grades,
// lessons/quizzes/tests from the per-grade exported content, PayPal $14.99/student/month.
// Stripe is NOT used (account locked out Dec 2026). Free tier: Render web service.
// Database: Postgres when DATABASE_URL is set (Render paid Postgres — see
// README.md), otherwise a local SQLite file (data/app.db) for development
// only. Sessions are in-memory in this MVP — a server restart logs everyone
// out (they just sign in again); move to a persistent session store before scaling.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const db = require('./db'); // Postgres (DATABASE_URL) or local SQLite fallback

const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || 'montileone-academy-dev-only-change-me';
const PRICE_CENTS = 1499;
const PRICE_LABEL = '$14.99';
const TRIAL_DAYS = 3; // free trial per student, from the export's studentTracking.billing.freeDays
const PASS_PERCENT = 70;
const MASTERY_PERCENT = 80;

// ---- admin (owner) login ----
// The owner (Joanie) logs in as admin at /admin.html to look at members
// and content. Admin credentials are NOT a parent/student account and are
// NOT stored in the database or in this repo: the email defaults to
// Joanie's, and the password MUST come from the ADMIN_PASSWORD
// environment variable (set in Render — see README.md). If
// ADMIN_PASSWORD is not set, admin login is refused outright; there is
// no default password. The password value is never logged or returned.
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'jmmontileone@gmail.com').toLowerCase();
function adminConfigured() { return !!process.env.ADMIN_PASSWORD; }
function adminCheckPassword(password) {
  if (!adminConfigured()) return false;
  // Compare SHA-256 hashes in constant time so a wrong password does not
  // leak (through timing) how close it was to the real one.
  const given = crypto.createHash('sha256').update(String(password || '')).digest();
  const expected = crypto.createHash('sha256').update(process.env.ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(given, expected);
}

// ---- content ----
// One content file per grade. Every content lookup is keyed by the
// signed-in student's grade, so a student only ever sees their own grade.
const GRADES = ['2', '3', '4', '5', '6'];
const CONTENTS = {};
for (const g of GRADES) CONTENTS[g] = JSON.parse(fs.readFileSync(path.join(__dirname, 'server', 'grade' + g + '-content.json'), 'utf8'));
// Reading Library expansion (approved Dec 14, 2026): 4 new books per grade,
// LibriVox listen links + tags/length/parent notes for existing titles, and
// a Poetry & Short Stories shelf. Existing readingShelf entries and their
// `key` values are untouched, so student reading logs still match.
const LIBRARY_EXPANSION = JSON.parse(fs.readFileSync(path.join(__dirname, 'server', 'library-expansion.json'), 'utf8'));
for (const g of GRADES) {
  const shelf = CONTENTS[g].readingShelf || (CONTENTS[g].readingShelf = []);
  for (const b of shelf) {
    const extra = (LIBRARY_EXPANSION.enrichment || {})[b.title];
    if (extra) Object.assign(b, extra);
    if (b.isNew === undefined) b.isNew = false;
  }
  for (const b of (LIBRARY_EXPANSION.additions || {})[g] || []) {
    if (!shelf.some(x => x.key === b.key)) shelf.push(b);
  }
}
const POETRY_SHELF = LIBRARY_EXPANSION.poetryShelf || [];
function bookOut(b) {
  return {
    key: b.key || null, title: b.title, author: b.author, kind: b.kind,
    year: b.year || null, blurb: b.blurb || null,
    gutenbergUrl: b.gutenbergUrl || null,
    librivoxUrl: b.librivoxUrl || null,
    tags: b.tags || [], length: b.length || null,
    isNew: !!b.isNew, note: b.note || null,
  };
}
function contentFor(grade) { return CONTENTS[GRADES.includes(String(grade)) ? String(grade) : '2']; }
function gradeLabel(grade) { return contentFor(grade).gradeLabel; }
const SUBJECT_LABELS = { math: 'Math', ela: 'Reading & Writing', science: 'Science', social: 'Social Studies' };
function getUnit(subject, unitNo, grade) {
  const s = contentFor(grade).subjects.find(x => x.subject === subject);
  if (!s) return null;
  return s.units.find(u => u.unit === Number(unitNo)) || null;
}
async function studentGrade(studentId) {
  const s = await db.get('SELECT grade FROM students WHERE id = $1', [studentId]);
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
async function dayCompletionsFor(studentId) {
  return db.all('SELECT day, completed_at FROM day_completions WHERE student_id = $1 ORDER BY day', [studentId]);
}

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
function requireAdmin(req, res, next) {
  // Admin sessions are separate from parent/student sessions: an admin
  // session has role 'admin' and the admin flag, and carries no parentId
  // or studentId, so it can never pass requireParent/requireStudent.
  if (req.session.role === 'admin' && req.session.admin === true) return next();
  return res.status(401).json({ error: 'Please sign in as the admin.' });
}
function trialEndsAt(student) {
  return new Date(new Date(student.created_at).getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
}
async function studentAccess(studentId) {
  // Is this student inside their 3-day free trial, or do they have an active subscription?
  const sub = await db.get('SELECT * FROM subscriptions WHERE student_id = $1', [studentId]);
  if (sub && sub.status === 'active') return { allowed: true, reason: 'subscribed', subscription: sub };
  // A parent who subscribes DURING the trial has a PayPal subscription that
  // is APPROVED with a future first-charge date (the trial end). PayPal does
  // not flip it to ACTIVE until that first charge, so the app must count it
  // as subscribed once the trial ends — otherwise the student would be
  // locked out even though the parent already paid/approved. The trial
  // itself still covers access until the trial end, so an approved
  // subscription never cuts the free days short.
  if (sub && sub.status === 'approved') return { allowed: true, reason: 'subscribed', subscription: sub };
  const st = await db.get('SELECT created_at FROM students WHERE id = $1', [studentId]);
  if (!st) return { allowed: false, reason: 'no-student' };
  const trialEnds = trialEndsAt(st);
  if (Date.now() < trialEnds.getTime()) return { allowed: true, reason: 'trial', trialEndsAt: trialEnds.toISOString(), subscription: sub || null };
  return { allowed: false, reason: 'trial-ended', subscription: sub || null };
}

// A duplicate-key error looks different per backend: Postgres reports
// code 23505 ("duplicate key value violates unique constraint ..."),
// SQLite reports "UNIQUE constraint failed ...". Accept both.
function isUniqueViolation(e) {
  return e && (e.code === '23505' || /UNIQUE|duplicate key/i.test(String(e.message || '')));
}

// ---- auth: parent ----
app.post('/api/parent/signup', asyncH(async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password || String(password).length < 6)
    return res.status(400).json({ error: 'Name, email, and a password of at least 6 characters are required.' });
  const { salt, hash } = hashPassword(String(password));
  try {
    const r = await db.run('INSERT INTO parents (name, email, salt, password_hash, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [String(name).trim(), String(email).trim().toLowerCase(), salt, hash, nowIso()]);
    req.session.role = 'parent'; req.session.parentId = Number(r.id);
    res.json({ ok: true, parentId: req.session.parentId, name: String(name).trim() });
  } catch (e) {
    if (isUniqueViolation(e)) return res.status(400).json({ error: 'That email already has a parent account. Try signing in.' });
    throw e;
  }
}));
app.post('/api/parent/login', asyncH(async (req, res) => {
  const { email, password } = req.body || {};
  const p = await db.get('SELECT * FROM parents WHERE email = $1', [String(email || '').trim().toLowerCase()]);
  if (!p || !checkPassword(String(password || ''), p.salt, p.password_hash))
    return res.status(401).json({ error: 'Email or password did not match.' });
  req.session.role = 'parent'; req.session.parentId = p.id;
  res.json({ ok: true, parentId: p.id, name: p.name });
}));
app.post('/api/logout', (req, res) => { req.session.destroy(() => res.json({ ok: true })); });
app.get('/api/me', asyncH(async (req, res) => {
  if (req.session.role === 'admin' && req.session.admin === true) {
    return res.json({ role: 'admin', admin: { email: ADMIN_EMAIL }, adminConfigured: adminConfigured() });
  }
  if (req.session.role === 'parent') {
    const p = await db.get('SELECT id, name, email FROM parents WHERE id = $1', [req.session.parentId]);
    return res.json({ role: 'parent', parent: p || null });
  }
  if (req.session.role === 'student') {
    const s = await db.get('SELECT id, name, username, grade, parent_id FROM students WHERE id = $1', [req.session.studentId]);
    return res.json({ role: 'student', student: s || null, access: s ? await studentAccess(s.id) : null });
  }
  res.json({ role: null });
}));

// ---- auth: admin (owner only; separate from parent/student logins) ----
app.post('/api/admin/login', (req, res) => {
  if (!adminConfigured())
    return res.status(503).json({ error: 'Admin login is not set up yet. Set the ADMIN_PASSWORD environment variable in Render first (see README.md) — there is no default admin password.' });
  const { email, password } = req.body || {};
  if (String(email || '').trim().toLowerCase() !== ADMIN_EMAIL || !adminCheckPassword(password))
    return res.status(401).json({ error: 'Email or password did not match.' });
  req.session.role = 'admin'; req.session.admin = true;
  delete req.session.parentId; delete req.session.studentId;
  res.json({ ok: true, email: ADMIN_EMAIL });
});
app.get('/api/admin/me', requireAdmin, (req, res) => {
  res.json({
    admin: true, email: ADMIN_EMAIL, adminConfigured: adminConfigured(),
    grades: GRADES, price: PRICE_LABEL,
    // PayPal status only — never secrets or credentials.
    paypal: {
      configured: !!(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET),
      hasPlan: !!process.env.PAYPAL_PLAN_ID,
      mode: (process.env.PAYPAL_MODE || 'sandbox').toLowerCase(),
      planId: process.env.PAYPAL_PLAN_ID || null,
    },
  });
});

// ---- auth: student (own login, separate from parent) ----
app.post('/api/student/login', asyncH(async (req, res) => {
  const { username, password } = req.body || {};
  const s = await db.get('SELECT * FROM students WHERE username = $1', [String(username || '').trim().toLowerCase()]);
  if (!s || !checkPassword(String(password || ''), s.salt, s.password_hash))
    return res.status(401).json({ error: 'Username or password did not match.' });
  req.session.role = 'student'; req.session.studentId = s.id;
  res.json({ ok: true, student: { id: s.id, name: s.name, username: s.username, grade: s.grade }, access: await studentAccess(s.id) });
}));

// ---- parent: manage students (one login + one subscription per student) ----
app.get('/api/parent/students', requireParent, asyncH(async (req, res) => {
  const rows = await db.all('SELECT id, name, username, grade, created_at FROM students WHERE parent_id = $1 ORDER BY name', [req.session.parentId]);
  const out = [];
  for (const s of rows) {
    const sub = await db.get('SELECT status, paypal_subscription_id, first_charge_at, started_at FROM subscriptions WHERE student_id = $1', [s.id]);
    out.push({ ...s, subscription: sub || null, access: await studentAccess(s.id) });
  }
  res.json({ students: out, price: PRICE_LABEL, priceCents: PRICE_CENTS });
}));
app.post('/api/parent/students', requireParent, asyncH(async (req, res) => {
  const { name, username, password, grade } = req.body || {};
  if (!name || !username || !password || String(password).length < 4)
    return res.status(400).json({ error: 'Each student needs a name, a username, and a password (at least 4 characters).' });
  // Grade must be one we have content for; anything missing/invalid falls
  // back to '2' so older clients keep working.
  const studentGradeValue = GRADES.includes(String(grade)) ? String(grade) : '2';
  const { salt, hash } = hashPassword(String(password));
  try {
    const r = await db.run('INSERT INTO students (parent_id, name, username, salt, password_hash, grade, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
      [req.session.parentId, String(name).trim(), String(username).trim().toLowerCase(), salt, hash, studentGradeValue, nowIso()]);
    const studentId = Number(r.id);
    await db.run('INSERT INTO subscriptions (student_id, status, amount_cents, started_at, updated_at) VALUES ($1, $2, $3, $4, $5)',
      [studentId, 'trial', PRICE_CENTS, nowIso(), nowIso()]);
    res.json({ ok: true, student: { id: studentId, name: String(name).trim(), username: String(username).trim().toLowerCase(), grade: studentGradeValue } });
  } catch (e) {
    if (isUniqueViolation(e)) return res.status(400).json({ error: 'That student username is already taken. Pick a different one.' });
    throw e;
  }
}));
app.delete('/api/parent/students/:id', requireParent, asyncH(async (req, res) => {
  const id = Number(req.params.id);
  const s = await db.get('SELECT * FROM students WHERE id = $1 AND parent_id = $2', [id, req.session.parentId]);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  // Deleting a student deletes only that student's records — never a sibling's.
  await db.run('DELETE FROM reading_log WHERE student_id = $1', [id]);
  await db.run('DELETE FROM test_results WHERE student_id = $1', [id]);
  await db.run('DELETE FROM activity_results WHERE student_id = $1', [id]);
  await db.run('DELETE FROM completions WHERE student_id = $1', [id]);
  await db.run('DELETE FROM day_completions WHERE student_id = $1', [id]);
  await db.run('DELETE FROM subscriptions WHERE student_id = $1', [id]);
  await db.run('DELETE FROM students WHERE id = $1', [id]);
  res.json({ ok: true });
}));

// ---- parent: view one student's progress/grades ----
async function progressFor(studentId) {
  const completions = await db.all('SELECT subject, unit, completed_at FROM completions WHERE student_id = $1 ORDER BY subject, unit', [studentId]);
  const activities = await db.all('SELECT subject, unit, activity, score, total, percent, letter, response, created_at FROM activity_results WHERE student_id = $1 ORDER BY subject, unit, activity', [studentId]);
  const tests = await db.all('SELECT subject, unit, score, total, percent, letter, passed, created_at FROM test_results WHERE student_id = $1 ORDER BY subject, unit', [studentId]);
  const reading = await db.all('SELECT item_key, title, logged_at FROM reading_log WHERE student_id = $1 ORDER BY logged_at DESC', [studentId]);
  const dayCompletions = await dayCompletionsFor(studentId);
  const totalUnits = 36;
  const doneUnits = new Set(completions.map(c => c.subject + ':' + c.unit)).size;
  return { completions, activities, tests, reading, unitsCompleted: doneUnits, totalUnits, dayCompletions, daysCompleted: dayCompletions.length, totalDays: 180 };
}
app.get('/api/parent/students/:id/progress', requireParent, asyncH(async (req, res) => {
  const id = Number(req.params.id);
  const s = await db.get('SELECT id, name, username, grade FROM students WHERE id = $1 AND parent_id = $2', [id, req.session.parentId]);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  res.json({ student: s, ...(await progressFor(id)) });
}));
// Parent view of one student's Day 1–180 plan (read-only: only the student marks days done).
app.get('/api/parent/students/:id/days', requireParent, asyncH(async (req, res) => {
  const id = Number(req.params.id);
  const s = await db.get('SELECT id, name, username, grade FROM students WHERE id = $1 AND parent_id = $2', [id, req.session.parentId]);
  if (!s) return res.status(404).json({ error: 'Student not found.' });
  const dc = await dayCompletionsFor(id);
  res.json({ student: s, days: daysPlan(s.grade), dayCompletions: dc, daysCompleted: dc.length, totalDays: 180 });
}));

// ---- student: lessons, quizzes, tests (answers never leave the server) ----
function stripQuiz(activity) {
  return {
    title: activity.title, intro: activity.intro, kind: activity.kind, role: activity.role,
    questions: (activity.questions || []).map(q => ({ prompt: q.prompt, choices: q.choices })),
    tapItems: (activity.tapItems || []).map(t => ({ label: t.label })),
    tapPrompt: activity.tapPrompt || null,
  };
}
// Writing activities (Thursday work in the Muse app's day plan): the
// prompt and checklist are the content; there are no questions or
// answers to strip. The student's written text IS sent to the server
// and stored in activity_results.response (see the submit endpoint) so
// the student, their parent, and the admin can read it back; only the
// checklist score is graded, like any other activity.
function stripWrite(activity) {
  if (!activity) return null;
  return {
    title: activity.title, intro: activity.intro, kind: activity.kind,
    writePrompt: activity.writePrompt || null,
    writeChecklist: activity.writeChecklist || [],
    minChars: activity.minChars || 0,
  };
}
app.get('/api/content/overview', requireStudent, asyncH(async (req, res) => {
  const content = contentFor(await studentGrade(req.session.studentId));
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
}));
app.get('/api/unit/:subject/:unit', requireStudent, asyncH(async (req, res) => {
  const u = getUnit(req.params.subject, req.params.unit, await studentGrade(req.session.studentId));
  if (!u) return res.status(404).json({ error: 'Unit not found.' });
  const access = await studentAccess(req.session.studentId);
  if (!access.allowed) return res.status(402).json({ error: 'This student’s free trial has ended. A parent needs to subscribe ($14.99/month) to keep going.', reason: access.reason });
  res.json({
    subject: req.params.subject, label: SUBJECT_LABELS[req.params.subject],
    unit: u.unit, title: u.title, strand: u.strand, days: u.days, weeks: u.weeks, focus: u.focus,
    teach: u.teach,
    practice: stripQuiz(u.practice),
    tapActivity: stripQuiz(u.tapActivity),
    fridayQuiz: stripQuiz(u.fridayQuiz),
    reteachPractice: stripQuiz(u.reteachPractice),
    writeActivity: stripWrite(u.writeActivity),
    unitTest: { title: u.unitTest.title, intro: u.unitTest.intro, passPercent: u.unitTest.passPercent, questions: u.unitTest.questions.map(q => ({ prompt: q.prompt, choices: q.choices })) },
  });
}));
app.post('/api/unit/:subject/:unit/complete', requireStudent, asyncH(async (req, res) => {
  const u = getUnit(req.params.subject, req.params.unit, await studentGrade(req.session.studentId));
  if (!u) return res.status(404).json({ error: 'Unit not found.' });
  await db.run('INSERT INTO completions (student_id, subject, unit, completed_at) VALUES ($1, $2, $3, $4) ON CONFLICT (student_id, subject, unit) DO NOTHING',
    [req.session.studentId, req.params.subject, u.unit, nowIso()]);
  res.json({ ok: true });
}));
// Grade an activity server-side; best attempt is kept, retakes always allowed.
app.post('/api/unit/:subject/:unit/submit', requireStudent, asyncH(async (req, res) => {
  const u = getUnit(req.params.subject, req.params.unit, await studentGrade(req.session.studentId));
  if (!u) return res.status(404).json({ error: 'Unit not found.' });
  const { activity, answers, selected, checked } = req.body || {};
  const map = { practice: u.practice, fridayQuiz: u.fridayQuiz, tapActivity: u.tapActivity, reteachPractice: u.reteachPractice, writeActivity: u.writeActivity, unitTest: u.unitTest };
  const act = map[activity];
  if (!act) return res.status(400).json({ error: 'Unknown activity.' });
  let score = 0, total = 0, feedback = [];
  if (act.kind === 'tap') {
    const correct = new Set((act.tapItems || []).filter(t => t.correct).map(t => t.label));
    const picked = new Set(Array.isArray(selected) ? selected : []);
    total = correct.size;
    let right = 0, wrong = 0;
    for (const p of picked) { if (correct.has(p)) right++; else wrong++; }
    score = Math.max(0, right - wrong);
    feedback = [...correct].map(label => ({ label, picked: picked.has(label) }));
  } else if (act.kind === 'write') {
    // Writing is scored by the checklist the student ticks — one point
    // per item done. The written text itself is saved separately (see
    // below): it is never part of the score.
    const checklist = act.writeChecklist || [];
    const ticked = Array.isArray(checked) ? checked : [];
    total = checklist.length;
    checklist.forEach((item, i) => { if (ticked[i]) score++; });
    feedback = checklist.map((item, i) => ({ item, checked: !!ticked[i] }));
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
    await db.run(`INSERT INTO test_results (student_id, subject, unit, score, total, percent, letter, passed, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT(student_id, subject, unit) DO UPDATE SET
        score = excluded.score, total = excluded.total, percent = excluded.percent,
        letter = excluded.letter, passed = excluded.passed, created_at = excluded.created_at
      WHERE excluded.percent > test_results.percent`,
      [sid, req.params.subject, u.unit, score, total, percent, letter, passed, nowIso()]);
    const saved = await db.get('SELECT percent FROM test_results WHERE student_id = $1 AND subject = $2 AND unit = $3', [sid, req.params.subject, u.unit]);
    return res.json({ ok: true, score, total, percent, letter, passed: !!passed, bestPercent: saved.percent, mastery: percent >= MASTERY_PERCENT, feedback });
  }
  // Writing text is stored only for write activities, and only the text
  // the student submitted — never for quizzes, tap games, or tests.
  // It is capped at 20,000 characters (same cap as a blog post) and is
  // NOT part of the score: the checklist score above is unchanged.
  const MAX_RESPONSE_CHARS = 20000;
  const writeResponse = act.kind === 'write'
    ? String((req.body || {}).response || '').trim().slice(0, MAX_RESPONSE_CHARS)
    : '';
  await db.run(`INSERT INTO activity_results (student_id, subject, unit, activity, score, total, percent, letter, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    ON CONFLICT(student_id, subject, unit, activity) DO UPDATE SET
      score = excluded.score, total = excluded.total, percent = excluded.percent,
      letter = excluded.letter, created_at = excluded.created_at
    WHERE excluded.percent > activity_results.percent`,
    [sid, req.params.subject, u.unit, activity, score, total, percent, letter, nowIso()]);
  if (writeResponse) {
    // Always keep the latest writing, even when this attempt's checklist
    // score does not beat the saved best — the best score stays, and the
    // newest text is what the student, parent, and admin read back.
    // A blank submission never wipes out writing saved earlier.
    await db.run('UPDATE activity_results SET response = $1 WHERE student_id = $2 AND subject = $3 AND unit = $4 AND activity = $5',
      [writeResponse, sid, req.params.subject, u.unit, activity]);
  }
  const saved = await db.get('SELECT percent, response FROM activity_results WHERE student_id = $1 AND subject = $2 AND unit = $3 AND activity = $4', [sid, req.params.subject, u.unit, activity]);
  res.json({ ok: true, score, total, percent, letter, bestPercent: saved.percent, response: saved.response || null, feedback });
}));
app.get('/api/me/progress', requireStudent, asyncH(async (req, res) => {
  const g = await studentGrade(req.session.studentId);
  res.json({ studentId: req.session.studentId, grade: g, gradeLabel: gradeLabel(g), access: await studentAccess(req.session.studentId), ...(await progressFor(req.session.studentId)) });
}));
// Day 1–180 plan for the signed-in student. Every day is open —
// no sequential lock: a student may open any day not yet marked complete.
app.get('/api/days', requireStudent, asyncH(async (req, res) => {
  const dc = await dayCompletionsFor(req.session.studentId);
  res.json({ days: daysPlan(await studentGrade(req.session.studentId)), dayCompletions: dc, daysCompleted: dc.length, totalDays: 180 });
}));
// Mark one school day done for the signed-in student. Completed days stay
// marked and can still be revisited and retaken — this only records the day.
app.post('/api/day/:day/complete', requireStudent, asyncH(async (req, res) => {
  const day = Number(req.params.day);
  if (!Number.isInteger(day) || day < 1 || day > 180) return res.status(400).json({ error: 'Day must be between 1 and 180.' });
  const access = await studentAccess(req.session.studentId);
  if (!access.allowed) return res.status(402).json({ error: 'This student’s free trial has ended. A parent needs to subscribe ($14.99/month) to keep going.', reason: access.reason });
  await db.run('INSERT INTO day_completions (student_id, day, completed_at) VALUES ($1, $2, $3) ON CONFLICT (student_id, day) DO NOTHING',
    [req.session.studentId, day, nowIso()]);
  res.json({ ok: true, day });
}));
app.post('/api/me/reading', requireStudent, asyncH(async (req, res) => {
  const { itemKey, title } = req.body || {};
  if (!itemKey || !title) return res.status(400).json({ error: 'Book is required.' });
  await db.run('INSERT INTO reading_log (student_id, item_key, title, logged_at) VALUES ($1, $2, $3, $4) ON CONFLICT (student_id, item_key) DO NOTHING',
    [req.session.studentId, String(itemKey), String(title), nowIso()]);
  res.json({ ok: true });
}));

// ---- admin: members + content (read-only) ----
// Read-only: these endpoints list members and content for the owner.
// Nothing here edits or deletes anything, and no password (or password
// hash/salt) is ever returned — queries select explicit columns only.
function adminStatusFor(access, student) {
  const sub = access.subscription;
  if (sub && sub.status === 'active') return { status: 'subscribed', label: 'Subscribed — $14.99/month' };
  if (sub && sub.status === 'approved') return { status: 'approved', label: 'Subscribed — first $14.99 charge ' + (sub.first_charge_at ? new Date(sub.first_charge_at).toLocaleDateString() : 'when the free trial ends') };
  if (access.reason === 'trial') return { status: 'trial', label: 'Free trial until ' + new Date(access.trialEndsAt).toLocaleDateString() };
  return { status: 'trial-ended', label: 'Trial ended — subscription needed' };
}
app.get('/api/admin/summary', requireAdmin, asyncH(async (req, res) => {
  const parents = await db.all('SELECT id FROM parents');
  const students = await db.all('SELECT id, grade, created_at FROM students');
  const perGrade = {};
  for (const g of GRADES) perGrade[g] = 0;
  let active = 0, approved = 0, trials = 0, locked = 0;
  for (const s of students) {
    if (perGrade[s.grade] !== undefined) perGrade[s.grade]++;
    const access = await studentAccess(s.id);
    const st = adminStatusFor(access, s).status;
    if (st === 'subscribed') active++;
    else if (st === 'approved') approved++;
    else if (st === 'trial') trials++;
    else locked++;
  }
  res.json({
    totalParents: parents.length, totalStudents: students.length,
    studentsPerGrade: perGrade, activeSubscriptions: active,
    approvedPendingFirstCharge: approved, trialsInProgress: trials,
    trialsEndedLocked: locked, grades: GRADES, price: PRICE_LABEL,
  });
}));
app.get('/api/admin/members', requireAdmin, asyncH(async (req, res) => {
  const parents = await db.all('SELECT id, name, email, created_at FROM parents ORDER BY created_at');
  const out = [];
  for (const p of parents) {
    const students = await db.all('SELECT id, name, username, grade, created_at FROM students WHERE parent_id = $1 ORDER BY name', [p.id]);
    const kids = [];
    for (const s of students) {
      const sub = await db.get('SELECT status, paypal_subscription_id, first_charge_at, started_at, updated_at FROM subscriptions WHERE student_id = $1', [s.id]);
      const access = await studentAccess(s.id);
      const prog = await progressFor(s.id);
      const latestTests = await db.all('SELECT subject, unit, score, total, percent, letter, passed, created_at FROM test_results WHERE student_id = $1 ORDER BY created_at DESC LIMIT 5', [s.id]);
      kids.push({
        id: s.id, name: s.name, username: s.username, grade: s.grade,
        gradeLabel: gradeLabel(s.grade), createdAt: s.created_at,
        trialEndsAt: trialEndsAt(s).toISOString(),
        subscription: sub ? { status: sub.status, paypalSubscriptionId: sub.paypal_subscription_id || null, firstChargeAt: sub.first_charge_at || null, startedAt: sub.started_at, updatedAt: sub.updated_at } : null,
        status: adminStatusFor(access, s),
        daysCompleted: prog.daysCompleted, totalDays: prog.totalDays,
        unitsCompleted: prog.unitsCompleted, totalUnits: prog.totalUnits,
        latestTests, readingCount: prog.reading.length,
        // Saved writing, newest first — only activities where the student
        // actually wrote something. No passwords or hashes are ever here
        // (queries above select explicit columns only).
        writing: prog.activities.filter(a => a.response).map(a => ({
          subject: a.subject, unit: a.unit, activity: a.activity,
          score: a.score, total: a.total, percent: a.percent, letter: a.letter,
          response: a.response, createdAt: a.created_at,
        })).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
      });
    }
    out.push({ id: p.id, name: p.name, email: p.email, createdAt: p.created_at, studentCount: kids.length, students: kids });
  }
  res.json({ parents: out });
}));
app.get('/api/admin/content/overview', requireAdmin, (req, res) => {
  res.json({
    grades: GRADES.map(g => {
      const c = contentFor(g);
      return {
        grade: g, gradeLabel: c.gradeLabel,
        subjects: c.subjects.map(s => ({
          subject: s.subject, label: s.label,
          units: s.units.map(u => ({ unit: u.unit, title: u.title, strand: u.strand, days: u.days, weeks: u.weeks, focus: u.focus })),
        })),
        readingShelf: (c.readingShelf || []).map(bookOut),
        handwriting: c.handwriting ? { bandLabel: c.handwriting.bandLabel, sheets: (c.handwriting.sheets || []).map(x => x.title) } : null,
      };
    }),
  });
});
// Full unit content for the owner to check — including the correct answers
// and "why" explanations (the student version strips those out). This is
// lesson content, not student data.
app.get('/api/admin/content/unit/:grade/:subject/:unit', requireAdmin, (req, res) => {
  const grade = GRADES.includes(String(req.params.grade)) ? String(req.params.grade) : null;
  if (!grade) return res.status(404).json({ error: 'Grade not found.' });
  const u = getUnit(req.params.subject, req.params.unit, grade);
  if (!u) return res.status(404).json({ error: 'Unit not found.' });
  res.json({
    grade, gradeLabel: gradeLabel(grade), subject: req.params.subject,
    label: SUBJECT_LABELS[req.params.subject],
    unit: u.unit, title: u.title, strand: u.strand, days: u.days, weeks: u.weeks, focus: u.focus,
    teach: u.teach, practice: u.practice, tapActivity: u.tapActivity,
    fridayQuiz: u.fridayQuiz, reteachPractice: u.reteachPractice, writeActivity: u.writeActivity, unitTest: u.unitTest,
  });
});

// ---- admin: student preview (read-only) ----
// Lets the owner see exactly what a student sees — same stripped lesson
// payloads the student endpoints serve (stripQuiz/stripWrite remove the
// correct answers and "why" explanations), same trial/locked states, same
// progress and days. There is NO write here: preview has no submit,
// complete, or mark-done endpoint of its own, and it never touches the
// admin session (no parentId/studentId is ever set), so previewing can
// never log the admin in as a student or change any student data.
app.get('/api/admin/preview', requireAdmin, asyncH(async (req, res) => {
  const studentId = req.query.studentId ? Number(req.query.studentId) : null;
  if (studentId) {
    const s = await db.get('SELECT id, name, username, grade, created_at FROM students WHERE id = $1', [studentId]);
    if (!s) return res.status(404).json({ error: 'Student not found.' });
    const access = await studentAccess(s.id);
    const prog = await progressFor(s.id);
    const content = contentFor(s.grade);
    return res.json({
      student: { id: s.id, name: s.name, username: s.username, grade: s.grade, createdAt: s.created_at, trialEndsAt: trialEndsAt(s).toISOString() },
      grade: s.grade, gradeLabel: gradeLabel(s.grade),
      access: { allowed: access.allowed, reason: access.reason, trialEndsAt: access.trialEndsAt || trialEndsAt(s).toISOString(), subscription: access.subscription || null },
      progress: prog,
      days: daysPlan(s.grade),
      overview: {
        grade: content.gradeLabel,
        subjects: content.subjects.map(x => ({
          subject: x.subject, label: x.label,
          units: x.units.map(u => ({ unit: u.unit, title: u.title, strand: u.strand, days: u.days, weeks: u.weeks, focus: u.focus })),
        })),
        readingShelf: content.readingShelf,
        handwriting: content.handwriting,
      },
    });
  }
  // No student chosen: a fresh student for the picked grade — free trial
  // in progress, nothing completed, nothing graded, no books logged.
  const grade = GRADES.includes(String(req.query.grade)) ? String(req.query.grade) : '2';
  const content = contentFor(grade);
  const freshTrialEnds = new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  res.json({
    student: null,
    grade, gradeLabel: gradeLabel(grade),
    access: { allowed: true, reason: 'trial', trialEndsAt: freshTrialEnds, subscription: null },
    progress: { completions: [], activities: [], tests: [], reading: [], unitsCompleted: 0, totalUnits: 36, dayCompletions: [], daysCompleted: 0, totalDays: 180 },
    days: daysPlan(grade),
    overview: {
      grade: content.gradeLabel,
      subjects: content.subjects.map(x => ({
        subject: x.subject, label: x.label,
        units: x.units.map(u => ({ unit: u.unit, title: u.title, strand: u.strand, days: u.days, weeks: u.weeks, focus: u.focus })),
      })),
      readingShelf: content.readingShelf,
      handwriting: content.handwriting,
    },
  });
}));
// One lesson, exactly as the student sees it — answers stripped. If the
// preview is of a real student whose trial has ended with no subscription,
// the student would be locked out of lessons, so the preview is too
// (same 402 the student endpoint returns).
app.get('/api/admin/preview/unit/:grade/:subject/:unit', requireAdmin, asyncH(async (req, res) => {
  const grade = GRADES.includes(String(req.params.grade)) ? String(req.params.grade) : null;
  if (!grade) return res.status(404).json({ error: 'Grade not found.' });
  const studentId = req.query.studentId ? Number(req.query.studentId) : null;
  if (studentId) {
    const s = await db.get('SELECT id, grade FROM students WHERE id = $1', [studentId]);
    if (!s) return res.status(404).json({ error: 'Student not found.' });
    if (String(s.grade) !== grade) return res.status(400).json({ error: 'That student is in a different grade.' });
    const access = await studentAccess(s.id);
    if (!access.allowed) return res.status(402).json({ error: 'This student’s free trial has ended. A parent needs to subscribe ($14.99/month) to keep going.', reason: access.reason });
  }
  const u = getUnit(req.params.subject, req.params.unit, grade);
  if (!u) return res.status(404).json({ error: 'Unit not found.' });
  res.json({
    preview: true,
    subject: req.params.subject, label: SUBJECT_LABELS[req.params.subject],
    unit: u.unit, title: u.title, strand: u.strand, days: u.days, weeks: u.weeks, focus: u.focus,
    teach: u.teach,
    practice: stripQuiz(u.practice),
    tapActivity: stripQuiz(u.tapActivity),
    fridayQuiz: stripQuiz(u.fridayQuiz),
    reteachPractice: stripQuiz(u.reteachPractice),
    writeActivity: stripWrite(u.writeActivity),
    unitTest: { title: u.unitTest.title, intro: u.unitTest.intro, passPercent: u.unitTest.passPercent, questions: u.unitTest.questions.map(q => ({ prompt: q.prompt, choices: q.choices })) },
  });
}));

// ---- blog ----
// Public blog: anyone can read. Only the admin (Joanie) can write —
// posts are created/edited/deleted from the admin dashboard (/admin.html).
// The blog starts empty; no posts are seeded or invented.
app.get('/api/blog', asyncH(async (req, res) => {
  const posts = await db.all('SELECT id, title, body, created_at, updated_at FROM blog_posts ORDER BY created_at DESC, id DESC');
  res.json({ posts });
}));
// ---- public reading library ----
// The book LIST is free for everyone: anyone can open /library.html and
// see every grade's reading shelf with its Project Gutenberg links, with
// no login, no trial, and no subscription. Only the list is public —
// lessons, quizzes, tests, grades, progress, and the student reading
// log stay behind the student login and the trial/subscription paywall.
app.get('/api/library', (req, res) => {
  res.json({
    grades: GRADES.map(g => {
      const c = CONTENTS[g];
      return {
        grade: g,
        gradeLabel: c.gradeLabel,
        books: (c.readingShelf || []).map(bookOut),
      };
    }),
    poetryShelf: POETRY_SHELF.map(band => ({
      band: band.band,
      books: (band.books || []).map(bookOut),
    })),
  });
});
app.post('/api/admin/blog', requireAdmin, asyncH(async (req, res) => {
  const title = String((req.body || {}).title || '').trim();
  const body = String((req.body || {}).body || '').trim();
  if (!title || !body) return res.status(400).json({ error: 'A blog post needs a title and some text.' });
  if (title.length > 200) return res.status(400).json({ error: 'Title is too long — keep it under 200 characters.' });
  if (body.length > 20000) return res.status(400).json({ error: 'Post is too long — keep it under 20,000 characters.' });
  const r = await db.run('INSERT INTO blog_posts (title, body, created_at, updated_at) VALUES ($1, $2, $3, $4) RETURNING id',
    [title, body, nowIso(), nowIso()]);
  res.json({ ok: true, id: Number(r.id) });
}));
app.put('/api/admin/blog/:id', requireAdmin, asyncH(async (req, res) => {
  const title = String((req.body || {}).title || '').trim();
  const body = String((req.body || {}).body || '').trim();
  if (!title || !body) return res.status(400).json({ error: 'A blog post needs a title and some text.' });
  if (title.length > 200) return res.status(400).json({ error: 'Title is too long — keep it under 200 characters.' });
  if (body.length > 20000) return res.status(400).json({ error: 'Post is too long — keep it under 20,000 characters.' });
  const existing = await db.get('SELECT id FROM blog_posts WHERE id = $1', [Number(req.params.id)]);
  if (!existing) return res.status(404).json({ error: 'Post not found.' });
  await db.run('UPDATE blog_posts SET title = $1, body = $2, updated_at = $3 WHERE id = $4',
    [title, body, nowIso(), Number(req.params.id)]);
  res.json({ ok: true, id: Number(req.params.id) });
}));
app.delete('/api/admin/blog/:id', requireAdmin, asyncH(async (req, res) => {
  await db.run('DELETE FROM blog_posts WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
}));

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
  const s = await db.get('SELECT * FROM students WHERE id = $1 AND parent_id = $2', [Number(studentId), req.session.parentId]);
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
  const existing = await db.get('SELECT * FROM subscriptions WHERE student_id = $1', [s.id]);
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
  const s = await db.get('SELECT * FROM students WHERE id = $1 AND parent_id = $2', [Number(studentId), req.session.parentId]);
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
    const existing = await db.get('SELECT status, first_charge_at FROM subscriptions WHERE student_id = $1', [s.id]);
    return res.json({ ok: true, status: existing ? existing.status : 'pending', firstChargeAt: existing ? existing.first_charge_at : null, verified: false, warning: 'PayPal could not be reached to verify this subscription. It has not been marked active.' });
  }
  // If PayPal gave no first-charge date, fall back to the trial end when
  // the student is still in their trial — that is when billing starts.
  if (!firstChargeAt && status === 'approved') {
    const trialEnds = trialEndsAt(s);
    if (Date.now() < trialEnds.getTime()) firstChargeAt = trialEnds.toISOString();
  }
  await db.run(`INSERT INTO subscriptions (student_id, paypal_subscription_id, status, amount_cents, started_at, updated_at, first_charge_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT(student_id) DO UPDATE SET paypal_subscription_id = excluded.paypal_subscription_id, status = excluded.status, updated_at = excluded.updated_at, first_charge_at = excluded.first_charge_at`,
    [s.id, String(subscriptionId), status, PRICE_CENTS, nowIso(), nowIso(), firstChargeAt]);
  res.json({ ok: true, status, firstChargeAt, verified: true });
}));

app.get('/api/health', (req, res) => res.json({ ok: true, grades: ['2', '3', '4', '5', '6'], price: PRICE_LABEL }));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Something went wrong. Please try again.' }); });

// Start only after the database is ready (tables created, connection
// checked) — otherwise the first request would hit a missing table.
db.init().then(() => {
  app.listen(PORT, () => console.log('Montileone Academy Online Homeschool (Grades 2-6) listening on port ' + PORT + ' (' + (db.usePostgres ? 'Postgres' : 'SQLite fallback') + ')'));
}).catch((err) => { console.error('Database failed to start:', err); process.exit(1); });
