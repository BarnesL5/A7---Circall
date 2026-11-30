# Circall

**No surprises. No awkward asking.**

Circall is a simple webapp for one family or group — a “circle” — to
coordinate everyday life in one place, instead of stitching it together
across lots of apps and messages.

The idea: you ask the **circle**, not one specific person, for help.
Someone posts a need, others claim a part of it, and everyone can see
who is free, where people have checked in, and what the circle is
working toward.

> **Name note:** “Circall” is a provisional working name. A preliminary
> web screen found no exact family/group app called Circall, but it is
> **not** a trademark clearance — no USPTO status check and no domain
> check were done. Do a proper trademark/domain check before any
> app-store listing, domain purchase, or branding spend.

## What’s in v2 Phase 1 — Trustworthy foundations

- **Roles that mean something** — Admin (Creator / Host), Adult / Leader,
  Member, and Child / Viewer. Only Admins and Adults/Leaders can invite,
  remove members, change roles, edit circle settings, or remove chat
  messages and Stories. Members can post help, claim parts, chat, post
  Stories and add money. Child / Viewer is view-only, except for two
  circle settings (“Can post Stories”, “Can set availability”) that the
  people running the circle can switch on.
- **Members-only privacy** — only members of a circle can open it. Invite
  codes run out after 30 days and can be replaced by an Admin; the old
  code stops working.
- **Multiple circles** — a signed-in user can create or join more than
  one circle and switch between them at the top of the app. Each circle
  keeps its own members, help board, chat, Stories, money and goals.
- **Real profiles** — display name and photo from Google where available;
  you can edit your name for a circle without changing your Google account.
- **Remove, leave, pass it on** — Admins/Adults can remove a member
  (past messages, claims and money stay with their name); anyone can
  leave; an Admin who wants to leave must first pass the circle to
  another Adult/Leader, so a circle is never left without someone
  running it. Only an Admin can delete a shared circle.
- **Home tab** — an at-a-glance view: open help parts, money spent,
  members, goals, and the latest activity.
- The v1 tabs are still there: Availability, Help Board, Chat,
  Check-ins + Stories (text updates for now), Money (simple shared log
  and even split, no bank connections), Goals.

There is **no sample family** in this version. The app starts empty:
you create your own circle first, then add your own members and content.

## How to run it locally

No build step, no install. Just the files in this folder:
`index.html`, `styles.css`, `app.js`.

**Option 1 — double-click (quickest):**
Open `index.html` in your browser. It works, but some browsers limit
local files — if anything looks off, use Option 2.

**Option 2 — VS Code Live Server (recommended):**
1. Open this folder in VS Code.
2. Install the **Live Server** extension (once).
3. Right-click `index.html` → **Open with Live Server**.

Your circle is saved in your browser (localStorage), so it is still
there when you come back on the same device and browser. If you
sign in with Google and use a shared circle, that circle is also
saved in Firestore — but only after the database has been created
in Firebase Console (see “Shared circles” below).

## How to share it — hosting (free)

The easiest way to share a link is **GitHub Pages** — see
[HOSTING.md](HOSTING.md) for the comparison and steps. In short:

1. Push this folder to your GitHub repository (for example
   `BarnesL5/A7---Circall`).
2. On GitHub, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**,
   branch `main`, folder `/ (root)`, then **Save**.
4. Wait a minute or two. Your link will look like:
   `https://BarnesL5.github.io/A7---Circall/`

**Important — what the hosted version is and isn’t:**
- It is a **demo webapp**. If you do **not** sign in, each visitor
  starts with their own empty circle, saved only in their own browser.
- If you **do** sign in with Google and create or join a **shared**
  circle, that circle lives in Firestore and everyone who joins it
  with the invite code sees the same members, help board, chat and
  money, live.
- No real invites are sent by email — you share the 6-character
  invite code yourself, and the other person signs in with Google
  and joins with that code.

## Google login — wired in

Google sign-in is wired to the Firebase project `a7---circall`
using Firebase Authentication (Google provider).

- The “Sign in with Google” button is on the setup screen and in the
  app header. Signing in fills in your name and shows you as signed
  in with Google. Sign out is in the app header.
- The Firebase web config lives in `app.js` (`firebaseConfig`). That
  is the public web config for a browser app — it is meant to be in
  client code. **Never commit a private key or service-account file.**
- **One step left in Firebase Console, or sign-in will fail:**
  go to **Authentication → Settings → Authorized domains** and add
  your hosting domain, e.g. `BarnesL5.github.io`, plus `localhost`
  for local testing. Firebase only allows sign-in from domains on
  that list.
- In Firebase Console, **Authentication → Sign-in method → Google**
  must stay enabled.

## Shared circles — now in the app (Firestore)

A shared circle is one document in Firestore, in the `circles`
collection. One document holds the whole circle: name, kind, owner,
invite code, members, availability, help requests, chat, check-ins,
Stories, money, goals and `nextId`. When anyone in the circle makes
a change, the app saves it to Firestore and everyone else sees it
live (the app listens with `onSnapshot`).

**Before sharing works, create the database (once, in the Console):**

1. Go to [Firebase Console](https://console.firebase.google.com/)
   and open the project `a7---circall`.
2. Go to **Build → Firestore Database**.
3. Click **Create database**.
4. When it asks, choose **Start in test mode** for now (the rules
   in `firestore.rules` below tighten this to members of each circle
   only).
5. Pick a region close to you (for example `nam5 (United States)`),
   then click **Enable**. The database is free to start.

**Publish the security rules:**

- Easiest way (no install): in Firestore Database, open the
  **Rules** tab, paste the contents of `firestore.rules` from this
  folder, and click **Publish**.
- Or with the Firebase CLI: `firebase deploy --only firestore:rules`.

The rules in `firestore.rules` are members-only: only members of a
circle (listed in `memberUids` on the circle document) can read or
write it, only the people running the circle (`adminUids`) can delete
it, and a non-member can only add their own account by joining with a
live invite code. Read the trade-off note at the top of
`firestore.rules` before calling this production-secure — joining needs
a live code, and the fine-grained role limits (for example, a viewer
adding a money entry) are enforced in the app code, not in the rules.

**How sharing works, in plain terms:**

1. Sign in with Google.
2. On the setup screen, fill in the circle name, kind and your name,
   then tap **Create a shared circle**. You get a 6-character invite
   code — share it with your people.
3. They open the same link, sign in with Google, and on the setup
   screen tap **Join a shared circle** with that code and their name.
4. From then on, everyone in that circle sees the same thing, live.
   The header shows **Shared** and the invite code, with a Copy button.
5. Already have a local-only circle? Open it, sign in, and tap
   **Share this circle** in the header. It uploads that circle to
   Firestore and switches you to shared mode.
6. If you are not signed in, or Firestore is not set up yet, the app
   falls back to **On this device only** (localStorage) and says so
   in the header.

No sample data is seeded — every circle starts empty.

## Project layout

```text
index.html      — the page: setup screen, tabs, and all the forms
styles.css      — all the styling, no framework
app.js          — all the logic: create/join/share circles, members,
                  help board, chat, check-ins, Stories, money, goals;
                  shared circles in Firestore, local-only circles in
                  localStorage under the key "circall-webapp-v1"
firestore.rules — Firestore security rules (members-only; see the
                  comments in the file before real family use)
README.md       — this file
HOSTING.md      — hosting comparison + GitHub Pages steps
```

## For the builder (not shown in the app)

The screens people see never mention Firestore, Firebase, localStorage,
authorized domains, or security rules — that wording lives here and in
code comments, so people trying the app just see plain language
(“Shared”, “Only on this device”, “Sign in with Google”).

The technical summary, for the person setting it up:

- **Firebase project:** `a7---circall`. Google sign-in uses Firebase
  Authentication (Google provider); the public web config lives in
  `app.js` (`firebaseConfig`). Sign-in only works from domains listed
  under **Authentication → Settings → Authorized domains** (e.g.
  `BarnesL5.github.io`, plus `localhost` for local testing), and
  Google must stay enabled under **Authentication → Sign-in method**.
- **Shared circles:** one document per circle in the Firestore
  `circles` collection, with live updates via `onSnapshot`. Writes are
  debounced and guarded against echo loops (see `applyingRemote` in
  `app.js`). The database must be created once in Firebase Console
  (**Build → Firestore Database → Create database**, test mode to
  start) — see “Shared circles” above.
- **Local-only circles:** saved in this browser in localStorage under
  the key `circall-webapp-v1`. Which shared circle this browser is
  attached to is stored separately under `circall-webapp-shared-v1`.
  A shared circle is also saved locally, so the app still opens with
  the last seen data if the shared copy can't be reached.
- **Rules:** `firestore.rules` is members-only (see above): reads and
  writes need membership (`memberUids`), delete needs Admin
  (`adminUids`), and the only write a non-member can make is adding
  their own account with a live invite code. The rules also store
  invite lookups in a `circleInvites` collection (code → circle id,
  name, expiry, admins) so joining never needs a broad list of circles.
  Republish the rules after any change to `firestore.rules` — the
  Console Rules tab, or `firebase deploy --only firestore:rules`.
- **v1 → v2 migration:** on first load, a v1 circle is migrated in
  place — the creator becomes Admin, signed-in members keep access,
  typed names with no Google account become “not yet joined” entries
  an Admin can invite or remove, and existing help, chat, Stories,
  money and goals are kept. Migration writes back only when someone
  who runs the circle loads the circle; otherwise the migrated shape
  is kept in memory and the stored document is left alone.
- **Multiple circles:** the circles this browser knows are stored
  locally under `circall-webapp-circles-v1` (a list of document ids,
  names and kinds) for the switcher; the circle currently open is
  under `circall-webapp-shared-v1`.

## What’s NOT done yet

- Real invites by link or email (Phase 2) — you share the 6-character
  invite code yourself; codes now run out after 30 days and can be
  replaced, but there is no link invite or approval flow yet.
- Notifications (Phase 2) — nobody is told when help is posted, a part
  is claimed, or a chat message arrives.
- Calendar-style availability and photo Stories (Phase 2) — availability
  is still typed text, Stories are text updates only.
- Money balances and settle-up (Phase 3) — the money tab is still a
  simple log with an even split; no bank connections, by design.
- No mobile app — this is a webapp on purpose, before any app work.
- Live two-person test of Phase 1 — still needs two real signed-in
  people to create, join, switch circles, and try a refused action
  (for example, a Child/Viewer trying to invite or add money).
