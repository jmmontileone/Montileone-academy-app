'use strict';
const app = document.getElementById('app');
const who = document.getElementById('who');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function api(path, opts) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...(opts || {}) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('Request failed (' + r.status + ')'));
  return data;
}
let me = null, overview = null, progress = null, current = null;

function show(html) { app.innerHTML = html; }
function msg(html, kind) { return '<div class="' + (kind || 'err') + '">' + html + '</div>'; }

async function loadMe() {
  me = await api('/api/me');
  who.innerHTML = me.role === 'parent' ? 'Parent: ' + esc(me.parent.name) + ' &middot; <button class="ghost" onclick="logout()">Log out</button>'
    : me.role === 'student' ? 'Student: ' + esc(me.student.name) + ' &middot; <button class="ghost" onclick="logout()">Log out</button>' : '';
  return me;
}
async function logout() { await api('/api/logout', { method: 'POST' }); location.reload(); }
window.logout = logout;

async function landing() {
  await loadMe();
  if (me.role === 'parent') return parentDash();
  if (me.role === 'student') return studentDash();
  show(`
  <div class="card"><h1>Welcome to Montileone Academy</h1>
  <p>Real homeschool lessons for 2nd grade — Math, Reading &amp; Writing, Science, and Social Studies, 180 days. <b>$14.99 per student, per month.</b> Each student gets their own login, and their lessons, grades, and progress are tracked separately.</p>
  <p>New families get a <b>3-day free trial</b> for each student.</p></div>
  <div class="card"><h2>Parent sign up / sign in</h2><div id="perr"></div>
    <label>Your name</label><input id="pname" placeholder="Joanie Montileone">
    <label>Email</label><input id="pemail" type="email" placeholder="you@example.com">
    <label>Password</label><input id="ppass" type="password" placeholder="At least 6 characters">
    <button onclick="parentSignup()">Create parent account</button>
    <button class="ghost" onclick="parentLogin()">Sign in</button>
  </div>
  <div class="card"><h2>Student sign in</h2><div id="serr"></div>
    <p>Students sign in with the username and password their parent made for them.</p>
    <label>Student username</label><input id="suser" placeholder="e.g. alex2">
    <label>Student password</label><input id="spass" type="password">
    <button class="sage" onclick="studentLogin()">Sign in as a student</button>
  </div>`);
}
window.parentSignup = async () => {
  try { await api('/api/parent/signup', { method: 'POST', body: JSON.stringify({ name: val('pname'), email: val('pemail'), password: val('ppass') }) }); parentDash(); }
  catch (e) { document.getElementById('perr').innerHTML = msg(esc(e.message)); }
};
window.parentLogin = async () => {
  try { await api('/api/parent/login', { method: 'POST', body: JSON.stringify({ email: val('pemail'), password: val('ppass') }) }); parentDash(); }
  catch (e) { document.getElementById('perr').innerHTML = msg(esc(e.message)); }
};
window.studentLogin = async () => {
  try { await api('/api/student/login', { method: 'POST', body: JSON.stringify({ username: val('suser'), password: val('spass') }) }); studentDash(); }
  catch (e) { document.getElementById('serr').innerHTML = msg(esc(e.message)); }
};
const val = id => document.getElementById(id).value.trim();

// ---------- parent ----------
async function parentDash() {
  await loadMe();
  const data = await api('/api/parent/students');
  const cfg = await api('/api/paypal/config');
  show(`<div class="card"><h1>Parent dashboard</h1>
  <p>Add each child as their own student. Every student gets their own login and their own $14.99/month subscription — progress and grades are never shared between siblings.</p>
  <p>PayPal status: ${cfg.configured ? 'connected (' + esc(cfg.mode) + ')' : 'not fully connected yet — ' + (cfg.hasLink ? 'a PayPal subscribe link is set' : 'Joanie still needs to connect PayPal in the hosting settings')}.</p></div>
  <div class="card"><h2>Add a student</h2><div id="aerr"></div>
    <label>Student name</label><input id="stname" placeholder="Child's first name">
    <label>Student username (for their login)</label><input id="stuser" placeholder="e.g. alex2">
    <label>Student password</label><input id="stpass" type="password" placeholder="At least 4 characters">
    <button onclick="addStudent()">Add student</button></div>
  ${data.students.map(s => studentCard(s, cfg)).join('') || '<div class="card">No students yet — add your first student above.</div>'}`);
}
function studentCard(s, cfg) {
  const a = s.access;
  const sub = s.subscription;
  const status = sub && sub.status === 'active' ? 'Subscribed — $14.99/month (PayPal' + (sub.paypal_subscription_id ? ' ' + esc(sub.paypal_subscription_id) : '') + ')'
    : a.reason === 'trial' ? 'Free trial until ' + new Date(a.trialEndsAt).toLocaleDateString()
    : 'Trial ended — subscription needed';
  return `<div class="card"><h2>${esc(s.name)}</h2>
  <p><span class="pill">2nd Grade</span><span class="pill">Username: ${esc(s.username)}</span><span class="pill">${esc(status)}</span></p>
  <div id="pay-${s.id}"></div>
  <button onclick="subscribe(${s.id})">Subscribe this student — $14.99/month (PayPal)</button>
  <button class="ghost" onclick="viewProgress(${s.id})">See ${esc(s.name)}'s grades &amp; progress</button>
  <button class="ghost" onclick="removeStudent(${s.id}, '${esc(s.name)}')">Remove student</button>
  <div id="prog-${s.id}"></div></div>`;
}
window.addStudent = async () => {
  try { await api('/api/parent/students', { method: 'POST', body: JSON.stringify({ name: val('stname'), username: val('stuser'), password: val('stpass') }) }); parentDash(); }
  catch (e) { document.getElementById('aerr').innerHTML = msg(esc(e.message)); }
};
window.removeStudent = async (id, name) => {
  if (!confirm('Remove ' + name + '? This deletes only ' + name + "'s lessons, grades, and reading log — no one else's.")) return;
  await api('/api/parent/students/' + id, { method: 'DELETE' }); parentDash();
};
window.subscribe = async (studentId) => {
  const box = document.getElementById('pay-' + studentId);
  box.innerHTML = '<p>Starting PayPal checkout…</p>';
  try {
    const cfg = await api('/api/paypal/config');
    if (!cfg.hasPlan && cfg.subscribeUrl) {
      box.innerHTML = msg('PayPal checkout opens in a new tab. After you approve the $14.99/month subscription there, paste the PayPal subscription ID below and tap “I paid — activate”.', 'ok')
        + '<p><a href="' + esc(cfg.subscribeUrl) + '" target="_blank" rel="noopener"><button>Open PayPal checkout — $14.99/month</button></a></p>'
        + '<label>PayPal subscription ID (starts with I-)</label><input id="subid-' + studentId + '" placeholder="I-XXXXXXXXXXXX">'
        + '<button onclick="confirmSub(' + studentId + ')">I paid — activate this student</button>';
      return;
    }
    const r = await api('/api/paypal/create-subscription', { method: 'POST', body: JSON.stringify({ studentId }) });
    if (r.needsSetup) { box.innerHTML = msg(esc(r.message)); return; }
    box.innerHTML = msg('PayPal checkout is ready. Approve the subscription in PayPal, then come back and tap “I paid — activate” with the subscription ID.', 'ok')
      + '<p><a href="' + esc(r.approveUrl) + '" target="_blank" rel="noopener"><button>Open PayPal to approve</button></a></p>'
      + '<label>PayPal subscription ID</label><input id="subid-' + studentId + '" value="' + esc(r.subscriptionId || '') + '">'
      + '<button onclick="confirmSub(' + studentId + ')">I paid — activate this student</button>';
  } catch (e) { box.innerHTML = msg(esc(e.message)); }
};
window.confirmSub = async (studentId) => {
  const subId = document.getElementById('subid-' + studentId).value.trim();
  try {
    const r = await api('/api/paypal/confirm-subscription', { method: 'POST', body: JSON.stringify({ studentId, subscriptionId: subId }) });
    document.getElementById('pay-' + studentId).innerHTML = msg('Subscription ' + esc(r.status) + ' for this student.', 'ok');
    parentDash();
  } catch (e) { document.getElementById('pay-' + studentId).innerHTML = msg(esc(e.message)); }
};
window.viewProgress = async (id) => {
  const box = document.getElementById('prog-' + id);
  const d = await api('/api/parent/students/' + id + '/progress');
  box.innerHTML = `<div class="card"><h3>${esc(d.student.name)} — ${d.unitsCompleted} of ${d.totalUnits} units done</h3>
  <h3>Unit tests</h3>${d.tests.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Score</th><th>Grade</th><th>Passed (70%+)</th></tr>' + d.tests.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${t.percent}%</td><td>${esc(t.letter)}</td><td>${t.passed ? 'Yes' : 'Not yet'}</td></tr>`).join('') + '</table>' : '<p>No unit tests taken yet.</p>'}
  <h3>Practice &amp; quizzes (best attempt)</h3>${d.activities.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Activity</th><th>Score</th></tr>' + d.activities.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${esc(t.activity)}</td><td>${t.percent}% (${esc(t.letter)})</td></tr>`).join('') + '</table>' : '<p>Nothing yet.</p>'}
  <h3>Reading log</h3>${d.reading.length ? '<p>' + d.reading.map(r => esc(r.title)).join(', ') + '</p>' : '<p>No books logged yet.</p>'}</div>`;
};

// ---------- student ----------
async function studentDash() {
  await loadMe();
  overview = await api('/api/content/overview');
  progress = await api('/api/me/progress');
  const a = progress.access;
  const banner = a.allowed
    ? (a.reason === 'trial' ? msg('You are on your free trial until ' + new Date(a.trialEndsAt).toLocaleDateString() + '. After that, a parent subscribes you for $14.99/month.', 'ok') : msg('Subscribed — have fun learning!', 'ok'))
    : msg('Your free trial has ended. Ask a parent to subscribe you for $14.99/month to keep going.');
  show(`<div class="card"><h1>Hi, ${esc(me.student.name)}!</h1><p>2nd Grade — pick a subject and a unit to start.</p>${banner}
  <p><span class="pill">${progress.unitsCompleted} of ${progress.totalUnits} units done</span></p>
  <div class="tabs"><button onclick="studentDash()">Lessons</button><button onclick="gradesHub()">My grades</button><button onclick="readingView()">Reading shelf</button><button onclick="handwritingView()">Handwriting</button></div></div>
  <div id="lessons">${overview.subjects.map(s => `<div class="card"><h2>${esc(s.label)}</h2><div class="grid">${s.units.map(u => {
    const done = progress.completions.some(c => c.subject === s.subject && c.unit === u.unit);
    const test = progress.tests.find(t => t.subject === s.subject && t.unit === u.unit);
    return `<div class="tile" onclick="openUnit('${s.subject}', ${u.unit})"><b>Unit ${u.unit}: ${esc(u.title)}</b><span>${esc(u.strand)} &middot; ${esc(u.weeks)}</span><br><span>${done ? '✓ Done' : 'Not done yet'}${test ? ' &middot; Test: ' + test.percent + '%' : ''}</span></div>`;
  }).join('')}</div></div>`).join('')}</div>`);
}
window.gradesHub = async () => {
  progress = await api('/api/me/progress');
  show(`<div class="card"><h1>My grades</h1><p>Best attempt counts. You can always retake — practice makes it stick.</p>
  <button onclick="studentDash()">Back to lessons</button>
  <h3>Unit tests</h3>${progress.tests.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Score</th><th>Grade</th><th>Passed</th></tr>' + progress.tests.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${t.percent}%</td><td>${esc(t.letter)}</td><td>${t.passed ? 'Yes (70%+)' : 'Not yet'}</td></tr>`).join('') + '</table>' : '<p>No tests yet.</p>'}
  <h3>Practice &amp; quizzes</h3>${progress.activities.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Activity</th><th>Score</th></tr>' + progress.activities.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${esc(t.activity)}</td><td>${t.percent}% (${esc(t.letter)})</td></tr>`).join('') + '</table>' : '<p>Nothing yet.</p>'}</div>`);
};
window.readingView = async () => {
  progress = await api('/api/me/progress');
  show(`<div class="card"><h1>Reading shelf</h1><p>Reading is just for fun — it is never graded. Tap “I read it” to add a book to your log.</p><button onclick="studentDash()">Back to lessons</button>
  ${overview.readingShelf.map(b => `<div class="card"><h3>${esc(b.title)} (${b.year})</h3><p><i>${esc(b.author)}</i> — ${esc(b.kind)}</p><p>${esc(b.blurb)}</p><p><a href="${esc(b.archiveUrl)}" target="_blank" rel="noopener">Read it free at Internet Archive</a></p><button onclick="logBook('${esc(b.key)}', '${esc(b.title.replace(/'/g, ''))}')">I read it!</button></div>`).join('')}
  <h3>My reading log</h3><p>${progress.reading.length ? progress.reading.map(r => esc(r.title)).join(', ') : 'No books logged yet.'}</p></div>`);
};
window.logBook = async (key, title) => { await api('/api/me/reading', { method: 'POST', body: JSON.stringify({ itemKey: key, title }) }); readingView(); };
window.handwritingView = () => {
  show(`<div class="card"><h1>Handwriting practice</h1><p>${esc(overview.handwriting.bandLabel)}</p><button onclick="studentDash()">Back to lessons</button>
  ${overview.handwriting.sheets.map(s => `<div class="card"><h3>${esc(s.title)} (${esc(s.style)})</h3><p>${esc(s.intro)}</p>${(s.lines || []).map(l => `<p style="font-family:cursive;font-size:20px;border-bottom:1px solid #ccc;padding:6px 0">${esc(l.text || l.line || '')}</p>`).join('')}</div>`).join('')}</div>`);
};

window.openUnit = async (subject, unit) => {
  try {
    current = await api('/api/unit/' + subject + '/' + unit);
  } catch (e) { show(msg(esc(e.message)) + '<p><button onclick="studentDash()">Back to lessons</button></p>'); return; }
  const t = current.teach;
  const sectionHtml = (t.sections || []).map(s => `<h3>${esc(s.heading)}</h3>${(s.paragraphs || []).map(p => '<p>' + esc(p) + '</p>').join('')}${s.example ? '<p><i>' + esc(s.example) + '</i></p>' : ''}`).join('');
  const exHtml = (t.workedExamples || []).map(e => `<div class="card"><h3>${esc(e.title || e.heading || 'Worked example')}</h3>${e.visual && e.visual.caption ? '<p><i>' + esc(e.visual.caption) + '</i></p>' : ''}${(e.steps || []).map(s => '<p>' + esc(s) + '</p>').join('')}${e.answer ? '<p><b>' + esc(e.answer) + '</b></p>' : ''}</div>`).join('');
  show(`<div class="card"><button onclick="studentDash()">← Back to lessons</button>
  <h1>Unit ${current.unit}: ${esc(current.title)}</h1><p><span class="pill">${esc(current.label)}</span><span class="pill">${esc(current.strand)}</span><span class="pill">${esc(current.days)}</span></p>
  <p>${esc(t.intro)}</p>
  <h3>Key ideas</h3>${(t.keyIdeas || []).map(k => '<p><b>' + esc(k.term) + ':</b> ' + esc(k.meaning) + '</p>').join('')}
  ${sectionHtml}${exHtml}
  <h3>Remember</h3><ul>${(t.remember || []).map(r => '<li>' + esc(r) + '</li>').join('')}</ul>
  <h3>Watch out for these mistakes</h3><ul>${(t.commonMistakes || []).map(r => '<li>' + esc(r) + '</li>').join('')}</ul>
  <div id="act"></div>
  <div class="tabs">
    <button onclick="showActivity('practice')">Practice</button>
    <button onclick="showActivity('tapActivity')">Tap game</button>
    <button onclick="showActivity('fridayQuiz')">Friday quiz</button>
    <button onclick="showActivity('reteachPractice')">Extra practice</button>
    <button onclick="showActivity('unitTest')">Unit test</button>
  </div>
  <button class="sage" onclick="markComplete()">Mark this unit done</button>
  <div id="done"></div></div>`);
  showActivity('practice');
};
window.showActivity = (key) => {
  const box = document.getElementById('act');
  if (!current) return;
  const act = current[key];
  if (!act) { box.innerHTML = '<p>No activity here.</p>'; return; }
  if (key === 'tapActivity') {
    box.innerHTML = `<h2>${esc(act.title)}</h2><p>${esc(act.intro)}</p><p><b>${esc(act.tapPrompt || '')}</b></p>
    <div>${(act.tapItems || []).map((t, i) => `<span class="tap" data-i="${i}" onclick="toggleTap(this)">${esc(t.label)}</span>`).join('')}</div>
    <button onclick="submitTap()">Check my taps</button><div id="res"></div>`;
    return;
  }
  const qs = act.questions || [];
  box.innerHTML = `<h2>${esc(act.title)}</h2><p>${esc(act.intro)}</p>
  ${qs.map((q, i) => `<div class="card"><p><b>Q${i + 1}.</b> ${esc(q.prompt)}</p>${q.choices.map((c, j) => `<button class="choice" data-q="${i}" data-j="${j}" onclick="pickChoice(this)">${esc(c)}</button>`).join('')}</div>`).join('')}
  <button onclick="submitQuiz('${key}')">Check my answers</button><div id="res"></div>`;
};
window.pickChoice = (el) => {
  document.querySelectorAll(`.choice[data-q="${el.dataset.q}"]`).forEach(b => b.classList.remove('correct', 'wrong'));
  el.classList.add('correct');
  el.closest('.card').dataset.picked = el.dataset.j;
};
window.toggleTap = (el) => el.classList.toggle('on');
window.submitQuiz = async (key) => {
  const cards = [...document.querySelectorAll('#act .card')];
  const answers = cards.map(c => c.dataset.picked === undefined ? -1 : Number(c.dataset.picked));
  const r = await api('/api/unit/' + current.subject + '/' + current.unit + '/submit', { method: 'POST', body: JSON.stringify({ activity: key, answers }) });
  document.getElementById('res').innerHTML = msg(`You got ${r.score} of ${r.total} — ${r.percent}% (${esc(r.letter)}). Best so far: ${r.bestPercent}%. ${r.percent >= 70 ? 'Nice work!' : 'Keep practicing — you can retake it.'}`, 'ok')
    + (r.feedback || []).map(f => `<p><b>${esc(f.prompt)}</b><br>${f.correct ? '✓ Correct' : '✗ The answer was: ' + esc(f.correctChoice)}<br><span class="why">${esc(f.why)}</span></p>`).join('');
  progress = await api('/api/me/progress');
};
window.submitTap = async () => {
  const selected = [...document.querySelectorAll('.tap.on')].map(el => el.textContent.trim());
  const r = await api('/api/unit/' + current.subject + '/' + current.unit + '/submit', { method: 'POST', body: JSON.stringify({ activity: 'tapActivity', selected }) });
  document.getElementById('res').innerHTML = msg(`You got ${r.score} of ${r.total} right — ${r.percent}%. Best so far: ${r.bestPercent}%.`, 'ok');
  progress = await api('/api/me/progress');
};
window.markComplete = async () => {
  await api('/api/unit/' + current.subject + '/' + current.unit + '/complete', { method: 'POST' });
  document.getElementById('done').innerHTML = msg('Unit marked done for you — and only for you.', 'ok');
};

landing();
