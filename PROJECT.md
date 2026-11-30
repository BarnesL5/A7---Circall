# Circall — Project Document

One circle for everyday life: schedules, requests, chat, check-ins, Stories,
goals and a simple money log — so you ask the circle, not one person.

Live: https://BarnesL5.github.io/A7---Circall/
Repo: https://github.com/BarnesL5/A7---Circall
Status: a working webapp, in trial. Not an app-store app, on purpose.

## 1. The idea

Circall started in November 2026 from a simple frustration: everything a
family or group needs to coordinate already exists, but it is scattered
across many apps, with lots of back-and-forth.

The core pain is **centralisation**. One place for:

- shared schedules / availability — who's free, and when
- location as check-ins ("I'm at…"), not 24/7 tracking
- money — a simple shared log and split, not bank connections
- goals and aspirations
- a help board — post a need, others claim parts of it
- chat for the circle, plus casual Stories
- suggestions that use that information

The guiding line: **"No surprises. No awkward asking."** Ask the circle,
not a specific person — a low-pressure way to ask for help without imposing
on anyone. Examples that shaped it: a grandparent needing grocery help
(buy / collect / deliver / unload / put away), and school or daycare
pickup / drop-off.

## 2. Inspirations

Life360, PayPal, Google Calendar, Snapchat, GroupMe, Sling.

Each one maps to a piece of Circall: Life360 → check-ins and safety;
PayPal → money between people; Google Calendar → schedules; Snapchat →
Stories; GroupMe → asking the whole circle at once; Sling → rotas and
who's on duty.

## 3. Principles

- **Opt-in per circle.** The creator invites; each member chooses what to
  share in that circle. Roles are defaults, not surveillance: Admin/Host,
  Adult/Leader, Member, Child/Viewer.
- **Communications are for everyone.** Chat, Stories, replies and reactions
  are open to all roles, including Child/Viewer. Everything else (requests,
  money, check-ins, goals, availability) is Host-given, off by default for
  Child/Viewer.
- **No 24/7 location tracking, no live map of people.** Check-ins only,
  and the check-in map shows one pin per member for their latest check-in.
- **No banks, no in-app payments.** Money is a log, balances and settle-up.
- **No app store.** A webapp on purpose — to keep it simple and avoid
  trademark / licensing work around a store listing.
- **Plain language.** Back-end wording lives in the README, not on screens.

## 4. What it is now (v2, November 2026)

Built in plain HTML / CSS / JavaScript (no build step), hosted free on
GitHub Pages. Google sign-in via Firebase Authentication; shared circles
live in Firestore (one document per circle, live updates, invite code /
link, ask-to-join). Local-only mode in the browser when not signed in.

- **Circles:** create / join by code or link, multiple circles with a
  switcher, real Google profiles, remove / leave / transfer ownership,
  invite codes expire in 30 days and can be replaced.
- **Home:** summary cards and an activity feed.
- **Availability:** weekly pattern, exceptions, who's free, best slots.
- **Request Board:** post a need in parts, others claim parts, mark done.
- **Chat:** group chat with replies, reactions, timestamps, and polls
  (Create a post → Poll: one vote each, changeable while open).
- **Direct messages:** simple 1:1 text threads with unread counts.
  Toggled three ways — Host circle-level on/off, Host per-member
  allow/block, and each member's own "Everyone / No one" for who can
  message them. The Host cannot override a member's "No one".
- **Stories:** text updates; photo/video are hidden while Storage is off
  (see §6).
- **Check-ins:** real date/time, plus a map (OpenStreetMap) — one pin per
  member for their latest check-in with a location; "Use my location" is
  optional, typed places stay in the list.
- **Money:** who-owes-whom balances, Settle up with part payments, fairer
  splits (shares / percent / exact / subset), recurring expenses (record
  only, never charges), categories, monthly summaries, CSV export.
- **Goals:** with optional unit, target and target date, and Undo for +1.
- **Polish:** logo 2 (person in a circle with a speech bubble, purple
  #8f2ec7) as favicon / header / setup screen, page meta, dark mode
  (follows the system, Light / Dark / Follow system per device),
  sharing toggles enforced, edit/delete for money / requests / goals /
  check-ins, in-app notices and confirm cards instead of browser pop-ups.

## 5. How it got here

- **Nov 2026 — v1:** one circle, roles, availability, help board, chat,
  check-ins, Stories, money log. Started empty, no sample family.
- **v2 Phase 1 — foundations:** real roles and permissions, members-only
  Firestore rules, expiring invite codes, multiple circles.
- **v2 Phase 2 — day to day:** invite links + ask-to-join, notifications,
  calendar-style availability, photo Stories, search/filter, header menu,
  Host-only permissions, Help Board renamed to Request Board.
- **v2 Phase 3 — money without banks:** balances, settle-up, fairer
  splits, recurring expenses, summaries, CSV export.
- **v2 Phase 4 — polish (revised):** instead of an app-store listing,
  missed details and making it feel official — real times, member picker
  for "Paid by?", enforced sharing toggles, logo, meta, footer, compact
  header, no pop-up dialogs; then edit/delete, digest wording, goals,
  dark mode, check-in map, polls, and simple DMs — each built, tested
  and pushed in small batches.
- **Live test (30 Nov 2026):** two different Google accounts with
  different roles, one computer + one phone — all live updates received.

## 6. Name

Working name: **Circall** (chosen Nov 2026, "for now").

A proper check (30 Nov 2026) found: USPTO CIRCALL serial 85610338 is
DEAD / ABANDONED (2013-03-29, never registered); no live US mark for
CIRCALL; no Circall app on Google Play or the US App Store; circall.com
is parked for sale (~$19,995), circall.app / .io / getcircall.com are
available cheaply. Closest neighbours: MyCirCall (UK phone ring-group,
launching Dec 2026) and Cirklo (family location app).

Verdict: safe enough as a working name, **not legal trademark clearance**
— a lawyer / full clearance is still needed before filing, branding
spend or launch.

## 7. Deliberate limits (as of Nov 2026)

- **Firebase Storage is skipped.** Cloud Storage needs the Blaze
  pay-as-you-go plan (billing account / card) since Feb 2026; the project
  stays on the free Spark plan. So photo/video Stories are hidden, not
  broken. Text Stories and everything else on Spark are unaffected.
  Blaze keeps the same free quotas, so small use might still bill $0 —
  but upgrading is a billing decision, not taken.
- **No real scheduled email digest.** The digest is an in-app summary
  only ("show me the last day / last 7 days"). Real email would need
  Cloud Functions, i.e. Blaze as well.
- **Firestore rules** for the current version need publishing in the
  Firebase Console (Build → Firestore Database → Rules) for the new join
  flow; for an existing v1 circle, tap "Replace invite code" once after.

## 8. Prospective directions

Not promised, and not in order — candidates for the next batches, to be
chosen after the trial:

- **Trial feedback first.** The trial (see the checklist in the project
  notes) decides what matters — an About / How it works page, search for
  Stories / Check-ins / Goals, and cleaning up the "Add a member" role
  list are already named.
- **"Arrived safely"** — a one-tap check-in that says you got there, no
  live tracking (Life360, in Circall's way).
- **Settle-up reminders** and a monthly money summary (PayPal).
- **Who's on duty** — a simple rota for the week, e.g. who does school
  pickup on which day (Sling).
- **DMs, next steps** — photos in DMs, reactions, read receipts, group
  DMs — only if the trial asks for them.
- **Add to home screen** — installable webapp prompt, still no app store.
- **Offline reading** and an offline indicator.
- **Google Calendar sync** for availability.
- **Export the whole circle**, not just money CSV.
- **Photo/video Stories** — needs the Blaze / Storage decision (§7).
- **Real scheduled email digest** — needs Cloud Functions / Blaze (§7).
- **Google Maps** as a swap for the OpenStreetMap check-in map — needs
  a Google Cloud billing account + API key (10,000 map loads/month free,
  then $7 per 1,000). OpenStreetMap needs neither.

## 9. For the builder

Setup and hosting are in `README.md` (including the "For the builder"
section) and `HOSTING.md`. Tests live in `tests/` as DOM-stub suites —
run them with `node tests/<name>.js`, no browser or Firebase needed.
Do not change or push code without approval; work on a copy, verify
with tests and a GitHub read-back, then push.
