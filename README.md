# Circall

**No surprises. No awkward asking.**

Circall is a simple webapp for one family or group — a “circle” — to
coordinate everyday life in one place, instead of stitching it together
across lots of apps and messages.

The idea: you ask the **circle**, not one specific person, for help.
Someone posts a need, others claim a part of it, and everyone can see
who is free, where people have checked in, and what the circle is
working toward.

> **Name note:** “Circall” is a provisional working name. A proper
> check done 2026-11-30 found the USPTO filing for CIRCALL (serial
> 85610338, GOGOLOOK, filed 2012-04-27) is **DEAD / abandoned
> 2013-03-29** — it was never registered — and no live US trademark
> for CIRCALL was found. `circall.com` is registered and parked for
> sale at about $19,995, with no live site on it. This is **not**
> legal trademark clearance — get a lawyer / full clearance before
> any app-store listing, domain purchase, or branding spend.

## What’s in v2 Phase 4 — Polish (first batch)

- **Real times everywhere** — check-ins store a real date and time and
  show it (old check-ins that only said “Just now” are given the time
  they were brought up to date; the place and person are unchanged).
  New chat messages store a time and show a small date/time next to
  the message, and Stories show the time they were posted.
- **“Paid by?” is a member picker** — for one-off expenses and for
  repeating expenses. No more typed names, so a typo can no longer
  create a phantom person in the balances.
- **Sharing toggles now mean something** — turning off Share schedule /
  Share location / Share money hides that thing from *other* members
  (their availability, check-ins, money entries, balances and activity
  about it), with a plain note where it would have been, e.g. “Alex
  isn’t sharing money.” You still see your own. Nothing is deleted.
- **Copy / Share only when shared** — Copy code, Copy link and Share
  in the profile menu are hidden until the circle is shared, so a
  local-only circle no longer shows buttons that do nothing.
- **Create / Join / Share carries on after sign-in** — if you tap
  “Create a shared circle”, “Join a shared circle” or “Share this
  circle” while signed out, the app remembers what you tapped and
  carries on with it right after Google sign-in, instead of making
  you tap again.
- **The logo is in the app** — Circall logo 2 (refined icon) is the
  favicon and touch icon (`logo-192.png`, `logo-512.png`), the icon
  sits in the in-app header, and the full logo (`logo-full.png`) is
  on the setup screen. The purple theme is unchanged.
- **Page details** — a description, theme colour `#8f2ec7`, and Open
  Graph tags, so a shared link looks like a real product.
- **Footer, rewritten** — Circall v2 Phase 4, a short work-in-progress
  note, and a privacy note (members only, no tracking, no banks).
- **Smaller in-app header** — inside the app the header is just the
  logo and the circle name. The big purple intro block stays only on
  the setup screen.
- **No more browser pop-ups** — every `alert()`, `confirm()` and
  `prompt()` is gone. Notices appear in the app, questions that need
  a yes/no (remove a member, leave, delete, start over) use an
  in-app confirm card, and copy buttons fall back to showing the
  code or link in plain words when the clipboard isn’t available.
- **No Firebase change needed for Phase 4** — no rule or config
  change; everything above works on the existing setup.

## What’s in v2 Phase 4 — Polish (second batch)

- **Edit and delete** — money entries, requests, goals and check-ins
  can now be edited and deleted, from where they are shown. The
  person who made it can change their own, and anyone who runs the
  circle (Admin / Adult) can remove someone else’s. Deleting asks
  first, in the in-app confirm card. Editing a money entry re-checks
  the split (percents must add to 100, exact amounts to the total)
  and the balances, summaries and CSV are worked out again without
  the deleted or changed entry. Old items made before this get a
  stable id when the circle is opened, so they can be edited too.
- **The summary wording is honest now** — it used to say emailed
  summaries come later, when no email is ever sent. It now says the
  summary lives in the app and nothing is sent by email: Daily shows
  you the last day, Weekly shows you the last 7 days. No email
  sending was built.
- **Photos and videos hidden until Storage is on** — Storage was
  skipped (Spark plan; it needs Blaze), so the composer no longer
  offers Picture or Video. It shows a plain note instead: photos and
  videos need Storage turned on — ask the Host to turn it on. Text
  posts work as usual, and the photo/video code is still there behind
  one flag (`STORAGE_ENABLED` in `app.js`) — flip it to true and
  publish `storage.rules` to bring them back.
- **Goals do more than +1** — a goal can have an optional unit
  (“5 of 10 walks”), an optional target date, and an optional target
  number. +1 now keeps a short undo history, so a small Undo button
  takes the last step back. Old goals without a unit or date show
  exactly as before.
- **No Firebase change needed for this batch either.**

## What’s in v2 Phase 4 — Dark mode

- **Dark mode** — the app follows your phone or computer’s setting
  by default (light or dark), so it matches the rest of your device.
  You can override it in the profile menu: Light, Dark, or “Follow
  system”. The choice is saved on this device only — it is a display
  preference, not circle data, so it never travels to the shared
  circle. It applies before the page first shows, so the screen
  never flashes light and then goes dark.
- **Same purple** — #8f2ec7 stays the main colour in both modes. In
  dark mode the warm cream background becomes a calm deep
  purple-grey, cards sit slightly lighter than the page, and text
  stays light and readable. The logo still looks right in both modes.
- **No Firebase change needed for this either.**

## What’s in v2 Phase 4 — Check-in map

- **A map on the Check-ins tab** — one pin per member, for their
  latest check-in that has a location, labelled with their name, the
  place, and the time. Older check-ins from the same member don’t
  get extra pins — only the latest. Check-ins without a location
  (old ones, and typed ones) stay in the list below the map as
  before.
- **“Use my location” is optional** — the check-in form has a “Use
  my location” button that asks the browser for your location (the
  browser asks permission itself). Typing a place still works
  exactly as before, with no location. If you say no, or it fails,
  the app just says so in plain words and lets you type the place.
  Nothing is tracked in the background, and there is no location
  history — a pin only moves when that person checks in again.
- **Your sharing choice is respected** — a member who turned off
  “Share location” does not appear on the map for other members.
  They can still see their own pin.
- **OpenStreetMap, not Google Maps** — the map is OpenStreetMap
  tiles through Leaflet (free, no API key, no billing account, no
  card on file). If the map can’t load (offline), the tab still
  works as a list and says so. In dark mode the map tiles are
  darkened to match, so there is no bright white box. Google Maps
  is a possible later swap — it would need a Google Cloud billing
  account and API key, which has not been agreed to.
- **No Firebase change needed for this either** — the location
  travels on the check-in itself (lat/lng next to the place and
  time), inside the circle document the existing rules already
  cover.

## What’s in v2 Phase 4 — Polls

- **Polls live in Chat, not on their own tab** — ask the circle a
  question from the “Create a post” composer: pick Poll (next to
  Text / Picture / Video), write the question and 2 to 6 options,
  and it posts to Chat as a poll post, where everyone votes inline.
- **One vote per person, changeable while open** — tap an option
  to vote, tap another to move your vote. Each option shows its
  vote count and percentage, who voted for it, and who has not
  voted yet. No secret ballots — votes are open, like a family
  circle.
- **Closing and deleting** — the person who asked, or anyone who
  runs the circle, can close a poll. Closing stops voting and
  marks the winner in plain words (“Most votes: …”). Closed polls
  stay visible in Chat below the open ones. Deleting a poll asks
  first in the app’s confirm card, and removes the poll post from
  Chat too.
- **Who can ask** — creating a poll uses the same permission as
  posting a request, so Child / Viewer is off by default unless
  the Host allows it. The Poll choice is hidden in the composer
  for anyone who can’t post one, so there is no dead button.
  Voting is open to every member, like replying in chat.
- **No Firebase change needed for this either** — polls travel in
  the circle document (a polls list, next to requests and chat),
  inside the existing rules. Old circles without polls just show
  no polls yet.

## What’s in v2 Phase 4 — Direct messages (simple, 1:1)

- **Private chats between two people** — group chat stays exactly
  as it is. On the Circle tab, each member who has joined has a
  **Message** button; the Chat tab also lists your direct-message
  conversations at the top, newest first. Pick someone to open a
  private thread with just the two of you.
- **Text only** — messages have timestamps, like group chat. No
  photos, no polls in DMs, no group DMs, no voice notes, and no
  read receipts in this version.
- **Unread counts** — a conversation shows how many messages you
  have not opened yet, and the Chat tab carries the total as a
  badge. Opening the thread clears it for you.
- **Private by design** — DM messages never appear in group chat,
  the Home activity feed, or anyone else’s view, and nothing about
  them is logged to the feed. If someone leaves or is removed,
  their threads are hidden from the other person — the messages
  are kept, just not shown.
- **Starting a thread** — in a strict group, only the people the
  Host picked (plus the Host) can start a new conversation. Anyone
  can still reply inside a thread that was started with them. The
  Message button is hidden when you can’t start one and there is
  no thread yet, so there is no dead button.
- **Deleting** — you can remove your own DM message, and anyone
  who runs the circle can remove any DM message or clear a whole
  conversation. Deleting asks first in the app’s confirm card, and
  removes the message for both people.
- **Turned off where it isn’t wanted** — DMs are a toggled feature,
  because not every organisation wants private chats:
  - *Whole circle (Host only):* “Allow direct messages in this
    circle” in Circle settings. Off hides the Message buttons and
    the direct-message list for everyone; existing conversations
    are hidden, not deleted, and come back if it is turned on
    again.
  - *One member (Host only):* “Allow direct messages” on a
    member’s row. A blocked member can’t start a DM and can’t be
    messaged; opening an existing thread with them shows a plain
    note that direct messages with them are turned off.
  - *Your own choice:* on your own row on the Circle tab, “Who can
    message me directly” — Everyone in the circle, or No one.
    Someone who chose No one can’t be messaged, and the Host
    cannot override that choice.
  - Out of the box, DMs are on for the circle, allowed for every
    member, and Everyone for every person — so it just works for
    families, and a Host narrows it only where needed.
- **No Firebase change needed for this either** — threads travel in
  the circle document (a dms list, next to chat and polls), inside
  the existing rules. Old circles without DMs just show “No direct
  messages yet”.

## What’s in v2 Phase 3 — Money, complete without banks

- **Who owes whom** — every expense names who paid, how much, what it was for, and who it was for. The Money tab shows live balances like “Alex owes Jordan $24”, or “Everyone is settled up” when nothing is owed. Balances update as soon as an expense is added or marked paid.
- **Settle up / mark paid** — tap **Settle up** next to a balance, enter how much was paid back, and mark it paid. Part payments are allowed — the balance drops by that amount. Both people see the same record, with the date it was paid back, under “Paid back”.
- **Fairer splits** — beyond an even split: by shares (e.g. Alex covers 2 shares, Jordan 1), by percent (e.g. 60 / 40), by exact amounts, and for a few people only — tick who the expense was for, not everyone.
- **Repeating expenses** — rent share, streaming, or a regular grocery run can repeat weekly or monthly. The record appears automatically on its date. It never charges anyone — it only adds the record so the balance stays current.
- **Summaries and export** — categories (groceries, transport, home, eating out, and more), a monthly total per category, a monthly summary per person (paid, owed, balance), and a **Download as a spreadsheet (CSV)** button for the whole money log, settlements, and current balances.
- **No banks, by design** — no bank accounts are connected, no card details are stored, and no money moves inside Circall. People pay each other however they already do; Circall only keeps the agreed record. The Money tab says so in plain words.
- **Old entries carry over** — expenses from v1 / Phase 2 (even split, no category) are kept and shown with the same balances: they are given the “Other” category and an even split over the circle’s members when the app first opens them. Nothing is wiped.
- **Who can add money** — adding money, repeating expenses, and marking paid follow the Host’s per-role permissions (on for Admin / Adult / Member, off for Child / Viewer by default; the Host can change it). If your role can’t do it, the app says so in plain words.
- **No rule change needed for Phase 3** — money entries, balances, and settlements live in the circle document, which the existing Firestore rules already cover, so there is nothing new to publish in the Console for this phase.

## What’s in v2 Phase 2 — Usable day to day

- **Invites by link and by code** — the people who run a circle can copy an invite link and send it by text, email, or any chat app. The person opens it, signs in with Google, and lands on the join screen for that circle. The 6-letter code still works too. A circle can be set to “Ask before someone new joins” — the person sends a request, and an Admin or Adult approves or declines it in the app. Links and codes can be reset by an Admin at any time.
- **What’s new** — a bell in the header shows what needs you: new requests, parts claimed or finished, chat messages, money entries, Stories, and join requests waiting for approval. You can mark all read, and mute one circle without leaving it.
- **Your summary** — on the Home tab, a summary of the last day or last 7 days, and a choice of how often you want one: just in the app, daily, weekly, or off. The summary lives in the app — nothing is sent by email. Daily shows you the last day, Weekly shows you the last 7 days.
- **Calendar-style availability** — set your usual week (Morning / Afternoon / Evening, Mon–Sun, Free / Busy / not set), plus one-off changes like a day off or a late shift. The circle view shows who’s free when at a glance. Requests can suggest a time when at least two members are free. Older typed availability notes are kept, under “Notes from before” — nothing was deleted.
- **Photo Stories** — Stories can include a photo as well as text. Photos are shrunk in the browser before they’re saved, must be under 5 MB, and are only seen by members of the circle. Admins/Adults can remove a Story.
- **Video Stories (tab cleanup)** — Stories can also include a short video clip: up to 60 seconds and 50 MB, posted through the same “Create a post” composer as text and photos. Videos are stored in Firebase Storage under `circles/{circleId}/videos/...`, only members can watch them, and Admins/Adults can remove them. The `storage.rules` file covers both photos and videos — republish it in the Console after this change (see “Photos and videos” below).
- **Separate Stories and Check-ins tabs, with a Create composer** — Stories has its own tab, right after Chat, and Check-ins has its own tab after that. The tab order is Home, Circle, Availability, Request Board, Chat, Stories, Check-ins, Money, Goals. There is no bare Story text box sitting on the page any more: posting a Story goes through a “Create a post” button (in the header, on the Stories tab, and on the Chat tab) that opens a composer where you pick Text, Picture, or Video first, then add your words and/or media. Existing text and photo Stories keep working, and video Stories play in the list and in the Home feed.
- **Finding things again** — search chat and requests by word, filter the Request Board by Open / Claimed / Done, filter money by person or month, and a Home activity feed that answers “what did I miss?” newest first.
- **Only the Host changes roles** — only the person who made the circle (the Host) can change someone else’s role or permission settings, or pass the circle on. Everyone can still change their own sharing choices (location / schedule / money) and their own display name. Admins and Adults/Leaders can still invite people, approve join requests, remove members, and remove chat messages and Stories — but they can no longer change roles.
- **Permissions the Host sets, per role** — chat and Stories are open to everyone in the circle, including children and viewers. For everything else — posting requests, adding money, posting check-ins, adding goals, setting availability — the Host switches each capability on or off per role in circle settings (Host-only). By default they’re on for Admin / Adult / Member and off for Child / Viewer; the Host can turn any of them on or off. Existing circles are migrated to those defaults. If your role can’t do something, the app says so in plain words and points you to the Host.
- **Strict groups** — a Host-only setting, “Only selected members can start new posts”, for circles where only a few people should start new chat messages or Stories. When it’s on, the Host picks who can start a new post (the Host can always post); everyone else can still reply to chat messages and react (like) to chat messages and Stories. Off by default.

## What’s in v2 Phase 1 — Trustworthy foundations

- **Roles that mean something** — Admin (Creator / Host), Adult / Leader,
  Member, and Child / Viewer. Only Admins and Adults/Leaders can invite,
  remove members, or remove chat messages and Stories. Only the Host —
  the person who made the circle — can change roles, edit circle
  settings, or change someone else’s sharing choices; everyone can
  change their own sharing choices. Chat and Stories are open to
  everyone, including Child / Viewer, and anyone can reply to a chat
  message or react (like) to a chat message or a Story. For the other
  things — posting requests, adding money, posting check-ins, adding
  goals, setting availability — the Host switches each capability on
  or off per role (on for Admin / Adult / Member, off for Child /
  Viewer by default). A Host-only “strict posting” setting can limit
  starting new chat messages and Stories to selected members, for
  strict groups; everyone can still reply and react then.
- **Members-only privacy** — only members of a circle can open it. Invite
  codes run out after 30 days and can be replaced by an Admin; the old
  code stops working.
- **Multiple circles** — a signed-in user can create or join more than
  one circle and switch between them at the top of the app. Each circle
  keeps its own members, Request Board, chat, Stories, money and goals.
- **Real profiles** — display name and photo from Google where available;
  you can edit your name for a circle without changing your Google account.
- **Remove, leave, pass it on** — Admins/Adults can remove a member
  (past messages, claims and money stay with their name); anyone can
  leave; an Admin who wants to leave must first pass the circle to
  another Adult/Leader, so a circle is never left without someone
  running it. Only an Admin can delete a shared circle.
- **Home tab** — an at-a-glance view: open request parts, money spent,
  members, goals, and the latest activity.
- The tabs are: Home, Circle, Availability, Request Board, Chat,
  Stories, Check-ins, Money, Goals. Stories and Check-ins are
  separate tabs (Stories sits next to Chat); Stories are posted
  through the “Create a post” composer, not a text box on the page.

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
- It is a **webapp** (not an app-store app, on purpose). If you do
  **not** sign in, each visitor starts with their own empty circle,
  saved only in their own browser.
- If you **do** sign in with Google and create or join a **shared**
  circle, that circle lives in Firestore and everyone who joins it
  with the invite code sees the same members, Request Board, chat and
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
live invite code. Only the Host (the circle's `ownerUid`) can change
who owns the circle or who is an Admin; other role changes (for
example, Adult to Member) and the finer role limits (for example, a
viewer adding a money entry) are enforced in the app code, not in the
rules. Read the trade-off note at the top of `firestore.rules` before
calling this production-secure — joining needs a live code.

**How sharing works, in plain terms:**

1. Sign in with Google.
2. On the setup screen, fill in the circle name, kind and your name,
   then tap **Create a shared circle**. You get a 6-character invite
   code and an invite link — share either with your people.
3. They open the link (or the same webapp link and enter the code),
   sign in with Google, and join. If the circle is set to ask first,
   they send a request instead, and someone who runs the circle
   approves it in the app.
4. From then on, everyone in that circle sees the same thing, live.
   The header shows **Shared** and the invite code, with Copy buttons
   for the code and the link.
5. Already have a local-only circle? Open it, sign in, and tap
   **Share this circle** in the header. It uploads that circle to
   Firestore and switches you to shared mode.
6. If you are not signed in, or Firestore is not set up yet, the app
   falls back to **On this device only** (localStorage) and says so
   in the header.

**Photos and videos (Phase 2 + tab cleanup) — set up Storage once, in the Console:**

1. In Firebase Console, go to **Build → Storage** and click
   **Get started** if Storage isn’t set up yet.
2. Open the **Rules** tab, paste the contents of `storage.rules`
   from this folder, and click **Publish**. (Start in test mode if
   it asks, then replace the rules with this file — test-mode rules
   are open to anyone, so don’t leave them in place.) **Republish
   after the tab cleanup** — the rules changed: photo and video paths
   are now matched properly (`stories/...` and `videos/...` under
   each circle), and videos are allowed.
3. Photos are stored under `circles/{circleId}/stories/...`, videos
   under `circles/{circleId}/videos/...`; only members of that
   circle can read or upload them, and only the people who run the
   circle can delete them. Photo uploads must be images under 5 MB;
   video uploads must be videos under 50 MB and under 60 seconds.
   If a photo or video can’t be saved, the Story is still posted as
   text.

No sample data is seeded — every circle starts empty.

## Project layout

```text
index.html      — the page: setup screen, tabs, and all the forms
styles.css      — all the styling, no framework
app.js          — all the logic: create/join/share circles, members,
                  Request Board, chat, check-ins, Stories, money, goals;
                  shared circles in Firestore, local-only circles in
                  localStorage under the key "circall-webapp-v1"
firestore.rules — Firestore security rules (members-only; see the
                  comments in the file before real family use)
storage.rules   — Storage security rules for photo Stories
                  (members-only; publish in Console > Storage > Rules)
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
- **v2 Phase 2 — Usable day to day:** invite links (`?invite=CODE`)
  plus the 6-letter code, with an optional “ask before someone new
  joins” setting and in-app approve/decline; in-app “What’s new”
  notifications from a per-circle activity log (newest 60), per-circle
  mute, and an in-app daily/weekly summary (a preference only — no
  scheduled email is sent yet); calendar-style availability (usual
  weekly pattern + one-off exceptions, old typed notes kept);
  photo Stories in Firebase Storage (shrunk in the browser, images
  under 5 MB, members-only); search/filter for requests, chat and money;
  a Home activity feed that answers “what did I miss?”. The header
  is minimal — circle name, Shared badge, bell, and an avatar menu
  (profile, sign out, leave, change circle, invite code + Share).
  Republish `firestore.rules` after any change (Console Rules tab,
  or `firebase deploy --only firestore:rules`), and publish
  `storage.rules` the same way under **Build → Storage → Rules**
  after enabling Storage. Join requests are the only write a
  non-member can make besides a self-join: they may add exactly one
  entry to `joinRequests` while the invite code is live (see the
  comments in `firestore.rules`). The activity log, availability
  patterns, and join requests live in the circle document; the
  “seen” and mute state and the summary preference live on the
  device (`circall-webapp-seen-v1`, `circall-webapp-muted-v1`,
  `circall-webapp-digest-v1`).
- **Permissions rework (after the tab cleanup) — communications
  open to all, the rest Host-controlled:** chat and Stories are open
  to every role, including Child / Viewer — the old Phase 1 settings
  “Children and viewers can post Stories” and “Children and viewers
  can set their own availability” are gone (migration in
  `migrateState()` / `normalizeSettings()` deletes them and fills in
  the new shape). `state.settings` now holds `rolePermissions`
  (per role × capability: `requests`, `money`, `checkins`, `goals`,
  `availability`; on for Admin / Adult / Member, off for Viewer by
  default), `strictPosting` (off by default) and `strictPosters`
  (member ids the Host picked; the Host is always allowed to start
  posts). `can()` in `app.js` enforces it: `can("chat")` /
  `can("story")` allow everyone unless strict posting is on and the
  person isn't picked; `can("reply")` / `can("react")` /
  `can("participate")` (claiming a request part, marking a goal's
  progress) allow every member; `can("requests" | "money" |
  "checkins" | "goals" | "availability")` read the per-role toggles.
  The Host-only Permissions grid and strict-posting controls live in
  circle settings (`#permGrid`, `#settingStrict`,
  `#strictPostersList`, rendered in `renderMembers()`); non-Hosts
  never see them. Chat messages can be replied to (a Reply button
  sets `chatReplyTo`, shown in `#chatReplyBar`; the reply is stored
  as `replyTo: { who, text }` on the message) and liked, and Stories
  can be liked (`likes` arrays of account ids / local names on
  messages and Stories). Blocked actions show a plain-language note
  naming the Host. The Firestore rules cannot express per-role or
  per-person limits (the `members` list can't be compared person by
  person in rules), so those limits are enforced in the app code
  only — see the comment in `firestore.rules`; no rule logic
  changed, so no rule republish is needed for this rework.
- **Tab cleanup — Stories & Check-ins split, Create composer:**
  tab order is Home, Circle, Availability, Request Board, Chat,
  Stories, Check-ins, Money, Goals. The old combined
  “Check-ins & Stories” tab and the always-visible Story text form
  are gone: Check-ins render from `renderCheckins()`, Stories from
  `renderStories()`, and posting a Story goes only through the
  `composerOverlay` (`openComposer()` / `setComposerType()`), reached
  from the header “Create a post” button or the buttons on the
  Stories and Chat tabs. The composer offers Text / Picture / Video;
  the text box is always there (a few words, optional next to media).
  A Story stores `mediaType` plus `photoURL`/`photoPath` or
  `videoURL`/`videoPath`; old Stories without `mediaType` still
  render (photo if `photoURL` is set, otherwise text). Videos are
  capped at 60 seconds (checked from the file’s details in the
  browser) and 50 MB, stored at
  `circles/{circleId}/videos/{storyId}.{mp4|webm|mov|m4v}`; local-only
  circles keep a video on the device only if it is under 8 MB.
  `storage.rules` now matches the real paths
  (`circles/{id}/stories/{file}` and `circles/{id}/videos/{file}`)
  — the old single-segment photo rule did not match the `stories/`
  subfolder, so republish `storage.rules` in the Console after this
  change. No Firestore rule change was needed for the tab cleanup.
- **Membership lost-update fix (December live test):** the 5th
  member of a circle could see everything but could not post
  anything, and their “joined the circle” post never appeared.
  Corrected diagnosis: the member entry survived, but a stale
  whole-document save from another phone overwrote `members` with
  a copy from before the join and stripped the account link (`uid`)
  out of the entry. Without a `uid`, the entry is pending again,
  `myMember()` cannot match the signed-in account, and `can()`
  refuses everything — while the live-invite rule still lets the
  person read the circle. The fix, in `app.js`:
  - Every membership change (join, approve/decline, remove, leave,
    role change, transfer, sharing toggle, DM toggles, profile-name
    and photo sync) goes through `runMembershipChange()`, a
    Firestore transaction that reads the server’s copy, applies the
    change to THAT copy, and writes back only the membership
    fields. Two simultaneous joins both stick; a stale client can
    never wipe or unlink a member.
  - Routine saves (`saveSharedNow()` → `toFirestoreDocUpdate()`)
    never write `members`, `memberUids`, `adminUids`,
    `joinRequests`, owner/invite fields, or `activity` — only
    content. Creating/sharing a brand-new circle still uses the
    full `toFirestoreDoc()`.
  - Joining (or being approved) LINKS a pending typed-name entry
    with the same name instead of making a second entry
    (`pendingEntryForName()` — exactly one match, or it joins
    fresh). New member ids come from the member list the
    transaction just read (`nextMemberId()`), not the shared
    `nextId` counter, so two simultaneous joins never share an id.
  - Repair for circles already broken:
    `tryLinkMyPendingEntry()` runs when the circle is opened and
    on every snapshot while the signed-in person has no member
    entry — where exactly one pending entry matches their name, it
    links the entry to their account atomically, with no Host
    action. Ambiguous (two entries, same name) or no match: it
    does nothing, and the Host removing the broken entry plus a
    fresh rejoin works cleanly. `openCircle()` also lets a
    name-matched pending entry in, so the repair can run. Limit:
    like joining itself, the link is a self-join under the rules,
    so it needs a live invite code — if the code has run out, the
    Host must share a fresh code first.
  - The “joined” post is written in the SAME transaction as the
    join (`activityWith()`), as are the approve/decline/remove/
    pass-on notes — logging one afterwards and saving it 400 ms
    later used to lose it, because the snapshot echo of the
    membership change arrived first and replaced local state
    wholesale. Other activity entries are appended immediately
    with `FieldValue.arrayUnion` in `logActivity()` instead of
    riding the debounced save, for the same reason. The server
    activity list is trimmed to 60 whenever a membership
    transaction runs; the app keeps the latest 100 locally.
  - More generally, the snapshot handler flushes any pending
    debounced save BEFORE applying an incoming snapshot, so a
    local edit made just before a remote update lands is written
    out first instead of being discarded with the old state.
  - No `firestore.rules` logic change was needed: a self-join
    (join, approve-link, repair) already fits `isSelfJoin()`, and
    member membership writes fit the member rule. No rule
    republish is needed for this fix. Still whole-document /
    last-writer-wins for CONTENT (chat, Stories, money, etc.) —
    only membership and activity are atomic; two people editing
    the same content at the same moment can still overwrite each
    other, as before. Verified with a DOM-stub race test
    (`/tmp/test-membership-race.js`, 40 checks: stale save after a
    5th join, simultaneous joins with a forced retry, ask-to-join
    approve, pending-entry linking, uid-strip prevention, repair
    on re-attach and via `openCircle`, ambiguous repair linking
    nothing, exactly-one “joined” post).
- **v1 → v2 migration:** on first load, a v1 circle is migrated in
  place — the creator becomes Admin, signed-in members keep access,
  typed names with no Google account become “not yet joined” entries
  an Admin can invite or remove, and existing requests, chat, Stories,
  money and goals are kept. Migration writes back only when someone
  who runs the circle loads the circle; otherwise the migrated shape
  is kept in memory and the stored document is left alone.
- **Multiple circles:** the circles this browser knows are stored
  locally under `circall-webapp-circles-v1` (a list of document ids,
  names and kinds) for the switcher; the circle currently open is
  under `circall-webapp-shared-v1`.

- **v2 Phase 3 — Money, complete without banks:** money entries now
  carry `category`, `split` (`{ type: "even" | "shares" | "percent" |
  "exact", for: [names], detail: { name: number } }`) and a computed
  `owedBy` map (`{ name: amount }`); balances are derived in
  `moneyBalances()` from entries minus `moneySettlements` (`{ id,
  from, to, amount, at }`), so no separate balance is stored and
  both sides always agree. Repeating expenses live in
  `moneyRecurring` (`{ what, amount, paidBy, category, frequency:
  "weekly" | "monthly", nextDate: "YYYY-MM-DD", active, split }`);
  `postDueRecurring()` posts due ones (advancing `nextDate` each
  time, capped at 53 posts per call) and runs at the top of
  `renderMoney()`. Old entries are migrated in `migrateState()` via
  `normalizeMoneyEntry()` (category "Other", even split over the
  circle's members). All three lists travel in the circle document
  (`toFirestoreDoc` / `fromFirestoreDoc`), so shared circles sync
  them the same way as the rest of the circle and local-only circles
  keep them in localStorage — no Firestore rule change was needed.
  Adding money, repeating expenses, and marking paid are gated by
  `can("money")` (the Host's per-role `money` permission). CSV
  export is `buildMoneyCsv()` (pure) + `downloadMoneyCsv()` (Blob
  download, guarded when Blob is unavailable). The Request Board
  badge (`#helpBadge`) is hidden when there are 0 unclaimed parts
  (`badge.hidden = !n` in `renderHelp()`), and shows the count
  otherwise.

- **v2 Phase 4 — Polish (first batch):** check-ins now store `at`
  (a timestamp; migration in `migrateState()` gives old check-ins
  the time they were brought up to date), new chat messages store
  `at` and render it via `formatWhen()`, Stories render their stored
  `at`. “Paid by?” is a `<select>` (`#moneyWho`, `#recWho`) filled
  from the circle’s members in `renderMoney()`. Sharing is enforced
  by `memberShares()` / `canSeeMember()` / `visibleMoneyEntries()` /
  `activityVisible()` — availability, check-ins, money (log,
  balances, summaries, settlements, recurring, CSV, Home totals)
  and the activity feed all filter to what the viewer may see, with
  a plain “isn’t sharing …” note in place of hidden entries; data
  is never deleted. Copy code / Copy link / Share are hidden in
  `updateModeUI()` until the circle is shared. A tap on Create /
  Join / Share while signed out is saved under
  `circall-webapp-pending-v1` (`savePendingAction()` /
  `resumePendingAction()`, run from `onAuthStateChanged`) and
  carried on after sign-in. Logo files are `logo-192.png`,
  `logo-512.png`, `logo-icon.png`, `logo-full.png` (logo 2, refined);
  the in-app header is compact via `body.in-app` in `showScreen()`.
  `showConfirm()` (in-app card, `#confirmOverlay`) and `copyText()`
  replace every `alert()` / `confirm()` / `prompt()` — grep finds
  no live calls left. No Firebase rule or config change.

- **v2 Phase 4 — Polish (second batch):** edit/delete for money,
  requests, goals and check-ins via one in-app edit card
  (`#editOverlay`, `openEdit()` / `applyEdit()` / `deleteItem()`,
  permission via `canEditItem()` — the maker, or someone who runs
  the circle). Old items get stable ids in `migrateState()`; goals
  also gain `unit`, `dueDate`, `who` and `undoStack` there, requests
  gain `by`. Goal +1 pushes the old value onto `undoStack` (capped
  at 10); Undo pops it. The digest now says the summary lives in
  the app and nothing is sent by email. Photo/video composer
  choices are hidden while `STORAGE_ENABLED` is false
  (`updateComposerMedia()`); the upload code is untouched. No
  Firebase rule or config change.

- **v2 Phase 4 — Check-in map:** Leaflet 1.9.4 from the public CDN
  (`leaflet.css` in `<head>`, `leaflet.js` with `defer` before
  `app.js`) with OpenStreetMap tiles — no API key, no billing.
  `mapPins()` in `app.js` returns the latest check-in per member
  with valid `lat`/`lng` (`validCoords()` checks the ranges) that
  the viewer may see (`canSeeMember(owner, "location")`, so a
  member who turned off Share location is not pinned for others
  but still sees their own). `renderCheckinMap()` (called from
  `renderCheckins()`) creates the map lazily, refreshes markers on
  every render, fits the view to the pins (zoom 13 for one pin),
  and removes the map + shows a plain note when Leaflet is
  unavailable or there are no pins. `refreshCheckinMap()` runs
  when the Check-ins tab opens (the map has no size while hidden)
  and on window `load` (Leaflet loads deferred, after `app.js`).
  “Use my location” (`#checkinLocBtn`) uses
  `navigator.geolocation.getCurrentPosition` once, on tap only;
  a decline / failure / missing API shows a plain notice and the
  typed place still works; the coords are kept only in
  `pendingCheckinLoc` until the check-in is posted, then stored as
  `lat`/`lng` on that check-in (only added when present, so old
  and typed check-ins keep working and no `undefined` fields are
  written). Editing a check-in changes the place text only — the
  pin stays where it was. Dark mode darkens the tiles via a CSS
  filter on `.leaflet-tile-pane` under `html[data-theme="dark"]`
  (`.checkin-map` in `styles.css`, 280px high, 240px on phones).
  No Firebase rule or config change; Google Maps was deliberately
  not wired in (billing account + API key not agreed).

- **v2 Phase 4 — Polls:** no dedicated Polls tab, per LaMarion's
  design change — polls are created in the "Create a post"
  composer (Poll choice next to Text / Picture / Video, `#composerPollWrap`
  with question + 2–6 option rows) and posted to Chat as a message
  with `pollId`; `renderChat()` renders the poll inline via
  `pollCardHtml()`. Polls live in `state.polls` (id, question, by,
  at, closed, options with `votes` voter keys — same keys as likes);
  `createPoll()` / `voteInPoll()` / `closePoll()` are the entry
  points (one vote per member, changeable while open; voting keys
  off the voter's member record so non-voters are worked out the
  same way). Creating uses `can("requests")`; the Poll chip is
  hidden when that is off (`updateComposerMedia()`), and
  `setComposerType("poll")` falls back to Text with a plain notice.
  Deleting a poll (`deleteItem("poll")`) removes its Chat post too,
  and removing a poll post removes its poll. Polls appear in the
  activity feed ("New poll: …"). No Firebase change.

- **v2 Phase 4 — Direct messages (simple 1:1):** one thread per
  pair of members in `state.dms` (id, `members: [memberId,
  memberId]` sorted, `messages: [{ id, by, byId, text, at }]`),
  plus `state.dmRead` (`{ [readerKey]: { [threadId]: ts } }`) for
  unread counts. `openDm(otherId)` finds or creates the thread
  (strict groups: `canStartDm()` gates starting only; replying in
  an existing thread is always open), `sendDm()` posts text only
  and logs nothing to the activity feed, `deleteDmMessage()` lets
  the sender or a manager remove one message for both people,
  `clearDmThread()` lets a manager clear a thread's messages.
  `myDmThreads()` shows only threads where both people are still
  joined members — removed members' threads are hidden, never
  deleted. `renderDms()` draws the list (newest first, with unread
  badges) and the open thread on the Chat tab, and updates the
  `#dmBadge` count on the Chat tab button; the Circle tab gets a
  Message / Open chat button per joined member in `renderMembers()`.
  Toggles: `settings.allowDMs` (Host, circle level — off hides the
  `#dmSection` and Message buttons, threads kept and restored),
  `member.dmAllowed` (Host, per member — set from the checkbox on
  their row), `member.dmForMe` ("everyone" / "none", each member's
  own choice on their own row — the Host sees the choice as plain
  text and cannot change it); `dmAllowedWith(other)` requires all
  three for both people before a thread shows or a message sends,
  and a thread that is off shows a plain note instead. Defaults:
  on / allowed / everyone, filled in by `normalizeSettings()` and
  `migrateState()`. No Firebase change.

## What’s NOT done yet

- Real scheduled email summaries (Phase 2) — the summary choice and
  the in-app summary are built, but no email is actually sent; that
  needs a scheduled backend step (a later addition, not a Cloud
  Functions setup in this version).
- Phone push notifications (Phase 4) — “What’s new” is in-app only.
- Money balances and settle-up (Phase 3) — built: balances, settle-up
  with part payments, fairer splits, repeating expenses, summaries
  and CSV export, all without banks.
- Google Calendar sync, installable app, and offline reading
  (Phase 4) — not built yet.
- No mobile app — this is a webapp on purpose, before any app work.
- Live two-person test — done 2026-11-30: two real signed-in
  people (one computer, one phone, different Google accounts and
  roles) joined and saw each other's live updates. Photo Stories
  still untested — Storage is skipped, so photo/video upload is
  not available.
