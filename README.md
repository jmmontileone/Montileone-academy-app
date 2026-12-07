# Montileone Academy — real app (Grades 2, 3, and 4)

A real, chargeable homeschool app for Grades 2, 3, and 4, rebuilt outside Muse
from the per-grade content exports (`server/grade2-content.json`,
`server/grade3-content.json`, `server/grade4-content.json` — each 36 units:
9 each Math, Reading & Writing, Science, Social Studies — teaching text,
worked examples, practice, tap games, Friday quizzes, unit tests,
handwriting sheets, reading shelf). Each student is enrolled in one grade and
only ever sees that grade's lessons, days, reading shelf, and handwriting.

The reading shelf links each book to its own Project Gutenberg page
(`gutenbergUrl` in the content files); there are no Internet Archive links
in this app.

## What it does

- **Parent signup / sign in** — a parent creates one account.
- **Per-student logins** — the parent adds each child with their own username
  and password, picking 2nd, 3rd, or 4th Grade for that student. Students sign
  in separately and only see their own grade's content.
- **Separate progress & grades per student** — completions, practice/quiz
  results, unit tests, and reading log are all keyed by student id. Best
  attempt counts; retakes are always allowed. Unit tests pass at 70%,
  mastery is 80%+.
- **PayPal subscriptions, $14.99 per student per month** — no Stripe in this
  app. Each student has their own subscription record. New students get a
  3-day free trial; after that, lessons lock until a parent subscribes that
  student. A parent can subscribe during the trial, too — the app sends
  PayPal a `start_time` at the trial end, so the first $14.99 charge waits
  until the trial ends and no free days are lost. A subscription approved
  during the trial is stored as `approved` with its first-charge date, and
  counts as subscribed once the trial ends (PayPal flips it to ACTIVE when
  the first charge succeeds).
- **Server-side grading** — quiz/test answers never leave the server; the
  browser only gets questions, and the server scores them and returns the
  explanation ("why") afterwards.

## PayPal — two ways to turn it on (Joanie picks one)

**Option A — payment link (simplest, no API keys).** In PayPal, create a
Subscriptions plan for $14.99/month, copy its subscribe link, and set it as
the `PAYPAL_SUBSCRIBE_URL` environment variable in Render. Parents click it,
approve in PayPal, then paste the subscription ID (starts with `I-`) back in
the parent dashboard to activate that student.

**Option B — PayPal API.** Create the $14.99/month plan in PayPal, then set
`PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_PLAN_ID`, and
`PAYPAL_MODE=live` in Render. The app then creates the subscription and
confirms it with PayPal automatically. Start in `sandbox` mode to test.

Until either is set, the app runs on the 3-day free trial per student and the
Subscribe button explains what is still missing. **No live money is taken
until Joanie connects her PayPal account and switches the mode to live.**

## Run it locally

```bash
npm install
node server.js   # http://localhost:3000
```

Data lives in `data/app.db` (SQLite, created on first run). It is git-ignored.

## Deploy (free)

1. Push this repo to GitHub.
2. In Render, create a **free** Web Service from the repo (or use `render.yaml`).
   Build: `npm install`. Start: `node server.js`. No card, no paid service.
3. Set `SESSION_SECRET` (Render can generate one) and the PayPal variables above.
4. Point `montileoneacademy.com` at the new service when Joanie is ready to
   switch the domain from the static preview — do not do that until she says so.

## Still missing (not in this MVP)

- Grades K, 1, 5–12 (only Grades 2, 3, and 4 content are in this repo).
- Language add-ons (Spanish/German/Latin) — Grade 2 has none.
- Email/password reset, persistent sessions across server restarts (sessions
  are in-memory here; a restart just signs everyone out), and a persistent
  database — Render's free web service disk is ephemeral, so student data
  resets if the service is redeployed or sleeps long enough to lose the disk.
  Before real paying families rely on it, move the database to Render's free
  Postgres (note: free Postgres expires after 30 days) or a paid Postgres.
- Real PayPal plan/link — see above; nothing is connected yet.
- **PayPal plan name:** the live PayPal plan is still named
  "Montileone Academy Grade 2 — Monthly" (Plan ID
  P-6E334715GK140042GNMLONSQ) and is used for Grade 3 and Grade 4 students
  too, at the same $14.99/student/month. Joanie still needs to decide whether
  to create separate Grade 3 / Grade 4 plans — no new plan was created here.
