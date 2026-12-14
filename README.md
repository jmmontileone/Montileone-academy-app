# Montileone Academy Online Homeschool — real app (Grades 2–6)

A real, chargeable homeschool app for Grades 2, 3, 4, 5, and 6, rebuilt outside Muse
from the per-grade content exports (`server/grade2-content.json`, `server/grade3-content.json`,
`server/grade4-content.json`, `server/grade5-content.json`, `server/grade6-content.json` — each 36 units:
9 each Math, Reading & Writing, Science, Social Studies — teaching text,
worked examples, practice, tap games, Friday quizzes, unit tests,
handwriting sheets, reading shelf). Each student is enrolled in one grade and
only ever sees that grade's lessons, days, reading shelf, and handwriting.

The reading shelf links each book to its own Project Gutenberg page
(`gutenbergUrl` in the content files); there are no Internet Archive links
in this app. The Dec 14, 2026 library expansion
(`server/library-expansion.json`, merged into each grade's shelf at startup)
adds 4 new books per grade (52 listings in all: 11/10/10/10/11), free
LibriVox listen links (`librivoxUrl`; only *The Mysterious Affair at
Styles* has no free audio), interest/length tags, NEW badges, parent
notes, and a Poetry & Short Stories shelf. Existing shelf entries and
their `key` values are unchanged, so student reading logs still match.

## What it does

- **Parent signup / sign in** — a parent creates one account.
- **Per-student logins** — the parent adds each child with their own username
  and password, picking 2nd, 3rd, 4th, 5th, or 6th Grade for that student. Students sign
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
- **Admin (owner only)** — Joanie signs in at `/admin.html` with a password
  she sets as the `ADMIN_PASSWORD` environment variable in Render (no
  default password; login is refused until it is set). Read-only dashboard:
  all parents and students with grades, trial/subscription status, days and
  units done, and latest test results, plus a content browser for every
  grade/subject/unit with answers shown. The admin dashboard also has the
  **blog** — Joanie writes posts there and they show up on Updates From Joanie
  (`/blog.html`). See "Admin (owner only)" and "Updates From Joanie" below.

## Updates From Joanie — updates for families

The Updates From Joanie page is at **`/blog.html`** (linked in the nav on every
page). Anyone can read it; nobody can comment or post except Joanie.

- Posts live in the database (`blog_posts` table — created by `db.js` on
  both Postgres and the local SQLite fallback), newest first, each with a
  title, a date, and the post text. No comments, no reader accounts.
- The blog starts empty — no posts are seeded. Until Joanie writes one,
  the page says plainly that no posts are there yet.
- **How Joanie posts:** sign in as admin at `/admin.html`, open the
  **Blog** tab, write a title and the post, and click **Publish post**.
  The same tab lists her posts with **Edit** and **Delete** buttons.
  Public API: `GET /api/blog` (anyone). Admin-only:
  `POST /api/admin/blog`, `PUT /api/admin/blog/:id`,
  `DELETE /api/admin/blog/:id`.

## Reading Library — free for everyone

The Reading Library is at **`/library.html`** (linked in the nav on every
page). Anyone can open it with no login, no trial, and no subscription —
it lists every grade's reading shelf (Grades 2–6, 52 listings) with each
book's title, author, Project Gutenberg read link, and LibriVox listen
link where one exists, plus interest filters and a Poetry & Short
Stories shelf. Public API: `GET /api/library` (anyone), returning
`grades` and `poetryShelf`. Only the list is public: lessons, quizzes, tests, grades,
progress, and the student reading log stay behind the student login and
the trial/subscription paywall.

## Admin (owner only) — members and content

Joanie logs in as admin at **`/admin.html`** (linked from the Home page nav).
It is a separate login from parent and student sign-in: an admin session
carries no parent or student id and cannot open parent/student pages, and
parent/student sessions cannot open any `/api/admin/*` endpoint (401).

- **Members tab** — every parent (name, email, signup date, how many
  students), and for each student: name, username, grade, trial end date,
  status (free trial / subscribed / approved — first charge coming /
  trial ended and locked), PayPal subscription ID and first-charge date
  when there is one, days completed out of 180, units completed out of 36,
  books logged, and the latest 5 unit-test results. A summary at the top
  shows total parents, total students, students per grade, active
  subscriptions, approved-pending subscriptions, trials in progress, and
  trials ended/locked.
- **Browse content tab** — pick a grade, subject, and unit and see the
  whole lesson: teaching text, worked examples, practice, tap activity,
  Friday quiz, reteach practice, and unit test, with the correct answers
  and "why" explanations shown so the owner can check them (the student
  version hides answers). The reading shelf (Project Gutenberg links) and
  handwriting sheets for the grade are shown there too.
- **Student preview tab** — see the site exactly as a student sees it.
  Pick a real student (or a fresh student for any grade 2–6) and preview
  their lessons, school days, grades, reading shelf, and handwriting —
  with their real trial/subscription status, days completed, and progress,
  and with lessons locked exactly as they would be if the trial had
  ended. No answers are shown anywhere in the preview (it serves the
  same answer-stripped lesson data the student app gets), and it is
  read-only: there is no way to answer, complete, or mark anything done
  from preview, and previewing never logs the admin in as the student.
  Endpoints: `GET /api/admin/preview?studentId=…` or `?grade=…`, and
  `GET /api/admin/preview/unit/:grade/:subject/:unit?studentId=…`.
- **Read-only** — the admin dashboard has no way to edit or delete members
  or content. It never shows any password, password hash, or salt, and
  never returns PayPal secrets (only the PayPal mode, whether a plan is
  set, and the plan ID). The one exception is the **Blog** tab, where
  Joanie can create, edit, and delete her own blog posts (see "Updates From Joanie").

### Setting the admin password (Joanie does this herself, in Render)

There is **no default admin password** and none is stored in this repo.
Admin login refuses to work until Joanie sets one:

1. In the Render dashboard, open the **Montileone-academy-app** web service.
2. Go to **Environment** and add a variable named **`ADMIN_PASSWORD`**,
   with the value being the password Joanie chooses herself. (The admin
   email is `ADMIN_EMAIL`, default `jmmontileone@gmail.com`; change it
   only if the admin email should be different.)
3. Save — Render redeploys the service (manual redeploy if it does not
   start one itself). Admin login works after that deploy.
4. Go to `https://montileoneacademy.com/admin.html`, sign in with the
   admin email and the password from step 2. To change the password later,
   change the `ADMIN_PASSWORD` value in Render and redeploy.

Keep the admin password private — anyone with it can see all members'
names, emails, grades, and progress. If it ever leaks, change it in
Render the same way.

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

## Database — Postgres on Render, SQLite only for local development

Student progress (logins, lessons done, grades, days, reading log) is
stored in a database. The app uses **Postgres when `DATABASE_URL` is
set** (the `pg` package, connection pool, SSL as Render requires) and
falls back to a local SQLite file (`data/app.db`, created on first run)
only when `DATABASE_URL` is **not** set — so it still runs on a laptop
with no Postgres server. **The SQLite fallback is not the live data:**
on Render's free web service the disk is ephemeral, so anything saved
in `data/app.db` is lost on a restart/redeploy. Once `DATABASE_URL`
is set, progress survives restarts and redeploys.

### Moving the live app to Postgres (one-time, Joanie's approval needed)

This costs money and is **not** done yet — do not do these steps until
Joanie approves the paid database:

1. **Create a paid Postgres on Render** — in the Render dashboard,
   New → PostgreSQL, pick the paid plan (**about $6/month** for the
   smallest paid Postgres, 1 GB storage). A card is required on the
   Render account for a paid database. **Do not use Render's free
   Postgres** — it expires 30 days after creation (plus 14 days grace)
   and then the data is deleted, which defeats the whole point.
2. **Copy the database URL into the web service** — on the
   `Montileone-academy-app` web service, Environment, add
   `DATABASE_URL` and paste the Postgres **Internal Database URL**
   (the web service and the database are in the same Render account,
   so the internal URL is the right one).
3. **Copy the existing data over, once** — the live SQLite file
   (`data/app.db` from the current Render service) has Joanie's test
   parent/student in it. Run the migration script once, from a machine
   that has that SQLite file and the Postgres **External** Database
   URL (the internal URL only works from inside Render):
   ```bash
   DATABASE_URL=<External Database URL> npm run migrate
   # or: DATABASE_URL=<External Database URL> node scripts/migrate-sqlite-to-postgres.js
   ```
   It copies parents, students, subscriptions, completions, days,
   activity/test results, and reading log, keeping the original ids,
   skipping rows already in Postgres (safe to run twice), and resets
   the id sequences. It does not change the SQLite file and does not
   touch PayPal.
4. **Redeploy the web service** (manual redeploy in the Render
   dashboard — this service does not auto-deploy). On startup the app
   creates the tables in Postgres if they are missing, then serves
   from Postgres. Check `/api/health` and sign in as the existing
   parent to confirm the students and progress are still there.
5. After the switch is verified, the old SQLite file is no longer
   used. Keep a copy of it until then, just in case.

## Run it locally

```bash
npm install
node server.js   # http://localhost:3000 — SQLite fallback (data/app.db)
# or, against a local Postgres:
DATABASE_URL=postgres://user:password@localhost:5432/dbname node server.js
```

Data lives in `data/app.db` (SQLite, created on first run) when
`DATABASE_URL` is not set. It is git-ignored.

## Deploy (free)

1. Push this repo to GitHub.
2. In Render, create a **free** Web Service from the repo (or use `render.yaml`).
   Build: `npm install`. Start: `node server.js`. No card, no paid service.
3. Set `SESSION_SECRET` (Render can generate one) and the PayPal variables above.
4. Point `montileoneacademy.com` at the new service when Joanie is ready to
   switch the domain from the static preview — do not do that until she says so.

## Still missing (not in this MVP)

- Grades K, 1, 7–12 (only Grades 2–6 content are in this repo).
- Language add-ons (Spanish/German/Latin) — Grade 2 has none.
- Email/password reset, persistent sessions across server restarts (sessions
  are in-memory here; a restart just signs everyone out).
- The live app still runs on the SQLite file until Joanie approves the
  paid Postgres and the steps above are done — see "Database" above.
- Real PayPal plan/link — see above; nothing is connected yet.
- **PayPal plan name:** the live PayPal plan is now the generic
  "Montileone Academy — Monthly" (Plan ID P-0GG102640T279573LNMLP2DA),
  used for Grades 2, 3, 4, 5, and 6 at the same $14.99/student/month. The old
  Grade 2 plan (P-6E334715GK140042GNMLONSQ) was not deleted and remains
  ON with 0 subscribers.
