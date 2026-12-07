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
  const snarky = `<svg viewBox="0 0 120 120" role="img" aria-label="Snarky the skunk"><ellipse cx="34" cy="86" rx="26" ry="20" fill="#2b2b2b"/><ellipse cx="30" cy="82" rx="14" ry="11" fill="#fff"/><ellipse cx="86" cy="88" rx="24" ry="18" fill="#2b2b2b"/><ellipse cx="86" cy="84" rx="12" ry="9" fill="#fff"/><circle cx="38" cy="30" r="9" fill="#2b2b2b"/><circle cx="82" cy="30" r="9" fill="#2b2b2b"/><circle cx="38" cy="30" r="4.5" fill="#e58aa5"/><circle cx="82" cy="30" r="4.5" fill="#e58aa5"/><ellipse cx="60" cy="82" rx="30" ry="26" fill="#2b2b2b"/><ellipse cx="60" cy="76" rx="12" ry="20" fill="#fff"/><circle cx="60" cy="42" r="24" fill="#2b2b2b"/><ellipse cx="60" cy="30" rx="7" ry="13" fill="#fff"/><circle cx="50" cy="42" r="4.5" fill="#fff"/><circle cx="70" cy="42" r="4.5" fill="#fff"/><circle cx="50" cy="43" r="2.2" fill="#2b2b2b"/><circle cx="70" cy="43" r="2.2" fill="#2b2b2b"/><ellipse cx="44" cy="52" rx="5" ry="3.5" fill="#f6b8cb"/><ellipse cx="76" cy="52" rx="5" ry="3.5" fill="#f6b8cb"/><ellipse cx="60" cy="54" rx="4.5" ry="3.5" fill="#e58aa5"/><path d="M54 58 Q60 63 66 58" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M78 22 L96 12 L94 32 Z" fill="#e58aa5"/><path d="M78 22 L96 32 L76 34 Z" fill="#e58aa5"/><circle cx="79" cy="23" r="4" fill="#b23a5f"/><rect x="42" y="62" width="36" height="9" rx="4.5" fill="#7fa07a"/><rect x="54" y="62" width="12" height="16" rx="4" fill="#7fa07a"/></svg>`;
  show(`
  <div class="mascot-strip"><span class="mascot-img" aria-hidden="true">${snarky}</span><div><h2>Meet Snarky — the skunk in charge of morale</h2><p>Every school needs a mascot with opinions. Snarky cheers kids on in every lesson and celebrates every score. Pink bow, sage scarf, zero tolerance for boring schoolwork.</p><div class="mascot-chips"><span>Big pink bow</span><span>Bigger tail</span><span>Biggest encouragement</span><span>Retake cheerleader</span></div></div></div>
  <div class="card gingham"><div class="hero"><h1>Welcome to <span class="accent">Montileone Academy Online Homeschool</span></h1>
  <p class="lede">Real homeschool lessons for Grades 2, 3, 4, 5, and 6 — Math, Reading &amp; Writing, Science, and Social Studies, 180 days, taught in place of a teacher.</p>
  <p><span class="pill">2nd Grade</span> <span class="pill">3rd Grade</span> <span class="pill">4th Grade</span> <span class="pill">5th Grade</span> <span class="pill">6th Grade</span></p>
  <ul class="hero-points">
    <li><span class="dot">✓</span><span><strong>Full scope, no gaps:</strong> 9 units per subject — 36 units a year — following Common Core Math and Reading &amp; Writing, NGSS Science, and the standard Social Studies sequence.</span></li>
    <li><span class="dot">✓</span><span><strong>Every lesson teaches first:</strong> the standard it covers, key words, step-by-step teaching written for your child's grade, a worked example, and the mistake to watch for.</span></li>
    <li><span class="dot">✓</span><span><strong>Mastery, not just grades:</strong> practice, Friday quizzes, and unit tests written for your child's grade. Score under 80% and the app gives a reteach path and a fresh retake.</span></li>
  </ul>
  <p><b>$14.99 per student, per month.</b> Each student gets their own login, and their lessons, grades, and progress are tracked separately. New families get a <b>3-day free trial</b> for each student. You can subscribe during the trial — the first $14.99 charge waits until the trial ends.</p></div></div>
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
    <label>Grade</label><select id="stgrade"><option value="2" selected>2nd Grade</option><option value="3">3rd Grade</option><option value="4">4th Grade</option><option value="5">5th Grade</option><option value="6">6th Grade</option></select>
    <button onclick="addStudent()">Add student</button></div>
  ${data.students.map(s => studentCard(s, cfg)).join('') || '<div class="card">No students yet — add your first student above.</div>'}`);
}
const gradeLabel = g => ({ '2': '2nd Grade', '3': '3rd Grade', '4': '4th Grade', '5': '5th Grade', '6': '6th Grade' }[String(g)] || '2nd Grade');
function studentCard(s, cfg) {
  const a = s.access;
  const sub = s.subscription;
  const firstCharge = sub && sub.first_charge_at ? new Date(sub.first_charge_at).toLocaleDateString() : null;
  const status = sub && sub.status === 'active' ? 'Subscribed — $14.99/month (PayPal' + (sub.paypal_subscription_id ? ' ' + esc(sub.paypal_subscription_id) : '') + ')'
    : sub && sub.status === 'approved' ? 'Subscribed — first $14.99 charge ' + (firstCharge ? esc(firstCharge) : 'when the free trial ends')
    : a.reason === 'trial' ? 'Free trial until ' + new Date(a.trialEndsAt).toLocaleDateString() + ' — subscribe anytime, first charge then'
    : 'Trial ended — subscription needed';
  const earlyNote = (a.reason === 'trial' && !(sub && (sub.status === 'active' || sub.status === 'approved')))
    ? '<p>Subscribing now keeps the free trial — your first $14.99 charge is on ' + new Date(a.trialEndsAt).toLocaleDateString() + ', then $14.99/month after that.</p>' : '';
  return `<div class="card"><h2>${esc(s.name)}</h2>
  <p><span class="pill">${esc(gradeLabel(s.grade))}</span><span class="pill">Username: ${esc(s.username)}</span><span class="pill">${esc(status)}</span></p>
  ${earlyNote}
  <div id="pay-${s.id}"></div>
  <button onclick="subscribe(${s.id})">Subscribe this student — $14.99/month (PayPal)</button>
  <button class="ghost" onclick="viewProgress(${s.id})">See ${esc(s.name)}'s grades &amp; progress</button>
  <button class="ghost" onclick="viewDays(${s.id})">See ${esc(s.name)}'s school days</button>
  <button class="ghost" onclick="removeStudent(${s.id}, '${esc(s.name)}')">Remove student</button>
  <div id="prog-${s.id}"></div><div id="days-${s.id}"></div></div>`;
}
window.addStudent = async () => {
  try { await api('/api/parent/students', { method: 'POST', body: JSON.stringify({ name: val('stname'), username: val('stuser'), password: val('stpass'), grade: document.getElementById('stgrade').value }) }); parentDash(); }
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
    if (r.alreadySubscribed) { box.innerHTML = msg('This student is already subscribed' + (r.firstChargeAt ? ' — first $14.99 charge ' + esc(new Date(r.firstChargeAt).toLocaleDateString()) : '') + '. No new subscription was created.', 'ok'); return; }
    const firstCharge = r.firstChargeAt ? ' Your free trial continues — the first $14.99 charge is on ' + esc(new Date(r.firstChargeAt).toLocaleDateString()) + ', then $14.99/month after that.' : ' The first $14.99 charge is due now, then $14.99/month after that.';
    box.innerHTML = msg('PayPal checkout is ready.' + firstCharge + ' Approve the subscription in PayPal, then come back and tap “I paid — activate” with the subscription ID.', 'ok')
      + '<p><a href="' + esc(r.approveUrl) + '" target="_blank" rel="noopener"><button>Open PayPal to approve</button></a></p>'
      + '<label>PayPal subscription ID</label><input id="subid-' + studentId + '" value="' + esc(r.subscriptionId || '') + '">'
      + '<button onclick="confirmSub(' + studentId + ')">I paid — activate this student</button>';
  } catch (e) { box.innerHTML = msg(esc(e.message)); }
};
window.confirmSub = async (studentId) => {
  const subId = document.getElementById('subid-' + studentId).value.trim();
  try {
    const r = await api('/api/paypal/confirm-subscription', { method: 'POST', body: JSON.stringify({ studentId, subscriptionId: subId }) });
    const doneMsg = r.verified === false ? 'PayPal could not be reached to verify this subscription — it has not been marked active. Please try again in a moment.'
      : r.status === 'approved' ? 'Subscription approved for this student — first $14.99 charge ' + (r.firstChargeAt ? 'on ' + esc(new Date(r.firstChargeAt).toLocaleDateString()) : 'when the free trial ends') + ', then $14.99/month.'
      : r.status === 'active' ? 'Subscription active for this student — $14.99/month.'
      : 'Subscription ' + esc(r.status) + ' for this student — PayPal has not approved it yet, so nothing is charged.';
    document.getElementById('pay-' + studentId).innerHTML = msg(doneMsg, 'ok');
    parentDash();
  } catch (e) { document.getElementById('pay-' + studentId).innerHTML = msg(esc(e.message)); }
};
window.viewDays = async (id) => {
  const box = document.getElementById('days-' + id);
  const d = await api('/api/parent/students/' + id + '/days');
  const done = new Set(d.dayCompletions.map(x => x.day));
  const weeks = [];
  for (let w = 1; w <= 36; w++) weeks.push(d.days.slice((w - 1) * 5, w * 5));
  box.innerHTML = `<div class="card"><h3>${esc(d.student.name)} — ${d.daysCompleted} of 180 school days done</h3>
  <p>Days are open in any order — your child can open any day not yet marked done, and finished days can still be revisited. Only your child marks a day done, from their own login.</p>
  ${weeks.map(wk => `<p><b>Week ${wk[0].week} (Days ${wk[0].day}–${wk[4].day}):</b> ${wk.map(day => 'Day ' + day.day + (done.has(day.day) ? ' ✓' : '')).join(', ')}</p>`).join('')}</div>`;
};
window.viewProgress = async (id) => {
  const box = document.getElementById('prog-' + id);
  const d = await api('/api/parent/students/' + id + '/progress');
  box.innerHTML = `<div class="card"><h3>${esc(d.student.name)} — ${d.unitsCompleted} of ${d.totalUnits} units done &middot; ${d.daysCompleted || 0} of 180 school days done</h3>
  <h3>Unit tests</h3>${d.tests.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Score</th><th>Grade</th><th>Passed (70%+)</th></tr>' + d.tests.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${t.percent}%</td><td>${esc(t.letter)}</td><td>${t.passed ? 'Yes' : 'Not yet'}</td></tr>`).join('') + '</table>' : '<p>No unit tests taken yet.</p>'}
  <h3>Practice &amp; quizzes (best attempt)</h3>${d.activities.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Activity</th><th>Score</th></tr>' + d.activities.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${esc(t.activity)}</td><td>${t.percent}% (${esc(t.letter)})</td></tr>`).join('') + '</table>' : '<p>Nothing yet.</p>'}
  <h3>Writing</h3>${d.activities.filter(t => t.response).length ? d.activities.filter(t => t.response).map(t => `<div class="card"><h3>${esc(t.subject)} — Unit ${t.unit} (${t.percent}%, ${esc(t.letter)})</h3><p style="white-space:pre-wrap">${esc(t.response)}</p></div>`).join('') : '<p>No writing saved yet.</p>'}
  <h3>Reading log</h3>${d.reading.length ? '<p>' + d.reading.map(r => esc(r.title)).join(', ') + '</p>' : '<p>No books logged yet.</p>'}</div>`;
};

// ---------- student ----------
async function studentDash() {
  await loadMe();
  overview = await api('/api/content/overview');
  progress = await api('/api/me/progress');
  const a = progress.access;
  const banner = a.allowed
    ? (a.reason === 'trial' ? msg('You are on your free trial until ' + new Date(a.trialEndsAt).toLocaleDateString() + '. A parent can subscribe you anytime — the first charge waits until the trial ends.', 'ok')
      : a.subscription && a.subscription.status === 'approved' ? msg('Subscribed — first $14.99 charge ' + (a.subscription.first_charge_at ? 'on ' + new Date(a.subscription.first_charge_at).toLocaleDateString() : 'when the free trial ends') + '. Have fun learning!', 'ok')
      : msg('Subscribed — have fun learning!', 'ok'))
    : msg('Your free trial has ended. Ask a parent to subscribe you for $14.99/month to keep going.');
  show(`<div class="card"><h1>Hi, ${esc(me.student.name)}!</h1><p>${esc(overview.grade)} — pick a subject and a unit to start, or follow the school days from Day 1 to Day 180. Any day you haven't finished yet is open — you don't have to do them in order.</p>${banner}
  <p><span class="pill">${progress.unitsCompleted} of ${progress.totalUnits} units done</span><span class="pill">${progress.daysCompleted || 0} of 180 school days done</span></p>
  <div class="tabs"><button onclick="studentDash()">Lessons</button><button onclick="dayPlan()">School days</button><button onclick="gradesHub()">My grades</button><button onclick="readingView()">Reading shelf</button><button onclick="handwritingView()">Handwriting</button></div></div>
  <div id="lessons">${overview.subjects.map(s => `<div class="card"><h2>${esc(s.label)}</h2><div class="grid">${s.units.map(u => {
    const done = progress.completions.some(c => c.subject === s.subject && c.unit === u.unit);
    const test = progress.tests.find(t => t.subject === s.subject && t.unit === u.unit);
    return `<div class="tile" onclick="openUnit('${s.subject}', ${u.unit})"><b>Unit ${u.unit}: ${esc(u.title)}</b><span>${esc(u.strand)} &middot; ${esc(u.weeks)}</span><br><span>${done ? '✓ Done' : 'Not done yet'}${test ? ' &middot; Test: ' + test.percent + '%' : ''}</span></div>`;
  }).join('')}</div></div>`).join('')}</div>`);
}
// ---------- school days: Day 1–180 ----------
// Honest note shown to students: each day's lessons come from the unit
// active on that day (a unit covers 20 school days, 4 weeks), at that
// week's teaching. Days share their unit's practice, quiz, and test.
let daysData = null;
async function loadDays() { daysData = await api('/api/days'); return daysData; }
window.dayPlan = async () => {
  progress = await api('/api/me/progress');
  const d = await loadDays();
  const done = new Set(d.dayCompletions.map(x => x.day));
  const weeks = [];
  for (let w = 1; w <= 36; w++) weeks.push(d.days.slice((w - 1) * 5, w * 5));
  show(`<div class="card"><h1>School days — Day 1 to Day 180</h1>
  <p>Pick any day you haven't finished yet — you don't have to do them in order. A finished day stays finished, and you can always go back and retake it. Each day has one lesson in each subject, from the unit for that part of the year.</p>
  <p><span class="pill">${d.daysCompleted} of 180 school days done</span></p>
  <button onclick="studentDash()">Back to lessons</button></div>
  ${weeks.map(wk => `<div class="card"><h2>Week ${wk[0].week} — Days ${wk[0].day}–${wk[4].day}</h2><div class="grid">${wk.map(day => `<div class="tile" onclick="openDay(${day.day})"><b>Day ${day.day}</b><span>Unit ${day.unit} &middot; Week ${day.weekInUnit} of the unit</span><br><span>${day.lessons.map(l => esc(l.label) + ': ' + esc(l.title)).join('<br>')}</span><br><span>${done.has(day.day) ? '✓ Done' : 'Not done yet'}</span></div>`).join('')}</div></div>`).join('')}`);
};
window.openDay = async (dayNo) => {
  const d = daysData || await loadDays();
  const day = d.days.find(x => x.day === dayNo);
  if (!day) return;
  const done = new Set(d.dayCompletions.map(x => x.day));
  show(`<div class="card"><button onclick="dayPlan()">← Back to school days</button>
  <h1>Day ${day.day} — Week ${day.week} of the year</h1>
  <p>Unit ${day.unit} &middot; Week ${day.weekInUnit} of this unit. ${done.has(day.day) ? '✓ This day is marked done — you can still redo any lesson below.' : 'Not done yet — open any lesson below, in any order.'}</p>
  ${day.lessons.map(l => `<div class="card"><h2>${esc(l.label)}</h2><p><b>Unit ${l.unit}: ${esc(l.title)}</b> &middot; ${esc(l.strand)}</p><button onclick="openUnit('${l.subject}', ${l.unit}, ${day.weekInUnit})">Open this lesson</button></div>`).join('')}
  ${done.has(day.day) ? '' : '<button class="sage" onclick="markDayDone(' + day.day + ')">Mark Day ' + day.day + ' done</button>'}
  <div id="daydone"></div></div>`);
};
window.markDayDone = async (dayNo) => {
  await api('/api/day/' + dayNo + '/complete', { method: 'POST' });
  document.getElementById('daydone').innerHTML = msg('Day ' + dayNo + ' marked done — nice work!', 'ok');
  progress = await api('/api/me/progress');
  daysData = await loadDays();
  openDay(dayNo);
};
window.gradesHub = async () => {
  progress = await api('/api/me/progress');
  show(`<div class="card"><h1>My grades</h1><p>Best attempt counts. You can always retake — practice makes it stick.</p>
  <button onclick="studentDash()">Back to lessons</button>
  <h3>Unit tests</h3>${progress.tests.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Score</th><th>Grade</th><th>Passed</th></tr>' + progress.tests.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${t.percent}%</td><td>${esc(t.letter)}</td><td>${t.passed ? 'Yes (70%+)' : 'Not yet'}</td></tr>`).join('') + '</table>' : '<p>No tests yet.</p>'}
  <h3>Practice &amp; quizzes</h3>${progress.activities.length ? '<table><tr><th>Subject</th><th>Unit</th><th>Activity</th><th>Score</th></tr>' + progress.activities.map(t => `<tr><td>${esc(t.subject)}</td><td>${t.unit}</td><td>${esc(t.activity)}</td><td>${t.percent}% (${esc(t.letter)})</td></tr>`).join('') + '</table>' : '<p>Nothing yet.</p>'}
  <h3>My writing</h3>${progress.activities.filter(t => t.response).length ? progress.activities.filter(t => t.response).map(t => `<div class="card"><h3>${esc(t.subject)} — Unit ${t.unit} (${t.percent}%, ${esc(t.letter)})</h3><p style="white-space:pre-wrap">${esc(t.response)}</p></div>`).join('') : '<p>No writing saved yet — open a Writing activity in a unit to write something.</p>'}</div>`);
};
window.readingView = async () => {
  progress = await api('/api/me/progress');
  show(`<div class="card"><h1>Reading shelf</h1><p>Reading is just for fun — it is never graded. Tap “I read it” to add a book to your log.</p><button onclick="studentDash()">Back to lessons</button>
  ${overview.readingShelf.map(b => { const link = b.gutenbergUrl || 'https://www.gutenberg.org/'; return `<div class="card"><h3>${esc(b.title)} (${b.year})</h3><p><i>${esc(b.author)}</i> — ${esc(b.kind)}</p><p>${esc(b.blurb)}</p><p><a href="${esc(link)}" target="_blank" rel="noopener">Read it free at Project Gutenberg</a></p><button onclick="logBook('${esc(b.key)}', '${esc(b.title.replace(/'/g, ''))}')">I read it!</button></div>`; }).join('')}
  <h3>My reading log</h3><p>${progress.reading.length ? progress.reading.map(r => esc(r.title)).join(', ') : 'No books logged yet.'}</p></div>`);
};
window.logBook = async (key, title) => { await api('/api/me/reading', { method: 'POST', body: JSON.stringify({ itemKey: key, title }) }); readingView(); };
window.handwritingView = () => {
  show(`<div class="card"><h1>Handwriting practice</h1><p>${esc(overview.handwriting.bandLabel)}</p><button onclick="studentDash()">Back to lessons</button>
  ${overview.handwriting.sheets.map(s => { const f = s.style === 'cursive' ? 'cursive' : '"Comic Sans MS","Chalkboard SE","Segoe Print",sans-serif'; return `<div class="card"><h3>${esc(s.title)} (${esc(s.style)})</h3><p>${esc(s.intro)}</p>${(s.lines || []).map(l => `<p style="font-family:${f};font-size:20px;border-bottom:1px solid #ccc;padding:6px 0">${esc(l.text || l.line || '')}</p>`).join('')}</div>`; }).join('')}</div>`);
};

// Draw the picture panels stored in a worked example's visual block.
// Kinds: placeValue, blocks, coins, clock, array, fraction, barGraph, diagram, venn.
window.renderVisual = (v) => {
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
};

window.openUnit = async (subject, unit, weekInUnit) => {
  try {
    current = await api('/api/unit/' + subject + '/' + unit);
  } catch (e) { show(msg(esc(e.message)) + '<p><button onclick="studentDash()">Back to lessons</button></p>'); return; }
  const t = current.teach;
  const wt = (weekInUnit && t.weeklyTeach && t.weeklyTeach[weekInUnit - 1]) ? t.weeklyTeach[weekInUnit - 1] : null;
  const weekHtml = wt ? `<div class="card gingham"><h3>This week's teaching — Week ${weekInUnit} of this unit</h3>${wt.greeting ? '<p><i>' + esc(wt.greeting) + '</i></p>' : ''}${(wt.learnAbout || []).map(p => '<p>' + esc(p) + '</p>').join('')}${(wt.keyIdeas || []).map(k => '<p><b>' + esc(k.term) + ':</b> ' + esc(k.meaning) + '</p>').join('')}</div>` : '';
  const sectionsToShow = (wt && wt.sections && wt.sections.length) ? wt.sections : (t.sections || []);
  const sectionHtml = sectionsToShow.map(s => `<h3>${esc(s.heading)}</h3>${(s.paragraphs || []).map(p => '<p>' + esc(p) + '</p>').join('')}${s.example ? '<p><i>' + esc(s.example) + '</i></p>' : ''}`).join('');
  const vid = (wt && wt.video) || (t.weeklyTeach && t.weeklyTeach[0] && t.weeklyTeach[0].video) || null;
  const videoHtml = vid ? `<div class="card"><h3>Watch: ${esc(vid.title)}</h3><div class="video"><iframe src="${esc(vid.embedUrl)}" title="${esc(vid.title)}" allowfullscreen frameborder="0"></iframe></div><p>${esc(vid.channel || '')} · <a href="${esc(vid.watchUrl)}" target="_blank" rel="noopener">Watch on YouTube</a></p></div>` : '';
  const exHtml = (t.workedExamples || []).map(e => `<div class="card"><h3>${esc(e.title || e.heading || 'Worked example')}</h3>${e.visual ? renderVisual(e.visual) : ''}${e.visual && e.visual.caption ? '<p><i>' + esc(e.visual.caption) + '</i></p>' : ''}${(e.steps || []).map(s => '<p>' + esc(s) + '</p>').join('')}${e.answer ? '<p><b>' + esc(e.answer) + '</b></p>' : ''}</div>`).join('');
  show(`<div class="card"><button onclick="studentDash()">← Back to lessons</button>
  <h1>Unit ${current.unit}: ${esc(current.title)}</h1><p><span class="pill">${esc(current.label)}</span><span class="pill">${esc(current.strand)}</span><span class="pill">${esc(current.days)}</span></p>
  ${weekHtml}
  <p>${esc(t.intro)}</p>
  <h3>Key ideas</h3>${(t.keyIdeas || []).map(k => '<p><b>' + esc(k.term) + ':</b> ' + esc(k.meaning) + '</p>').join('')}
  ${videoHtml}
  ${sectionHtml}${exHtml}
  <h3>Remember</h3><ul>${(t.remember || []).map(r => '<li>' + esc(r) + '</li>').join('')}</ul>
  <h3>Watch out for these mistakes</h3><ul>${(t.commonMistakes || []).map(r => '<li>' + esc(r) + '</li>').join('')}</ul>
  <div id="act"></div>
  <div class="tabs">
    <button onclick="showActivity('practice')">Practice</button>
    <button onclick="showActivity('tapActivity')">Tap game</button>
    <button onclick="showActivity('fridayQuiz')">Friday quiz</button>
    <button onclick="showActivity('reteachPractice')">Extra practice</button>
    ${current.writeActivity ? '<button onclick="showActivity(\'writeActivity\')">Writing</button>' : ''}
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
  if (key === 'writeActivity' || act.kind === 'write') {
    // Writing: the student writes in the box, ticks the checklist for
    // each part they did, and saves. The words are saved on the server
    // now (activity_results.response) so they come back here, in My
    // grades, and for a parent to read — only this student ever sees
    // their own writing. If they wrote here before, their saved words
    // are already in the box to pick up and keep editing.
    const saved = (progress && progress.activities || []).find(a => a.subject === current.subject && a.unit === current.unit && a.activity === 'writeActivity' && a.response);
    box.innerHTML = `<h2>${esc(act.title)}</h2><p>${esc(act.intro)}</p>
    <p><b>${esc(act.writePrompt || '')}</b></p>
    <p>Aim for at least ${act.minChars || 0} characters.</p>
    <label>Your writing (saved — you can come back and keep editing it)</label><textarea id="wtext" rows="8" style="width:100%" placeholder="Write here…">${esc(saved ? saved.response : '')}</textarea>
    <h3>Check off each part you did</h3>
    ${(act.writeChecklist || []).map((item, i) => `<p><label><input type="checkbox" class="wcheck" data-i="${i}"> ${esc(item)}</label></p>`).join('')}
    <button onclick="submitWrite()">Save my writing</button><div id="res"></div>`;
    return;
  }
  if (key === 'tapActivity' && (act.tapItems || []).length) {
    box.innerHTML = `<h2>${esc(act.title)}</h2><p>${esc(act.intro)}</p><p><b>${esc(act.tapPrompt || '')}</b></p>
    <div>${(act.tapItems || []).map((t, i) => `<span class="tap" data-i="${i}" onclick="toggleTap(this)">${esc(t.label)}</span>`).join('')}</div>
    <button onclick="submitTap()">Check my taps</button><div id="res"></div>`;
    return;
  }
  // Some grades' tapActivity slot holds a quiz (5 questions) instead of a
  // tap set — render those as a quiz so the Tap game tab is never empty.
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
window.submitWrite = async () => {
  const act = current.writeActivity;
  const text = (document.getElementById('wtext').value || '').trim();
  if (act && act.minChars && text.length < act.minChars) {
    document.getElementById('res').innerHTML = msg('Write a little more first — aim for at least ' + act.minChars + ' characters (you have ' + text.length + ').');
    return;
  }
  const checked = [...document.querySelectorAll('.wcheck')].map(el => el.checked);
  const r = await api('/api/unit/' + current.subject + '/' + current.unit + '/submit', { method: 'POST', body: JSON.stringify({ activity: 'writeActivity', checked, response: text }) });
  document.getElementById('res').innerHTML = msg(`You checked off ${r.score} of ${r.total} parts — ${r.percent}%. Best so far: ${r.bestPercent}%. You can rewrite and save again.`, 'ok')
    + (r.response ? `<h3>Your saved writing</h3><p style="white-space:pre-wrap">${esc(r.response)}</p>` : '');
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
