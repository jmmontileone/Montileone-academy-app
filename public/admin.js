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
  <p><button class="ghost" onclick="showMembers()">Members</button> <button class="ghost" onclick="showContent()">Browse content</button> <button class="ghost" onclick="showBlog()">Blog</button></p></div>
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
  <p><button class="ghost" onclick="showMembers()">Members</button> <button class="ghost" onclick="showContent()">Browse content</button> <button class="ghost" onclick="showBlog()">Blog</button></p></div>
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
  <p><button class="ghost" onclick="showMembers()">Members</button> <button class="ghost" onclick="showContent()">Browse content</button> <button class="ghost" onclick="showBlog()">Blog</button> <a href="/blog.html" target="_blank" rel="noopener"><button class="ghost">View Updates From Joanie</button></a></p></div>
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
boot();
