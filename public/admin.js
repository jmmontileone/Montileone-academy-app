'use strict';
// Admin dashboard (owner only). Read-only: members + content, no editing.
// Admin login is separate from parent/student login — it uses the
// ADMIN_PASSWORD environment variable, set by Joanie in Render.
const app = document.getElementById('app');
const who = document.getElementById('who');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function api(path, opts) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...(opts || {}) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('Request failed (' + r.status + ')'));
  return data;
}
function show(html) { app.innerHTML = html; }
function msg(html, kind) { return '<div class="' + (kind || 'err') + '">' + html + '</div>'; }
const gradeLabel = g => ({ '2': '2nd Grade', '3': '3rd Grade', '4': '4th Grade', '5': '5th Grade', '6': '6th Grade' }[String(g)] || String(g));
const fmtDate = d => d ? new Date(d).toLocaleDateString() : '—';

async function boot() {
  let me;
  try { me = await api('/api/admin/me'); } catch (e) { return loginForm(); }
  who.innerHTML = 'Admin: ' + esc(me.email) + ' &middot; <button class="ghost" onclick="logout()">Log out</button>';
  showMembers();
}
window.logout = async () => { await api('/api/logout', { method: 'POST' }); location.reload(); };

function loginForm() {
  who.innerHTML = '';
  show(`<div class="card"><h1>Admin sign in</h1>
  <p>Owner only. This is separate from parent and student sign-in — parents and students cannot get in here.</p>
  <div id="aerr"></div>
  <label>Email</label><input id="aemail" type="email" placeholder="jmmontileone@gmail.com">
  <label>Admin password</label><input id="apass" type="password" placeholder="The admin password you set in Render">
  <button onclick="adminLogin()">Sign in as admin</button>
  <p class="tag">No admin password set yet? Set the <b>ADMIN_PASSWORD</b> environment variable on the Montileone-academy-app service in Render, then redeploy. There is no default password.</p></div>`);
}
window.adminLogin = async () => {
  try {
    await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ email: document.getElementById('aemail').value.trim(), password: document.getElementById('apass').value }) });
    boot();
  } catch (e) { document.getElementById('aerr').innerHTML = msg(esc(e.message)); }
};

// ---------- members ----------
async function showMembers() {
  let sum, members;
  try {
    sum = await api('/api/admin/summary');
    members = await api('/api/admin/members');
  } catch (e) { return show(msg(esc(e.message))); }
  const perGrade = Object.entries(sum.studentsPerGrade).map(([g, n]) => `<span class="pill">${esc(gradeLabel(g))}: ${n}</span>`).join(' ');
  show(`<div class="card"><h1>Members</h1>
  <p>Everyone signed up, and how each student is doing. Read-only — nothing here changes or deletes anyone.</p></div>
  <div class="card"><h2>At a glance</h2>
  <p><span class="pill">${sum.totalParents} parents</span><span class="pill">${sum.totalStudents} students</span><span class="pill">${sum.activeSubscriptions} subscribed</span><span class="pill">${sum.approvedPendingFirstCharge} subscribed — first charge coming</span><span class="pill">${sum.trialsInProgress} on free trial</span><span class="pill">${sum.trialsEndedLocked} trial ended / locked</span></p>
  <p>Students per grade: ${perGrade}</p>
  <p><button class="ghost" onclick="showMembers()">Members</button> <button class="ghost" onclick="showContent()">Browse content</button> <button class="ghost" onclick="showBlog()">Blog</button> <button class="ghost" onclick="showPreview()">Student preview</button></p></div>
  ${members.parents.map(parentCard).join('') || '<div class="card">No parents have signed up yet.</div>'}`);
}
function parentCard(p) {
  return `<div class="card"><h2>${esc(p.name)} — ${esc(p.email)}</h2>
  <p><span class="pill">Signed up ${fmtDate(p.createdAt)}</span><span class="pill">${p.studentCount} student${p.studentCount === 1 ? '' : 's'}</span></p>
  ${p.students.map(studentCard).join('') || '<p>No students added yet.</p>'}</div>`;
}
function studentCard(s) {
  const sub = s.subscription;
  const tests = s.latestTests.map(t => `<tr><td>${esc(t.subject)} Unit ${t.unit}</td><td>${t.score}/${t.total}</td><td>${t.percent}% (${esc(t.letter)})</td><td>${t.passed ? 'Passed' : 'Not yet'}</td><td>${fmtDate(t.created_at)}</td></tr>`).join('');
  // Saved writing, newest first — the student's own words, exactly as
  // they wrote them. Only the admin sees this; students and parents
  // only ever see their own (or their own child's) writing.
  const writing = (s.writing || []).map(w => `<div class="card"><h3>Writing — ${esc(w.subject)} Unit ${w.unit} (${w.percent}%, ${esc(w.letter)}) — ${fmtDate(w.createdAt)}</h3><p style="white-space:pre-wrap">${esc(w.response)}</p></div>`).join('');
  return `<div class="card"><h3>${esc(s.name)} <span class="pill">${esc(s.gradeLabel)}</span> <span class="pill">${esc(s.status.label)}</span></h3>
  <p>Username: <b>${esc(s.username)}</b> &middot; Student since ${fmtDate(s.createdAt)} &middot; Trial ends ${fmtDate(s.trialEndsAt)}</p>
  <p><button class="ghost" onclick="showPreview(${s.id})">Preview as ${esc(s.name)}</button></p>
  <p>${sub && sub.paypalSubscriptionId ? 'PayPal subscription: <b>' + esc(sub.paypalSubscriptionId) + '</b> &middot; ' : ''}${sub && sub.firstChargeAt ? 'First $14.99 charge: <b>' + fmtDate(sub.firstChargeAt) + '</b> &middot; ' : ''}${s.daysCompleted} of ${s.totalDays} school days done &middot; ${s.unitsCompleted} of ${s.totalUnits} units done &middot; ${s.readingCount} book${s.readingCount === 1 ? '' : 's'} logged</p>
  ${tests ? `<table><tr><th>Latest test</th><th>Score</th><th>Grade</th><th>Result</th><th>Date</th></tr>${tests}</table>` : '<p>No unit tests taken yet.</p>'}
  <h3>Saved writing</h3>${writing || '<p>No writing saved yet.</p>'}</div>`;
}

// ---------- content browser ----------
let contentOverview = null;
async function showContent() {
  try { contentOverview = await api('/api/admin/content/overview'); } catch (e) { return show(msg(esc(e.message))); }
  const g0 = contentOverview.grades[0];
  show(`<div class="card"><h1>Content</h1>
  <p>Everything in the lessons, by grade, subject, and unit — teaching text, worked examples, questions, and tests, with the correct answers shown so you can check them. Read-only.</p>
  <p><button class="ghost" onclick="showMembers()">Members</button> <button class="ghost" onclick="showContent()">Browse content</button> <button class="ghost" onclick="showBlog()">Blog</button> <button class="ghost" onclick="showPreview()">Student preview</button></p></div>
  <div class="card"><h2>Pick a lesson</h2>
  <label>Grade</label><select id="cgrade" onchange="contentSubjects()">${contentOverview.grades.map(g => `<option value="${g.grade}">${esc(g.gradeLabel)}</option>`).join('')}</select>
  <label>Subject</label><select id="csubject" onchange="contentUnits()"></select>
  <label>Unit</label><select id="cunit"></select>
  <button onclick="loadUnit()">Show this unit</button>
  <div id="creading"></div></div>
  <div id="cunitbox"></div>`);
  contentSubjects();
}
window.contentSubjects = () => {
  const g = contentOverview.grades.find(x => x.grade === document.getElementById('cgrade').value);
  document.getElementById('csubject').innerHTML = g.subjects.map(s => `<option value="${s.subject}">${esc(s.label)}</option>`).join('');
  const shelf = (g.readingShelf || []).map(b => `<li><b>${esc(b.title)}</b> — ${esc(b.author || '')} (${esc(b.kind || '')}) ${b.gutenbergUrl ? `<a href="${esc(b.gutenbergUrl)}" target="_blank" rel="noopener">Project Gutenberg</a>` : ''}</li>`).join('');
  document.getElementById('creading').innerHTML = `<h3>${esc(g.gradeLabel)} reading shelf</h3><ul>${shelf || '<li>No books listed.</li>'}</ul><p>${g.handwriting ? 'Handwriting: ' + esc(g.handwriting.bandLabel) + ' — ' + g.handwriting.sheets.map(esc).join(', ') : ''}</p>`;
  contentUnits();
};
window.contentUnits = () => {
  const g = contentOverview.grades.find(x => x.grade === document.getElementById('cgrade').value);
  const s = g.subjects.find(x => x.subject === document.getElementById('csubject').value);
  document.getElementById('cunit').innerHTML = s.units.map(u => `<option value="${u.unit}">Unit ${u.unit} — ${esc(u.title)}</option>`).join('');
};
window.loadUnit = async () => {
  const box = document.getElementById('cunitbox');
  box.innerHTML = '<p>Loading…</p>';
  try {
    const u = await api('/api/admin/content/unit/' + document.getElementById('cgrade').value + '/' + document.getElementById('csubject').value + '/' + document.getElementById('cunit').value);
    box.innerHTML = unitHtml(u);
  } catch (e) { box.innerHTML = msg(esc(e.message)); }
};
function renderValue(v, depth) {
  if (v == null) return '';
  if (typeof v === 'string') return '<p>' + esc(v) + '</p>';
  if (typeof v === 'number' || typeof v === 'boolean') return '<p>' + esc(String(v)) + '</p>';
  if (Array.isArray(v)) return v.map(x => renderValue(x, depth)).join('');
  if (typeof v === 'object') {
    const title = v.title || v.heading || v.term || v.label || '';
    const body = v.meaning || v.paragraphs || v.example || v.sub || '';
    let h = title ? '<h3>' + esc(title) + '</h3>' : '';
    if (body) h += renderValue(body, depth + 1);
    if (v.steps) h += '<ol>' + v.steps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>';
    if (v.visual && v.visual.panels) h += '<p>' + v.visual.panels.map(p => esc(p.label) + (p.sub ? ' — ' + esc(p.sub) : '')).join(' &middot; ') + '</p>' + (v.visual.caption ? '<p class="tag">' + esc(v.visual.caption) + '</p>' : '');
    const rest = Object.keys(v).filter(k => !['title', 'heading', 'term', 'label', 'meaning', 'paragraphs', 'example', 'sub', 'steps', 'visual', 'icon'].includes(k));
    for (const k of rest) h += '<h3>' + esc(k) + '</h3>' + renderValue(v[k], depth + 1);
    return h;
  }
  return '';
}
function activityHtml(act, title) {
  if (!act) return '';
  let h = '<h2>' + esc(title) + '</h2>';
  if (act.title) h += '<h3>' + esc(act.title) + '</h3>';
  if (act.intro) h += '<p>' + esc(act.intro) + '</p>';
  if (act.tapPrompt) h += '<p><b>' + esc(act.tapPrompt) + '</b></p>';
  if (act.tapItems && act.tapItems.length) h += '<p>' + act.tapItems.map(t => `<span class="pill">${esc(t.label)}${t.correct ? ' ✓' : ''}</span>`).join(' ') + '</p>';
  (act.questions || []).forEach((q, i) => {
    h += `<p><b>Q${i + 1}.</b> ${esc(q.prompt)}</p><ol type="a">${(q.choices || []).map((c, j) => `<li${j === q.answer ? ' style="font-weight:900;color:#2e7d46"' : ''}>${esc(c)}${j === q.answer ? ' — correct' : ''}</li>`).join('')}</ol>${q.why ? '<p class="why">Why: ' + esc(q.why) + '</p>' : ''}`;
  });
  if (act.writePrompt) h += '<p><b>Writing:</b> ' + esc(act.writePrompt) + '</p>';
  if (act.writeChecklist) h += '<ul>' + act.writeChecklist.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul>';
  return h;
}
// ---------- blog ----------
// Only the admin can write. Posts show up on Updates From Joanie
// (/blog.html) for families to read — no comments, no reader accounts.
async function showBlog() {
  let posts = [];
  try { posts = (await api('/api/blog')).posts || []; } catch (e) { return show(msg(esc(e.message))); }
  show(`<div class="card"><h1>Blog</h1>
  <p>Write a post for families — it shows up on Updates From Joanie, newest first. Only you can post here.</p>
  <p><button class="ghost" onclick="showMembers()">Members</button> <button class="ghost" onclick="showContent()">Browse content</button> <button class="ghost" onclick="showBlog()">Blog</button> <button class="ghost" onclick="showPreview()">Student preview</button> <a href="/blog.html" target="_blank" rel="noopener"><button class="ghost">View Updates From Joanie</button></a></p></div>
  <div class="card"><h2 id="blog-form-title">Write a new post</h2><div id="berr"></div>
  <label>Title</label><input id="btitle" placeholder="e.g. What is new this week">
  <label>Post</label><textarea id="bbody" rows="8" placeholder="Write your update for families here…"></textarea>
  <input type="hidden" id="bid" value="">
  <button onclick="saveBlogPost()">Publish post</button> <button class="ghost" onclick="showBlog()">Clear</button></div>
  <div id="bloglist">${posts.map(blogRow).join('') || '<div class="card">No posts yet.</div>'}</div>`);
}
function blogRow(p) {
  return `<div class="card blog-post"><h3>${esc(p.title)}</h3><p class="tag">${fmtDate(p.created_at)}</p><p>${esc(p.body)}</p><p><button class="ghost" onclick="editBlogPost(${p.id})">Edit</button> <button class="ghost" onclick="deleteBlogPost(${p.id})">Delete</button></p></div>`;
}
window.saveBlogPost = async () => {
  const id = document.getElementById('bid').value;
  const title = document.getElementById('btitle').value.trim();
  const body = document.getElementById('bbody').value.trim();
  try {
    if (id) await api('/api/admin/blog/' + id, { method: 'PUT', body: JSON.stringify({ title, body }) });
    else await api('/api/admin/blog', { method: 'POST', body: JSON.stringify({ title, body }) });
    showBlog();
  } catch (e) { document.getElementById('berr').innerHTML = msg(esc(e.message)); }
};
window.editBlogPost = async (id) => {
  try {
    const posts = (await api('/api/blog')).posts || [];
    const p = posts.find(x => x.id === id);
    if (!p) return;
    document.getElementById('bid').value = p.id;
    document.getElementById('btitle').value = p.title;
    document.getElementById('bbody').value = p.body;
    document.getElementById('blog-form-title').textContent = 'Edit post';
    document.getElementById('btitle').scrollIntoView();
  } catch (e) { show(msg(esc(e.message))); }
};
window.deleteBlogPost = async (id) => {
  if (!window.confirm('Delete this post? It will disappear from Updates From Joanie.')) return;
  try { await api('/api/admin/blog/' + id, { method: 'DELETE' }); showBlog(); }
  catch (e) { show(msg(esc(e.message))); }
};

function unitHtml(u) {
  let h = `<div class="card"><h2>${esc(u.gradeLabel)} — ${esc(u.label)} Unit ${u.unit}: ${esc(u.title)}</h2>
  <p><span class="pill">${esc(u.strand || '')}</span><span class="pill">${esc(u.focus || '')}</span><span class="pill">Days ${esc(u.days || '')}</span></p>
  <h2>Teaching</h2>${renderValue(u.teach, 0)}`;
  h += activityHtml(u.practice, 'Practice');
  h += activityHtml(u.tapActivity, 'Tap activity');
  h += activityHtml(u.fridayQuiz, 'Friday quiz');
  h += activityHtml(u.reteachPractice, 'Reteach practice');
  if (u.unitTest) {
    h += '<h2>Unit test (pass at ' + esc(String(u.unitTest.passPercent || 70)) + '%)</h2>';
    if (u.unitTest.intro) h += '<p>' + esc(u.unitTest.intro) + '</p>';
    h += activityHtml({ questions: u.unitTest.questions || [] }, '');
  }
  return h + '</div>';
}

// ---------- student preview ----------
// Read-only view of exactly what a student sees. All data comes from
// /api/admin/preview (and /api/admin/preview/unit/...) — the same
// answer-stripped payloads the student app gets. Preview never calls any
// submit/complete/mark-done endpoint, and its buttons only switch views
// or highlight a choice locally, so nothing tapped here can answer,
// complete, or change anything for any student.
let pv = null; // { studentId, grade, data, unit }
let pvMembers = null;
async function showPreview(preselectStudentId) {
  try { pvMembers = await api('/api/admin/members'); } catch (e) { return show(msg(esc(e.message))); }
  const students = [];
  pvMembers.parents.forEach(p => p.students.forEach(s => students.push({ parent: p.name, ...s })));
  show(`<div class="card"><h1>Student preview</h1>
  <p>See the site exactly as a student sees it — their lessons, days, grades, and reading shelf, with no answers shown and with trial/locked states just as they would see them. <b>Read-only:</b> tapping around in the preview never answers, completes, or changes anything, and it never logs you in as the student.</p>
  <p><button class="ghost" onclick="showMembers()">Members</button> <button class="ghost" onclick="showContent()">Browse content</button> <button class="ghost" onclick="showBlog()">Blog</button> <button class="ghost" onclick="showPreview()">Student preview</button></p></div>
  <div class="card"><h2>Who do you want to preview?</h2><div id="pverr"></div>
  <label>Student</label><select id="pvstudent" onchange="pvStudentChanged()">
    <option value="">Fresh student — a brand-new student, free trial just started, nothing done yet</option>
    ${students.map(s => `<option value="${s.id}" data-grade="${esc(s.grade)}">${esc(s.name)} — ${esc(s.gradeLabel)} (${esc(s.status.label)}) — parent ${esc(s.parent)}</option>`).join('')}
  </select>
  <label>Grade (for a fresh student)</label><select id="pvgrade"><option value="2">2nd Grade</option><option value="3">3rd Grade</option><option value="4">4th Grade</option><option value="5">5th Grade</option><option value="6">6th Grade</option></select>
  <button onclick="startPreview()">Start preview</button></div>
  <div id="pvbox"></div>`);
  if (preselectStudentId) { document.getElementById('pvstudent').value = String(preselectStudentId); pvStudentChanged(); }
}
window.pvStudentChanged = () => {
  const sel = document.getElementById('pvstudent');
  const opt = sel.options[sel.selectedIndex];
  const gradeSel = document.getElementById('pvgrade');
  if (opt && opt.dataset.grade) { gradeSel.value = opt.dataset.grade; gradeSel.disabled = true; }
  else gradeSel.disabled = false;
};
window.startPreview = async () => {
  const box = document.getElementById('pvbox');
  box.innerHTML = '<p>Loading preview…</p>';
  const studentId = document.getElementById('pvstudent').value;
  const grade = document.getElementById('pvgrade').value;
  try {
    const data = await api('/api/admin/preview' + (studentId ? '?studentId=' + studentId : '?grade=' + grade));
    pv = { studentId: studentId ? Number(studentId) : null, grade: data.grade, data, unit: null };
    pvLessons();
  } catch (e) { box.innerHTML = msg(esc(e.message)); }
};
function pvBanner() {
  const d = pv.data;
  const who = d.student ? 'Previewing as <b>' + esc(d.student.name) + '</b> (' + esc(d.student.username) + ', ' + esc(d.gradeLabel) + ')' : 'Previewing as a <b>fresh ' + esc(d.gradeLabel) + ' student</b> (free trial just started)';
  return '<div class="card gingham"><h2>Student preview — read-only</h2><p>' + who + '. This is exactly what the student sees — no answers are shown anywhere here, and nothing you tap answers, completes, or changes anything.</p>'
    + '<p><button class="ghost" onclick="showPreview(' + (pv.studentId || '') + ')">Change who I preview</button> <button class="ghost" onclick="showMembers()">Back to Members</button></p></div>';
}
function pvAccessBanner() {
  const a = pv.data.access;
  if (!a.allowed) return msg('This student’s free trial has ended. A parent needs to subscribe them for $14.99/month to keep going — lessons are locked, just as the student sees it.');
  if (a.reason === 'trial') return msg('Free trial until ' + fmtDate(a.trialEndsAt) + '. A parent can subscribe anytime — the first charge waits until the trial ends.', 'ok');
  if (a.subscription && a.subscription.status === 'approved') return msg('Subscribed — first $14.99 charge ' + (a.subscription.first_charge_at ? 'on ' + fmtDate(a.subscription.first_charge_at) : 'when the free trial ends') + '.', 'ok');
  return msg('Subscribed — $14.99/month.', 'ok');
}
function pvTabs() { return '<div class="tabs"><button onclick="pvLessons()">Lessons</button><button onclick="pvDayPlan()">School days</button><button onclick="pvGrades()">My grades</button><button onclick="pvReading()">Reading shelf</button><button onclick="pvHandwriting()">Handwriting</button></div>'; }
window.pvLessons = function pvLessons() {
  const d = pv.data, p = d.progress;
  const name = d.student ? d.student.name : 'New student';
  show(pvBanner() + `<div class="card"><h1>Hi, ${esc(name)}!</h1><p>${esc(d.overview.grade)} — pick a subject and a unit to start, or follow the school days from Day 1 to Day 180. Any day you haven't finished yet is open — you don't have to do them in order.</p>${pvAccessBanner()}
  <p><span class="pill">${p.unitsCompleted} of ${p.totalUnits} units done</span><span class="pill">${p.daysCompleted} of 180 school days done</span></p>${pvTabs()}</div>
  ${d.overview.subjects.map(s => `<div class="card"><h2>${esc(s.label)}</h2><div class="grid">${s.units.map(u => {
    const done = p.completions.some(c => c.subject === s.subject && c.unit === u.unit);
    const test = p.tests.find(t => t.subject === s.subject && t.unit === u.unit);
    return `<div class="tile" onclick="pvOpenUnit('${s.subject}', ${u.unit})"><b>Unit ${u.unit}: ${esc(u.title)}</b><span>${esc(u.strand)} &middot; ${esc(u.weeks)}</span><br><span>${done ? '✓ Done' : 'Not done yet'}${test ? ' &middot; Test: ' + test.percent + '%' : ''}</span></div>`;
  }).join('')}</div></div>`).join('')}`);
};
window.pvDayPlan = function pvDayPlan() {
  const d = pv.data;
  const done = new Set((d.progress.dayCompletions || []).map(x => x.day));
  const weeks = [];
  for (let w = 1; w <= 36; w++) weeks.push(d.days.slice((w - 1) * 5, w * 5));
  show(pvBanner() + `<div class="card"><h1>School days — Day 1 to Day 180</h1>
  <p>Pick any day not finished yet — students don't have to do them in order. A finished day stays finished, and it can always be revisited and retaken. Each day has one lesson in each subject, from the unit for that part of the year.</p>
  <p><span class="pill">${d.progress.daysCompleted} of 180 school days done</span></p>${pvTabs()}</div>
  ${weeks.map(wk => `<div class="card"><h2>Week ${wk[0].week} — Days ${wk[0].day}–${wk[4].day}</h2><div class="grid">${wk.map(day => `<div class="tile" onclick="pvOpenDay(${day.day})"><b>Day ${day.day}</b><span>Unit ${day.unit} &middot; Week ${day.weekInUnit} of the unit</span><br><span>${day.lessons.map(l => esc(l.label) + ': ' + esc(l.title)).join('<br>')}</span><br><span>${done.has(day.day) ? '✓ Done' : 'Not done yet'}</span></div>`).join('')}</div></div>`).join('')}`);
};
window.pvOpenDay = function pvOpenDay(dayNo) {
  const d = pv.data;
  const day = d.days.find(x => x.day === dayNo);
  if (!day) return;
  const done = new Set((d.progress.dayCompletions || []).map(x => x.day));
  show(pvBanner() + `<div class="card"><button onclick="pvDayPlan()">← Back to school days</button>
  <h1>Day ${day.day} — Week ${day.week} of the year</h1>
  <p>Unit ${day.unit} &middot; Week ${day.weekInUnit} of this unit. ${done.has(day.day) ? '✓ This day is marked done — lessons below can still be opened.' : 'Not done yet — open any lesson below, in any order.'}</p>
  ${day.lessons.map(l => `<div class="card"><h2>${esc(l.label)}</h2><p><b>Unit ${l.unit}: ${esc(l.title)}</b> &middot; ${esc(l.strand)}</p><button onclick="pvOpenUnit('${l.subject}', ${l.unit}, ${day.weekInUnit})">Open this lesson</button></div>`).join('')}
  <p class="tag">Preview only — marking a day done is disabled here.</p></div>`);
};
window.pvGrades = function pvGrades() {
  const d = pv.data, p = d.progress;
  show(pvBanner() + `<div class="card"><h1>My grades</h1><p>Best attempt counts. Students can always retake — practice makes it stick.</p>${pvTabs()}
  <h3>Unit tests</h3>${p.tests.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Score</th><th>Grade</th><th>Passed</th></tr>' + p.tests.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${t.percent}%</td><td>${esc(t.letter)}</td><td>${t.passed ? 'Yes (70%+)' : 'Not yet'}</td></tr>`).join('') + '</table>' : '<p>No tests yet.</p>'}
  <h3>Practice &amp; quizzes</h3>${p.activities.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Activity</th><th>Score</th></tr>' + p.activities.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${esc(t.activity)}</td><td>${t.percent}% (${esc(t.letter)})</td></tr>`).join('') + '</table>' : '<p>Nothing yet.</p>'}
  <h3>My writing</h3>${p.activities.filter(t => t.response).length ? p.activities.filter(t => t.response).map(t => `<div class="card"><h3>${esc(t.subject)} — Unit ${t.unit} (${t.percent}%, ${esc(t.letter)})</h3><p style="white-space:pre-wrap">${esc(t.response)}</p></div>`).join('') : '<p>No writing saved yet.</p>'}
  <h3>Reading log</h3><p>${p.reading.length ? p.reading.map(r => esc(r.title)).join(', ') : 'No books logged yet.'}</p></div>`);
};
window.pvReading = function pvReading() {
  const d = pv.data, p = d.progress;
  show(pvBanner() + `<div class="card"><h1>Reading shelf</h1><p>Reading is just for fun — it is never graded.</p>${pvTabs()}
  ${d.overview.readingShelf.map(b => { const link = b.gutenbergUrl || 'https://www.gutenberg.org/'; return `<div class="card"><h3>${esc(b.title)} (${b.year})</h3><p><i>${esc(b.author)}</i> — ${esc(b.kind)}</p><p>${esc(b.blurb)}</p><p><a href="${esc(link)}" target="_blank" rel="noopener">Read it free at Project Gutenberg</a></p><p class="tag">Preview only — logging a book is disabled here.</p></div>`; }).join('')}
  <h3>Reading log</h3><p>${p.reading.length ? p.reading.map(r => esc(r.title)).join(', ') : 'No books logged yet.'}</p></div>`);
};
window.pvHandwriting = function pvHandwriting() {
  const d = pv.data;
  show(pvBanner() + `<div class="card"><h1>Handwriting practice</h1><p>${esc(d.overview.handwriting.bandLabel)}</p>${pvTabs()}
  ${d.overview.handwriting.sheets.map(s => { const f = s.style === 'cursive' ? 'cursive' : '"Comic Sans MS","Chalkboard SE","Segoe Print",sans-serif'; return `<div class="card"><h3>${esc(s.title)} (${esc(s.style)})</h3><p>${esc(s.intro)}</p>${(s.lines || []).map(l => `<p style="font-family:${f};font-size:20px;border-bottom:1px solid #ccc;padding:6px 0">${esc(l.text || l.line || '')}</p>`).join('')}</div>`; }).join('')}</div>`);
};
// Picture panels in worked examples — same renderer the student app uses.
function pvRenderVisual(v) {
  if (!v || !v.kind) return '';
  const num = (n, ch) => ch.repeat(Math.max(0, Math.min(12, n || 0)));
  switch (v.kind) {
    case 'placeValue': {
      const col = (label, count, ch) => `<div class="vis-col"><div class="vis-big">${num(count, ch)}</div><div>${esc(label)}: ${count}</div></div>`;
      return `<div class="vis">${col('Hundreds', v.hundreds, '▮')}${col('Tens', v.tens, '▬')}${col('Ones', v.ones, '▪')}</div>`;
    }
    case 'blocks': {
      const row = (n) => { const tens = Math.floor(n / 10), ones = n % 10; return `<span class="vis-num">${n}</span> ` + num(tens, '▬') + ' ' + num(ones, '▪'); };
      return `<div class="vis"><div class="vis-row">${row(v.a)} <b>${esc(v.op || '+')}</b> ${row(v.b)}</div></div>`;
    }
    case 'coins': {
      const coin = (count, label, cls) => num(count, `<span class="coin ${cls}">${label}</span>`);
      return `<div class="vis">${coin(v.quarters, '25¢', 'q')}${coin(v.dimes, '10¢', 'd')}${coin(v.nickels, '5¢', 'n')}${coin(v.pennies, '1¢', 'p')}</div>`;
    }
    case 'clock': {
      const h = (v.hour || 0) % 12, m = v.minutes || 0;
      const ha = 30 * h + 0.5 * m, ma = 6 * m;
      const hand = (ang, len, w) => { const r = ang * Math.PI / 180, x2 = 50 + len * Math.sin(r), y2 = 50 - len * Math.cos(r); return `<line x1="50" y1="50" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#3a2730" stroke-width="${w}" stroke-linecap="round"/>`; };
      const dots = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map(a => { const r = a * Math.PI / 180; return `<circle cx="${(50 + 40 * Math.sin(r)).toFixed(1)}" cy="${(50 - 40 * Math.cos(r)).toFixed(1)}" r="2" fill="#e58aa5"/>`; }).join('');
      return `<div class="vis"><svg class="vis-clock" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="#fff" stroke="#e58aa5" stroke-width="3"/>${dots}${hand(ha, 24, 4)}${hand(ma, 36, 2.5)}<circle cx="50" cy="50" r="3" fill="#b23a5f"/></svg><div>${esc(String(v.hour))}:${String(m).padStart(2, '0')}</div></div>`;
    }
    case 'array': {
      const cells = [];
      for (let r = 0; r < (v.rows || 0); r++) for (let c = 0; c < (v.cols || 0); c++) cells.push(`<span class="vis-cell">${esc(v.emoji || '●')}</span>`);
      return `<div class="vis"><div class="vis-array" style="grid-template-columns:repeat(${v.cols || 1},1fr)">${cells.join('')}</div><div>${v.rows} rows × ${v.cols} columns = ${(v.rows || 0) * (v.cols || 0)}</div></div>`;
    }
    case 'fraction': {
      const segs = [];
      for (let i = 0; i < (v.parts || 0); i++) segs.push(`<div class="vis-seg${i < (v.shaded || 0) ? ' on' : ''}"></div>`);
      return `<div class="vis"><div class="vis-frac">${segs.join('')}</div><div>${v.shaded} of ${v.parts} parts shaded</div></div>`;
    }
    case 'barGraph': {
      const max = Math.max(1, ...(v.bars || []).map(b => b.value || 0));
      return `<div class="vis">${(v.bars || []).map(b => `<div class="vis-bar-row"><span class="vis-bar-label">${esc(b.emoji || '')} ${esc(b.label)}</span><span class="vis-bar" style="width:${Math.max(4, Math.round(100 * (b.value || 0) / max))}%"></span><span>${b.value}</span></div>`).join('')}</div>`;
    }
    case 'diagram': {
      return `<div class="vis">${(v.panels || []).map(p => `<div class="vis-panel"><div class="vis-icon">${esc(p.icon || '')}</div><b>${esc(p.label || '')}</b><div>${esc(p.sub || '')}</div></div>`).join('')}</div>`;
    }
    case 'venn': {
      return `<div class="vis"><div class="vis-venn"><div class="vis-circle left"><b>${esc(v.leftTitle || '')}</b><div>${esc(v.left || '')}</div></div><div class="vis-circle right"><b>${esc(v.rightTitle || '')}</b><div>${esc(v.right || '')}</div></div></div><div>Both: ${esc(v.both || '')}</div></div>`;
    }
    default: return '';
  }
}
window.pvOpenUnit = async function pvOpenUnit(subject, unit, weekInUnit) {
  let u;
  try {
    u = await api('/api/admin/preview/unit/' + pv.grade + '/' + subject + '/' + unit + (pv.studentId ? '?studentId=' + pv.studentId : ''));
  } catch (e) {
    show(pvBanner() + msg(esc(e.message)) + '<p><button onclick="pvLessons()">Back to lessons</button></p>');
    return;
  }
  pv.unit = u;
  const t = u.teach;
  const wt = (weekInUnit && t.weeklyTeach && t.weeklyTeach[weekInUnit - 1]) ? t.weeklyTeach[weekInUnit - 1] : null;
  const weekHtml = wt ? `<div class="card gingham"><h3>This week's teaching — Week ${weekInUnit} of this unit</h3>${wt.greeting ? '<p><i>' + esc(wt.greeting) + '</i></p>' : ''}${(wt.learnAbout || []).map(p => '<p>' + esc(p) + '</p>').join('')}${(wt.keyIdeas || []).map(k => '<p><b>' + esc(k.term) + ':</b> ' + esc(k.meaning) + '</p>').join('')}</div>` : '';
  const sectionsToShow = (wt && wt.sections && wt.sections.length) ? wt.sections : (t.sections || []);
  const sectionHtml = sectionsToShow.map(s => `<h3>${esc(s.heading)}</h3>${(s.paragraphs || []).map(p => '<p>' + esc(p) + '</p>').join('')}${s.example ? '<p><i>' + esc(s.example) + '</i></p>' : ''}`).join('');
  const vid = (wt && wt.video) || (t.weeklyTeach && t.weeklyTeach[0] && t.weeklyTeach[0].video) || null;
  const videoHtml = vid ? `<div class="card"><h3>Watch: ${esc(vid.title)}</h3><div class="video"><iframe src="${esc(vid.embedUrl)}" title="${esc(vid.title)}" allowfullscreen frameborder="0"></iframe></div><p>${esc(vid.channel || '')} · <a href="${esc(vid.watchUrl)}" target="_blank" rel="noopener">Watch on YouTube</a></p></div>` : '';
  const exHtml = (t.workedExamples || []).map(e => `<div class="card"><h3>${esc(e.title || e.heading || 'Worked example')}</h3>${e.visual ? pvRenderVisual(e.visual) : ''}${e.visual && e.visual.caption ? '<p><i>' + esc(e.visual.caption) + '</i></p>' : ''}${(e.steps || []).map(s => '<p>' + esc(s) + '</p>').join('')}${e.answer ? '<p><b>' + esc(e.answer) + '</b></p>' : ''}</div>`).join('');
  show(pvBanner() + `<div class="card"><button onclick="pvLessons()">← Back to lessons</button>
  <h1>Unit ${u.unit}: ${esc(u.title)}</h1><p><span class="pill">${esc(u.label)}</span><span class="pill">${esc(u.strand)}</span><span class="pill">${esc(u.days)}</span></p>
  ${weekHtml}
  <p>${esc(t.intro)}</p>
  <h3>Key ideas</h3>${(t.keyIdeas || []).map(k => '<p><b>' + esc(k.term) + ':</b> ' + esc(k.meaning) + '</p>').join('')}
  ${videoHtml}
  ${sectionHtml}${exHtml}
  <h3>Remember</h3><ul>${(t.remember || []).map(r => '<li>' + esc(r) + '</li>').join('')}</ul>
  <h3>Watch out for these mistakes</h3><ul>${(t.commonMistakes || []).map(r => '<li>' + esc(r) + '</li>').join('')}</ul>
  <div id="pvact"></div>
  <div class="tabs">
    <button onclick="pvShowActivity('practice')">Practice</button>
    <button onclick="pvShowActivity('tapActivity')">Tap game</button>
    <button onclick="pvShowActivity('fridayQuiz')">Friday quiz</button>
    <button onclick="pvShowActivity('reteachPractice')">Extra practice</button>
    ${u.writeActivity ? '<button onclick="pvShowActivity(\'writeActivity\')">Writing</button>' : ''}
    <button onclick="pvShowActivity('unitTest')">Unit test</button>
  </div>
  <p class="tag">Preview only — marking a unit done is disabled here.</p></div>`);
  pvShowActivity('practice');
};
window.pvShowActivity = function pvShowActivity(key) {
  const box = document.getElementById('pvact');
  if (!pv.unit) return;
  const act = pv.unit[key];
  if (!act) { box.innerHTML = '<p>No activity here.</p>'; return; }
  if (key === 'writeActivity' || act.kind === 'write') {
    const saved = (pv.data.progress.activities || []).find(a => a.subject === pv.unit.subject && a.unit === pv.unit.unit && a.activity === 'writeActivity' && a.response);
    box.innerHTML = `<h2>${esc(act.title)}</h2><p>${esc(act.intro)}</p>
    <p><b>${esc(act.writePrompt || '')}</b></p>
    <p>Aim for at least ${act.minChars || 0} characters.</p>
    <label>What the student wrote (read-only in preview)</label><textarea rows="6" style="width:100%" readonly>${esc(saved ? saved.response : '')}</textarea>
    <h3>Checklist</h3>${(act.writeChecklist || []).map(item => `<p>☐ ${esc(item)}</p>`).join('')}
    <p class="tag">Preview only — writing and checking things off is disabled here.</p>`;
    return;
  }
  if (key === 'tapActivity' && (act.tapItems || []).length) {
    box.innerHTML = `<h2>${esc(act.title)}</h2><p>${esc(act.intro)}</p><p><b>${esc(act.tapPrompt || '')}</b></p>
    <div>${(act.tapItems || []).map(t => `<span class="tap" onclick="this.classList.toggle('on')">${esc(t.label)}</span>`).join('')}</div>
    <p class="tag">Preview only — taps are just for looking. Nothing is checked or scored here.</p>`;
    return;
  }
  const qs = act.questions || [];
  box.innerHTML = `<h2>${esc(act.title)}</h2><p>${esc(act.intro)}</p>
  ${qs.map((q, i) => `<div class="card"><p><b>Q${i + 1}.</b> ${esc(q.prompt)}</p>${q.choices.map((c, j) => `<button class="choice" data-q="${i}" data-j="${j}" onclick="pvPickChoice(this)">${esc(c)}</button>`).join('')}</div>`).join('')}
  <p class="tag">Preview only — picking an answer just highlights it. Nothing is checked or scored here, and no answers are shown.</p>`;
};
window.pvPickChoice = (el) => {
  document.querySelectorAll(`.choice[data-q="${el.dataset.q}"]`).forEach(b => b.classList.remove('correct', 'wrong'));
  el.classList.add('correct');
};
boot();
