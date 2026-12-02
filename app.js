// Circall — webapp v2 Phase 4: polish (Phases 1–3 kept)
// --------------------------------------------------------
// - There is NO sample family and NO pre-filled data. The app starts
//   empty. On first load you create your own circle, then add your
//   own members, help requests, chat, check-ins, money, and goals.
// - If you sign in with Google and create / join a SHARED circle, the
//   circle lives in Firestore (collection "circles", one document per
//   circle) and everyone who joins it sees the same thing, live.
// - If you are not signed in, or Firestore is not set up / not
//   reachable, the app falls back to saving only in this browser, in
//   localStorage. The header always says which mode you are in:
//   "Shared" or "On this device only".
// - Roles are real in v2: Admin, Adult/Leader, Member, Child/Viewer.
//   What you can do depends on your role in that circle, and the
//   sharing rules check membership on every read and write.
//   (Technical detail lives in README.md, not on the screens.)
// - Google login is Firebase Authentication. See AUTH_CONFIG below.

// --- Google login: Firebase Authentication ---
// Firebase web config for project "a7---circall". This is the public
// web config (not a private key) — it is meant to live in client code.
const firebaseConfig = {
  apiKey: "AIzaSyCJHsJIk4jnIVr8HuxlckpCBqsT-VKlHVI",
  authDomain: "a7---circall.firebaseapp.com",
  projectId: "a7---circall",
  storageBucket: "a7---circall.firebasestorage.app",
  messagingSenderId: "249001053828",
  appId: "1:249001053828:web:94b4994aade0ce5b447cd1",
  measurementId: "G-TGN474ZGE6"
};
const AUTH_CONFIG = {
  authProvider: "firebase",
  enabled: true
};

let currentUser = null; // Firebase user, when signed in with Google

// --- Roles (canonical levels; labels change to fit the circle kind) ---
// admin: Creator (family) / Host (group) — runs the circle
// adult: Adult / Leader / Supervisor — can invite, remove, change roles
// member: Member — can post, claim, chat, add money
// viewer: Child / Viewer — chat and Stories are open to everyone,
//   including viewers. For the other things (requests, money,
//   check-ins, goals, availability) what a viewer — or any role —
//   can do is set by the Host, per role, in circle settings.
//   Chat and Stories can also be limited by the Host with the
//   "only selected members can start new posts" setting, for
//   strict groups; everyone can still reply and react then.
const ROLE_LEVEL = { admin: 3, adult: 2, member: 1, viewer: 0 };
const INVITE_CODE_DAYS = 30;

function roleLabel(role, kind) {
  const family = kind === "Family";
  if (role === "admin") return family ? "Creator" : "Host";
  if (role === "adult") return family ? "Adult" : "Leader";
  if (role === "member") return "Member";
  return family ? "Child" : "Viewer";
}

// Old v1 role words -> canonical level (used when migrating v1 circles).
function mapLegacyRole(r) {
  const v = String(r || "").toLowerCase();
  if (v === "admin" || v === "creator") return "admin";
  if (v === "adult" || v === "leader" || v === "supervisor" || v === "host") return "adult";
  if (v === "child" || v === "viewer") return "viewer";
  return "member";
}

// --- Firestore (shared circles) ---
let db = null;
let storage = null;
let sharedMode = false;
let circleDocId = null;
let circleUnsubscribe = null;
let applyingRemote = false; // true while applying a snapshot, so we don't echo it back
let saveTimer = null;

function initFirestore() {
  try {
    if (typeof firebase === "undefined" || !firebase.firestore) return null;
    db = firebase.firestore();
    return db;
  } catch (e) { db = null; return null; }
}

// --- Photo storage (photo Stories, Phase 2) ---
function initStorage() {
  try {
    if (typeof firebase === "undefined" || !firebase.storage) return null;
    storage = firebase.storage();
    return storage;
  } catch (e) { storage = null; return null; }
}

// --- Photo/video Storage: OFF for now ---
// LaMarion chose "Skip Storage for now" (2026-11-30): the project is
// on the Firebase Spark plan, and Cloud Storage needs the Blaze
// pay-as-you-go plan. While this flag is false, Picture and Video
// are hidden in the composer, so nobody taps a button that silently
// fails and posts text-only by surprise. Flip this one flag to true
// (and publish storage.rules in the Console) to bring them back —
// the upload code below stays exactly as it is.
const STORAGE_ENABLED = false;
function storageAvailable() {
  return STORAGE_ENABLED && typeof firebase !== "undefined" && !!firebase.storage;
}

// --- Dark mode ---
// Colour mode is a device/display preference, not circle data, so it
// lives only in this browser's localStorage and never in the shared
// circle document. "system" (the default) follows the phone or
// computer's setting; Light and Dark override it on this device.
const THEME_KEY = "circall-theme-v1"; // "system" | "light" | "dark"
function getThemeChoice() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch (e) { return "system"; }
}
function systemPrefersDark() {
  try {
    return typeof window !== "undefined" && window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch (e) { return false; }
}
function resolveTheme(choice) {
  if (choice === "dark") return "dark";
  if (choice === "light") return "light";
  return systemPrefersDark() ? "dark" : "light";
}
function applyTheme(choice) {
  const chosen = choice || getThemeChoice();
  const mode = resolveTheme(chosen);
  const root = document && document.documentElement;
  if (root && root.setAttribute) root.setAttribute("data-theme", mode);
  const meta = document && document.querySelector ?
    document.querySelector('meta[name="theme-color"]') : null;
  if (meta && meta.setAttribute) meta.setAttribute("content", mode === "dark" ? "#17121d" : "#8f2ec7");
  const sel = document.getElementById("themeSelect");
  if (sel) sel.value = chosen;
  return mode;
}
function setThemeChoice(choice) {
  const v = choice === "light" || choice === "dark" ? choice : "system";
  try { localStorage.setItem(THEME_KEY, v); } catch (e) { /* ignore */ }
  applyTheme(v);
}
// When the choice is "Follow system" and the phone/computer switches
// between light and dark, follow it without a reload.
try {
  const mq = (typeof window !== "undefined" && window.matchMedia) ?
    window.matchMedia("(prefers-color-scheme: dark)") : null;
  if (mq) {
    const onSystemThemeChange = function () { if (getThemeChoice() === "system") applyTheme("system"); };
    if (mq.addEventListener) mq.addEventListener("change", onSystemThemeChange);
    else if (mq.addListener) mq.addListener(onSystemThemeChange);
  }
} catch (e) { /* older browser: the choice still works, just not live */ }

function initAuth() {
  try {
    if (typeof firebase === "undefined" || !firebase.apps || !firebase.apps.length) {
      if (typeof firebase !== "undefined") firebase.initializeApp(firebaseConfig);
      else return; // SDK did not load (offline / file://) — local profile still works
    }
    initFirestore();
    initStorage();
    firebase.auth().onAuthStateChanged(function (user) {
      currentUser = user || null;
      updateAuthUI();
      renderMyCircles();
      // If we signed in and this browser already knew shared circles,
      // re-attach to the most recent one so live updates resume.
      // If the person tapped Create / Join / Share before signing in,
      // carry that on now instead of making them tap again.
      if (currentUser) {
        if (!resumePendingAction()) {
          if (!sharedMode) tryReattachShared();
          else { syncMyRole(); tryLinkMyPendingEntry(); }
        }
      }
    });
  } catch (e) { /* stay on local profile if Firebase cannot start */ }
}

// Plain-language notice shown in the app header (never a raw error).
let noticeTimer = null;
function showNotice(msg) {
  const el = document.getElementById("notice");
  const setupEl = document.getElementById("setupNotice");
  if (!el && !setupEl) { if (msg) console.warn("Circall notice:", msg); return; }
  [el, setupEl].forEach(function (n) {
    if (!n) return;
    if (!msg) { n.hidden = true; n.textContent = ""; return; }
    n.hidden = false;
    n.textContent = msg;
  });
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(function () {
    if (el) el.hidden = true;
    if (setupEl) setupEl.hidden = true;
  }, 8000);
}

// --- In-app confirm card (replaces the browser's confirm pop-up) ---
// Shows a card with the question and Yes / Cancel buttons, and runs
// onYes only when the person taps Yes. Never a browser pop-up.
let confirmCallback = null;
function showConfirm(message, onYes, yesLabel) {
  const ov = document.getElementById("confirmOverlay");
  const textEl = document.getElementById("confirmText");
  const yesBtn = document.getElementById("confirmYesBtn");
  const noBtn = document.getElementById("confirmNoBtn");
  if (!ov || !textEl || !yesBtn || !noBtn) return; // no card available: do nothing, never act unconfirmed
  textEl.textContent = message;
  yesBtn.textContent = yesLabel || "Yes";
  confirmCallback = onYes || null;
  ov.hidden = false;
  yesBtn.onclick = function () {
    ov.hidden = true;
    const cb = confirmCallback; confirmCallback = null;
    if (cb) cb();
  };
  noBtn.onclick = function () { ov.hidden = true; confirmCallback = null; };
  if (yesBtn.focus) yesBtn.focus();
}
function closeConfirm() {
  const ov = document.getElementById("confirmOverlay");
  if (ov) ov.hidden = true;
  confirmCallback = null;
}

// --- Copy text, with a plain-language fallback (no browser pop-up) ---
// Tries the clipboard, then the older copy way; if neither works it
// says so and shows the text, so the person can copy it by hand.
function copyWithExecCommand(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return !!ok;
  } catch (e) { return false; }
}
function copyText(text, done) {
  function finish(ok) { if (done) done(!!ok); }
  if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () { finish(true); }, function () {
      finish(copyWithExecCommand(text));
    });
  } else {
    finish(copyWithExecCommand(text));
  }
}

// Short date/time for chat messages, Stories and check-ins,
// e.g. "Nov 30, 2:15 PM". Empty when there is no time stored.
function formatWhen(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function updateAuthUI() {
  const btn = document.getElementById("googleBtn");
  const outBtn = document.getElementById("signOutBtn");
  const status = document.getElementById("authStatus");
  const photo = document.getElementById("profilePhoto");
  const initEl = document.getElementById("menuAvatarInitials");
  const menuName = document.getElementById("menuName");
  if (!btn) return;
  if (currentUser) {
    btn.hidden = true;
    if (outBtn) outBtn.hidden = false;
    if (status) status.textContent = "Signed in with Google as " + (currentUser.email || currentUser.displayName || "");
    if (photo) {
      if (currentUser.photoURL) { photo.src = currentUser.photoURL; photo.hidden = false; }
      else photo.hidden = true;
    }
    if (initEl) {
      if (currentUser.photoURL) initEl.hidden = true;
      else { initEl.hidden = false; initEl.textContent = initials(currentUser.displayName || "?"); }
    }
    if (menuName) menuName.textContent = myDisplayName() || currentUser.displayName || "";
    if (pendingInviteCode) {
      const banner = document.getElementById("inviteBanner");
      if (banner) { banner.hidden = false; banner.textContent = "You've been invited to join a circle — enter your name below and tap “Join a shared circle”."; }
    }
    const setupName = document.getElementById("setupYourName");
    if (setupName && !setupName.value && currentUser.displayName) setupName.value = currentUser.displayName;
    if (!state.you && currentUser.displayName) state.you = currentUser.displayName;
  } else {
    btn.hidden = false;
    if (outBtn) outBtn.hidden = true;
    if (status) status.textContent = "Not signed in — sign in with Google to share your circle";
    if (photo) photo.hidden = true;
    if (initEl) { initEl.hidden = false; initEl.textContent = "?"; }
    if (menuName) menuName.textContent = "Guest";
  }
  updateRoleBadge();
}

function signInWithGoogle() {
  if (typeof firebase === "undefined" || !firebase.auth) {
    showNotice("Google sign-in couldn't load. Check your connection and try again.");
    return;
  }
  const provider = new firebase.auth.GoogleAuthProvider();
  firebase.auth().signInWithPopup(provider).catch(function (err) {
    console.error("Google sign-in failed:", err);
    showNotice("Google sign-in didn't work. Please try again.");
  });
}

function signOutGoogle() {
  if (typeof firebase !== "undefined" && firebase.auth) firebase.auth().signOut();
}

const STORAGE_KEY = "circall-webapp-v1";
// Which Firestore circles this browser knows, if any (for the switcher).
const CIRCLES_KEY = "circall-webapp-circles-v1";
// Which Firestore circle this browser is attached to, if any.
const SHARED_KEY = "circall-webapp-shared-v1";
// What the person tapped before signing in (create / join / share),
// so it can carry on after Google sign-in instead of asking again.
const PENDING_KEY = "circall-webapp-pending-v1";
function savePendingAction(a) {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify(a)); } catch (e) { /* ignore */ }
}
function takePendingAction() {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    localStorage.removeItem(PENDING_KEY);
    return JSON.parse(raw);
  } catch (e) { return null; }
}
function resumePendingAction() {
  const p = takePendingAction();
  if (!p) return false;
  if (p.action === "createShared") {
    const n = document.getElementById("setupCircleName");
    if (n && p.circleName) n.value = p.circleName;
    const k = document.getElementById("setupKind");
    if (k && p.kind) k.value = p.kind;
    const y = document.getElementById("setupYourName");
    if (y && p.yourName) y.value = p.yourName;
    createSharedCircle();
  } else if (p.action === "join") {
    joinSharedCircle(p.code, p.name);
  } else if (p.action === "shareLocal") {
    shareLocalCircle();
  } else return false;
  return true;
}

// --- Empty first-run state. Nothing is seeded. ---
// --- Permissions: what each role can do (Host-controlled) ---
// Communications (chat and Stories) are open to ALL roles, including
// Child / Viewer. The other capabilities are per-role toggles the
// Host sets in circle settings: on for Admin / Adult / Member and
// off for Child / Viewer by default. The Host can turn any of them
// on or off, per role.
const PERM_CAPS = [
  ["requests", "Post requests"],
  ["money", "Add money"],
  ["checkins", "Post check-ins"],
  ["goals", "Add goals"],
  ["availability", "Set availability"]
];
const PERM_ROLES = ["admin", "adult", "member", "viewer"];
function defaultRolePermissions() {
  const perms = {};
  PERM_ROLES.forEach(function (role) {
    const on = role !== "viewer";
    perms[role] = {};
    PERM_CAPS.forEach(function (c) { perms[role][c[0]] = on; });
  });
  return perms;
}
function defaultSettings() {
  return {
    requireApproval: false,
    rolePermissions: defaultRolePermissions(),
    strictPosting: false,   // only selected members can start new posts
    strictPosters: [],      // member ids the Host picked (Host always allowed)
    allowDMs: true          // direct messages on for the whole circle (Host can turn off)
  };
}
// Fill in any missing permission settings (existing circles) without
// changing the ones the Host already set.
function normalizeSettings(s) {
  if (!s.settings || typeof s.settings !== "object") { s.settings = defaultSettings(); return true; }
  let changed = false;
  // The old Phase 1 settings ("children can post Stories / set
  // availability") are gone — communications are open to everyone now,
  // and availability is one of the per-role toggles below.
  if ("childCanPostStories" in s.settings) { delete s.settings.childCanPostStories; changed = true; }
  if ("childCanSetAvailability" in s.settings) { delete s.settings.childCanSetAvailability; changed = true; }
  if (s.settings.requireApproval === undefined) { s.settings.requireApproval = false; changed = true; }
  if (!s.settings.rolePermissions || typeof s.settings.rolePermissions !== "object") {
    s.settings.rolePermissions = defaultRolePermissions(); changed = true;
  } else {
    PERM_ROLES.forEach(function (role) {
      if (!s.settings.rolePermissions[role] || typeof s.settings.rolePermissions[role] !== "object") {
        s.settings.rolePermissions[role] = {};
        PERM_CAPS.forEach(function (c) { s.settings.rolePermissions[role][c[0]] = role !== "viewer"; });
        changed = true;
        return;
      }
      PERM_CAPS.forEach(function (c) {
        if (s.settings.rolePermissions[role][c[0]] === undefined) {
          s.settings.rolePermissions[role][c[0]] = role !== "viewer"; changed = true;
        }
      });
    });
  }
  if (s.settings.strictPosting === undefined) { s.settings.strictPosting = false; changed = true; }
  if (!Array.isArray(s.settings.strictPosters)) { s.settings.strictPosters = []; changed = true; }
  // Direct messages are on for the whole circle unless the Host
  // turned them off — existing circles get them on, so the feature
  // works out of the box for families.
  if (s.settings.allowDMs === undefined) { s.settings.allowDMs = true; changed = true; }
  return changed;
}

function emptyState() {
  return {
    circle: null, // { name, kind, id?, inviteCode?, inviteExpiresAt?, ownerUid?, ownerName? }
    you: "",
    members: [], // { id, uid?, name, displayName?, photoURL?, role, you?, pending?, sharing }
    memberUids: [],
    adminUids: [],
    settings: defaultSettings(),
    joinRequests: [],
    activity: [],
    availPatterns: {},
    availExceptions: [],
    availability: [],
    helpRequests: [],
    messages: [],
    checkins: [],
    stories: [],
    money: [],
    moneySettlements: [], // { id, from, to, amount, at } — money paid back, Phase 3
    moneyRecurring: [], // { id, what, amount, paidBy, category, frequency, nextDate, active, split } — Phase 3
    goals: [],
    polls: [], // { id, question, by, at, closed, options: [{ id, label, votes: [voterKey] }] } — Phase 4
    dms: [], // { id, members: [memberId, memberId], messages: [{ id, by, byId, text, at }] } — simple 1:1 direct messages, Phase 4
    dmRead: {}, // { [readerKey]: { [threadId]: timestamp last read } } — unread counts, per person
    nextId: 1
  };
}

// --- My circles (switcher bookkeeping, local only) ---
function loadMyCircles() {
  try {
    const raw = localStorage.getItem(CIRCLES_KEY);
    if (raw) { const p = JSON.parse(raw); if (Array.isArray(p)) return p; }
  } catch (e) { /* ignore */ }
  return [];
}
function saveMyCircles(list) {
  try { localStorage.setItem(CIRCLES_KEY, JSON.stringify(list)); } catch (e) { /* ignore */ }
}
function rememberCircle(docId, name, kind) {
  if (!docId) return;
  const list = loadMyCircles().filter(function (c) { return c.docId !== docId; });
  list.unshift({ docId: docId, name: name || "Circle", kind: kind || "Family" });
  saveMyCircles(list.slice(0, 10));
}
function forgetCircle(docId) {
  saveMyCircles(loadMyCircles().filter(function (c) { return c.docId !== docId; }));
}

// --- What's new / mute / summary preferences (kept on this device) ---
const SEEN_KEY = "circall-webapp-seen-v1";    // { circleKey: timestamp last read }
const MUTED_KEY = "circall-webapp-muted-v1";  // { circleKey: true }
const DIGEST_KEY = "circall-webapp-digest-v1"; // "inapp" | "daily" | "weekly" | "off"

function loadMap(key) {
  try { const p = JSON.parse(localStorage.getItem(key) || "{}"); return p && typeof p === "object" ? p : {}; }
  catch (e) { return {}; }
}
function saveMap(key, map) {
  try { localStorage.setItem(key, JSON.stringify(map)); } catch (e) { /* ignore */ }
}
function circleKey() { return sharedMode && circleDocId ? circleDocId : "local"; }
function seenAt() { return loadMap(SEEN_KEY)[circleKey()] || 0; }
function markAllRead() {
  const m = loadMap(SEEN_KEY); m[circleKey()] = Date.now(); saveMap(SEEN_KEY, m); renderNotifications();
}
function isMuted() { return !!loadMap(MUTED_KEY)[circleKey()]; }
function toggleMute() {
  const m = loadMap(MUTED_KEY);
  if (m[circleKey()]) delete m[circleKey()]; else m[circleKey()] = true;
  saveMap(MUTED_KEY, m); renderNotifications();
}
function digestPref() {
  try { return localStorage.getItem(DIGEST_KEY) || "inapp"; } catch (e) { return "inapp"; }
}
function setDigestPref(v) {
  try { localStorage.setItem(DIGEST_KEY, v); } catch (e) { /* ignore */ }
}

// --- Shared-circle bookkeeping (which Firestore doc, if any) ---
function loadSharedMeta() {
  try {
    const raw = localStorage.getItem(SHARED_KEY);
    if (raw) { const p = JSON.parse(raw); if (p && p.docId) return p; }
  } catch (e) { /* ignore broken meta */ }
  return null;
}
function saveSharedMeta(meta) {
  try {
    if (meta) localStorage.setItem(SHARED_KEY, JSON.stringify(meta));
    else localStorage.removeItem(SHARED_KEY);
  } catch (e) { /* storage unavailable */ }
}

// Invite link: the hosted app address + ?invite=CODE. Opening it signs
// you in and lands you on the join screen for that circle.
function inviteLink() {
  const code = state.circle && state.circle.inviteCode ? state.circle.inviteCode : "";
  if (!code) return "";
  let base = "";
  try {
    base = window.location.origin + window.location.pathname;
    if (!base || base.indexOf("http") !== 0) base = "https://BarnesL5.github.io/A7---Circall/";
  } catch (e) { base = "https://BarnesL5.github.io/A7---Circall/"; }
  return base + "?invite=" + code;
}

let pendingInviteCode = null;
function handleInviteParam() {
  let code = null;
  try { code = new URLSearchParams(window.location.search).get("invite"); } catch (e) { /* ignore */ }
  if (!code) return;
  pendingInviteCode = String(code).trim().toUpperCase();
  const banner = document.getElementById("inviteBanner");
  const joinCode = document.getElementById("joinCode");
  if (joinCode) joinCode.value = pendingInviteCode;
  if (banner) {
    banner.hidden = false;
    banner.textContent = currentUser
      ? "You've been invited to join a circle — enter your name below and tap “Join a shared circle”."
      : "You've been invited to join a circle — sign in with Google first, then enter your name and join.";
  }
}

// Short 6-character invite code. Letters/digits only, skipping
// look-alikes (O, 0, I, 1) so it is easy to read out loud.
function makeInviteCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}
function inviteExpiryMs() {
  return Date.now() + INVITE_CODE_DAYS * 24 * 60 * 60 * 1000;
}

// --- Migration: bring a v1 circle up to v2 shape ---
// Creator becomes Admin; signed-in members keep access; typed names
// with no Google account become "not yet joined" (pending) entries.
// Returns true if anything changed.
function migrateState(s) {
  let changed = false;
  if (normalizeSettings(s)) changed = true;
  if (!Array.isArray(s.joinRequests)) { s.joinRequests = []; changed = true; }
  if (!Array.isArray(s.activity)) { s.activity = []; changed = true; }
  if (!s.availPatterns || typeof s.availPatterns !== "object") { s.availPatterns = {}; changed = true; }
  if (!Array.isArray(s.availExceptions)) { s.availExceptions = []; changed = true; }
  // Old typed availability entries are kept as-is, shown as notes.
  if (!Array.isArray(s.memberUids)) { s.memberUids = []; changed = true; }
  if (!Array.isArray(s.adminUids)) { s.adminUids = []; changed = true; }
  if (s.circle && !s.circle.inviteExpiresAt && s.circle.inviteCode) {
    s.circle.inviteExpiresAt = inviteExpiryMs(); changed = true;
  }
  s.members.forEach(function (m) {
    const oldRole = m.role;
    m.role = mapLegacyRole(m.role);
    if (m.role !== oldRole) changed = true;
    if (!m.sharing) { m.sharing = { location: true, schedule: true, money: true }; changed = true; }
    if (m.uid) {
      if (s.memberUids.indexOf(m.uid) < 0) { s.memberUids.push(m.uid); changed = true; }
      m.pending = false;
    } else {
      // Typed name, no account tied to it yet.
      if (!m.pending) { m.pending = true; changed = true; }
    }
    if (m.displayName === undefined) { m.displayName = m.name; changed = true; }
    // Direct messages, per member: the Host can block one member
    // (dmAllowed), and each member chooses who can message them
    // (dmForMe: "everyone" or "none"). Missing means allowed —
    // existing members get DMs on, like existing circles.
    if (m.dmAllowed === undefined) { m.dmAllowed = true; changed = true; }
    if (!m.dmForMe) { m.dmForMe = "everyone"; changed = true; }
  });
  // Likes on chat messages and Stories, and replies on chat
  // messages, are newer fields — older entries just get empty ones.
  (s.messages || []).forEach(function (m) {
    if (!Array.isArray(m.likes)) { m.likes = []; changed = true; }
    if (m.replyTo === undefined) { m.replyTo = null; changed = true; }
  });
  (s.stories || []).forEach(function (st) {
    if (!Array.isArray(st.likes)) { st.likes = []; changed = true; }
  });
  // Phase 4: check-ins store a real time now. Old check-ins only said
  // "Just now" — give them the time they were brought up to date, so
  // they show a real date instead of "Just now" forever. Nothing is
  // deleted; the place and person stay exactly as they were.
  (s.checkins || []).forEach(function (c) {
    if (!c.at) { c.at = Date.now(); changed = true; }
  });
  // Phase 4 batch 2: every item that can be edited or deleted needs
  // a stable id. Old entries made before ids existed get one here,
  // in the order they already sit in — nothing is reordered or lost.
  if (!s.nextId) s.nextId = 1;
  (s.money || []).forEach(function (m) { if (!m.id) { m.id = s.nextId++; changed = true; } });
  (s.helpRequests || []).forEach(function (r) {
    if (!r.id) { r.id = s.nextId++; changed = true; }
    if (r.by === undefined) { r.by = ""; changed = true; }
    (r.parts || []).forEach(function (p) { if (!p.id) { p.id = s.nextId++; changed = true; } });
  });
  (s.checkins || []).forEach(function (c) { if (!c.id) { c.id = s.nextId++; changed = true; } });
  (s.goals || []).forEach(function (g) {
    if (!g.id) { g.id = s.nextId++; changed = true; }
    if (g.current === undefined || g.current === null) { g.current = 0; changed = true; }
    if (g.target === undefined) { g.target = 1; changed = true; }
    if (g.unit === undefined) { g.unit = ""; changed = true; }
    if (g.dueDate === undefined) { g.dueDate = ""; changed = true; }
    if (g.who === undefined) { g.who = ""; changed = true; }
    if (!Array.isArray(g.undoStack)) { g.undoStack = []; changed = true; }
  });
  // Phase 4 polls: a poll's votes are a list of voter keys (same
  // keys as chat/Story likes — an account id, or "local:Name").
  // Old circles have no polls at all — they get an empty list.
  if (!Array.isArray(s.polls)) { s.polls = []; changed = true; }
  (s.polls || []).forEach(function (p) {
    if (!p.id) { p.id = s.nextId++; changed = true; }
    if (p.closed === undefined) { p.closed = false; changed = true; }
    if (p.by === undefined) { p.by = ""; changed = true; }
    if (!p.at) { p.at = Date.now(); changed = true; }
    if (!Array.isArray(p.options)) { p.options = []; changed = true; }
    p.options.forEach(function (o) {
      if (!o.id) { o.id = s.nextId++; changed = true; }
      if (!Array.isArray(o.votes)) { o.votes = []; changed = true; }
    });
  });
  // Phase 4 direct messages: one thread per pair of members, with
  // the messages inside it. Old circles have no DMs at all — they
  // get an empty list. Threads are never deleted here; a thread
  // whose members are no longer both in the circle is simply hidden
  // when it is shown, so nothing is lost.
  if (!Array.isArray(s.dms)) { s.dms = []; changed = true; }
  if (!s.dmRead || typeof s.dmRead !== "object") { s.dmRead = {}; changed = true; }
  (s.dms || []).forEach(function (t) {
    if (!t.id) { t.id = s.nextId++; changed = true; }
    if (!Array.isArray(t.members)) { t.members = []; changed = true; }
    if (!Array.isArray(t.messages)) { t.messages = []; changed = true; }
    t.messages.forEach(function (m) {
      if (!m.id) { m.id = s.nextId++; changed = true; }
      if (m.byId === undefined) { m.byId = null; changed = true; }
      if (!m.at) { m.at = Date.now(); changed = true; }
    });
  });
  // Phase 3 money: settlements and repeating expenses are new lists.
  if (!Array.isArray(s.moneySettlements)) { s.moneySettlements = []; changed = true; }
  if (!Array.isArray(s.moneyRecurring)) { s.moneyRecurring = []; changed = true; }
  // Older money entries (v1 / Phase 2) were a simple even split with
  // no category. They keep working: give them a category and work
  // out who owes what from an even split over the circle's members,
  // so old entries still show the right balances. Nothing is wiped.
  (s.money || []).forEach(function (m) {
    if (normalizeMoneyEntry(m, s.members)) changed = true;
  });
  (s.moneyRecurring || []).forEach(function (r) {
    if (r.active === undefined) { r.active = true; changed = true; }
    if (!r.category) { r.category = "Other"; changed = true; }
    if (!r.split) { r.split = { type: "even", for: moneyMemberNames(s.members) }; changed = true; }
  });
  // The creator / owner is Admin.
  if (s.circle) {
    const ownerUid = s.circle.ownerUid || (currentUser ? currentUser.uid : null);
    s.members.forEach(function (m) {
      if ((ownerUid && m.uid === ownerUid) || (m.you && !ownerUid)) {
        if (m.role !== "admin") { m.role = "admin"; changed = true; }
        if (m.uid && s.adminUids.indexOf(m.uid) < 0) { s.adminUids.push(m.uid); changed = true; }
        m.pending = false;
      }
    });
    if (ownerUid && s.adminUids.indexOf(ownerUid) < 0) { s.adminUids.push(ownerUid); changed = true; }
  }
  return changed;
}

// --- Load / save ---
// Local copy is ALWAYS saved, even for shared circles, so the app
// still opens (with the last seen data) if Firestore is unreachable.
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.circle) {
        const meta = loadSharedMeta();
        if (meta && parsed.circle.id === meta.docId) {
          circleDocId = meta.docId;
          sharedMode = false; // becomes true when we re-attach after sign-in
        }
        migrateState(parsed);
        return parsed;
      }
    }
  } catch (e) { /* if saved data is broken, fall back to empty */ }
  const fresh = emptyState();
  saveLocal(fresh);
  return fresh;
}

function saveLocal(s) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch (e) { /* storage full/unavailable */ }
}

function save(s) {
  saveLocal(s);
  scheduleSharedSave();
}

// Debounced Firestore write. Skipped while applying a remote snapshot
// (see applyingRemote), and when not in shared mode.
function scheduleSharedSave() {
  if (!sharedMode || !db || !circleDocId || applyingRemote) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSharedNow, 400);
}

function saveSharedNow() {
  if (!sharedMode || !db || !circleDocId || applyingRemote) return;
  try {
    // Routine saves write content only — never membership. The member
    // list, memberUids, adminUids, join requests, owner and invite
    // code are written only by the atomic membership flows (see
    // runMembershipChange), so a client holding a stale copy can never
    // wipe a member who joined after it loaded (that was a real bug:
    // a 5th member joined, then an older client saved, and the joiner
    // vanished from the circle for everyone).
    db.collection("circles").doc(circleDocId).set(toFirestoreDocUpdate(state), { merge: true });
  } catch (e) { /* Firestore write failed — local copy is already saved */ }
}

// Convert the in-app state to a Firestore document.
function toFirestoreDoc(s) {
  return {
    name: s.circle ? s.circle.name : "",
    kind: s.circle ? s.circle.kind : "",
    ownerUid: s.circle && s.circle.ownerUid ? s.circle.ownerUid : (currentUser ? currentUser.uid : null),
    ownerName: s.circle && s.circle.ownerName ? s.circle.ownerName : s.you,
    inviteCode: s.circle && s.circle.inviteCode ? s.circle.inviteCode : null,
    inviteExpiresAt: s.circle && s.circle.inviteExpiresAt ? s.circle.inviteExpiresAt : null,
    members: s.members || [],
    memberUids: s.memberUids || [],
    adminUids: s.adminUids || [],
    settings: s.settings || defaultSettings(),
    joinRequests: s.joinRequests || [],
    activity: (s.activity || []).slice(-60),
    availPatterns: s.availPatterns || {},
    availExceptions: s.availExceptions || [],
    availability: s.availability || [],
    helpRequests: s.helpRequests || [],
    messages: s.messages || [],
    checkins: s.checkins || [],
    stories: s.stories || [],
    money: s.money || [],
    moneySettlements: s.moneySettlements || [],
    moneyRecurring: s.moneyRecurring || [],
    goals: s.goals || [],
    polls: s.polls || [],
    dms: s.dms || [],
    dmRead: s.dmRead || {},
    nextId: s.nextId || 1,
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  };
}

// The routine-save shape: everything toFirestoreDoc writes EXCEPT
// membership and ownership. Used by saveSharedNow only. Creating a
// circle (createSharedCircle / shareLocalCircle) writes a brand-new
// document, so those still use the full toFirestoreDoc.
function toFirestoreDocUpdate(s) {
  const doc = toFirestoreDoc(s);
  delete doc.members;
  delete doc.memberUids;
  delete doc.adminUids;
  delete doc.joinRequests;
  delete doc.ownerUid;
  delete doc.ownerName;
  delete doc.inviteCode;
  delete doc.inviteExpiresAt;
  // Activity too: it is append-only now (see logActivity /
  // activityWith). A stale client's routine save used to overwrite
  // the whole list with its ancient copy, wiping newer entries —
  // including a "joined" post written atomically with an approval.
  delete doc.activity;
  return doc;
}

// Convert a Firestore document back to in-app state (with migration).
function fromFirestoreDoc(docId, data) {
  const s = emptyState();
  s.circle = {
    name: data.name || "",
    kind: data.kind || "Family",
    id: docId,
    inviteCode: data.inviteCode || null,
    inviteExpiresAt: data.inviteExpiresAt || null,
    ownerUid: data.ownerUid || null,
    ownerName: data.ownerName || ""
  };
  s.members = Array.isArray(data.members) ? data.members : [];
  s.memberUids = Array.isArray(data.memberUids) ? data.memberUids : [];
  s.adminUids = Array.isArray(data.adminUids) ? data.adminUids : [];
  s.settings = data.settings || defaultSettings();
  s.joinRequests = Array.isArray(data.joinRequests) ? data.joinRequests : [];
  // Activity is append-only on the server now (see logActivity), so
  // an old circle's list can be long — keep only the latest 100
  // locally. The server list is trimmed to 60 whenever a membership
  // transaction runs (see activityWith).
  s.activity = Array.isArray(data.activity) ? data.activity.slice(-100) : [];
  s.availPatterns = data.availPatterns || {};
  s.availExceptions = Array.isArray(data.availExceptions) ? data.availExceptions : [];
  s.availability = Array.isArray(data.availability) ? data.availability : [];
  s.helpRequests = Array.isArray(data.helpRequests) ? data.helpRequests : [];
  s.messages = Array.isArray(data.messages) ? data.messages : [];
  s.checkins = Array.isArray(data.checkins) ? data.checkins : [];
  s.stories = Array.isArray(data.stories) ? data.stories : [];
  s.money = Array.isArray(data.money) ? data.money : [];
  s.moneySettlements = Array.isArray(data.moneySettlements) ? data.moneySettlements : [];
  s.moneyRecurring = Array.isArray(data.moneyRecurring) ? data.moneyRecurring : [];
  s.goals = Array.isArray(data.goals) ? data.goals : [];
  s.polls = Array.isArray(data.polls) ? data.polls : [];
  s.dms = Array.isArray(data.dms) ? data.dms : [];
  s.dmRead = data.dmRead && typeof data.dmRead === "object" ? data.dmRead : {};
  s.nextId = data.nextId || 1;
  s.you = state.you || (currentUser && currentUser.displayName ? currentUser.displayName : "");
  s._migrated = migrateState(s);
  return s;
}

// Invite lookup docs: one per invite code, so joining does not need a
// broad list of circles. Only the code, the circle id/name, the expiry
// and the circle's admins are in here — no circle content.
function writeInviteDoc(code, docId) {
  if (!db || !code || !docId) return Promise.resolve();
  return db.collection("circleInvites").doc(code).set({
    circleId: docId,
    circleName: state.circle ? state.circle.name : "",
    expiresAt: state.circle && state.circle.inviteExpiresAt ? state.circle.inviteExpiresAt : null,
    adminUids: state.adminUids || []
  }).catch(function (e) { console.error("Could not save the invite code:", e); });
}
function deleteInviteDoc(code) {
  if (!db || !code) return Promise.resolve();
  return db.collection("circleInvites").doc(code).delete().catch(function () { /* already gone */ });
}

// Attach live updates for one Firestore circle document.
function attachSharedCircle(docId) {
  if (!db || !docId) return false;
  detachSharedListener();
  circleDocId = docId;
  sharedMode = true;
  circleUnsubscribe = db.collection("circles").doc(docId).onSnapshot(function (doc) {
    if (!doc.exists) return;
    // A remote update arrived while a local edit was still waiting
    // out the 400 ms save delay: write the local edit out FIRST, or
    // the snapshot below would replace our state and the edit would
    // be lost entirely (this silently dropped a Host settings change
    // in testing). The write is a routine save, so it cannot touch
    // membership — see toFirestoreDocUpdate. The flushed write comes
    // back through this same listener afterwards.
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saveSharedNow(); }
    applyingRemote = true;
    try {
      const incoming = fromFirestoreDoc(doc.id, doc.data());
      incoming.you = state.you;
      state = incoming;
      saveLocal(state);
      // If this load migrated a v1 circle and we run this circle,
      // write the migrated shape back once.
      if (can("manage") && state._migrated) saveSharedNow();
      showScreen();
      // Repair hook: if we are signed in but have no member entry
      // (account link stripped — see tryLinkMyPendingEntry), link
      // the pending entry with our name back to our account.
      tryLinkMyPendingEntry();
    } finally {
      applyingRemote = false;
    }
  }, function () {
    // Listener failed (e.g. rules / offline) — stay on the local copy.
    sharedMode = false;
    updateModeUI();
  });
  saveSharedMeta({ docId: docId, inviteCode: state.circle && state.circle.inviteCode ? state.circle.inviteCode : null });
  if (state.circle) rememberCircle(docId, state.circle.name, state.circle.kind);
  updateModeUI();
  return true;
}

function detachSharedListener() {
  if (circleUnsubscribe) { try { circleUnsubscribe(); } catch (e) { /* ignore */ } circleUnsubscribe = null; }
}

function detachShared() {
  detachSharedListener();
  sharedMode = false;
  circleDocId = null;
  saveSharedMeta(null);
  updateModeUI();
}

// After sign-in, re-attach to the shared circle this browser knew.
function tryReattachShared() {
  if (!db || !currentUser || sharedMode) return;
  const meta = loadSharedMeta();
  if (!meta || !meta.docId) return;
  if (state.circle && state.circle.id === meta.docId) {
    attachSharedCircle(meta.docId);
  } else {
    // We know circles from the switcher list — open the most recent.
    const list = loadMyCircles();
    if (list.length) openCircle(list[0].docId);
  }
}

let state = load();

// --- Roles & permissions (enforced in the app AND in the sharing rules) ---
function myMember() {
  if (!state.members) return null;
  if (currentUser) {
    const byUid = state.members.find(function (m) { return m.uid && m.uid === currentUser.uid; });
    if (byUid) return byUid;
    // Shared circle + signed in + no matching account = not a member.
    // Never fall back to the local "you" entry here, or a stranger
    // would inherit the creator's role.
    if (sharedMode) return null;
  }
  return state.members.find(function (m) { return m.you; }) || null;
}
function myRole() {
  const m = myMember();
  if (m) return m.role || "member";
  // Local circle with no signed-in member: the creator runs it.
  if (!sharedMode && state.circle) return "admin";
  return null; // not a member
}
// The Host is the person who made the circle (its creator / owner).
// Only the Host can change other people's roles or permission settings.
// Everyone can still change their own sharing choices and their own name.
function isHost() {
  if (!state.circle) return false;
  if (currentUser && state.circle.ownerUid) return state.circle.ownerUid === currentUser.uid;
  // Local circle, not signed in: the creator is the local "you" Admin.
  if (!sharedMode) { const me = myMember(); return !!(me && me.you && me.role === "admin"); }
  return false;
}
// One key per person for likes: their account if signed in, else
// their name in this circle (local-only circles).
function likeKey() {
  if (currentUser) return currentUser.uid;
  return "local:" + (myDisplayName() || state.you || "you");
}
// Per-role permission for one of the Host-controlled capabilities
// (requests / money / checkins / goals / availability). Missing
// entries fall back to the defaults: on for everyone but viewers.
function rolePerm(role, cap) {
  const perms = state.settings && state.settings.rolePermissions;
  if (perms && perms[role] && perms[role][cap] !== undefined) return !!perms[role][cap];
  return role !== "viewer";
}
// Can this person START a new chat message or Story? Communications
// are open to everyone by default. Only a circle with strict posting
// switched on limits that to the people the Host picked (plus the
// Host, who can always post). Replying and reacting are never
// limited — see can("reply") / can("react").
function canStartPost() {
  if (!myRole()) return false;
  if (!state.settings || !state.settings.strictPosting) return true;
  if (isHost()) return true;
  const me = myMember();
  if (!me) return false;
  return (state.settings.strictPosters || []).indexOf(me.id) >= 0;
}
function can(action) {
  const role = myRole();
  if (!role) return false;
  const level = ROLE_LEVEL[role] || 0;
  if (action === "roles") return isHost(); // change roles, others' sharing, circle permission settings
  if (action === "manage") return level >= 2; // invite, approve, remove, moderate, add member
  if (action === "deleteCircle") return role === "admin";
  // Communications: open to every role, unless strict posting is on
  // and the Host hasn't picked this person to start new posts.
  if (action === "chat" || action === "story") return canStartPost();
  // Replying to chat and reacting (liking) are open to everyone in
  // the circle, even in a strict group — only starting new posts
  // is limited there.
  if (action === "reply" || action === "react") return true;
  // Joining in on something someone else started: claiming a part of
  // a request, marking a goal's progress. Open to every member.
  if (action === "participate") return true;
  // Everything else is Host-controlled, per role (see rolePermissions).
  if (action === "requests") return rolePerm(role, "requests");
  if (action === "money") return rolePerm(role, "money");
  if (action === "checkins") return rolePerm(role, "checkins");
  if (action === "goals") return rolePerm(role, "goals");
  if (action === "availability") return rolePerm(role, "availability");
  return false;
}
function deny(msg) {
  showNotice(msg || "Your role in this circle doesn't allow that. Ask someone who runs the circle if you need it changed.");
  return false;
}

// The name shown for a member (profile name, falls back to the joined name).
function memberDisplayName(m) {
  return (m && (m.displayName || m.name)) || "Someone";
}
function myDisplayName() {
  const m = myMember();
  return m ? memberDisplayName(m) : (state.you || "");
}
// Find a member by the name shown in the app (display name, then name).
function memberForName(name) {
  if (!name) return null;
  return (state.members || []).find(function (m) {
    return memberDisplayName(m) === name || m.name === name;
  }) || null;
}
function isSelfMember(m) {
  const me = myMember();
  return !!(me && m && me.id === m.id);
}
// Does this member share this thing (location / schedule / money) with
// the circle? A missing toggle counts as sharing, so old data stays
// visible unless the person turns it off.
function memberShares(m, key) {
  if (!m || !m.sharing) return true;
  return m.sharing[key] !== false;
}
// Can the person using the app right now see this member's thing?
// You always see your own; other members only when they share it.
// Nothing is deleted — it is just hidden from other members.
function canSeeMember(m, key) {
  if (!m) return true;
  return isSelfMember(m) || memberShares(m, key);
}
// Who can edit or delete one item (a money entry, a request, a
// goal, a check-in)? The person who made it can, and so can anyone
// who runs the circle (Admin / Adult — can("manage")). That follows
// the same rule as removing chat messages and Stories. Items made
// before the maker was recorded have no owner, so only the people
// who run the circle can change those.
function isItemOwner(who) {
  const me = myDisplayName();
  return !!(who && me && who === me);
}
function canEditItem(who) {
  return isItemOwner(who) || can("manage");
}
// Money entries the person using the app can see: their own, plus
// anyone who is sharing money. Entries from names that are no longer
// members stay visible, so nothing is lost.
function visibleMoneyEntries(list) {
  return (list || state.money || []).filter(function (m) {
    return canSeeMember(memberForName(m.paidBy), "money");
  });
}
// One line in the activity feed: hide it when it is about something
// a member stopped sharing (their check-in or their money).
function activityVisible(a) {
  if (!a) return true;
  const byMember = a.byUid
    ? (state.members || []).find(function (m) { return m.uid === a.byUid; })
    : memberForName(a.by);
  if (!byMember) return true;
  if (a.kind === "checkin") return canSeeMember(byMember, "location");
  if (a.kind === "money") return canSeeMember(byMember, "money");
  return true;
}
// Initials for the avatar circle (photo shown when Google gives one).
function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  return (parts[0].charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : "")).toUpperCase() || "?";
}
function avatarHtml(m, size) {
  const name = esc(memberDisplayName(m));
  if (m && m.photoURL) {
    return '<img class="avatar" style="width:' + (size || 40) + 'px;height:' + (size || 40) + 'px" src="' + esc(m.photoURL) + '" alt="">';
  }
  return '<span class="avatar avatar-initials" style="width:' + (size || 40) + 'px;height:' + (size || 40) + 'px">' + esc(initials(name)) + '</span>';
}

// Small helper: keep user text safe when we put it on the page.
function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function money(n) { return "$" + Number(n).toFixed(2); }

// --- Activity log: the "what did I miss?" feed + notifications ---
// One short entry per thing that happens in the circle. Kept in the
// circle document (newest 60), so everyone sees the same feed.
function logActivity(kind, text) {  if (!state.activity) state.activity = [];
  const entry = {
    id: "a" + Date.now().toString(36) + Math.floor(Math.random() * 1000),
    kind: kind,
    text: text,
    by: myDisplayName(),
    byUid: currentUser ? currentUser.uid : null,
    at: Date.now()
  };
  state.activity.push(entry);
  if (state.activity.length > 60) state.activity = state.activity.slice(-60);
  // Persisted immediately as an atomic append — not through the
  // debounced whole-document save, which no longer writes activity
  // at all (see toFirestoreDocUpdate). A stale client's routine save
  // used to overwrite the whole activity list with its ancient copy
  // and wipe newer entries. arrayUnion appends just this entry, so a
  // stale client can never remove one. Offline, Firestore queues the
  // update and it lands when the connection is back.
  if (sharedMode && db && circleDocId && typeof firebase !== "undefined" && firebase.firestore && firebase.firestore.FieldValue) {
    try {
      db.collection("circles").doc(circleDocId).update({
        activity: firebase.firestore.FieldValue.arrayUnion(entry)
      }).catch(function (e) { console.error("Could not save the activity entry:", e); });
    } catch (e) { /* local list already has it; it will sync on the next membership write */ }
  }
}

// --- Setup screen vs app screen ---
function showScreen() {
  const hasCircle = Boolean(state.circle);
  document.getElementById("setupScreen").hidden = hasCircle;
  document.getElementById("appScreen").hidden = !hasCircle;
  // Inside the app the header is just the logo and the circle name;
  // the big intro block stays only on the setup screen.
  if (document.body) document.body.classList.toggle("in-app", hasCircle);
  const topName = document.getElementById("topCircleName");
  if (topName) topName.textContent = hasCircle ? state.circle.name : "";
  if (hasCircle) {
    document.getElementById("circleTitle").textContent = state.circle.name;
    document.getElementById("circleKind").textContent = "· " + state.circle.kind + " circle";
    const menuName = document.getElementById("menuName");
    if (menuName) menuName.textContent = myDisplayName() || state.you;
    renderAll();
  }
  renderMyCircles();
  updateModeUI();
  updateRoleBadge();
}

function updateRoleBadge() {
  const badge = document.getElementById("roleBadge");
  if (!badge) return;
  const role = state.circle ? myRole() : null;
  if (role) {
    badge.hidden = false;
    badge.textContent = roleLabel(role, state.circle.kind);
  } else badge.hidden = true;
}

// Header badge + invite code + note: always say which mode you are in.
function updateModeUI() {
  const badge = document.getElementById("modeBadge");
  const box = document.getElementById("inviteCodeBox");
  const codeEl = document.getElementById("inviteCodeText");
  const expiryEl = document.getElementById("inviteExpiry");
  const note = document.getElementById("modeNote");
  const shareBtn = document.getElementById("shareLocalBtn");
  const hint = document.getElementById("inviteHint");
  const leaveBtn = document.getElementById("leaveBtn");
  const deleteBtn = document.getElementById("deleteSharedBtn");
  const freshBtn = document.getElementById("freshBtn");
  const isShared = sharedMode && state.circle && state.circle.inviteCode;
  if (badge) {
    badge.textContent = isShared ? "Shared" : "On this device only";
    badge.className = "mode-badge " + (isShared ? "mode-shared" : "mode-local");
  }
  if (box) box.hidden = !isShared;
  if (codeEl && isShared) codeEl.textContent = state.circle.inviteCode;
  if (expiryEl) {
    expiryEl.textContent = "";
    if (isShared && state.circle.inviteExpiresAt) {
      const d = new Date(state.circle.inviteExpiresAt);
      expiryEl.textContent = "Runs out on " + d.toLocaleDateString() + ".";
    }
  }
  if (note) {
    note.textContent = isShared
      ? "Shared — everyone in your circle sees the same thing, live."
      : "Only on this device. Sign in with Google to share this circle.";
  }
  // "Share this circle" only makes sense when signed in and local-only.
  if (shareBtn) shareBtn.hidden = !(currentUser && state.circle && !isShared);
  const linkBtn = document.getElementById("copyInviteLinkBtn");
  if (linkBtn) linkBtn.hidden = !isShared;
  // Copy code and Share only make sense for a shared circle — on a
  // local-only circle there is no code or link to share, so hide them
  // instead of leaving buttons that silently do nothing.
  const copyBtn = document.getElementById("copyInviteBtn");
  if (copyBtn) copyBtn.hidden = !isShared;
  const shareBtn2 = document.getElementById("shareInviteBtn");
  if (shareBtn2) shareBtn2.hidden = !isShared;
  if (hint) {
    hint.textContent = isShared
      ? "Share the invite code (above) with your people. They sign in with Google and join with that code."
      : "Add them here for now — they'll join this circle right away.";
  }
  if (leaveBtn) leaveBtn.hidden = !(isShared && myRole());
  if (deleteBtn) deleteBtn.hidden = !(isShared && myRole() === "admin");
  if (freshBtn) freshBtn.hidden = !!isShared;
  renderSwitcher();
}

// --- Circle switcher (my circles list + dropdown) ---
function renderSwitcher() {
  const card = document.getElementById("myCirclesCard");
  const listEl = document.getElementById("myCirclesList");
  const menuList = document.getElementById("menuCirclesList");
  const menuSection = document.getElementById("menuCirclesSection");
  const list = loadMyCircles();
  const pickHtml = list.map(function (c) {
    return '<button type="button" class="circle-pick" data-open-circle="' + esc(c.docId) + '">' + esc(c.name) + ' <span class="small">· ' + esc(c.kind) + ' circle</span></button>';
  }).join("");
  if (card && listEl) {
    if (currentUser && list.length) {
      card.hidden = false;
      listEl.innerHTML = pickHtml;
    } else {
      card.hidden = true;
      listEl.innerHTML = "";
    }
  }
  // "Change circle" lives in the profile menu, not in the header.
  if (menuList) {
    menuList.innerHTML = pickHtml;
    if (menuSection) menuSection.hidden = !(currentUser && list.length > 1);
  }
}
function renderMyCircles() { renderSwitcher(); }

function syncMyRole() {
  // After sign-in, mark our member entry with our Google photo/name.
  const m = myMember();
  if (!m || !currentUser) return;
  if (sharedMode) {
    // Shared circle: the photo lives on the member record, so it goes
    // through the membership transaction — routine saves no longer
    // write members. (A uid-less typed-name entry cannot be found by
    // myMember() — that case is repaired by tryLinkMyPendingEntry
    // below, not here.)
    if (currentUser.photoURL && m.photoURL !== currentUser.photoURL) {
      runMembershipChange(function (ctx) {
        const target = ctx.members.find(function (x) { return x.uid === currentUser.uid; });
        if (!target || target.photoURL === currentUser.photoURL) return { write: null, outcome: "noop" };
        target.photoURL = currentUser.photoURL;
        return { write: membershipWrite(ctx.members, undefined, undefined), outcome: "photo" };
      }).then(function (res) { if (res && res.changed) { applyMembershipResult(res); renderAll(); } })
        .catch(function (e) { console.error("Could not sync the profile photo:", e); });
    }
    return;
  }
  let changed = false;
  if (!m.uid) { m.uid = currentUser.uid; m.pending = false; changed = true; }
  if (currentUser.photoURL && m.photoURL !== currentUser.photoURL) { m.photoURL = currentUser.photoURL; changed = true; }
  if (changed) { rebuildMemberLists(); save(state); renderAll(); }
}

// Repair for the broken state from the December live test, in its
// corrected form: the member entry survived, but a stale whole-doc
// save from another phone overwrote members with a copy from before
// the person joined, stripping the account link (uid) back out of
// the entry. Without a uid, migrateState() marks the entry pending
// again, myMember() cannot match the signed-in account in shared
// mode, myRole() is null, and can() refuses everything — chat,
// Story, reply, react — even though the person can still read the
// circle through the live-invite rule. Routine saves can no longer
// strip a uid (they never write members now — see
// toFirestoreDocUpdate), and membership transactions read the
// server's copy first, so this cannot happen again. For circles
// already broken, this links the entry back: when a signed-in
// person has no member entry but exactly one pending, account-less
// entry matches their name (their Google name, or the name they
// joined with), the entry gains their account, atomically. It runs
// whenever the circle is opened and whenever a snapshot arrives
// while they are unlinked, so the fix happens on their next visit
// with no Host action. Ambiguous (two entries with the same name)
// or no match: it does nothing — the Host can remove the broken
// entry and the person rejoins with a fresh invite code, which
// works cleanly. One limit: like joining itself, the link is a
// self-join under the sharing rules, so it needs a live invite code
// — if the code has run out, the Host must share a fresh code first.
function tryLinkMyPendingEntry() {
  if (!sharedMode || !db || !circleDocId || !currentUser) return;
  if (myMember()) return; // already linked — nothing to repair
  const names = [];
  if (currentUser.displayName) names.push(currentUser.displayName);
  if (state.you) names.push(state.you);
  let target = null;
  for (let i = 0; i < names.length; i++) {
    target = pendingEntryForName(state.members, names[i]);
    if (target) break;
  }
  if (!target) return;
  runMembershipChange(function (ctx) {
    if (ctx.members.some(function (m) { return m.uid === currentUser.uid; })) {
      return { write: null, outcome: "already" };
    }
    let entry = null;
    for (let i = 0; i < names.length; i++) {
      entry = pendingEntryForName(ctx.members, names[i]);
      if (entry) break;
    }
    if (!entry) return { write: null, outcome: "gone" };
    entry.uid = currentUser.uid;
    entry.pending = false;
    if (currentUser.photoURL) entry.photoURL = currentUser.photoURL;
    return { write: membershipWrite(ctx.members, undefined, undefined), outcome: "linked" };
  }).then(function (res) {
    if (res && res.changed) {
      applyMembershipResult(res);
      showScreen();
      showNotice("You're linked back into this circle — you can post again.");
    }
  }).catch(function (e) { console.error("Could not link the pending entry:", e); });
}

// Keep memberUids / adminUids in step with the member list.
function rebuildMemberLists() {
  state.memberUids = state.members.filter(function (m) { return m.uid && !m.pending; }).map(function (m) { return m.uid; });
  state.adminUids = state.members.filter(function (m) { return m.uid && !m.pending && m.role === "admin"; }).map(function (m) { return m.uid; });
}

// --- Membership writes: always atomic (Firestore transaction) ---
// Why this exists: membership used to be written by whole-document
// read-modify-write — joinSharedCircle read the circle, appended a
// member in memory and wrote the whole list back, and every ordinary
// save wrote the entire document from local state. If any client held
// a copy loaded before a join and saved afterwards (or two people
// joined at nearly the same time), the later whole-document write
// silently undid the join. The December live test first looked like
// the whole 5th member had been wiped — and the fix below covers
// that — but the corrected picture was subtler: the member ENTRY
// survived, and what got wiped was the account link (uid) inside it.
// The Host had typed the person's name in earlier (a pending "not
// yet joined" entry with no uid); the person joined and the entry
// gained a uid; then a stale save from another phone that still had
// the no-uid version overwrote members and stripped the uid back
// out. Without a uid, migrateState() marks the entry pending again,
// myMember() cannot match the signed-in account in shared mode, and
// can() refuses everything — chat, Story, reply, react — even though
// the person can still read the circle through the live-invite rule.
// The same stale save also explains the missing "joined" post: see
// activityWith below.
//
// The fix has two halves, and both are needed:
//  (a) Every change to members / memberUids / adminUids / joinRequests
//      (join, approve, decline, remove, leave, role change, transfer,
//      sharing toggle, profile-photo sync) goes through
//      runMembershipChange, which runs a Firestore transaction: it
//      reads the server's current copy inside the transaction, applies
//      the change to THAT copy, and writes back only the membership
//      fields. Firestore retries the transaction if the document
//      changed underneath it, so two near-simultaneous joins both
//      stick, and a join can never be wiped by a stale client.
//  (b) Routine saves (saveSharedNow) no longer write membership at
//      all — see toFirestoreDocUpdate. Ordinary actions (chat, claims,
//      Stories, money, activity) therefore cannot touch membership,
//      however stale the client's copy is.
//
// A mutator receives { members, joinRequests, nextId, data } — copies
// taken from the server's copy inside the transaction (or from local
// state in a local-only circle) — and returns { write, outcome }:
//   write: the exact fields to update, or null to change nothing.
//     Build it with membershipWrite (recomputes memberUids/adminUids
//     from the member list). One exception: the join-request branch
//     writes ONLY { joinRequests }, because the sharing rules only
//     allow a non-member to change that one list — adding any other
//     field (even updatedAt) would make the rules refuse it.
//   outcome: anything the caller needs to know (e.g. "joined",
//     "already", "asked", "gone"). The mutator must be pure — no UI,
//     no saving — because a transaction may run it more than once.
// runMembershipChange resolves with { outcome, members, joinRequests,
// nextId, ownerUid, ownerName, changed }. Callers apply the result
// with applyMembershipResult, then do their own notices / rendering.
function membershipLists(members) {
  return {
    memberUids: members.filter(function (m) { return m.uid && !m.pending; }).map(function (m) { return m.uid; }),
    adminUids: members.filter(function (m) { return m.uid && !m.pending && m.role === "admin"; }).map(function (m) { return m.uid; })
  };
}
// A new member's id must not depend on the shared nextId counter —
// two joins at the same moment could take the same number. Take it
// from the member list the transaction just read instead: one more
// than the highest id already there (and at least nextId). Member ids
// stay numbers, as the rest of the app expects.
function nextMemberId(members, nextId) {
  let max = (nextId || 1) - 1;
  members.forEach(function (m) { if (typeof m.id === "number" && m.id > max) max = m.id; });
  return max + 1;
}
function membershipWrite(members, joinRequests, nextId, extra) {
  const lists = membershipLists(members);
  const write = { members: members, memberUids: lists.memberUids, adminUids: lists.adminUids };
  if (joinRequests !== undefined) write.joinRequests = joinRequests;
  if (nextId !== undefined) write.nextId = nextId;
  if (extra) Object.keys(extra).forEach(function (k) { write[k] = extra[k]; });
  return write;
}
// Names match when they are the same once trimmed and lower-cased —
// the Host typed the name once, the person typed it again when
// joining, and the two can differ in case or spacing.
function sameName(a, b) {
  return !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}
// The one pending, account-less member entry with this name, or null
// when there is none — or more than one (ambiguous: never guess which
// entry is this person).
function pendingEntryForName(members, name) {
  const matches = (members || []).filter(function (m) {
    return !m.uid && (sameName(m.name, name) || sameName(m.displayName, name));
  });
  return matches.length === 1 ? matches[0] : null;
}
// An activity entry written in the SAME transaction as the membership
// change that caused it (join, approve, remove, pass on). It must not
// go through the debounced save afterwards: the snapshot echo of the
// membership change arrives first and replaces local state wholesale,
// which used to discard the not-yet-written "joined" post entirely —
// the December test's missing "joined the circle" entry. In a local
// circle (no server copy) it builds on the local activity list.
function activityWith(ctx, kind, text, by, byUid) {
  const existing = (ctx.data && Array.isArray(ctx.data.activity)) ? ctx.data.activity : (state.activity || []);
  const list = existing.slice(-59);
  list.push({
    id: "a" + Date.now().toString(36) + Math.floor(Math.random() * 1000),
    kind: kind,
    text: text,
    by: by,
    byUid: byUid || null,
    at: Date.now()
  });
  return list;
}
function applyMembershipResult(result) {
  if (!result) return;
  if (result.members) state.members = result.members;
  if (result.joinRequests) state.joinRequests = result.joinRequests;
  if (result.nextId !== undefined) state.nextId = result.nextId;
  if (result.activity) state.activity = result.activity;
  if (result.ownerUid !== undefined && state.circle) state.circle.ownerUid = result.ownerUid;
  if (result.ownerName !== undefined && state.circle) state.circle.ownerName = result.ownerName;
  rebuildMemberLists();
  saveLocal(state);
}
function runMembershipChange(mutator, docId) {
  // Local-only circle: no server, so run the same mutator against the
  // local state. (Joining passes the circle's id explicitly, so it
  // always takes the transaction path below even before attaching.)
  const targetId = docId || circleDocId;
  if (sharedMode && (!db || !targetId)) return Promise.resolve({ outcome: "offline", changed: false });
  if (!db || !targetId || (!sharedMode && !docId)) {
    const ctx = {
      members: (state.members || []).slice(),
      joinRequests: (state.joinRequests || []).slice(),
      nextId: state.nextId || 1,
      data: null
    };
    let r;
    try { r = mutator(ctx) || { write: null, outcome: "noop" }; }
    catch (e) { return Promise.reject(e); }
    if (!r.write) return Promise.resolve({ outcome: r.outcome, members: state.members, joinRequests: state.joinRequests, nextId: state.nextId, changed: false });
    const result = { outcome: r.outcome, changed: true };
    if (r.write.members) result.members = r.write.members;
    if (r.write.joinRequests !== undefined) result.joinRequests = r.write.joinRequests;
    if (r.write.nextId !== undefined) result.nextId = r.write.nextId;
    if (r.write.activity !== undefined) result.activity = r.write.activity;
    if (r.write.ownerUid !== undefined) result.ownerUid = r.write.ownerUid;
    if (r.write.ownerName !== undefined) result.ownerName = r.write.ownerName;
    return Promise.resolve(result);
  }
  const ref = db.collection("circles").doc(targetId);
  return db.runTransaction(function (tx) {
    return tx.get(ref).then(function (doc) {
      if (!doc.exists) throw new Error("circle-missing");
      const data = doc.data() || {};
      const ctx = {
        members: Array.isArray(data.members) ? data.members.slice() : [],
        joinRequests: Array.isArray(data.joinRequests) ? data.joinRequests.slice() : [],
        nextId: data.nextId || 1,
        data: data
      };
      const r = mutator(ctx) || { write: null, outcome: "noop" };
      const result = { outcome: r.outcome, changed: !!r.write };
      if (!r.write) {
        result.members = ctx.members;
        result.joinRequests = ctx.joinRequests;
        result.nextId = ctx.nextId;
        return result;
      }
      // updatedAt rides along on every membership write except the
      // join-request one, where the rules allow only joinRequests to
      // change (see the mutator contract above) — that branch writes
      // no members field, so this check keeps it out.
      if (r.write.members !== undefined) {
        r.write.updatedAt = firebase.firestore.FieldValue.serverTimestamp();
      }
      tx.update(ref, r.write);
      if (r.write.members) result.members = r.write.members;
      else result.members = ctx.members;
      if (r.write.joinRequests !== undefined) result.joinRequests = r.write.joinRequests;
      else result.joinRequests = ctx.joinRequests;
      if (r.write.nextId !== undefined) result.nextId = r.write.nextId;
      else result.nextId = ctx.nextId;
      if (r.write.activity !== undefined) result.activity = r.write.activity;
      if (r.write.ownerUid !== undefined) result.ownerUid = r.write.ownerUid;
      if (r.write.ownerName !== undefined) result.ownerName = r.write.ownerName;
      return result;
    });
  });
}

// Open one of my circles by Firestore document id.
function openCircle(docId) {
  if (!db || !currentUser) return;
  detachSharedListener();
  db.collection("circles").doc(docId).get().then(function (doc) {
    if (!doc.exists) {
      showNotice("That circle couldn't be opened. It may have been deleted.");
      forgetCircle(docId);
      renderMyCircles();
      return;
    }
    const data = doc.data();
    if (!data.memberUids || data.memberUids.indexOf(currentUser.uid) < 0) {
      // Broken-link repair: a pending entry with this person's name
      // means they belong here even though their account is not
      // linked yet — let them in, and tryLinkMyPendingEntry links
      // the entry to their account once attached. Without this, the
      // person could only get back in by rejoining with the code.
      const names = [];
      if (currentUser.displayName) names.push(currentUser.displayName);
      if (state.you) names.push(state.you);
      let pending = null;
      for (let i = 0; i < names.length; i++) {
        pending = pendingEntryForName(data.members, names[i]);
        if (pending) break;
      }
      if (!pending) {
        showNotice("You're not a member of that circle, so you can't open it.");
        forgetCircle(docId);
        renderMyCircles();
        return;
      }
    }
    state = fromFirestoreDoc(doc.id, data);
    state.you = myDisplayName() || state.you;
    saveLocal(state);
    attachSharedCircle(doc.id);
    showScreen();
  }).catch(function (err) {
    console.error("Could not open that circle:", err);
    showNotice("Sorry, that circle couldn't be opened. Please try again.");
  });
}

document.getElementById("setupForm").addEventListener("submit", function (e) {
  e.preventDefault();
  const circleName = document.getElementById("setupCircleName").value.trim();
  const kind = document.getElementById("setupKind").value;
  const yourName = document.getElementById("setupYourName").value.trim();
  if (!circleName || !yourName) return;

  // Local-only path: leave any shared circle behind.
  detachShared();
  state = emptyState();
  state.circle = { name: circleName, kind: kind };
  state.you = yourName;
  state.members.push({
    id: state.nextId++,
    name: yourName,
    displayName: yourName,
    role: "admin",
    you: true,
    uid: currentUser ? currentUser.uid : null,
    photoURL: currentUser && currentUser.photoURL ? currentUser.photoURL : null,
    pending: false,
    sharing: { location: true, schedule: true, money: true }
  });
  rebuildMemberLists();
  save(state);
  showScreen();
});

// --- Shared circles (Firestore) ---
function firestoreReady() {
  if (!db) {
    console.error("Sharing is not ready: Firestore is not available.");
    showNotice("Sharing isn't available right now. Your circle will stay on this device for now — please try again later.");
    return false;
  }
  return true;
}

function readSetupFields() {
  return {
    circleName: document.getElementById("setupCircleName").value.trim(),
    kind: document.getElementById("setupKind").value,
    yourName: document.getElementById("setupYourName").value.trim()
  };
}

// (a) Create a shared circle. Requires Google sign-in first.
// The creator becomes Admin.
function createSharedCircle() {
  const msg = document.getElementById("sharedMsg");
  const fields = readSetupFields();
  if (!fields.circleName || !fields.yourName) {
    if (msg) msg.textContent = "Fill in the circle name and your name above first.";
    return;
  }
  if (!currentUser) {
    // Remember what was tapped, so creating carries on after sign-in
    // instead of making the person tap again.
    savePendingAction({ action: "createShared", circleName: fields.circleName, kind: fields.kind, yourName: fields.yourName });
    if (msg) msg.textContent = "Signing in with Google — your shared circle will be created right after.";
    signInWithGoogle();
    return;
  }
  if (!firestoreReady()) return;
  const inviteCode = makeInviteCode();
  const ref = db.collection("circles").doc(); // auto id
  state = emptyState();
  state.circle = {
    name: fields.circleName,
    kind: fields.kind,
    id: ref.id,
    inviteCode: inviteCode,
    inviteExpiresAt: inviteExpiryMs(),
    ownerUid: currentUser.uid,
    ownerName: fields.yourName
  };
  state.you = fields.yourName;
  state.members.push({
    id: state.nextId++,
    name: fields.yourName,
    displayName: fields.yourName,
    role: "admin",
    you: true,
    uid: currentUser.uid,
    photoURL: currentUser.photoURL || null,
    pending: false,
    sharing: { location: true, schedule: true, money: true }
  });
  rebuildMemberLists();
  ref.set(toFirestoreDoc(state)).then(function () {
    return writeInviteDoc(inviteCode, ref.id);
  }).then(function () {
    circleDocId = ref.id;
    sharedMode = true;
    attachSharedCircle(ref.id);
    save(state);
    showScreen();
    if (msg) msg.textContent = "Shared circle created. Invite code: " + inviteCode + " — share it with your people.";
  }).catch(function (err) {
    console.error("Could not create the shared circle:", err);
    if (msg) msg.textContent = "Sorry, we couldn't create the shared circle. Please try again.";
  });
}

// (b) Join a shared circle with an invite code.
// The code is looked up first (invite codes run out after 30 days),
// then you are added as a Member of that circle.
function joinSharedCircle(code, yourName) {
  const msg = document.getElementById("joinMsg");
  const clean = String(code || "").trim().toUpperCase();
  if (!clean || !yourName) {
    if (msg) msg.textContent = "Enter an invite code and your name.";
    return Promise.resolve(false);
  }
  if (!currentUser) {
    // Remember what was tapped, so joining carries on after sign-in
    // instead of making the person tap again.
    savePendingAction({ action: "join", code: clean, name: yourName });
    if (msg) msg.textContent = "Signing in with Google — you'll join the circle right after.";
    signInWithGoogle();
    return Promise.resolve(false);
  }
  if (!firestoreReady()) return Promise.resolve(false);
  return db.collection("circleInvites").doc(clean).get().then(function (invDoc) {
    if (!invDoc.exists) {
      if (msg) msg.textContent = "No shared circle found with that invite code. Check the code and try again.";
      return false;
    }
    const inv = invDoc.data();
    if (inv.expiresAt && inv.expiresAt < Date.now()) {
      if (msg) msg.textContent = "That invite code has run out. Ask someone in the circle for a new one.";
      return false;
    }
    // Membership is written by a transaction against the server's
    // copy (see runMembershipChange): two people joining at the same
    // moment both stick, and no other client's stale whole-document
    // save can wipe a join afterwards.
    return runMembershipChange(function (ctx) {
      const data = ctx.data || {};
      const memberUids = data.memberUids || [];
      // Already a member: just open the circle.
      if (memberUids.indexOf(currentUser.uid) >= 0) return { write: null, outcome: "already" };
      // Ask-to-join is on: add one join request — and nothing else,
      // because the sharing rules only let a non-member change that
      // one list. The request is only added once per account.
      if (data.settings && data.settings.requireApproval) {
        if (ctx.joinRequests.some(function (r) { return r.uid === currentUser.uid; })) {
          return { write: null, outcome: "requested" };
        }
        const req = { id: "jr-" + Date.now().toString(36) + Math.floor(Math.random() * 1000), uid: currentUser.uid, name: yourName, photoURL: currentUser.photoURL || null, at: Date.now() };
        return { write: { joinRequests: ctx.joinRequests.concat([req]) }, outcome: "asked" };
      }
      // Add yourself as a Member. The sharing rules allow this one
      // self-join (you add your own account, and only yours). The
      // member id comes from the list the transaction just read, not
      // from the shared nextId counter, so two simultaneous joins
      // never take the same id.
      //
      // If the Host typed this person's name in earlier, there is a
      // pending entry with no account — link THAT entry instead of
      // making a second one. Only when exactly one entry matches;
      // two entries with the same name are ambiguous, so join fresh.
      // (This is also what repairs the December case, where a stale
      // save stripped the account link out of a joined entry: the
      // person rejoins and their entry is linked back, not doubled.)
      const pending = pendingEntryForName(ctx.members, yourName);
      let members;
      let id;
      if (pending) {
        pending.uid = currentUser.uid;
        pending.pending = false;
        pending.displayName = yourName;
        if (currentUser.photoURL) pending.photoURL = currentUser.photoURL;
        members = ctx.members;
        id = pending.id;
      } else {
        id = nextMemberId(ctx.members, ctx.nextId);
        const newMember = {
          id: id,
          name: yourName,
          displayName: yourName,
          role: "member",
          you: true,
          uid: currentUser.uid,
          photoURL: currentUser.photoURL || null,
          pending: false,
          sharing: { location: true, schedule: true, money: true }
        };
        members = ctx.members.concat([newMember]);
      }
      // The "joined" post is written in this same transaction, not
      // afterwards: logging it and saving it 400 ms later used to
      // lose it — the snapshot echo of the join arrived first and
      // replaced local state wholesale, discarding the not-yet-written
      // entry before the debounced save fired. That is why the
      // December test's 5th member never got a "joined" post.
      const write = membershipWrite(members, undefined, Math.max(ctx.nextId || 1, (typeof id === "number" ? id : 0) + 1));
      write.activity = activityWith(ctx, "join", yourName + " joined the circle", yourName, currentUser.uid);
      return { write: write, outcome: pending ? "linked" : "joined" };
    }, inv.circleId).then(function (res) {
      if (res.outcome === "requested") {
        if (msg) msg.textContent = "Your request to join is already waiting. Someone who runs the circle will approve it.";
        return false;
      }
      if (res.outcome === "asked") {
        if (msg) msg.textContent = "Request sent. Someone who runs the circle will approve it — you'll see the circle in “Your circles” once you're in.";
        try { history.replaceState(null, "", window.location.pathname); } catch (e) { /* ignore */ }
        return false;
      }
      // "already", "joined" or "linked": load the circle fresh and
      // open it. The "joined" post is already in the document — it
      // was written in the join transaction above, not afterwards.
      return db.collection("circles").doc(inv.circleId).get().then(function (fresh) {
        if (!fresh.exists) {
          if (msg) msg.textContent = "That circle couldn't be found. Ask someone in the circle for a new code.";
          return false;
        }
        state = fromFirestoreDoc(fresh.id, fresh.data());
        state.you = myDisplayName() || yourName;
        saveLocal(state);
        attachSharedCircle(fresh.id);
        showScreen();
        try { history.replaceState(null, "", window.location.pathname); } catch (e) { /* ignore */ }
        if (msg) msg.textContent = res.outcome === "already" ? "You're already in “" + state.circle.name + "”." : "Joined “" + state.circle.name + "”.";
        return true;
      });
    });
  }).catch(function (err) {
    console.error("Could not join the shared circle:", err);
    if (msg) msg.textContent = "Sorry, we couldn't join that circle. Check the code and try again.";
    return false;
  });
}

// --- Join requests (ask-to-join circles) ---
// Both go through the membership transaction: the request is removed
// and the member added from the server's current copy, so approving
// can never drop a member who joined at the same moment.
function approveJoinRequest(reqId) {
  if (!can("manage")) return deny();
  const req = (state.joinRequests || []).find(function (r) { return r.id === reqId; });
  if (!req) return;
  runMembershipChange(function (ctx) {
    const found = ctx.joinRequests.find(function (r) { return r.id === reqId; });
    if (!found) return { write: null, outcome: "gone" };
    if (ctx.members.some(function (m) { return m.uid && m.uid === found.uid; })) {
      return { write: membershipWrite(ctx.members, ctx.joinRequests.filter(function (r) { return r.id !== reqId; }), undefined), outcome: "already" };
    }
    const id = nextMemberId(ctx.members, ctx.nextId);
    // As when joining directly: if the Host typed this person's name
    // in earlier, link that pending entry instead of doubling it.
    const pending = pendingEntryForName(ctx.members, found.name);
    let members;
    let newId = id;
    if (pending) {
      pending.uid = found.uid;
      pending.pending = false;
      pending.displayName = found.name;
      if (found.photoURL) pending.photoURL = found.photoURL;
      members = ctx.members;
      newId = pending.id;
    } else {
      const newMember = {
        id: id,
        name: found.name,
        displayName: found.name,
        role: "member",
        you: false,
        uid: found.uid,
        photoURL: found.photoURL || null,
        pending: false,
        sharing: { location: true, schedule: true, money: true }
      };
      members = ctx.members.concat([newMember]);
    }
    const requests = ctx.joinRequests.filter(function (r) { return r.id !== reqId; });
    // The "joined" post rides in this same transaction — see
    // activityWith: logging it afterwards used to lose it to the
    // snapshot echo.
    const write = membershipWrite(members, requests, Math.max(ctx.nextId || 1, (typeof newId === "number" ? newId : 0) + 1));
    write.activity = activityWith(ctx, "join", found.name + " joined the circle", found.name, found.uid);
    return { write: write, outcome: "approved" };
  }).then(function (res) {
    if (!res || res.outcome === "gone") { showNotice("That request is no longer waiting."); return; }
    if (res.outcome === "offline") { showNotice("Sharing isn't available right now — please try again."); return; }
    applyMembershipResult(res);
    renderAll();
    showNotice(req.name + " is now in the circle.");
  }).catch(function (err) {
    console.error("Could not approve the join request:", err);
    showNotice("Sorry, that request couldn't be approved. Please try again.");
  });
}
function declineJoinRequest(reqId) {
  if (!can("manage")) return deny();
  const req = (state.joinRequests || []).find(function (r) { return r.id === reqId; });
  if (!req) return;
  runMembershipChange(function (ctx) {
    if (!ctx.joinRequests.some(function (r) { return r.id === reqId; })) {
      return { write: null, outcome: "gone" };
    }
    const requests = ctx.joinRequests.filter(function (r) { return r.id !== reqId; });
    // Decline note rides in the same transaction (see activityWith).
    const write = { joinRequests: requests };
    write.activity = activityWith(ctx, "join", "A request to join was declined.", myDisplayName(), currentUser ? currentUser.uid : null);
    return { write: write, outcome: "declined" };
  }).then(function (res) {
    if (!res || res.outcome === "gone") { showNotice("That request is no longer waiting."); return; }
    if (res.outcome === "offline") { showNotice("Sharing isn't available right now — please try again."); return; }
    applyMembershipResult(res);
    renderAll();
    showNotice("Request declined.");
  }).catch(function (err) {
    console.error("Could not decline the join request:", err);
    showNotice("Sorry, that request couldn't be declined. Please try again.");
  });
}

// Move the current local-only circle up to Firestore, then switch
// this browser to shared mode. The local data becomes the shared data.
function shareLocalCircle() {
  if (!currentUser) {
    savePendingAction({ action: "shareLocal" });
    showNotice("Signing in with Google — your circle will be shared right after.");
    signInWithGoogle();
    return;
  }
  if (!firestoreReady()) return;
  if (!state.circle) return;
  if (sharedMode) return; // already shared
  const inviteCode = makeInviteCode();
  const ref = db.collection("circles").doc();
  state.circle.id = ref.id;
  state.circle.inviteCode = inviteCode;
  state.circle.inviteExpiresAt = inviteExpiryMs();
  state.circle.ownerUid = currentUser.uid;
  state.circle.ownerName = state.you;
  state.members.forEach(function (m) {
    if (m.you) {
      if (!m.uid) m.uid = currentUser.uid;
      m.role = "admin";
      m.pending = false;
      if (currentUser.photoURL) m.photoURL = currentUser.photoURL;
    }
  });
  rebuildMemberLists();
  ref.set(toFirestoreDoc(state)).then(function () {
    return writeInviteDoc(inviteCode, ref.id);
  }).then(function () {
    circleDocId = ref.id;
    sharedMode = true;
    attachSharedCircle(ref.id);
    save(state);
    showScreen();
    showNotice("This circle is now shared. Invite code: " + inviteCode + " — share it with your people.");
  }).catch(function (err) {
    console.error("Could not share this circle:", err);
    showNotice("Sorry, we couldn't share this circle. Please try again.");
  });
}

// Replace the invite code (Admin only). The old code stops working.
function resetInviteCode() {
  const msg = document.getElementById("resetInviteMsg");
  if (!can("manage") || myRole() !== "admin") return deny("Only the person who runs this circle can replace the invite code.");
  if (!sharedMode || !db || !circleDocId) { if (msg) msg.textContent = "This circle isn't shared yet, so there is no code to replace."; return; }
  const oldCode = state.circle.inviteCode;
  const newCode = makeInviteCode();
  state.circle.inviteCode = newCode;
  state.circle.inviteExpiresAt = inviteExpiryMs();
  saveLocal(state);
  // Written directly: routine saves no longer carry the invite code,
  // so this is the only place it reaches Firestore.
  db.collection("circles").doc(circleDocId).update({
    inviteCode: newCode,
    inviteExpiresAt: state.circle.inviteExpiresAt
  }).catch(function (err) {
    console.error("Could not replace the invite code:", err);
    if (msg) msg.textContent = "Sorry, the code couldn't be replaced. Please try again.";
  });
  deleteInviteDoc(oldCode).then(function () {
    return writeInviteDoc(newCode, circleDocId);
  }).then(function () {
    if (msg) msg.textContent = "New invite code: " + newCode + ". The old code no longer works.";
    updateModeUI();
  }).catch(function (err) {
    console.error("Could not replace the invite code:", err);
    if (msg) msg.textContent = "Sorry, the code couldn't be replaced. Please try again.";
  });
}

// --- What's new (notifications), join requests, digest ---
function unreadCount() {
  if (isMuted() || !state.activity) return 0;
  const seen = seenAt();
  const me = currentUser ? currentUser.uid : null;
  let n = 0;
  state.activity.forEach(function (a) {
    if (!activityVisible(a)) return;
    if (a.at <= seen) return;
    if (me && a.byUid === me) return;
    if (!me && a.by && a.by === myDisplayName()) return;
    if (a.kind === "join" && !can("manage")) return;
    n++;
  });
  return n;
}
// The label shown next to an activity item. The stored kind stays
// "help" (old circles keep working); only the words people see change.
function activityLabel(kind) { return kind === "help" ? "request" : kind; }
function renderNotifications() {
  const btn = document.getElementById("notifBtn");
  const countEl = document.getElementById("notifCount");
  const list = document.getElementById("notifList");
  const muteBtn = document.getElementById("muteBtn");
  if (!btn || !list) return;
  const n = unreadCount();
  if (countEl) { countEl.hidden = n === 0; countEl.textContent = n ? String(n) : ""; }
  if (muteBtn) muteBtn.textContent = isMuted() ? "Unmute this circle" : "Mute this circle";
  const seen = seenAt();
  const items = (state.activity || []).slice().reverse().filter(activityVisible).slice(0, 12);
  let html = "";
  const pending = state.joinRequests || [];
  if (can("manage") && pending.length) {
    html += '<p><strong>' + pending.length + ' person' + (pending.length === 1 ? "" : "s") + ' asking to join</strong></p>' +
      pending.map(function (r) {
        return '<div class="card notif-item"><strong>' + esc(r.name) + '</strong> <span class="small">asked to join</span><br>' +
          '<button type="button" class="small-btn" data-approve-join="' + esc(r.id) + '">Approve</button> ' +
          '<button type="button" class="small-btn secondary" data-decline-join="' + esc(r.id) + '">Decline</button></div>';
      }).join("");
  }
  html += items.length ? items.map(function (a) {
    const unread = a.at > seen;
    const when = new Date(a.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return '<div class="card notif-item' + (unread ? ' unread' : '') + '"><span class="activity-tag">' + esc(activityLabel(a.kind)) + '</span> ' + esc(a.text) + ' <span class="small">· ' + esc(when) + '</span></div>';
  }).join("") : "<p>Nothing new yet — when your circle posts, claims or shares, it will show up here.</p>";
  list.innerHTML = html;
}
function renderDigest() {
  const card = document.getElementById("digestCard");
  if (!card) return;
  const pref = digestPref();
  const hours = pref === "weekly" ? 7 * 24 : 24;
  const cutoff = Date.now() - hours * 60 * 60 * 1000;
  const items = (state.activity || []).filter(function (a) { return a.at >= cutoff; }).slice().reverse();
  const label = pref === "weekly" ? "last 7 days" : "last day";
  let body = "";
  if (pref === "off") {
    body = "<p>Summaries are off. Change this any time below.</p>";
  } else if (!items.length) {
    body = "<p>Nothing in the " + label + " yet.</p>";
  } else {
    body = "<p><strong>" + items.length + " thing" + (items.length === 1 ? "" : "s") + " in the " + label + ".</strong></p>" +
      items.slice(0, 10).map(function (a) { return "<p>· " + esc(a.text) + "</p>"; }).join("");
  }
  card.innerHTML = "<h3>Your summary</h3>" + body +
    '<p class="small">This summary lives in the app — nothing is sent by email. Daily shows you the last day, Weekly shows you the last 7 days.</p>' +
    '<label class="small">How often do you want a summary in the app? <select id="digestPref">' +
    [["inapp", "Just in the app"], ["daily", "Daily — show me the last day"], ["weekly", "Weekly — show me the last 7 days"], ["off", "Off"]].map(function (o) {
      return '<option value="' + o[0] + '"' + (pref === o[0] ? " selected" : "") + '>' + o[1] + '</option>';
    }).join("") + "</select></label>";
}
function renderJoinRequests() {
  const card = document.getElementById("joinRequestsCard");
  const list = document.getElementById("joinRequestsList");
  if (!card || !list) return;
  const pending = state.joinRequests || [];
  if (!can("manage") || !pending.length) { card.hidden = true; list.innerHTML = ""; return; }
  card.hidden = false;
  list.innerHTML = pending.map(function (r) {
    const when = new Date(r.at).toLocaleDateString();
    return '<div class="card">' + avatarHtml({ name: r.name, photoURL: r.photoURL }, 36) +
      '<div class="member-body"><strong>' + esc(r.name) + '</strong> <span class="small">asked on ' + esc(when) + '</span>' +
      '<div class="member-controls"><button type="button" class="small-btn" data-approve-join="' + esc(r.id) + '">Approve</button> ' +
      '<button type="button" class="small-btn secondary" data-decline-join="' + esc(r.id) + '">Decline</button></div></div></div>';
  }).join("");
}

// Search / filter state (kept on this device, not shared).
let helpQuery = "";
let helpFilter = "all";
let chatQuery = "";
let moneyPerson = "";
let moneyMonth = "";

// --- Render each tab ---
function renderHome() {
  const title = document.getElementById("homeTitle");
  const sub = document.getElementById("homeSubtitle");
  if (title) title.textContent = state.circle ? state.circle.name : "Welcome back";
  if (sub) sub.textContent = state.circle ? (state.circle.kind + " circle · " + state.members.length + " member" + (state.members.length === 1 ? "" : "s") + " · " + (sharedMode ? "Shared" : "Only on this device")) : "";
  const open = unclaimedCount();
  const visibleMoney = visibleMoneyEntries();
  const total = visibleMoney.reduce(function (sum, m) { return sum + Number(m.amount); }, 0);
  const balances = moneyBalances(visibleMoney);
  const moneyLine = balances.pairwise.length
    ? esc(balances.pairwise[0].from) + " owes " + esc(balances.pairwise[0].to) + " " + money(balances.pairwise[0].amount) +
      (balances.pairwise.length > 1 ? " · " + (balances.pairwise.length - 1) + " more" : "")
    : "Everyone is settled up";
  const el = document.getElementById("homeSummary");
  if (el) {
    el.innerHTML =
      '<div class="card summary-card"><p class="summary-num">' + open + '</p><p class="summary-label">Open request parts</p><p class="small">' + state.helpRequests.length + ' request' + (state.helpRequests.length === 1 ? "" : "s") + ' on the Request Board</p></div>' +
      '<div class="card summary-card"><p class="summary-num">' + money(total) + '</p><p class="summary-label">Spent so far</p><p class="small">' + moneyLine + '</p></div>' +
      '<div class="card summary-card"><p class="summary-num">' + state.members.length + '</p><p class="summary-label">Members</p><p class="small">' + state.members.filter(function (m) { return !m.pending; }).length + ' joined · ' + state.members.filter(function (m) { return m.pending; }).length + ' not yet joined</p></div>' +
      '<div class="card summary-card"><p class="summary-num">' + state.goals.length + '</p><p class="summary-label">Goals</p><p class="small">' + state.goals.filter(function (g) { return g.target && g.current >= g.target; }).length + ' reached</p></div>';
  }
  const act = document.getElementById("homeActivity");
  if (act) {
    const log = (state.activity || []).slice().reverse().filter(activityVisible);
    if (log.length) {
      act.innerHTML = log.slice(0, 8).map(function (a) {
        return '<div class="card activity-row"><span class="activity-tag">' + esc(activityLabel(a.kind)) + '</span><span>' + esc(a.text) + '</span></div>';
      }).join("");
    } else {
      const items = [];
      state.messages.slice(-3).reverse().forEach(function (m) { items.push({ label: "Chat", text: memberDisplayName({ name: m.who }) + ": " + m.text }); });
      state.stories.slice(-3).reverse().forEach(function (s) { items.push({ label: "Story", text: memberDisplayName({ name: s.who }) + ": " + (s.text || (s.videoURL ? "shared a video" : s.photoURL ? "shared a photo" : "")) }); });
      state.helpRequests.slice(-3).reverse().forEach(function (r) { items.push({ label: "Request", text: r.title + " — for " + r.who }); });
      state.checkins.slice(-3).reverse().forEach(function (c) {
        if (!canSeeMember(memberForName(c.who), "location")) return;
        items.push({ label: "Check-in", text: memberDisplayName({ name: c.who }) + " is at " + c.where });
      });
      visibleMoneyEntries().slice(-3).reverse().forEach(function (m) { items.push({ label: "Money", text: m.what + " — " + money(m.amount) + " paid by " + m.paidBy }); });
      act.innerHTML = items.length
        ? items.slice(0, 5).map(function (it) { return '<div class="card activity-row"><span class="activity-tag">' + esc(it.label) + '</span><span>' + esc(it.text) + '</span></div>'; }).join("")
        : "<p>Nothing yet — when your circle posts, claims or shares, it will show up here.</p>";
    }
  }
  renderDigest();
  renderNotifications();
}

function renderMembers() {
  const el = document.getElementById("members");
  const kind = state.circle ? state.circle.kind : "Family";
  el.innerHTML = state.members.length ? state.members.map(function (m) {
    const canManage = can("manage");
    const host = can("roles");
    const isSelf = myMember() && myMember().id === m.id;
    const isLastAdmin = m.role === "admin" && state.members.filter(function (x) { return x.role === "admin" && !x.pending; }).length === 1;
    let controls = "";
    if (host && !isSelf) {
      controls += '<label class="small">Role <select data-role-change="' + m.id + '">' +
        ["admin", "adult", "member", "viewer"].map(function (r) {
          return '<option value="' + r + '"' + (m.role === r ? " selected" : "") + '>' + esc(roleLabel(r, kind)) + '</option>';
        }).join("") + '</select></label> ';
      // Host per-member DM toggle: block one member from direct
      // messages (they can't start one and can't be messaged).
      controls += '<label class="small"><input type="checkbox" data-dm-allowed="' + m.id + '"' + (m.dmAllowed !== false ? " checked" : "") + '> Allow direct messages</label> ';
      controls += '<button type="button" class="small-btn secondary" data-remove-member="' + m.id + '"' + (isLastAdmin ? " disabled" : "") + '>Remove</button>';
    }
    const pendingNote = m.pending ? '<p class="small">Not yet joined — share the invite code so they can join with their own account.</p>' : "";
    // Direct message: anyone in the circle can message another
    // member who has joined (not yourself, not someone still
    // waiting to join). In a strict group, only the people the Host
    // picked can start a new conversation — everyone else sees the
    // button only when a thread with that person already exists,
    // so they can still answer it.
    let dmBtn = "";
    if (!isSelf && !m.pending && dmCircleOn()) {
      const existing = dmThreadFor(m.id);
      if (existing || canStartDm()) {
        dmBtn = '<div class="member-controls"><button type="button" class="small-btn" data-dm-member="' + m.id + '">' + (existing ? "Open chat" : "Message") + '</button></div>';
      }
    }
    return '<div class="card member-card">' + avatarHtml(m, 44) +
      '<div class="member-body"><h3>' + esc(memberDisplayName(m)) + (isSelf ? " (you)" : "") +
      ' <span class="role-badge">' + esc(roleLabel(m.role || "member", kind)) + '</span>' + (m.pending ? ' <span class="pending-badge">Not yet joined</span>' : "") + '</h3>' +
      pendingNote +
      // Sharing toggles: your own row, plus other people's rows only
      // if you're the Host. Everyone else sees names and roles only.
      ((isSelf || host) ? '<div class="toggles">' +
      ["location", "schedule", "money"].map(function (key) {
        return '<label><input type="checkbox" data-member="' + m.id +
          '" data-share="' + key + '"' + (m.sharing[key] ? " checked" : "") +
          '> Share ' + key + '</label>';
      }).join("") +
      '</div>' +
      // Who can message me directly: my own choice, on my own row
      // only. The Host sees what someone chose, but cannot change
      // it — "No one" is the member's own setting, not the Host's.
      (isSelf
        ? '<label class="small">Who can message me directly <select data-dm-forme">' +
          '<option value="everyone"' + (m.dmForMe !== "none" ? " selected" : "") + '>Everyone in the circle</option>' +
          '<option value="none"' + (m.dmForMe === "none" ? " selected" : "") + '>No one</option>' +
          '</select></label>'
        : '<p class="small">Direct messages: ' + (m.dmForMe === "none" ? "No one" : "Everyone in the circle") + '</p>') : "") + (controls ? '<div class="member-controls">' + controls + '</div>' : "") + dmBtn +
      '</div></div>';
  }).join("") : "<p>No members yet — add your first member below.</p>";

  // Profile form + settings, kept in step with the current member.
  const pf = document.getElementById("profileName");
  if (pf && myMember()) pf.value = memberDisplayName(myMember());
  const settings = document.getElementById("circleSettings");
  if (settings) {
    settings.hidden = !can("roles");
    // Permissions grid: one row per role, one checkbox per capability.
    // Host-only — non-Hosts never see this section at all.
    const grid = document.getElementById("permGrid");
    if (grid) {
      const kind = state.circle ? state.circle.kind : "Family";
      let html = '<table class="perm-table"><thead><tr><th>Role</th>' +
        PERM_CAPS.map(function (c) { return "<th>" + esc(c[1]) + "</th>"; }).join("") + "</tr></thead><tbody>";
      PERM_ROLES.forEach(function (role) {
        html += "<tr><td><strong>" + esc(roleLabel(role, kind)) + "</strong></td>";
        PERM_CAPS.forEach(function (c) {
          html += '<td><input type="checkbox" data-perm-role="' + role + '" data-perm-cap="' + c[0] + '"' +
            (rolePerm(role, c[0]) ? " checked" : "") + ' aria-label="' + esc(roleLabel(role, kind)) + " can " + esc(c[1].toLowerCase()) + '"></td>';
        });
        html += "</tr>";
      });
      html += "</tbody></table>";
      grid.innerHTML = html;
    }
    // Strict posting: only selected members can start new posts.
    const strictBox = document.getElementById("settingStrict");
    if (strictBox) strictBox.checked = !!(state.settings && state.settings.strictPosting);
    // Direct messages for the whole circle (Host only).
    const dmBox = document.getElementById("settingAllowDMs");
    if (dmBox) dmBox.checked = dmCircleOn();
    const strictWrap = document.getElementById("strictPostersWrap");
    if (strictWrap) strictWrap.hidden = !(state.settings && state.settings.strictPosting);
    const strictList = document.getElementById("strictPostersList");
    if (strictList) {
      const posters = (state.settings && state.settings.strictPosters) || [];
      strictList.innerHTML = state.members.filter(function (m) { return !m.pending; }).map(function (m) {
        const hostRow = isHost() && myMember() && m.id === myMember().id;
        const checked = hostRow || posters.indexOf(m.id) >= 0;
        return '<label class="setting-row"><input type="checkbox" data-strict-poster="' + m.id + '"' +
          (checked ? " checked" : "") + (hostRow ? " disabled" : "") + "> " +
          esc(memberDisplayName(m)) + ' <span class="small">' + esc(roleLabel(m.role || "member", state.circle ? state.circle.kind : "Family")) +
          (hostRow ? " · Host — can always post" : "") + "</span></label>";
      }).join("") || "<p class=\"small\">No members yet.</p>";
    }
    const s3 = document.getElementById("settingApproval");
    if (s3) s3.checked = !!(state.settings && state.settings.requireApproval);
    const tw = document.getElementById("transferWrap");
    if (tw) {
      tw.hidden = !can("roles");
      const sel = document.getElementById("transferSelect");
      if (sel) {
        const candidates = state.members.filter(function (m) { return m.role === "adult" && !m.pending && m.uid; });
        sel.innerHTML = candidates.length
          ? candidates.map(function (m) { return '<option value="' + m.uid + '">' + esc(memberDisplayName(m)) + '</option>'; }).join("")
          : '<option value="">No Adult or Leader to pass it to yet</option>';
      }
    }
  }
  // The typed add-member form is only for local circles; shared circles
  // grow by invite code, so people join with their own account.
  const addWrap = document.getElementById("addMemberWrap");
  const memberNote = document.getElementById("memberNote");
  if (addWrap) {
    if (sharedMode) {
      addWrap.hidden = true;
      if (memberNote) memberNote.textContent = "";
    } else {
      addWrap.hidden = !can("manage");
      if (memberNote && !can("manage")) memberNote.textContent = "Only the people who run this circle can add members.";
    }
  }
}

// --- Calendar-style availability (Phase 2) ---
// Usual week: each person sets Free / Busy / not set for Morning /
// Afternoon / Evening, Mon–Sun. One-off changes are exceptions on a
// date. Old typed entries are kept as notes, never deleted.
const AVAIL_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const AVAIL_SLOTS = ["Morning", "Afternoon", "Evening"];
function availKeyFor(m) {
  if (m && m.uid) return m.uid;
  return "local:" + (m ? memberDisplayName(m) : "you");
}
function myAvailKey() {
  if (currentUser) return currentUser.uid;
  return "local:" + (myDisplayName() || state.you || "you");
}
function patternFor(key) {
  if (!state.availPatterns) state.availPatterns = {};
  if (!state.availPatterns[key]) state.availPatterns[key] = {};
  return state.availPatterns[key];
}
function cycleAvailStatus(v) { return v === "" ? "free" : v === "free" ? "busy" : ""; }
function bestSlots() {
  // Slots where at least two members are usually free, best first.
  const out = [];
  AVAIL_DAYS.forEach(function (day) {
    AVAIL_SLOTS.forEach(function (slot) {
      const free = state.members.filter(function (m) {
        if (m.pending) return false;
        if (!canSeeMember(m, "schedule")) return false;
        const p = (state.availPatterns || {})[availKeyFor(m)];
        return p && p[day] && p[day][slot] === "free";
      }).map(function (m) { return memberDisplayName(m); });
      if (free.length >= 2) out.push({ day: day, slot: slot, free: free });
    });
  });
  out.sort(function (a, b) { return b.free.length - a.free.length; });
  return out;
}
function renderAvailability() {
  const allowed = can("availability");
  const grid = document.getElementById("availPattern");
  if (grid) {
    const mine = patternFor(myAvailKey());
    let html = '<div class="week-grid"><div class="week-head"></div>' +
      AVAIL_DAYS.map(function (d) { return '<div class="week-head">' + d + '</div>'; }).join("");
    AVAIL_SLOTS.forEach(function (slot) {
      html += '<div class="week-head">' + slot + '</div>';
      AVAIL_DAYS.forEach(function (day) {
        const v = (mine[day] && mine[day][slot]) || "";
        html += '<button type="button" class="week-cell ' + (v || "unset") + '" data-avail-cell="' + day + '|' + slot + '"' + (allowed ? "" : " disabled") + '>' + (v === "free" ? "Free" : v === "busy" ? "Busy" : "–") + '</button>';
      });
    });
    html += '</div><p class="small">Tap a box to change it: not set → Free → Busy.</p>';
    grid.innerHTML = html;
  }
  const ov = document.getElementById("availOverview");
  if (ov) {
    let html = "";
    AVAIL_DAYS.forEach(function (day) {
      AVAIL_SLOTS.forEach(function (slot) {
        const free = state.members.filter(function (m) {
          if (m.pending) return false;
          if (!canSeeMember(m, "schedule")) return false;
          const p = (state.availPatterns || {})[availKeyFor(m)];
          return p && p[day] && p[day][slot] === "free";
        }).map(function (m) { return memberDisplayName(m); });
        if (free.length) html += '<div class="card avail-row"><span><strong>' + day + ' ' + slot + '</strong> — ' + esc(free.join(", ")) + ' free</span></div>';
      });
    });
    // Someone who set a usual week but stopped sharing it: say so
    // plainly where their times would have been, instead of leaving
    // a gap. Your own week is always shown to you.
    state.members.forEach(function (m) {
      if (m.pending || isSelfMember(m) || memberShares(m, "schedule")) return;
      const p = (state.availPatterns || {})[availKeyFor(m)];
      const hasAny = p && Object.keys(p).some(function (d) {
        return p[d] && Object.keys(p[d]).some(function (s) { return p[d][s]; });
      });
      if (hasAny) html += '<p class="small">' + esc(memberDisplayName(m)) + " isn't sharing their schedule.</p>";
    });
    ov.innerHTML = html || "<p>No usual times set yet — set your week above and they'll show up here.</p>";
  }
  const ex = document.getElementById("availExceptions");
  if (ex) {
    const list = state.availExceptions || [];
    ex.innerHTML = list.length ? list.map(function (e) {
      const owner = (state.members || []).find(function (m) {
        return (e.uid && m.uid === e.uid) || memberDisplayName(m) === e.who;
      });
      if (owner && !canSeeMember(owner, "schedule")) {
        return '<div class="card avail-row"><span>' + esc(e.who) + " isn't sharing their schedule.</span></div>";
      }
      return '<div class="card avail-row"><span><strong>' + esc(e.date) + ' ' + esc(e.slot) + '</strong> — ' + esc(e.who) + ' is ' + esc(e.status) + (e.note ? ' · ' + esc(e.note) : '') + '</span>' +
        ' <button type="button" class="small-btn secondary" data-remove-exception="' + e.id + '">Remove</button></div>';
    }).join("") : "<p>No one-off changes.</p>";
  }
  const leg = document.getElementById("availLegacy");
  if (leg) {
    leg.innerHTML = state.availability.length ? state.availability.map(function (a) {
      const owner = memberForName(a.who);
      if (owner && !canSeeMember(owner, "schedule")) {
        return '<div class="card"><strong>' + esc(a.who) + "</strong> isn't sharing their schedule.</div>";
      }
      return '<div class="card"><strong>' + esc(a.who) + '</strong> — ' + esc(a.when) + '<br>' + esc(a.note || "") + '</div>';
    }).join("") : "<p>No older notes.</p>";
  }
}

function unclaimedCount() {
  let n = 0;
  state.helpRequests.forEach(function (r) {
    r.parts.forEach(function (p) { if (!p.claimedBy && !p.done) n++; });
  });
  return n;
}

function renderHelp() {
  const badge = document.getElementById("helpBadge");
  const n = unclaimedCount();
  if (badge) {
    badge.textContent = n ? String(n) : "";
    // No unclaimed parts: hide the badge completely, so it doesn't
    // sit there as an empty dot. It comes back with the count as
    // soon as there is something new to claim.
    badge.hidden = !n;
  }
  // Suggested time: slots where at least two members are usually free.
  const whenSel = document.getElementById("helpWhen");
  if (whenSel) {
    const current = whenSel.value;
    whenSel.innerHTML = '<option value="">No time yet</option>' + bestSlots().slice(0, 5).map(function (s) {
      const v = s.day + " " + s.slot;
      return '<option value="' + esc(v) + '">' + esc(v) + ' — ' + s.free.length + ' free</option>';
    }).join("");
    if (current) whenSel.value = current;
  }
  const q = helpQuery.trim().toLowerCase();
  const list = state.helpRequests.filter(function (r) {
    if (q) {
      const hay = (r.title + " " + r.who + " " + r.parts.map(function (p) { return p.label; }).join(" ")).toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    if (helpFilter === "open") return r.parts.some(function (p) { return !p.claimedBy && !p.done; });
    if (helpFilter === "claimed") return r.parts.some(function (p) { return p.claimedBy && !p.done; });
    if (helpFilter === "done") return r.parts.length && r.parts.every(function (p) { return p.done; });
    return true;
  });
  const el = document.getElementById("helpBoard");
  el.innerHTML = list.length ? list.map(function (r) {
    const canEdit = canEditItem(r.by);
    return '<div class="card"><h3>' + esc(r.title) + '</h3>' +
      '<p class="small">For: ' + esc(r.who) + (r.when ? ' · Good time: ' + esc(r.when) : '') + '</p>' +
      (canEdit ? '<p><button type="button" class="small-btn" data-edit-help="' + r.id + '">Edit</button> ' +
        '<button type="button" class="small-btn secondary" data-delete-help="' + r.id + '">Delete</button></p>' : "") +
      r.parts.map(function (p) {
        const status = p.done ? "Done ✓" : (p.claimedBy ? "Claimed by " + esc(p.claimedBy) : "Unclaimed");
        let btns = "";
        if (!p.claimedBy && !p.done) {
          btns = '<button type="button" class="small-btn" data-claim="' + p.id + '">Claim</button>';
        } else if (p.claimedBy && !p.done) {
          btns = '<button type="button" class="small-btn" data-done="' + p.id + '">Done</button> ' +
                 '<button type="button" class="small-btn secondary" data-release="' + p.id + '">Release</button>';
        }
        return '<div class="part' + (p.done ? " done" : "") + '"><span>' + esc(p.label) +
          ' — ' + status + '</span><span>' + btns + '</span></div>';
      }).join("") + '</div>';
  }).join("") : (state.helpRequests.length ? "<p>Nothing matches that search.</p>" : "<p>No requests yet — post the first one below.</p>");
}

function renderChat() {
  const canMod = can("manage");
  const q = chatQuery.trim().toLowerCase();
  const shown = state.messages.map(function (m, i) { return { m: m, i: i }; }).filter(function (x) {
    return !q || (x.m.who + " " + x.m.text).toLowerCase().indexOf(q) >= 0;
  });
  const me = likeKey();
  document.getElementById("chatLog").innerHTML = shown.length
    ? shown.map(function (x) {
        const m = x.m, i = x.i;
        // A poll post: the poll itself (question, options, votes)
        // lives in state.polls; the message just points at it, so
        // votes stay in step wherever the poll is shown.
        if (m.pollId) {
          const poll = (state.polls || []).find(function (p) { return p.id === m.pollId; });
          if (poll) {
            const when = m.at ? ' <span class="msg-time">' + esc(formatWhen(m.at)) + '</span>' : "";
            return '<div class="card poll-in-chat"><p><strong>' + esc(m.who) + '</strong> asked a question' + when + '</p>' +
              pollCardHtml(poll) +
              (canMod ? '<p><button type="button" class="small-btn secondary" data-delete-msg="' + i + '">Remove</button></p>' : "") + '</div>';
          }
          // The poll is gone (deleted) — show the message as plain text.
        }
        const likes = Array.isArray(m.likes) ? m.likes : [];
        const liked = likes.indexOf(me) >= 0;
        const reply = m.replyTo
          ? '<span class="reply-quote">↩ ' + esc(m.replyTo.who) + ': ' + esc(m.replyTo.text) + "</span><br>"
          : "";
        const when = m.at ? ' <span class="msg-time">' + esc(formatWhen(m.at)) + '</span>' : "";
        return "<p>" + reply + "<strong>" + esc(m.who) + ":</strong> " + esc(m.text) + when +
          ' <button type="button" class="small-btn' + (liked ? " liked" : "") + '" data-like-msg="' + i + '">♥ ' + (likes.length ? likes.length : "Like") + "</button>" +
          ' <button type="button" class="small-btn secondary" data-reply-msg="' + i + '">Reply</button>' +
          (canMod ? ' <button type="button" class="small-btn secondary" data-delete-msg="' + i + '">Remove</button>' : "") + "</p>";
      }).join("")
    : (state.messages.length ? "<p>Nothing matches that search.</p>" : "<p>No messages yet — say hello to your circle.</p>");
  // Keep the reply bar in step (it is shown while replying).
  const bar = document.getElementById("chatReplyBar");
  if (bar && !chatReplyTo) bar.hidden = true;
}

function renderCheckins() {
  document.getElementById("checkins").innerHTML = state.checkins.length
    ? state.checkins.map(function (c) {
        const owner = memberForName(c.who);
        if (owner && !canSeeMember(owner, "location")) {
          return '<div class="card"><strong>' + esc(c.who) + "</strong> isn't sharing their location.</div>";
        }
        const when = c.at ? formatWhen(c.at) : (c.when || "");
        const canEdit = canEditItem(c.who);
        return '<div class="card"><strong>' + esc(c.who) + '</strong> is at ' + esc(c.where) +
          (when ? ' <span class="small">(' + esc(when) + ')</span>' : "") +
          (canEdit ? ' <button type="button" class="small-btn" data-edit-checkin="' + c.id + '">Edit</button>' +
            ' <button type="button" class="small-btn secondary" data-delete-checkin="' + c.id + '">Delete</button>' : "") + '</div>';
      }).join("")
    : "<p>No check-ins yet — let the circle know where you are.</p>";
  renderCheckinMap();
}

// --- Check-in map (OpenStreetMap via Leaflet) ---
// One pin per member, for their latest check-in that has a location.
// Coordinates are stored on the check-in itself (lat/lng, next to
// the place and time already stored), so they travel in the circle
// document like everything else — no new Firebase field or rule.
// Nothing is tracked in the background and no location history is
// kept: only the latest check-in per member is pinned, and only
// while it is their latest. A member who turned off "Share location"
// is not pinned for other members (they still see their own).
function validCoords(lat, lng) {
  return typeof lat === "number" && typeof lng === "number" &&
    isFinite(lat) && isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}
// The check-ins to pin: latest one per member that has coordinates
// and that the person using the app may see.
function mapPins() {
  const byWho = {};
  (state.checkins || []).forEach(function (c) {
    if (!validCoords(c.lat, c.lng)) return;
    const owner = memberForName(c.who);
    if (owner && !canSeeMember(owner, "location")) return;
    const prev = byWho[c.who];
    if (!prev || (c.at || 0) >= (prev.at || 0)) byWho[c.who] = c;
  });
  return Object.keys(byWho).map(function (k) { return byWho[k]; });
}
function leafletAvailable() {
  return typeof window !== "undefined" && window.L && typeof window.L.map === "function";
}
let checkinMap = null;    // the Leaflet map, once created
let checkinMarkers = [];  // markers currently on it
function renderCheckinMap() {
  const mapEl = document.getElementById("checkinMap");
  const noteEl = document.getElementById("checkinMapNote");
  if (!mapEl) return;
  const pins = mapPins();
  // Leaflet didn't load (offline, or the CDN was blocked): the tab
  // still works as a list — say so in plain words, don't break it.
  if (!leafletAvailable()) {
    if (checkinMap) { try { checkinMap.remove(); } catch (e) { /* ignore */ } checkinMap = null; checkinMarkers = []; }
    mapEl.hidden = true;
    if (noteEl) { noteEl.hidden = false; noteEl.textContent = "The map needs an internet connection to load — your check-ins are listed below."; }
    return;
  }
  if (!pins.length) {
    if (checkinMap) { try { checkinMap.remove(); } catch (e) { /* ignore */ } checkinMap = null; checkinMarkers = []; }
    mapEl.hidden = true;
    if (noteEl) {
      noteEl.hidden = false;
      noteEl.textContent = state.checkins.length
        ? "Only check-ins shared with a location show on the map."
        : "No check-ins yet — check in with your location to see it on the map.";
    }
    return;
  }
  if (noteEl) noteEl.hidden = true;
  mapEl.hidden = false;
  try {
    if (!checkinMap) {
      checkinMap = window.L.map("checkinMap");
      window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(checkinMap);
    }
    checkinMarkers.forEach(function (m) { try { checkinMap.removeLayer(m); } catch (e) { /* ignore */ } });
    checkinMarkers = pins.map(function (c) {
      const when = c.at ? formatWhen(c.at) : "";
      const marker = window.L.marker([c.lat, c.lng]).addTo(checkinMap);
      marker.bindPopup("<strong>" + esc(c.who) + "</strong><br>" + esc(c.where) +
        (when ? "<br>" + esc(when) : ""));
      return marker;
    });
    if (pins.length === 1) checkinMap.setView([pins[0].lat, pins[0].lng], 13);
    else checkinMap.fitBounds(window.L.latLngBounds(pins.map(function (c) { return [c.lat, c.lng]; })).pad(0.2));
  } catch (e) { /* the map failed — the list below still works */ }
}
// The map is made while its tab may be hidden, so it has no size yet.
// When the Check-ins tab opens, give it its size again.
function refreshCheckinMap() {
  if (!checkinMap) { renderCheckinMap(); return; }
  try { checkinMap.invalidateSize(); } catch (e) { /* ignore */ }
}
// Leaflet loads deferred, after app.js runs — draw the map once the
// page (and Leaflet) has finished loading.
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("load", renderCheckinMap);
}

// "Use my location" on the check-in form: one tap, only when the
// person asks for it. The browser asks permission itself; nothing
// is tracked in the background, and the location is only kept for
// the next check-in (as lat/lng on that check-in), never as a
// history. Typing a place still works exactly as before.
let pendingCheckinLoc = null; // { lat, lng } for the next check-in, or null
function updateCheckinLocUI() {
  const btn = document.getElementById("checkinLocBtn");
  const note = document.getElementById("checkinLocNote");
  if (btn) btn.textContent = pendingCheckinLoc ? "Location added — tap to remove" : "Use my location";
  if (note) {
    note.hidden = !pendingCheckinLoc;
    note.textContent = pendingCheckinLoc ? "Your location will be shared with this check-in, as a pin on the map." : "";
  }
}
document.getElementById("checkinLocBtn").addEventListener("click", function () {
  if (!can("checkins")) return deny("Your role in this circle can't post check-ins yet. Ask the Host if you need it changed.");
  if (pendingCheckinLoc) { pendingCheckinLoc = null; updateCheckinLocUI(); return; }
  const geo = (typeof navigator !== "undefined") ? navigator.geolocation : null;
  if (!geo || !geo.getCurrentPosition) {
    showNotice("Your browser can't share your location — just type the place instead.");
    return;
  }
  geo.getCurrentPosition(function (pos) {
    const lat = pos && pos.coords ? pos.coords.latitude : null;
    const lng = pos && pos.coords ? pos.coords.longitude : null;
    if (!validCoords(lat, lng)) {
      showNotice("Couldn't get your location — just type the place instead.");
      return;
    }
    pendingCheckinLoc = { lat: lat, lng: lng };
    updateCheckinLocUI();
  }, function () {
    showNotice("Couldn't get your location — just type the place instead.");
  }, { timeout: 10000 });
});

// Composer poll options: reveal the next hidden option row (up to 6).
document.getElementById("composerPollAddOptionBtn").addEventListener("click", function () {
  const rows = pollOptionRows();
  const next = rows.find(function (r) { return r.hidden; });
  if (next) next.hidden = false;
  updatePollOptionsUI();
});

// Stories live on their own tab now, next to Chat. A Story can be
// text, a photo, or a short video — old text/photo Stories keep working.
function renderStories() {
  const canMod = can("manage");
  const el = document.getElementById("stories");
  if (!el) return;
  el.innerHTML = state.stories.length
    ? state.stories.map(function (s, i) {
        let media = "";
        if (s.videoURL) {
          media = '<p><video class="story-video" src="' + esc(s.videoURL) + '" controls preload="metadata"></video></p>';
        } else if (s.photoURL) {
          media = '<p><img class="story-photo" src="' + esc(s.photoURL) + '" alt="Photo shared with the circle"></p>';
        }
        const likes = Array.isArray(s.likes) ? s.likes : [];
        const liked = likes.indexOf(likeKey()) >= 0;
        const when = s.at ? '<span class="story-time"> · ' + esc(formatWhen(s.at)) + '</span>' : "";
        return '<div class="card"><strong>' + esc(s.who) + '</strong>' + when + media +
          (s.text ? '<p>' + esc(s.text) + '</p>' : "") +
          '<p><button type="button" class="small-btn' + (liked ? " liked" : "") + '" data-like-story="' + i + '">♥ ' + (likes.length ? likes.length : "Like") + "</button>" +
          (canMod ? ' <button type="button" class="small-btn secondary" data-delete-story="' + i + '">Remove</button>' : "") + "</p></div>";
      }).join("")
    : "<p>No Stories yet — tap “Create a post” above to share your first one.</p>";
}

// --- Phase 3 money: who owes whom, without banks ---
// Circall only keeps the record. No bank is connected, no card is
// stored, and no money moves inside the app — people pay each other
// however they already do, and mark it paid here.
var MONEY_CATEGORIES = ["Groceries", "Transport", "Home", "Eating out", "Streaming & bills", "Health", "Gifts", "Travel", "Other"];

function toCents(n) { return Math.round(Number(n || 0) * 100); }
function fromCents(c) { return c / 100; }
function moneyMemberNames(members) {
  return (members || []).map(function (m) { return memberDisplayName(m); }).filter(Boolean);
}
// Work out, in cents, what each person owes for one expense, from
// its split. Split types: even, shares, percent, exact. Rounding
// leftovers go to the largest share (or the first person, for even),
// so the shares always add up to the full amount.
function computeShares(amount, split) {
  const cents = toCents(amount);
  const people = (split && Array.isArray(split.for) && split.for.length ? split.for : []);
  const out = {};
  if (!people.length || cents <= 0) return out;
  if (!split || split.type === "even") {
    const each = Math.floor(cents / people.length);
    let rest = cents - each * people.length;
    people.forEach(function (p, i) { out[p] = each + (rest > 0 && i === 0 ? rest : 0); });
    return out;
  }
  const detail = (split && split.detail) || {};
  if (split.type === "shares") {
    let totalShares = 0;
    people.forEach(function (p) { totalShares += Number(detail[p]) || 0; });
    if (totalShares <= 0) return computeShares(amount, { type: "even", for: people });
    let assigned = 0; let biggest = people[0];
    people.forEach(function (p) {
      const share = Math.round(cents * (Number(detail[p]) || 0) / totalShares);
      out[p] = share; assigned += share;
      if ((Number(detail[p]) || 0) > (Number(detail[biggest]) || 0)) biggest = p;
    });
    out[biggest] += cents - assigned;
    return out;
  }
  if (split.type === "percent") {
    let assigned = 0; let biggest = people[0];
    people.forEach(function (p) {
      const share = Math.round(cents * (Number(detail[p]) || 0) / 100);
      out[p] = share; assigned += share;
      if ((Number(detail[p]) || 0) > (Number(detail[biggest]) || 0)) biggest = p;
    });
    out[biggest] += cents - assigned;
    return out;
  }
  if (split.type === "exact") {
    let assigned = 0; let biggest = people[0];
    people.forEach(function (p) {
      const share = toCents(detail[p]);
      out[p] = share; assigned += share;
      if (share > (out[biggest] || 0) && p !== biggest) biggest = p;
    });
    // Exact amounts should add up to the total; if they are a few
    // cents out (rounding), put the difference on the largest share.
    out[biggest] += cents - assigned;
    return out;
  }
  return computeShares(amount, { type: "even", for: people });
}
// Fill in the Phase 3 fields on one money entry. Returns true if
// anything was added (used by migration; new entries already have them).
function normalizeMoneyEntry(m, members) {
  let changed = false;
  if (!m.category) { m.category = "Other"; changed = true; }
  if (!m.split || !Array.isArray(m.split.for) || !m.split.for.length) {
    const people = moneyMemberNames(members);
    m.split = { type: "even", for: people.length ? people : [m.paidBy] };
    changed = true;
  }
  if (!m.owedBy) {
    m.owedBy = {};
    const shares = computeShares(m.amount, m.split);
    Object.keys(shares).forEach(function (p) { m.owedBy[p] = fromCents(shares[p]); });
    changed = true;
  }
  return changed;
}
// "2026-11-30" in local time, for repeating expenses.
function moneyTodayStr() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function moneyDateStr(ts) {
  const d = new Date(ts);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function moneyAddToDate(dateStr, frequency) {
  const parts = String(dateStr || "").split("-");
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (frequency === "weekly") d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + 1);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
// Balances for the whole circle, from entries minus what was paid
// back. pairwise: [{ from, to, amount }] — "from owes to amount".
// net[name]: positive means the circle owes them, negative means
// they owe the circle. paid[name] / owed[name] are lifetime totals.
function moneyBalances(list) {
  const entries = list || state.money || [];
  const pair = {}; // "debtor|creditor" -> cents owed
  const paid = {}; const owed = {};
  function addPair(debtor, creditor, cents) {
    if (!debtor || !creditor || debtor === creditor || !cents) return;
    const key = debtor + "|" + creditor;
    pair[key] = (pair[key] || 0) + cents;
    if (pair[key] <= 0) delete pair[key];
  }
  entries.forEach(function (m) {
    const amt = Number(m.amount) || 0;
    paid[m.paidBy] = (paid[m.paidBy] || 0) + amt;
    const shares = m.owedBy || computeShares(m.amount, m.split);
    Object.keys(shares).forEach(function (p) {
      const cents = toCents(shares[p]);
      owed[p] = (owed[p] || 0) + fromCents(cents);
      addPair(p, m.paidBy, cents);
    });
  });
  // When only some entries are visible (a member stopped sharing
  // money), only count money paid back between people who can be seen.
  const settlements = list
    ? (state.moneySettlements || []).filter(function (s) {
        return canSeeMember(memberForName(s.from), "money") || canSeeMember(memberForName(s.to), "money");
      })
    : (state.moneySettlements || []);
  settlements.forEach(function (s) {
    const cents = toCents(s.amount);
    // "from" paid "to" back: what from owes to drops by that amount.
    const key = s.from + "|" + s.to;
    const rev = s.to + "|" + s.from;
    if (pair[key]) {
      pair[key] -= cents;
      if (pair[key] <= 0) {
        if (pair[key] < 0) pair[rev] = (pair[rev] || 0) - pair[key];
        delete pair[key];
      }
    } else {
      // Paid back more than was owed (or the entry is gone): the
      // other way round is now owed.
      pair[rev] = (pair[rev] || 0) + cents;
    }
  });
  const pairwise = Object.keys(pair).map(function (key) {
    const parts = key.split("|");
    return { from: parts[0], to: parts[1], amount: fromCents(pair[key]) };
  }).filter(function (b) { return b.amount > 0.005; })
    .sort(function (a, b) { return b.amount - a.amount; });
  const net = {};
  Object.keys(paid).concat(Object.keys(owed)).forEach(function (p) {
    net[p] = Math.round(((paid[p] || 0) - (owed[p] || 0)) * 100) / 100;
  });
  // Settlements move money between people but don't change what was
  // spent; the pairwise list above already reflects them.
  return { pairwise: pairwise, net: net, paid: paid, owed: owed };
}
// Monthly summary for one month ("YYYY-MM"): per person, what they
// paid, what they owed, and their balance that month (settlements
// in that month count as paid back).
function moneyMonthlySummary(monthStr, list) {
  const entries = list || state.money || [];
  const people = {};
  function person(p) {
    if (!people[p]) people[p] = { name: p, paid: 0, owed: 0, settled: 0, balance: 0 };
    return people[p];
  }
  entries.forEach(function (m) {
    if (monthStr && moneyMonthOf(m) !== monthStr) return;
    person(m.paidBy).paid += Number(m.amount) || 0;
    const shares = m.owedBy || computeShares(m.amount, m.split);
    Object.keys(shares).forEach(function (p) { person(p).owed += Number(shares[p]) || 0; });
  });
  (list
    ? (state.moneySettlements || []).filter(function (s) {
        return canSeeMember(memberForName(s.from), "money") || canSeeMember(memberForName(s.to), "money");
      })
    : (state.moneySettlements || [])).forEach(function (s) {
    if (monthStr && moneyDateStr(s.at).slice(0, 7) !== monthStr) return;
    person(s.from).settled += Number(s.amount) || 0;
    person(s.to).settled -= Number(s.amount) || 0;
  });
  return Object.keys(people).map(function (p) {
    const row = people[p];
    row.balance = Math.round((row.paid - row.owed + row.settled) * 100) / 100;
    row.paid = Math.round(row.paid * 100) / 100;
    row.owed = Math.round(row.owed * 100) / 100;
    row.settled = Math.round(row.settled * 100) / 100;
    return row;
  }).sort(function (a, b) { return a.name.localeCompare(b.name); });
}
// Totals per category for one month ("YYYY-MM", or "" for all time).
function moneyCategoryTotals(monthStr, list) {
  const totals = {};
  (list || state.money || []).forEach(function (m) {
    if (monthStr && moneyMonthOf(m) !== monthStr) return;
    const cat = m.category || "Other";
    totals[cat] = (totals[cat] || 0) + (Number(m.amount) || 0);
  });
  return Object.keys(totals).map(function (cat) {
    return { category: cat, total: Math.round(totals[cat] * 100) / 100 };
  }).sort(function (a, b) { return b.total - a.total; });
}
// Repeating expenses: post any that are due, and move each one on
// to its next date. This only adds the record — it never charges
// anyone or moves any money. Idempotent: a posted entry moves the
// next date forward, so calling it again does not post it twice.
function postDueRecurring() {
  if (!state.circle || !Array.isArray(state.moneyRecurring)) return;
  const today = moneyTodayStr();
  let posted = false;
  state.moneyRecurring.forEach(function (r) {
    if (!r.active || !r.nextDate) return;
    let guard = 0;
    while (r.nextDate <= today && guard < 53) {
      guard++;
      const entry = {
        id: state.nextId++,
        what: r.what,
        amount: r.amount,
        paidBy: r.paidBy,
        category: r.category || "Other",
        split: r.split || { type: "even", for: moneyMemberNames(state.members) },
        at: Date.now(),
        recurringId: r.id
      };
      normalizeMoneyEntry(entry, state.members);
      state.money.push(entry);
      logActivity("money", "Repeating: " + r.what + " — " + money(r.amount) + " paid by " + r.paidBy);
      r.nextDate = moneyAddToDate(r.nextDate, r.frequency || "monthly");
      posted = true;
    }
  });
  if (posted) save(state);
}
// Split detail box: "Alex:2, Jordan:1" (shares), "Alex:60, Jordan:40"
// (percent) or "Alex:24.50, Jordan:10" (exact amounts). Returns the
// map, or null (and shows a plain note) when it doesn't add up.
function parseSplitDetail(text, type, people) {
  const detail = {};
  const raw = String(text || "").trim();
  if (!raw) return null;
  raw.split(",").forEach(function (bit) {
    const i = bit.lastIndexOf(":");
    if (i < 0) return;
    const name = bit.slice(0, i).trim();
    const val = parseFloat(bit.slice(i + 1));
    if (name && !isNaN(val)) detail[name] = val;
  });
  const missing = people.filter(function (p) { return detail[p] === undefined; });
  if (missing.length) {
    showNotice("Add a " + (type === "shares" ? "share" : type === "percent" ? "percent" : "amount") + " for " + missing.join(", ") + " too.");
    return null;
  }
  return detail;
}
function splitDetailHint(type) {
  if (type === "shares") return "Shares, e.g. Alex:2, Jordan:1 — Alex covers two shares, Jordan one.";
  if (type === "percent") return "Percents that add to 100, e.g. Alex:60, Jordan:40.";
  if (type === "exact") return "Exact amounts that add to the total, e.g. Alex:24.50, Jordan:10.";
  return "Split evenly between everyone ticked below.";
}
function updateMoneySplitUI() {
  const sel = document.getElementById("moneySplitType");
  const detail = document.getElementById("moneySplitDetail");
  const hint = document.getElementById("moneySplitHint");
  if (!sel) return;
  const type = sel.value || "even";
  if (detail) {
    detail.hidden = type === "even";
    detail.placeholder = type === "shares" ? "Alex:2, Jordan:1" : type === "percent" ? "Alex:60, Jordan:40" : "Alex:24.50, Jordan:10";
  }
  if (hint) hint.textContent = splitDetailHint(type);
}
// The people ticked in the "For" list on the add-expense form.
// Falls back to everyone in the circle.
function moneyForPeople() {
  const names = moneyMemberNames(state.members);
  if (typeof document === "undefined") return names;
  const boxes = document.querySelectorAll("#moneyForList input[type=checkbox]:checked");
  if (boxes && boxes.length) {
    const picked = [];
    boxes.forEach(function (b) { if (b.dataset && b.dataset.moneyFor) picked.push(b.dataset.moneyFor); });
    if (picked.length) return picked;
  }
  return names;
}
// Settle-up form state (which balance is being paid back).
let settleFrom = "";
let settleTo = "";
let settleBalance = 0;
function openSettleForm(from, to, amount) {
  if (!can("money")) return deny("Your role in this circle can't mark money as paid yet. Ask the Host if you need it changed.");
  settleFrom = from; settleTo = to; settleBalance = amount;
  const form = document.getElementById("moneySettleForm");
  const text = document.getElementById("settleText");
  const amt = document.getElementById("settleAmount");
  if (text) text.textContent = from + " owes " + to + " " + money(amount) + ". How much was paid back?";
  if (amt) { amt.value = amount.toFixed(2); amt.max = amount.toFixed(2); }
  if (form) form.hidden = false;
  if (form && form.scrollIntoView) form.scrollIntoView();
}
// The money log as a spreadsheet file (CSV). Pure — no download,
// so it can be tested and reused.
function buildMoneyCsv(list) {
  const entries = list || state.money || [];
  function q(v) { return '"' + String(v === undefined || v === null ? "" : v).replace(/"/g, '""') + '"'; }
  const lines = [];
  lines.push(["Date", "What", "Category", "Paid by", "Amount", "Split", "Owed by"].map(q).join(","));
  entries.slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0); }).forEach(function (m) {
    const owed = Object.keys(m.owedBy || {}).map(function (p) { return p + " " + money(m.owedBy[p]); }).join("; ");
    lines.push([
      m.at ? moneyDateStr(m.at) : "", m.what, m.category || "Other", m.paidBy,
      (Number(m.amount) || 0).toFixed(2),
      (m.split && m.split.type) || "even", owed
    ].map(q).join(","));
  });
  lines.push("");
  lines.push(["Settlements — money paid back"].map(q).join(","));
  lines.push(["Date", "From", "To", "Amount"].map(q).join(","));
  (list
    ? (state.moneySettlements || []).filter(function (s) {
        return canSeeMember(memberForName(s.from), "money") || canSeeMember(memberForName(s.to), "money");
      })
    : (state.moneySettlements || [])).slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0); }).forEach(function (s) {
    lines.push([s.at ? moneyDateStr(s.at) : "", s.from, s.to, (Number(s.amount) || 0).toFixed(2)].map(q).join(","));
  });
  lines.push("");
  lines.push(["Who owes whom now"].map(q).join(","));
  lines.push(["From", "To", "Amount"].map(q).join(","));
  moneyBalances(list).pairwise.forEach(function (b) {
    lines.push([b.from, b.to, b.amount.toFixed(2)].map(q).join(","));
  });
  return lines.join("\n");
}
function downloadMoneyCsv() {
  const csv = buildMoneyCsv(visibleMoneyEntries());
  if (typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
    showNotice("Couldn't download the file on this device — try again in the browser.");
    return;
  }
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "circall-money.csv";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

function moneyMonthOf(m) {
  if (!m.at) return "";
  const d = new Date(m.at);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}
function renderMoney() {
  postDueRecurring();
  const visible = visibleMoneyEntries();
  const total = visible.reduce(function (sum, m) { return sum + Number(m.amount); }, 0);
  const balances = moneyBalances(visible);
  const canAdd = can("money");
  const summaryEl = document.getElementById("moneySummary");
  if (summaryEl) {
    let html = '<div class="card"><strong>Total spent: ' + money(total) + '</strong><br>' +
      '<span class="small">No bank accounts, no card details — pay each other however you already do. Circall only keeps the record.</span></div>';
    html += '<div class="card"><h3>Who owes whom</h3>';
    if (balances.pairwise.length) {
      html += balances.pairwise.map(function (b) {
        return '<p class="balance-row"><strong>' + esc(b.from) + ' owes ' + esc(b.to) + ' ' + money(b.amount) + '</strong>' +
          (canAdd ? ' <button type="button" class="small-btn" data-settle="' + esc(b.from) + '|' + esc(b.to) + '">Settle up</button>' : "") + '</p>';
      }).join("");
      if (!canAdd) html += '<p class="small">Only people who can add money can mark a payment as paid. Ask the Host if you need it changed.</p>';
    } else {
      html += '<p class="settled">Everyone is settled up.</p>';
    }
    html += '</div>';
    summaryEl.innerHTML = html;
  }
  // "Paid by?" is a member picker, not free text — a typed name used
  // to create a phantom person in the balances. Pick from the circle.
  [["moneyWho"], ["recWho"]].forEach(function (pair) {
    const sel = document.getElementById(pair[0]);
    if (!sel) return;
    const names = moneyMemberNames(state.members);
    const cur = sel.value;
    sel.innerHTML = names.map(function (n) {
      return '<option value="' + esc(n) + '">' + esc(n) + '</option>';
    }).join("");
    if (names.indexOf(cur) >= 0) sel.value = cur;
    else if (names.indexOf(myDisplayName()) >= 0) sel.value = myDisplayName();
    else if (names.length) sel.value = names[0];
  });
  // "For" checkboxes: who this expense is for (a subset is fine).
  const forList = document.getElementById("moneyForList");
  if (forList) {
    const names = moneyMemberNames(state.members);
    forList.innerHTML = names.length
      ? names.map(function (n) {
          return '<label><input type="checkbox" data-money-for="' + esc(n) + '" checked> ' + esc(n) + '</label>';
        }).join("")
      : '<span class="small">Add members first, then tick who this was for.</span>';
  }
  updateMoneySplitUI();
  const personSel = document.getElementById("moneyPerson");
  if (personSel) {
    const people = [];
    state.money.forEach(function (m) { if (m.paidBy && people.indexOf(m.paidBy) < 0) people.push(m.paidBy); });
    const curP = personSel.value;
    personSel.innerHTML = '<option value="">Everyone</option>' + people.map(function (p) { return '<option value="' + esc(p) + '">' + esc(p) + '</option>'; }).join("");
    if (curP) personSel.value = curP;
  }
  const monthSel = document.getElementById("moneyMonth");
  if (monthSel) {
    const months = [];
    state.money.forEach(function (m) { const mo = moneyMonthOf(m); if (mo && months.indexOf(mo) < 0) months.push(mo); });
    months.sort().reverse();
    const curM = monthSel.value;
    monthSel.innerHTML = '<option value="">All months</option>' + months.map(function (mo) { return '<option value="' + mo + '">' + mo + '</option>'; }).join("");
    if (curM) monthSel.value = curM;
  }
  const shown = state.money.filter(function (m) {
    if (moneyPerson && m.paidBy !== moneyPerson) return false;
    if (moneyMonth && moneyMonthOf(m) !== moneyMonth) return false;
    return true;
  });
  const logEl = document.getElementById("moneyLog");
  if (logEl) {
    logEl.innerHTML = shown.length
      ? shown.slice().reverse().map(function (m) {
          if (!canSeeMember(memberForName(m.paidBy), "money")) {
            return '<div class="card"><strong>' + esc(m.paidBy) + "</strong> isn't sharing money.</div>";
          }
          const owed = Object.keys(m.owedBy || {}).map(function (p) { return esc(p) + " " + money(m.owedBy[p]); }).join(", ");
          const canEdit = canEditItem(m.paidBy);
          return '<div class="card"><strong>' + esc(m.what) + '</strong> — <strong>' + money(m.amount) +
            '</strong> <span class="small">paid by ' + esc(m.paidBy) + (m.category ? ' · ' + esc(m.category) : "") +
            (m.at ? ' · ' + new Date(m.at).toLocaleDateString() : "") + '</span>' +
            (owed ? '<p class="small">Owed: ' + owed + '</p>' : "") +
            (canEdit ? '<p><button type="button" class="small-btn" data-edit-money="' + m.id + '">Edit</button> ' +
              '<button type="button" class="small-btn secondary" data-delete-money="' + m.id + '">Delete</button></p>' : "") + '</div>';
        }).join("")
      : (state.money.length ? "<p>Nothing matches those filters.</p>" : "<p>No expenses yet — add the first one below.</p>");
  }
  // Money paid back.
  const settleEl = document.getElementById("moneySettlements");
  if (settleEl) {
    const visibleSettlements = (state.moneySettlements || []).filter(function (s) {
      return canSeeMember(memberForName(s.from), "money") || canSeeMember(memberForName(s.to), "money");
    });
    settleEl.innerHTML = visibleSettlements.length
      ? visibleSettlements.slice().reverse().map(function (s) {
          return '<div class="card"><strong>' + esc(s.from) + ' paid ' + esc(s.to) + ' ' + money(s.amount) + '</strong>' +
            (s.at ? ' <span class="small">' + new Date(s.at).toLocaleDateString() + '</span>' : "") + '</div>';
        }).join("")
      : "<p class=\"small\">Nothing paid back yet.</p>";
  }
  // Repeating expenses.
  const recEl = document.getElementById("moneyRecurringList");
  if (recEl) {
    const active = (state.moneyRecurring || []).filter(function (r) { return r.active; });
    recEl.innerHTML = active.length
      ? active.map(function (r) {
          if (!canSeeMember(memberForName(r.paidBy), "money")) {
            return '<div class="card"><strong>' + esc(r.paidBy) + "</strong> isn't sharing money.</div>";
          }
          return '<div class="card"><strong>' + esc(r.what) + '</strong> — <strong>' + money(r.amount) + '</strong>' +
            ' <span class="small">paid by ' + esc(r.paidBy) + ' · ' + esc(r.frequency || "monthly") +
            ' · next on ' + esc(r.nextDate || "") + '</span>' +
            (canAdd ? ' <button type="button" class="small-btn secondary" data-stop-recurring="' + r.id + '">Stop</button>' : "") + '</div>';
        }).join("")
      : "<p class=\"small\">No repeating expenses yet — rent share, streaming, or a regular grocery run, for example.</p>";
  }
  // Summaries: per category and per person, for the month filter
  // (or all time when no month is picked).
  const sumEl = document.getElementById("moneySummaries");
  if (sumEl) {
    const monthLabel = moneyMonth ? moneyMonth : "All time";
    const cats = moneyCategoryTotals(moneyMonth, visible);
    const rows = moneyMonthlySummary(moneyMonth, visible);
    let html = '<div class="card"><h3>' + esc(monthLabel) + ' by category</h3>' +
      (cats.length
        ? cats.map(function (c) { return '<p class="part"><span>' + esc(c.category) + '</span><strong>' + money(c.total) + '</strong></p>'; }).join("")
        : '<p class="small">No expenses in this period yet.</p>') + '</div>';
    html += '<div class="card"><h3>' + esc(monthLabel) + ' per person</h3>';
    if (rows.length) {
      html += '<div class="table-wrap"><table class="money-table"><thead><tr><th>Person</th><th>Paid</th><th>Owed</th><th>Balance</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr><td>' + esc(r.name) + '</td><td>' + money(r.paid) + '</td><td>' + money(r.owed) + '</td><td>' +
            (r.balance > 0.005 ? 'Owed ' + money(r.balance) : r.balance < -0.005 ? 'Owes ' + money(-r.balance) : 'Settled up') + '</td></tr>';
        }).join("") + '</tbody></table></div>';
    } else {
      html += '<p class="small">No money in this period yet.</p>';
    }
    html += '</div>';
    sumEl.innerHTML = html;
  }
}

function renderGoals() {
  document.getElementById("goals").innerHTML = state.goals.length
    ? state.goals.map(function (g) {
        const target = Number(g.target) || 0;
        const pct = target ? Math.min(100, Math.round((g.current / target) * 100)) : 0;
        const unit = g.unit ? " " + esc(g.unit) : "";
        const progress = target
          ? g.current + " of " + target + unit + " (" + pct + "%)"
          : g.current + unit;
        const due = g.dueDate
          ? '<p class="small">Target date: ' + esc(new Date(g.dueDate + "T12:00:00").toLocaleDateString()) + '</p>'
          : "";
        const canEdit = canEditItem(g.who);
        const undo = (g.undoStack || []).length
          ? ' <button type="button" class="small-btn secondary" data-goal-undo="' + g.id + '">Undo</button>'
          : "";
        return '<div class="card"><h3>' + esc(g.title) + '</h3>' +
          '<p>' + progress + '</p>' + due +
          (target ? '<div class="progress"><div style="width:' + pct + '%"></div></div>' : "") +
          '<p><button type="button" class="small-btn" data-goal-plus="' + g.id + '">+1 progress</button>' + undo +
          (canEdit ? ' <button type="button" class="small-btn" data-edit-goal="' + g.id + '">Edit</button>' +
            ' <button type="button" class="small-btn secondary" data-delete-goal="' + g.id + '">Delete</button>' : "") + '</p></div>';
      }).join("")
    : "<p>No goals yet — add something to work toward together.</p>";
}

// --- Polls (Phase 4) ---
// A poll is created in the "Create a post" composer (Poll choice)
// and posted to Chat as a poll post, where everyone votes inline.
// Polls live in the circle document as state.polls, travelling the
// same way as requests/chat/money — no Firebase change. One vote
// per member, changeable while the poll is open; votes are open
// (voter names are shown), like a family circle. Creating a poll
// uses the same permission as posting a request; voting is open to
// every member, like replying in chat.
function pollVoterKey(m) {
  if (!m) return "";
  return m.uid ? m.uid : "local:" + memberDisplayName(m);
}
// The name shown for a voter key (same keys as chat/Story likes).
function voterDisplayName(key) {
  const m = (state.members || []).find(function (x) { return pollVoterKey(x) === key; });
  if (m) return memberDisplayName(m);
  if (key && key.indexOf("local:") === 0) return key.slice(6);
  return key || "";
}
// How many different members have voted on this poll.
function pollVoterCount(p) {
  const seen = {};
  (p.options || []).forEach(function (o) {
    (o.votes || []).forEach(function (v) { seen[v] = true; });
  });
  return Object.keys(seen).length;
}
// Joined members who have not voted yet.
function pollNonVoters(p) {
  const voted = {};
  (p.options || []).forEach(function (o) {
    (o.votes || []).forEach(function (v) { voted[v] = true; });
  });
  return (state.members || []).filter(function (m) { return !m.pending && !voted[pollVoterKey(m)]; })
    .map(function (m) { return memberDisplayName(m); });
}
// The option(s) with the most votes (empty when nobody has voted).
function pollWinner(p) {
  let best = 0;
  (p.options || []).forEach(function (o) { best = Math.max(best, (o.votes || []).length); });
  if (!best) return [];
  return (p.options || []).filter(function (o) { return (o.votes || []).length === best; });
}
// The option rows in the composer (2 shown to start, up to 6).
function pollOptionRows() {
  const wrap = document.getElementById("composerPollOptions");
  if (!wrap || !wrap.querySelectorAll) return [];
  return Array.prototype.slice.call(wrap.querySelectorAll(".poll-option-row"));
}
function updatePollOptionsUI() {
  const rows = pollOptionRows();
  const visible = rows.filter(function (r) { return !r.hidden; });
  const addBtn = document.getElementById("composerPollAddOptionBtn");
  if (addBtn) addBtn.hidden = visible.length >= 6;
  rows.forEach(function (r) {
    const btn = r.querySelector ? r.querySelector("[data-poll-remove-option]") : null;
    if (btn) btn.hidden = visible.length <= 2;
  });
}
function resetPollOptionRows() {
  pollOptionRows().forEach(function (r, i) {
    r.hidden = i >= 2;
    const inp = r.querySelector ? r.querySelector("input") : null;
    if (inp) inp.value = "";
  });
  updatePollOptionsUI();
}
// Build a poll from a question and option labels. Returns the poll,
// or null when it can't be made (with a plain message, no pop-up).
function createPoll(question, labels) {
  if (!can("requests")) { deny("Your role in this circle can't post polls yet. Ask the Host if you need it changed."); return null; }
  question = (question || "").trim();
  labels = (labels || []).map(function (s) { return String(s || "").trim(); }).filter(Boolean);
  if (!question) { showNotice("Write a question first."); return null; }
  if (labels.length < 2) { showNotice("A poll needs at least two options."); return null; }
  const poll = {
    id: state.nextId++,
    question: question,
    by: myDisplayName(),
    at: Date.now(),
    closed: false,
    options: labels.slice(0, 6).map(function (label) {
      return { id: state.nextId++, label: label, votes: [] };
    })
  };
  state.polls.push(poll);
  return poll;
}
// Vote (or change a vote) on an open poll. One vote per member:
// the old vote is taken off before the new one goes on. The key is
// the voter's member key (their account id, or "local:Name") — the
// same key non-voters are worked out from, so a vote always counts
// the voter as having voted.
function voteInPoll(pollId, optionId) {
  const p = (state.polls || []).find(function (x) { return x.id === pollId; });
  if (!p || p.closed) return false;
  const me = myMember();
  if (!me) return false;
  const key = pollVoterKey(me);
  (p.options || []).forEach(function (o) {
    o.votes = (o.votes || []).filter(function (v) { return v !== key; });
  });
  const opt = (p.options || []).find(function (o) { return o.id === optionId; });
  if (!opt) return false;
  opt.votes.push(key);
  save(state); renderChat(); renderHome();
  return true;
}
// Close a poll: the creator, or anyone who runs the circle.
function closePoll(pollId) {
  const p = (state.polls || []).find(function (x) { return x.id === pollId; });
  if (!p || p.closed) return false;
  if (!(isItemOwner(p.by) || can("manage"))) return deny();
  p.closed = true;
  logActivity("poll", "Poll closed: " + p.question);
  save(state); renderChat(); renderHome();
  return true;
}
// One poll, as it shows inside a Chat message: options with counts
// and percentages, who voted for each, who has not voted yet, and
// Close / Delete for the creator or someone who runs the circle.
function pollCardHtml(p) {
  const total = pollVoterCount(p);
  const nonVoters = pollNonVoters(p);
  const winners = pollWinner(p);
  const me = myMember();
  const myKey = me ? pollVoterKey(me) : "";
  let html = '<p><strong>Poll:</strong> ' + esc(p.question) + '</p>' +
    '<p class="small">Asked by ' + esc(p.by || "Someone") + (p.at ? ' · ' + esc(formatWhen(p.at)) : '') + (p.closed ? ' · Closed' : '') + '</p>';
  html += (p.options || []).map(function (o) {
    const votes = (o.votes || []).length;
    const pct = total ? Math.round((votes / total) * 100) : 0;
    const names = (o.votes || []).map(voterDisplayName).filter(Boolean);
    const mine = myKey && (o.votes || []).indexOf(myKey) >= 0;
    const bar = '<span class="poll-bar"><span style="width:' + pct + '%"></span></span>';
    const isWinner = p.closed && winners.indexOf(o) >= 0;
    if (p.closed) {
      return '<div class="poll-result' + (isWinner ? " poll-winner" : "") + '"><strong>' + esc(o.label) + '</strong> — ' + votes + ' vote' + (votes === 1 ? "" : "s") + ' (' + pct + '%)' + bar +
        (names.length ? '<span class="small">' + names.map(esc).join(", ") + '</span>' : "") + '</div>';
    }
    return '<button type="button" class="poll-vote' + (mine ? " poll-voted" : "") + '" data-vote-poll="' + p.id + '" data-vote-option="' + o.id + '">' +
      '<strong>' + esc(o.label) + '</strong> — ' + votes + ' vote' + (votes === 1 ? "" : "s") + ' (' + pct + '%)' + bar +
      (names.length ? '<span class="small">' + names.map(esc).join(", ") + '</span>' : "") + '</button>';
  }).join("");
  html += '<p class="small">' + total + ' voter' + (total === 1 ? "" : "s") +
    (nonVoters.length ? ' · Not voted yet: ' + nonVoters.map(esc).join(", ") : "") + '</p>';
  if (p.closed) {
    html += winners.length
      ? '<p><strong>Most votes: ' + winners.map(function (o) { return esc(o.label); }).join(", ") + '</strong></p>'
      : '<p class="small">Nobody voted on this poll.</p>';
  }
  const canClose = !p.closed && (isItemOwner(p.by) || can("manage"));
  const canRemove = canEditItem(p.by);
  if (canClose) html += '<p><button type="button" class="small-btn" data-close-poll="' + p.id + '">Close poll</button></p>';
  if (canRemove) html += '<p><button type="button" class="small-btn secondary" data-delete-poll="' + p.id + '">Delete</button></p>';
  return html;
}

// --- Simple 1:1 direct messages (Phase 4) ---
// One thread per pair of members, kept in the circle document like
// chat. A thread is private: it shows only to its two members, never
// in group chat or the Home activity feed, and nothing about it is
// logged to the feed. If someone leaves or is removed, their threads
// are hidden — the messages are kept, just not shown. Text only:
// no photos, no polls in DMs, no group DMs, no read receipts.
let activeDmId = null; // the thread open in the Chat tab, or null

function dmMemberById(id) {
  return (state.members || []).find(function (m) { return m.id === id; }) || null;
}
// The two members of a thread, in a fixed order, so the same pair
// always finds the same thread whichever of them starts it.
function dmPairKey(a, b) {
  return [a, b].sort(function (x, y) { return x - y; }).join("|");
}
function dmThreadFor(otherId) {
  const me = myMember();
  if (!me) return null;
  const key = dmPairKey(me.id, otherId);
  return (state.dms || []).find(function (t) {
    return t.members && t.members.length === 2 && dmPairKey(t.members[0], t.members[1]) === key;
  }) || null;
}
// The other person in a thread (null when they are no longer a member).
function dmOther(t) {
  const me = myMember();
  if (!me || !t || !Array.isArray(t.members)) return null;
  const otherId = t.members[0] === me.id ? t.members[1] : t.members[0];
  return dmMemberById(otherId);
}
// Threads I can see: I am in them, both of us are still members
// who have joined, and DMs are currently allowed for this pair
// (see dmAllowedWith below). Hidden threads are not deleted —
// they just don't show, and come back when DMs are allowed again.
function myDmThreads() {
  const me = myMember();
  if (!me) return [];
  return (state.dms || []).filter(function (t) {
    if (!t.members || t.members.indexOf(me.id) < 0) return false;
    const other = dmOther(t);
    return !!(other && !other.pending) && dmAllowedWith(other);
  });
}
// Unread messages in a thread for the person using the app: sent by
// the other person after the last time I opened this thread.
function dmUnread(t) {
  const me = myMember();
  if (!me || !t) return 0;
  const read = (state.dmRead && state.dmRead[likeKey()] && state.dmRead[likeKey()][t.id]) || 0;
  let n = 0;
  (t.messages || []).forEach(function (m) {
    if (m.byId !== me.id && (m.at || 0) > read) n++;
  });
  return n;
}
function dmTotalUnread() {
  return myDmThreads().reduce(function (sum, t) { return sum + dmUnread(t); }, 0);
}
function markDmRead(t) {
  if (!t || dmUnread(t) === 0) return;
  if (!state.dmRead) state.dmRead = {};
  const key = likeKey();
  if (!state.dmRead[key]) state.dmRead[key] = {};
  state.dmRead[key][t.id] = Date.now();
  save(state);
}
// Can this person START a new DM thread? In a strict group only the
// people the Host picked (plus the Host) can start new posts — the
// same rule as starting a chat message. Replying inside a thread
// that already exists is never limited: if someone started a thread
// with you, you can answer it.
function canStartDm() {
  if (!myRole()) return false;
  if (!state.settings || !state.settings.strictPosting) return true;
  if (isHost()) return true;
  const me = myMember();
  if (!me) return false;
  return (state.settings.strictPosters || []).indexOf(me.id) >= 0;
}
// --- DM toggles: three levels, all must allow a thread to be used ---
// 1. Circle level (Host only): "Allow direct messages in this
//    circle" — off hides DMs for everyone, on brings them back.
// 2. Per member (Host only): the Host can block one member — that
//    person can't start a DM and can't be messaged.
// 3. Personal (each member's own choice): who can DM me —
//    "Everyone in the circle" or "No one". The Host cannot override
//    someone's "No one". Missing values count as allowed, so
//    existing circles and members get DMs on.
function dmCircleOn() {
  return !state.settings || state.settings.allowDMs !== false;
}
function dmHostAllows(m) {
  return !m || m.dmAllowed !== false;
}
function dmPersonalAllows(m) {
  return !m || m.dmForMe !== "none";
}
// Is a thread between me and `other` currently allowed — from my
// side, and theirs? All three checks must pass, for both people:
// a thread is only shown when it is allowed for everyone in it.
function dmAllowedWith(other) {
  const me = myMember();
  if (!me || !other) return false;
  return dmCircleOn() && dmHostAllows(me) && dmHostAllows(other) &&
    dmPersonalAllows(me) && dmPersonalAllows(other);
}
// Open a private thread with one member: from their Message button
// on the Circle tab, or from the conversation list. Creates the
// thread when there isn't one yet, and shows it in the Chat tab.
function openDm(otherId) {
  const me = myMember();
  if (!me) return deny("Join the circle first — direct messages are only for members.");
  if (otherId === me.id) return false;
  const other = dmMemberById(otherId);
  if (!other || other.pending) return deny("That person hasn't joined yet, so you can't message them directly.");
  const t = dmThreadFor(otherId);
  if (t) {
    if (!dmAllowedWith(other)) {
      // The thread exists, but DMs are off for this pair now — open
      // it anyway, so the plain note shows instead of the messages.
      activeDmId = t.id;
      switchTab("chat");
      renderDms();
      return false;
    }
  } else {
    // No thread yet — each toggle gets its own plain note, so the
    // person knows which one is stopping them.
    if (!dmCircleOn()) return deny("Direct messages are turned off in this circle.");
    if (!dmHostAllows(me)) return deny("Direct messages are turned off for you in this circle. Ask the Host if you need it changed.");
    if (!dmHostAllows(other)) return deny("Direct messages with " + memberDisplayName(other) + " are turned off.");
    if (!dmPersonalAllows(other)) return deny(memberDisplayName(other) + " has turned off direct messages.");
    if (!dmPersonalAllows(me)) return deny("You've turned off direct messages — change who can message you on the Circle tab to message people.");
    if (!canStartDm()) return deny("Only selected members can start new conversations in this circle — but you can still reply if someone messages you. Ask the Host if you need it changed.");
    const created = { id: state.nextId++, members: [me.id, otherId].sort(function (a, b) { return a - b; }), messages: [] };
    state.dms.push(created);
    save(state);
    activeDmId = created.id;
    markDmRead(created);
    switchTab("chat");
    renderDms();
    const input = document.getElementById("dmInput");
    if (input) input.focus();
    return true;
  }
  activeDmId = t.id;
  markDmRead(t);
  switchTab("chat");
  renderDms();
  const input = document.getElementById("dmInput");
  if (input) input.focus();
  return true;
}
// The thread open right now (null when the list is showing instead).
// This finds the thread even when DMs are off for it — renderDms
// then shows the plain "turned off" note instead of the messages.
// A thread whose other person left the circle is not openable at all.
function activeDmThread() {
  if (!activeDmId) return null;
  const me = myMember();
  if (!me) return null;
  const t = (state.dms || []).find(function (x) { return x.id === activeDmId; });
  if (!t || !t.members || t.members.indexOf(me.id) < 0) { activeDmId = null; return null; }
  const other = dmOther(t);
  if (!other || other.pending) { activeDmId = null; return null; }
  return t;
}
// Send a text message in the open thread. Only the two people in it
// can see it — nothing is added to group chat or the activity feed.
// If DMs were turned off for this pair since the thread opened,
// sending stops too (the thread view says so in plain words).
function sendDm(text) {
  const t = activeDmThread();
  const me = myMember();
  if (!t || !me) return false;
  if (!dmAllowedWith(dmOther(t))) return deny("Direct messages with " + memberDisplayName(dmOther(t)) + " are turned off.");
  text = (text || "").trim();
  if (!text) return false;
  t.messages.push({ id: state.nextId++, by: myDisplayName(), byId: me.id, text: text, at: Date.now() });
  markDmRead(t);
  save(state);
  renderDms();
  return true;
}
// Delete one DM message: the person who sent it, or someone who runs
// the circle. It is removed for both people.
function deleteDmMessage(threadId, msgId) {
  const t = (state.dms || []).find(function (x) { return x.id === threadId; });
  if (!t) return false;
  const m = (t.messages || []).find(function (x) { return x.id === msgId; });
  if (!m) return false;
  const me = myMember();
  if (!(me && m.byId === me.id) && !can("manage")) return deny();
  showConfirm("Remove this message? It will be gone for both of you.", function () {
    t.messages = t.messages.filter(function (x) { return x.id !== msgId; });
    save(state); renderDms(); showNotice("Message removed.");
  }, "Remove");
  return true;
}
// Clear a whole thread's messages (someone who runs the circle only).
// The thread itself stays, so the two people can message again.
function clearDmThread(threadId) {
  const t = (state.dms || []).find(function (x) { return x.id === threadId; });
  if (!t || !can("manage")) return deny();
  showConfirm("Clear this whole conversation? All its messages will be gone for both of you.", function () {
    t.messages = [];
    save(state); renderDms(); showNotice("Conversation cleared.");
  }, "Clear");
  return true;
}

// --- Direct messages on the Chat tab ---
// The list of my conversations (newest first), and the open thread.
// The Chat tab button carries the unread count as a badge. When the
// Host turns DMs off for the whole circle, the whole section hides
// (no list, no Message buttons elsewhere) — threads come back when
// it is turned on again. When an open thread is off for its pair
// (Host-blocked, or one of them set "No one"), the thread view shows
// a plain note instead of the messages and the send box.
function renderDms() {
  const sectionEl = document.getElementById("dmSection");
  const listEl = document.getElementById("dmList");
  const threadEl = document.getElementById("dmThread");
  const badge = document.getElementById("dmBadge");
  const total = dmCircleOn() ? dmTotalUnread() : 0;
  if (badge) { badge.hidden = total === 0; badge.textContent = total ? String(total) : ""; }
  if (sectionEl) sectionEl.hidden = !dmCircleOn();
  if (!dmCircleOn()) return;
  if (!listEl || !threadEl) return;
  const threads = myDmThreads().slice().sort(function (a, b) {
    const la = (a.messages || []).length ? a.messages[a.messages.length - 1].at || 0 : 0;
    const lb = (b.messages || []).length ? b.messages[b.messages.length - 1].at || 0 : 0;
    return lb - la;
  });
  const t = activeDmThread();
  // The list is always kept fresh, even while a thread is open
  // (hidden then) — its content must not go stale.
  listEl.innerHTML = threads.length ? threads.map(function (th) {
    const other = dmOther(th);
    const last = (th.messages || [])[(th.messages || []).length - 1];
    const unread = dmUnread(th);
    return '<button type="button" class="dm-row" data-dm-open="' + th.id + '">' +
      avatarHtml(other, 36) +
      '<span class="dm-row-body"><strong>' + esc(memberDisplayName(other)) + '</strong>' +
      (last ? ' <span class="small">' + esc(last.text.length > 60 ? last.text.slice(0, 60) + "…" : last.text) + '</span>' : ' <span class="small">No messages yet</span>') +
      (last && last.at ? ' <span class="small">· ' + esc(formatWhen(last.at)) + '</span>' : "") + '</span>' +
      (unread ? ' <span class="badge">' + unread + '</span>' : "") + '</button>';
  }).join("") : "<p>No direct messages yet — pick someone on the Circle tab to message them.</p>";
  // The open thread, or the list when none is open.
  threadEl.hidden = !t;
  listEl.hidden = !!t;
  if (!t) return;
  const other = dmOther(t);
  const nameEl = document.getElementById("dmThreadName");
  if (nameEl) nameEl.textContent = "Chat with " + memberDisplayName(other);
  const clearBtn = document.getElementById("dmClearBtn");
  const formEl = document.getElementById("dmForm");
  const noteEl = document.getElementById("dmNote");
  const msgsEl = document.getElementById("dmMessages");
  // DMs off for this pair now: a plain note, no messages, no send box.
  if (!dmAllowedWith(other)) {
    if (clearBtn) clearBtn.hidden = true;
    if (formEl) formEl.hidden = true;
    if (noteEl) noteEl.textContent = "Direct messages with " + memberDisplayName(other) + " are turned off.";
    if (msgsEl) msgsEl.innerHTML = "<p>Direct messages with " + esc(memberDisplayName(other)) + " are turned off.</p>";
    return;
  }
  if (clearBtn) clearBtn.hidden = !can("manage");
  if (formEl) formEl.hidden = false;
  if (noteEl) noteEl.textContent = "Only you and " + memberDisplayName(other) + " can see this.";
  if (msgsEl) {
    const me = myMember();
    msgsEl.innerHTML = t.messages.length ? t.messages.map(function (m) {
      const mine = me && m.byId === me.id;
      const canRemove = (mine || can("manage"));
      const when = m.at ? ' <span class="msg-time">' + esc(formatWhen(m.at)) + '</span>' : "";
      return '<p><strong>' + esc(m.by || memberDisplayName(other)) + ':</strong> ' + esc(m.text) + when +
        (canRemove ? ' <button type="button" class="small-btn secondary" data-dm-delete="' + m.id + '">Remove</button>' : "") + '</p>';
    }).join("") : "<p>No messages yet — say hello.</p>";
  }
  // I am looking at this thread, so its unread count clears.
  if (dmUnread(t) > 0) markDmRead(t);
}

// Chat reply in progress (set by the Reply button on a message).
// Replying is open to everyone, even in a strict group where starting
// a new message is limited — so the chat box stays usable while
// replying. Null when not replying.
let chatReplyTo = null;

// Grey out what this person's role can't use, in plain words.
// Chat and Stories are open to everyone by default; the other forms
// follow the Host's per-role permissions (see can()).
function applyPermissions() {
  const askHost = "Ask the Host if you need it changed.";
  function gate(formId, noteId, allowed, note) {
    const form = document.getElementById(formId);
    const noteEl = noteId ? document.getElementById(noteId) : null;
    if (form) {
      form.querySelectorAll("input, select, button").forEach(function (el) { el.disabled = !allowed; });
    }
    if (noteEl) noteEl.textContent = allowed ? "" : (note || "");
  }
  gate("helpForm", "helpNote", can("requests"), "Your role in this circle can't post requests yet. " + askHost);
  gate("moneyForm", "moneyNote", can("money"), "Your role in this circle can't add money entries yet. " + askHost);
  gate("moneyRecurringForm", "moneyRecurringNote", can("money"), "Your role in this circle can't add money entries yet. " + askHost);
  gate("goalForm", "goalNote", can("goals"), "Your role in this circle can't add goals yet. " + askHost);
  gate("availExceptionForm", "availPermNote", can("availability"), "Your role in this circle can't set availability yet. " + askHost);
  gate("checkinForm", null, can("checkins"));
  // Chat: starting a new message follows strict posting, but
  // replying to a message is always allowed.
  const strictChat = state.settings && state.settings.strictPosting && !can("chat");
  const chatAllowed = can("chat") || chatReplyTo !== null;
  gate("chatForm", "chatNote", chatAllowed,
    strictChat ? "Only selected members can start new messages in this circle — tap Reply on a message to join in." : "");
  const chatInput = document.getElementById("chatInput");
  if (chatInput) {
    chatInput.placeholder = chatReplyTo ? "Reply to " + chatReplyTo.who + "…" : "Message the circle…";
  }
  // Stories are posted through the "Create a post" composer only —
  // there is no bare text box sitting on the Stories tab. Grey the
  // Create buttons out only when strict posting limits this person.
  const storyAllowed = can("story");
  document.querySelectorAll("[data-open-composer]").forEach(function (b) { b.disabled = !storyAllowed; });
  const storyNoteEl = document.getElementById("storyNote");
  if (storyNoteEl) {
    storyNoteEl.textContent = storyAllowed ? "" :
      "Only selected members can start new posts in this circle — but you can still reply and react. Ask the Host if you need it changed.";
  }
  updateComposerMedia();
}

function renderAll() {
  renderHome();
  renderMembers();
  renderJoinRequests();
  renderAvailability();
  renderHelp();
  renderChat();
  renderDms();
  renderCheckins();
  renderStories();
  renderMoney();
  renderGoals();
  applyPermissions();
}

// --- Edit and delete (Phase 4 batch 2) ---
// One in-app edit card for money entries, requests, goals and
// check-ins. Edit opens the card with the thing's current values;
// Delete asks in the in-app confirm card first. Both check
// canEditItem(): the person who made it, or someone who runs the
// circle. No browser pop-ups, ever.
let editContext = null; // { kind: "money"|"help"|"goal"|"checkin", id }
function editField(label, inner) {
  return '<label class="small">' + esc(label) + inner + '</label>';
}
function openEdit(kind, id) {
  const ov = document.getElementById("editOverlay");
  const titleEl = document.getElementById("editTitle");
  const fieldsEl = document.getElementById("editFields");
  const msgEl = document.getElementById("editMsg");
  if (!ov || !fieldsEl) return;
  let title = "Edit";
  let fields = "";
  if (kind === "money") {
    const m = (state.money || []).find(function (x) { return x.id === id; });
    if (!m || !canEditItem(m.paidBy)) return deny();
    title = "Edit expense";
    const names = moneyMemberNames(state.members);
    const split = m.split || { type: "even", for: names };
    const detailText = split.detail ? Object.keys(split.detail).map(function (p) { return p + ":" + split.detail[p]; }).join(", ") : "";
    fields =
      editField("What?", '<input id="editWhat" type="text" value="' + esc(m.what) + '">') +
      editField("Amount ($)", '<input id="editAmount" type="number" step="0.01" min="0" value="' + Number(m.amount || 0) + '">') +
      editField("Paid by?", '<select id="editWho">' + names.map(function (n) {
        return '<option value="' + esc(n) + '"' + (n === m.paidBy ? " selected" : "") + '>' + esc(n) + '</option>';
      }).join("") + '</select>') +
      editField("Category", '<select id="editCategory">' + MONEY_CATEGORIES.map(function (c) {
        return '<option' + (c === (m.category || "Other") ? " selected" : "") + '>' + esc(c) + '</option>';
      }).join("") + '</select>') +
      editField("How to split it", '<select id="editSplitType">' +
        [["even", "Split evenly"], ["shares", "By shares"], ["percent", "By percent"], ["exact", "By exact amounts"]].map(function (o) {
          return '<option value="' + o[0] + '"' + (split.type === o[0] ? " selected" : "") + '>' + o[1] + '</option>';
        }).join("") + '</select>') +
      editField("For — tick who this was for", '<span class="toggles">' + names.map(function (n) {
        return '<label><input type="checkbox" data-edit-for="' + esc(n) + '"' + ((split.for || []).indexOf(n) >= 0 ? " checked" : "") + '> ' + esc(n) + '</label>';
      }).join("") + '</span>') +
      editField("Shares / percents / amounts (only when not split evenly)", '<input id="editSplitDetail" type="text" value="' + esc(detailText) + '" placeholder="Alex:2, Jordan:1">');
  } else if (kind === "help") {
    const r = (state.helpRequests || []).find(function (x) { return x.id === id; });
    if (!r || !canEditItem(r.by)) return deny();
    title = "Edit request";
    fields =
      editField("What do you need?", '<input id="editTitle2" type="text" value="' + esc(r.title) + '">') +
      editField("Who needs it?", '<input id="editWho" type="text" value="' + esc(r.who) + '">') +
      editField("Good time", '<select id="editWhen"><option value="">No time yet</option>' + bestSlots().slice(0, 5).map(function (s) {
        const v = s.day + " " + s.slot;
        return '<option value="' + esc(v) + '"' + (r.when === v ? " selected" : "") + '>' + esc(v) + ' — ' + s.free.length + ' free</option>';
      }).join("") + '</select>') +
      editField("Parts, separated by commas", '<input id="editParts" type="text" value="' + esc((r.parts || []).map(function (p) { return p.label; }).join(", ")) + '">') +
      '<p class="small">Parts already claimed or done keep their status when the wording stays the same.</p>';
  } else if (kind === "goal") {
    const g = (state.goals || []).find(function (x) { return x.id === id; });
    if (!g || !canEditItem(g.who)) return deny();
    title = "Edit goal";
    fields =
      editField("Goal", '<input id="editTitle2" type="text" value="' + esc(g.title) + '">') +
      editField("Target (number, optional)", '<input id="editTarget" type="number" min="1" value="' + (g.target ? Number(g.target) : "") + '">') +
      editField("Unit (optional), e.g. walks", '<input id="editUnit" type="text" value="' + esc(g.unit || "") + '">') +
      editField("Target date (optional)", '<input id="editDue" type="date" value="' + esc(g.dueDate || "") + '">');
  } else if (kind === "checkin") {
    const c = (state.checkins || []).find(function (x) { return x.id === id; });
    if (!c || !canEditItem(c.who)) return deny();
    title = "Edit check-in";
    fields = editField("I'm at…", '<input id="editWhere" type="text" value="' + esc(c.where) + '">');
  } else return;
  editContext = { kind: kind, id: id };
  if (titleEl) titleEl.textContent = title;
  fieldsEl.innerHTML = fields;
  if (msgEl) msgEl.textContent = "";
  ov.hidden = false;
}
function closeEdit() {
  const ov = document.getElementById("editOverlay");
  if (ov) ov.hidden = true;
  editContext = null;
}
function editFail(text) {
  const msgEl = document.getElementById("editMsg");
  if (msgEl) msgEl.textContent = text;
  return false;
}
// Re-check a money split the same way the add-expense form does:
// percents must add to 100, exact amounts to the total, and every
// person needs a value. Returns the split, or null (with a note).
function validateMoneySplit(amount, type, people, detailText) {
  const split = { type: type, for: people };
  if (type === "even") return split;
  const detail = parseSplitDetail(detailText, type, people);
  if (!detail) return null;
  if (type === "percent") {
    const sum = people.reduce(function (s, p) { return s + (Number(detail[p]) || 0); }, 0);
    if (Math.abs(sum - 100) > 0.01) { editFail("Percents need to add to 100 — right now they add to " + sum + "."); return null; }
  }
  if (type === "exact") {
    const sum = people.reduce(function (s, p) { return s + (Number(detail[p]) || 0); }, 0);
    if (Math.abs(sum - amount) > 0.01) { editFail("Exact amounts need to add to " + money(amount) + " — right now they add to " + money(sum) + "."); return null; }
  }
  split.detail = detail;
  return split;
}
function applyEdit() {
  if (!editContext) return;
  const kind = editContext.kind;
  const id = editContext.id;
  if (kind === "money") {
    const m = (state.money || []).find(function (x) { return x.id === id; });
    if (!m || !canEditItem(m.paidBy)) return deny();
    const what = (document.getElementById("editWhat").value || "").trim();
    const amount = parseFloat(document.getElementById("editAmount").value) || 0;
    const paidBy = document.getElementById("editWho").value || m.paidBy;
    if (!what || amount <= 0 || !paidBy) return editFail("Add what it was for, how much, and who paid.");
    const type = document.getElementById("editSplitType").value || "even";
    const people = [];
    document.querySelectorAll("[data-edit-for]").forEach(function (b) { if (b.checked) people.push(b.dataset.editFor); });
    if (!people.length) (m.split && m.split.for ? m.split.for : moneyMemberNames(state.members)).forEach(function (p) { people.push(p); });
    if (!people.length) return editFail("Tick who this expense was for first.");
    const split = validateMoneySplit(amount, type, people, document.getElementById("editSplitDetail").value || "");
    if (!split) return;
    m.what = what; m.amount = amount; m.paidBy = paidBy;
    m.category = document.getElementById("editCategory").value || "Other";
    m.split = split;
    // Work the shares out again from the new amount / split — the
    // old owedBy must not stick around, or the balances would keep
    // the old numbers.
    m.owedBy = null;
    normalizeMoneyEntry(m, state.members);
    logActivity("money", "Edited: " + what + " — " + money(amount) + " paid by " + paidBy);
  } else if (kind === "help") {
    const r = (state.helpRequests || []).find(function (x) { return x.id === id; });
    if (!r || !canEditItem(r.by)) return deny();
    const title = (document.getElementById("editTitle2").value || "").trim();
    const who = (document.getElementById("editWho").value || "").trim();
    const parts = (document.getElementById("editParts").value || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    if (!title || !who || !parts.length) return editFail("Add what you need, who needs it, and at least one part.");
    // Keep a part's claimed / done status when its wording is
    // unchanged; new parts start unclaimed, removed parts go away.
    const oldParts = r.parts || [];
    r.title = title; r.who = who;
    r.when = document.getElementById("editWhen").value || "";
    r.parts = parts.map(function (label) {
      const old = oldParts.find(function (p) { return p.label === label; });
      return old ? old : { id: state.nextId++, label: label, claimedBy: null, done: false };
    });
    logActivity("help", "Edited request: " + title);
  } else if (kind === "goal") {
    const g = (state.goals || []).find(function (x) { return x.id === id; });
    if (!g || !canEditItem(g.who)) return deny();
    const title = (document.getElementById("editTitle2").value || "").trim();
    if (!title) return editFail("Add a title for the goal.");
    const targetRaw = (document.getElementById("editTarget").value || "").trim();
    const target = targetRaw ? parseInt(targetRaw, 10) : null;
    if (targetRaw && (!target || target < 1)) return editFail("The target needs to be 1 or more, or left blank.");
    g.title = title; g.target = target;
    g.unit = (document.getElementById("editUnit").value || "").trim();
    g.dueDate = document.getElementById("editDue").value || "";
    logActivity("goal", "Edited goal: " + title);
  } else if (kind === "checkin") {
    const c = (state.checkins || []).find(function (x) { return x.id === id; });
    if (!c || !canEditItem(c.who)) return deny();
    const where = (document.getElementById("editWhere").value || "").trim();
    if (!where) return editFail("Say where you are.");
    c.where = where;
    // The map pin stays where it was: editing the place text does
    // not move it (the location is set when the check-in is made).
    logActivity("checkin", myDisplayName() + " is at " + where);
  } else return;
  closeEdit();
  save(state);
  renderAll();
  showNotice("Saved.");
}
function deleteItem(kind, id) {
  if (kind === "money") {
    const m = (state.money || []).find(function (x) { return x.id === id; });
    if (!m || !canEditItem(m.paidBy)) return deny();
    showConfirm("Remove “" + m.what + "” (" + money(m.amount) + " paid by " + m.paidBy + ")? The balances will be worked out again without it.", function () {
      state.money = state.money.filter(function (x) { return x.id !== id; });
      save(state); renderMoney(); renderHome(); showNotice("Expense removed.");
    }, "Remove");
  } else if (kind === "help") {
    const r = (state.helpRequests || []).find(function (x) { return x.id === id; });
    if (!r || !canEditItem(r.by)) return deny();
    showConfirm("Remove the request “" + r.title + "”? Its parts and claims go with it.", function () {
      state.helpRequests = state.helpRequests.filter(function (x) { return x.id !== id; });
      save(state); renderHelp(); renderHome(); showNotice("Request removed.");
    }, "Remove");
  } else if (kind === "goal") {
    const g = (state.goals || []).find(function (x) { return x.id === id; });
    if (!g || !canEditItem(g.who)) return deny();
    showConfirm("Remove the goal “" + g.title + "”? Its progress goes with it.", function () {
      state.goals = state.goals.filter(function (x) { return x.id !== id; });
      save(state); renderGoals(); renderHome(); showNotice("Goal removed.");
    }, "Remove");
  } else if (kind === "poll") {
    const p = (state.polls || []).find(function (x) { return x.id === id; });
    if (!p || !canEditItem(p.by)) return deny();
    showConfirm("Remove the poll “" + p.question + "”? Its votes go with it, and the poll post is removed from Chat.", function () {
      state.polls = state.polls.filter(function (x) { return x.id !== id; });
      state.messages = state.messages.filter(function (m) { return m.pollId !== id; });
      save(state); renderChat(); renderHome(); showNotice("Poll removed.");
    }, "Remove");
  } else if (kind === "checkin") {
    const c = (state.checkins || []).find(function (x) { return x.id === id; });
    if (!c || !canEditItem(c.who)) return deny();
    showConfirm("Remove this check-in (“" + c.where + "”)?", function () {
      state.checkins = state.checkins.filter(function (x) { return x.id !== id; });
      save(state); renderCheckins(); renderHome(); showNotice("Check-in removed.");
    }, "Remove");
  }
}

// Switch to one tab (used by the tab buttons and by opening a DM).
function switchTab(name) {
  document.querySelectorAll(".tabs button").forEach(function (b) { b.classList.toggle("active", b.dataset.tab === name); });
  document.querySelectorAll(".tab").forEach(function (t) { t.classList.toggle("active", t.id === "tab-" + name); });
  // Opening the Check-ins tab: give the map its size again (it was
  // made while hidden, so it has no size until now).
  if (name === "checkins") refreshCheckinMap();
}

// --- Tabs ---
document.querySelectorAll(".tabs button").forEach(function (btn) {
  btn.addEventListener("click", function () {
    switchTab(btn.dataset.tab);
  });
});

// --- Member actions: remove, change role, toggles, moderation ---
document.addEventListener("click", function (e) {
  const t = e.target;

  if (t.matches("[data-open-composer]")) { openComposer(); return; }
  if (t.matches("[data-composer-type]")) { setComposerType(t.dataset.composerType); return; }

  if (t.matches("[data-approve-join]")) { approveJoinRequest(t.dataset.approveJoin); return; }
  if (t.matches("[data-decline-join]")) { declineJoinRequest(t.dataset.declineJoin); return; }
  if (t.matches("[data-help-filter]")) {
    helpFilter = t.dataset.helpFilter;
    document.querySelectorAll("[data-help-filter]").forEach(function (b) { b.classList.toggle("active", b === t); });
    renderHelp();
    return;
  }
  // Phase 3 money: Settle up on a balance, and stop a repeating expense.
  if (t.matches("[data-settle]")) {
    const parts = String(t.dataset.settle || "").split("|");
    if (parts.length === 2) {
      const bal = moneyBalances().pairwise.find(function (b) { return b.from === parts[0] && b.to === parts[1]; });
      if (bal) openSettleForm(bal.from, bal.to, bal.amount);
    }
    return;
  }
  if (t.matches("[data-stop-recurring]")) {
    if (!can("money")) return deny("Your role in this circle can't change money entries yet. Ask the Host if you need it changed.");
    const r = (state.moneyRecurring || []).find(function (x) { return x.id === Number(t.dataset.stopRecurring); });
    if (r) { r.active = false; logActivity("money", "Stopped repeating: " + r.what); save(state); renderMoney(); renderHome(); }
    return;
  }
  if (t.matches("[data-avail-cell]")) {
    if (!can("availability")) return deny();
    const parts = t.dataset.availCell.split("|");
    const p = patternFor(myAvailKey());
    if (!p[parts[0]]) p[parts[0]] = {};
    p[parts[0]][parts[1]] = cycleAvailStatus(p[parts[0]][parts[1]] || "");
    save(state); renderAvailability(); renderHelp();
    return;
  }
  if (t.matches("[data-remove-exception]")) {
    const ex = (state.availExceptions || []).find(function (x) { return x.id === Number(t.dataset.removeException); });
    if (!ex) return;
    const me = myMember();
    if (!(can("manage") || (me && ex.uid === me.uid))) return deny();
    state.availExceptions = state.availExceptions.filter(function (x) { return x.id !== Number(t.dataset.removeException); });
    save(state); renderAvailability();
    return;
  }

  if (t.matches("[data-open-circle]")) {
    openCircle(t.dataset.openCircle);
    return;
  }
  // Sharing toggle: your own, or anyone's if you're the Host.
  // The toggle lives on the member record, so it goes through the
  // membership transaction like every other member change — routine
  // saves no longer write members, so saving it the old way would
  // silently drop it.
  if (t.matches("[data-share]")) {
    const m = state.members.find(function (x) { return x.id === Number(t.dataset.member); });
    const me = myMember();
    if (!m || !(me && (m.id === me.id || can("roles")))) {
      t.checked = !t.checked;
      return deny("You can only change your own sharing choices.");
    }
    const key = t.dataset.share;
    const value = t.checked;
    runMembershipChange(function (ctx) {
      const target = ctx.members.find(function (x) { return x.id === m.id; });
      if (!target) return { write: null, outcome: "gone" };
      if (!target.sharing) target.sharing = { location: true, schedule: true, money: true };
      target.sharing[key] = value;
      return { write: membershipWrite(ctx.members, undefined, undefined), outcome: "changed" };
    }).then(function (res) {
      if (!res || res.outcome === "gone") { t.checked = !value; renderAll(); return; }
      if (res.outcome === "offline") { t.checked = !value; showNotice("Sharing isn't available right now — please try again."); return; }
      applyMembershipResult(res);
      saveLocal(state);
    }).catch(function (err) {
      console.error("Could not save the sharing choice:", err);
      t.checked = !value;
      showNotice("Sorry, that sharing choice couldn't be saved. Please try again.");
    });
    return;
  }
  // Remove a member (Admin/Adult only, never the last Admin, never yourself).
  if (t.matches("[data-remove-member]")) {
    if (!can("manage")) return deny();
    const m = state.members.find(function (x) { return x.id === Number(t.dataset.removeMember); });
    if (!m) return;
    const me = myMember();
    if (me && m.id === me.id) return deny("To leave, use “Leave this circle” instead — removing yourself isn't allowed here.");
    if (m.role === "admin" && state.members.filter(function (x) { return x.role === "admin" && !x.pending; }).length <= 1) {
      return deny("This is the only person running the circle. Pass it on to someone else first.");
    }
    showConfirm("Remove " + memberDisplayName(m) + " from this circle? They'll lose access straight away. Their past messages, claims and money entries stay with their name.", function () {
      runMembershipChange(function (ctx) {
        const target = ctx.members.find(function (x) { return x.id === m.id; });
        if (!target) return { write: null, outcome: "gone" };
        // Re-checked here against the server's copy, not just the
        // local one, so two Admins removing people at once cannot
        // take out the last person running the circle.
        if (target.role === "admin" && ctx.members.filter(function (x) { return x.role === "admin" && !x.pending; }).length <= 1) {
          return { write: null, outcome: "lastAdmin" };
        }
        const members = ctx.members.filter(function (x) { return x.id !== m.id; });
        // The "removed" note rides in this same transaction (see
        // activityWith) instead of a log-and-save afterwards.
        const write = membershipWrite(members, undefined, undefined);
        write.activity = activityWith(ctx, "member", memberDisplayName(target) + " was removed from the circle", myDisplayName(), currentUser ? currentUser.uid : null);
        return { write: write, outcome: "removed" };
      }).then(function (res) {
        if (!res) return;
        if (res.outcome === "gone") { showNotice(memberDisplayName(m) + " is no longer in this circle."); renderAll(); return; }
        if (res.outcome === "lastAdmin") { renderAll(); deny("This is the only person running the circle. Pass it on to someone else first."); return; }
        if (res.outcome === "offline") { showNotice("Sharing isn't available right now — please try again."); return; }
        applyMembershipResult(res);
        renderAll();
        updateModeUI();
      }).catch(function (err) {
        console.error("Could not remove the member:", err);
        showNotice("Sorry, that member couldn't be removed. Please try again.");
      });
    }, "Remove");
    return;
  }
  // Moderate: remove a chat message or a Story (Admin/Adult only).
  // Removing a poll post takes its poll (and votes) with it.
  if (t.matches("[data-delete-msg]")) {
    if (!can("manage")) return deny();
    const removed = state.messages[Number(t.dataset.deleteMsg)];
    state.messages.splice(Number(t.dataset.deleteMsg), 1);
    if (removed && removed.pollId) {
      state.polls = (state.polls || []).filter(function (p) { return p.id !== removed.pollId; });
    }
    save(state); renderChat(); renderHome();
    return;
  }
  // Polls: vote (open to everyone), close, delete.
  if (t.matches("[data-vote-poll]")) {
    voteInPoll(Number(t.dataset.votePoll), Number(t.dataset.voteOption));
    return;
  }
  if (t.matches("[data-close-poll]")) {
    closePoll(Number(t.dataset.closePoll));
    return;
  }
  if (t.matches("[data-delete-poll]")) { deleteItem("poll", Number(t.dataset.deletePoll)); return; }
  // Direct messages: start one from the Circle tab, open one from
  // the conversation list, or remove one message in the open thread.
  if (t.matches("[data-dm-member]")) { openDm(Number(t.dataset.dmMember)); return; }
  if (t.matches("[data-dm-open]")) {
    const th = (state.dms || []).find(function (x) { return x.id === Number(t.dataset.dmOpen); });
    if (th) { activeDmId = th.id; markDmRead(th); renderDms(); }
    return;
  }
  if (t.matches("[data-dm-delete]")) {
    const th = activeDmThread();
    if (th) deleteDmMessage(th.id, Number(t.dataset.dmDelete));
    return;
  }
  // Composer poll options: remove one option row (at least 2 stay).
  if (t.matches("[data-poll-remove-option]")) {
    const row = t.closest ? t.closest(".poll-option-row") : null;
    if (row) {
      row.hidden = true;
      const inp = row.querySelector ? row.querySelector("input") : null;
      if (inp) inp.value = "";
      updatePollOptionsUI();
    }
    return;
  }
  if (t.matches("[data-delete-story]")) {
    if (!can("manage")) return deny();
    const st = state.stories[Number(t.dataset.deleteStory)];
    if (st && storage) {
      if (st.photoPath) { try { storage.ref(st.photoPath).delete().catch(function () { /* already gone */ }); } catch (e) { /* ignore */ } }
      if (st.videoPath) { try { storage.ref(st.videoPath).delete().catch(function () { /* already gone */ }); } catch (e) { /* ignore */ } }
    }
    state.stories.splice(Number(t.dataset.deleteStory), 1);
    save(state); renderStories(); renderHome();
    return;
  }
  // Reply to a chat message: open the chat box with this message as
  // the reply target. Replying is open to everyone, even in a strict
  // group where starting a new message is limited.
  if (t.matches("[data-reply-msg]")) {
    if (!can("reply")) return deny();
    const m = state.messages[Number(t.dataset.replyMsg)];
    if (!m) return;
    chatReplyTo = { who: m.who, text: m.text };
    const bar = document.getElementById("chatReplyBar");
    const nameEl = document.getElementById("chatReplyName");
    if (bar) bar.hidden = false;
    if (nameEl) nameEl.textContent = m.who;
    applyPermissions();
    const input = document.getElementById("chatInput");
    if (input) input.focus();
    return;
  }
  // Like (react to) a chat message or a Story: tap again to unlike.
  // Reactions are open to everyone in the circle.
  if (t.matches("[data-like-msg]")) {
    if (!can("react")) return deny();
    const m = state.messages[Number(t.dataset.likeMsg)];
    if (!m) return;
    if (!Array.isArray(m.likes)) m.likes = [];
    const key = likeKey();
    const at = m.likes.indexOf(key);
    if (at >= 0) m.likes.splice(at, 1); else m.likes.push(key);
    save(state); renderChat();
    return;
  }
  if (t.matches("[data-like-story]")) {
    if (!can("react")) return deny();
    const st = state.stories[Number(t.dataset.likeStory)];
    if (!st) return;
    if (!Array.isArray(st.likes)) st.likes = [];
    const key = likeKey();
    const at = st.likes.indexOf(key);
    if (at >= 0) st.likes.splice(at, 1); else st.likes.push(key);
    save(state); renderStories();
    return;
  }
  // Find a help part by id, across all requests
  function findPart(id) {
    for (const r of state.helpRequests) {
      const p = r.parts.find(function (x) { return x.id === Number(id); });
      if (p) return p;
    }
    return null;
  }
  if (t.matches("[data-claim]")) {
    if (!can("participate")) return deny();
    const p = findPart(t.dataset.claim);
    if (p) { p.claimedBy = myDisplayName(); logActivity("help", myDisplayName() + " claimed a part of a request"); save(state); renderHelp(); renderHome(); }
  }
  if (t.matches("[data-release]")) {
    if (!can("participate")) return deny();
    const p = findPart(t.dataset.release);
    if (p) { p.claimedBy = null; logActivity("help", myDisplayName() + " gave back a part of a request"); save(state); renderHelp(); renderHome(); }
  }
  if (t.matches("[data-done]")) {
    if (!can("participate")) return deny();
    const p = findPart(t.dataset.done);
    if (p) { p.done = true; logActivity("help", myDisplayName() + " finished a part of a request"); save(state); renderHelp(); renderHome(); }
  }
  // Edit / delete a money entry, request, goal or check-in.
  if (t.matches("[data-edit-money]")) { openEdit("money", Number(t.dataset.editMoney)); return; }
  if (t.matches("[data-delete-money]")) { deleteItem("money", Number(t.dataset.deleteMoney)); return; }
  if (t.matches("[data-edit-help]")) { openEdit("help", Number(t.dataset.editHelp)); return; }
  if (t.matches("[data-delete-help]")) { deleteItem("help", Number(t.dataset.deleteHelp)); return; }
  if (t.matches("[data-edit-goal]")) { openEdit("goal", Number(t.dataset.editGoal)); return; }
  if (t.matches("[data-delete-goal]")) { deleteItem("goal", Number(t.dataset.deleteGoal)); return; }
  if (t.matches("[data-edit-checkin]")) { openEdit("checkin", Number(t.dataset.editCheckin)); return; }
  if (t.matches("[data-delete-checkin]")) { deleteItem("checkin", Number(t.dataset.deleteCheckin)); return; }
  if (t.matches("[data-goal-plus]")) {
    if (!can("participate")) return deny();
    const g = state.goals.find(function (x) { return x.id === Number(t.dataset.goalPlus); });
    if (g) {
      if (!Array.isArray(g.undoStack)) g.undoStack = [];
      g.undoStack.push(g.current);
      if (g.undoStack.length > 10) g.undoStack.shift();
      g.current += 1; save(state); renderGoals(); renderHome();
    }
    return;
  }
  if (t.matches("[data-goal-undo]")) {
    if (!can("participate")) return deny();
    const g = state.goals.find(function (x) { return x.id === Number(t.dataset.goalUndo); });
    if (g && Array.isArray(g.undoStack) && g.undoStack.length) {
      g.current = g.undoStack.pop();
      save(state); renderGoals(); renderHome();
      showNotice("Undone — back to " + g.current + ".");
    }
    return;
  }
});

// Role changes + circle settings (change events).
document.addEventListener("change", function (e) {
  const t = e.target;
  if (t.matches("[data-role-change]")) {
    if (!can("roles")) { renderMembers(); return deny("Only the person who runs this circle (the Host) can change roles."); }
    const m = state.members.find(function (x) { return x.id === Number(t.dataset.roleChange); });
    if (!m) return;
    const newRole = t.value;
    if (m.role === "admin" && newRole !== "admin" &&
        state.members.filter(function (x) { return x.role === "admin" && !x.pending; }).length <= 1) {
      renderMembers();
      return deny("This is the only person running the circle. Pass it on to someone else first.");
    }
    runMembershipChange(function (ctx) {
      const target = ctx.members.find(function (x) { return x.id === m.id; });
      if (!target) return { write: null, outcome: "gone" };
      if (target.role === "admin" && newRole !== "admin" &&
          ctx.members.filter(function (x) { return x.role === "admin" && !x.pending; }).length <= 1) {
        return { write: null, outcome: "lastAdmin" };
      }
      target.role = newRole;
      return { write: membershipWrite(ctx.members, undefined, undefined), outcome: "changed" };
    }).then(function (res) {
      if (!res) return;
      if (res.outcome === "gone") { renderMembers(); showNotice("That member is no longer in this circle."); return; }
      if (res.outcome === "lastAdmin") { renderMembers(); deny("This is the only person running the circle. Pass it on to someone else first."); return; }
      if (res.outcome === "offline") { renderMembers(); showNotice("Sharing isn't available right now — please try again."); return; }
      applyMembershipResult(res);
      save(state);
      renderAll();
    }).catch(function (err) {
      console.error("Could not change the role:", err);
      renderMembers();
      showNotice("Sorry, that role couldn't be changed. Please try again.");
    });
    return;
  }
  // Per-role permission toggle (Host only): one checkbox per
  // role × capability in the Permissions grid.
  if (t.matches("[data-perm-role]")) {
    if (!can("roles")) { renderMembers(); return deny("Only the person who runs this circle (the Host) can change permissions."); }
    normalizeSettings(state);
    state.settings.rolePermissions[t.dataset.permRole][t.dataset.permCap] = t.checked;
    save(state);
    applyPermissions();
    return;
  }
  // Strict posting on/off (Host only).
  if (t.id === "settingStrict") {
    if (!can("roles")) { renderMembers(); return deny("Only the person who runs this circle (the Host) can change these settings."); }
    normalizeSettings(state);
    state.settings.strictPosting = t.checked;
    save(state);
    renderMembers();
    applyPermissions();
    return;
  }
  // Pick who can start new posts when strict posting is on (Host only).
  if (t.matches("[data-strict-poster]")) {
    if (!can("roles")) { renderMembers(); return deny("Only the person who runs this circle (the Host) can change these settings."); }
    normalizeSettings(state);
    const id = Number(t.dataset.strictPoster);
    const list = state.settings.strictPosters;
    const at = list.indexOf(id);
    if (t.checked && at < 0) list.push(id);
    if (!t.checked && at >= 0) list.splice(at, 1);
    save(state);
    applyPermissions();
    return;
  }
  if (t.id === "settingApproval") {
    if (!can("roles")) { renderMembers(); return deny("Only the person who runs this circle (the Host) can change these settings."); }
    state.settings.requireApproval = document.getElementById("settingApproval").checked;
    save(state);
    applyPermissions();
    return;
  }
  // Direct messages for the whole circle (Host only). Turning them
  // off hides the DM section and the Message buttons; existing
  // threads are kept, and come back when it is turned on again.
  if (t.id === "settingAllowDMs") {
    if (!can("roles")) { renderMembers(); return deny("Only the person who runs this circle (the Host) can change these settings."); }
    normalizeSettings(state);
    state.settings.allowDMs = t.checked;
    save(state);
    renderAll();
    return;
  }
  // Direct messages for one member (Host only): block or allow
  // that person. A blocked member can't start a DM and can't be
  // messaged; their existing threads hide until allowed again.
  // The flag lives on the member record, so it goes through the
  // membership transaction — routine saves no longer write members.
  if (t.matches("[data-dm-allowed]")) {
    if (!can("roles")) { renderMembers(); return deny("Only the person who runs this circle (the Host) can change these settings."); }
    const m = state.members.find(function (x) { return x.id === Number(t.dataset.dmAllowed); });
    if (!m) return;
    const value = t.checked;
    runMembershipChange(function (ctx) {
      const target = ctx.members.find(function (x) { return x.id === m.id; });
      if (!target) return { write: null, outcome: "gone" };
      target.dmAllowed = value;
      return { write: membershipWrite(ctx.members, undefined, undefined), outcome: "changed" };
    }).then(function (res) {
      if (!res || res.outcome === "gone") { renderAll(); return; }
      if (res.outcome === "offline") { renderAll(); showNotice("Sharing isn't available right now — please try again."); return; }
      applyMembershipResult(res); saveLocal(state); renderAll();
    }).catch(function (err) {
      console.error("Could not save the DM setting:", err);
      renderAll();
      showNotice("Sorry, that DM setting couldn't be saved. Please try again.");
    });
    return;
  }
  // Who can message me directly: my own choice, on my own row
  // only — "Everyone in the circle" or "No one". The Host cannot
  // change someone else's choice, so this only ever touches my
  // own member record. Same transaction route as above.
  if (t.matches("[data-dm-forme]")) {
    const me = myMember();
    if (!me) return;
    const value = t.value === "none" ? "none" : "everyone";
    runMembershipChange(function (ctx) {
      const target = ctx.members.find(function (x) { return x.id === me.id; });
      if (!target) return { write: null, outcome: "gone" };
      target.dmForMe = value;
      return { write: membershipWrite(ctx.members, undefined, undefined), outcome: "changed" };
    }).then(function (res) {
      if (!res || res.outcome === "gone") { renderAll(); return; }
      if (res.outcome === "offline") { renderAll(); showNotice("Sharing isn't available right now — please try again."); return; }
      applyMembershipResult(res); saveLocal(state); renderAll();
    }).catch(function (err) {
      console.error("Could not save the DM setting:", err);
      renderAll();
      showNotice("Sorry, that DM setting couldn't be saved. Please try again.");
    });
    return;
  }
  if (t.id === "digestPref") { setDigestPref(t.value); renderDigest(); return; }
  if (t.id === "composerPhoto") {
    const prev = document.getElementById("composerPhotoPreview");
    const file = t.files && t.files[0];
    if (prev) {
      if (file) { prev.src = URL.createObjectURL(file); prev.hidden = false; }
      else { prev.hidden = true; prev.src = ""; }
    }
    return;
  }
  if (t.id === "composerVideo") {
    const prev = document.getElementById("composerVideoPreview");
    const msg = document.getElementById("composerMsg");
    const file = t.files && t.files[0];
    composerVideoDuration = null;
    if (!file) {
      if (prev) { prev.hidden = true; prev.removeAttribute("src"); }
      return;
    }
    if (prev) { prev.src = URL.createObjectURL(file); prev.hidden = false; }
    // Short clips only: check the length once the file's details load.
    try {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = function () {
        composerVideoDuration = v.duration;
        if (v.duration > 60 && msg) msg.textContent = "That clip is " + Math.round(v.duration) + " seconds — please pick one under 60 seconds.";
        URL.revokeObjectURL(v.src);
      };
      v.onerror = function () { composerVideoDuration = null; };
      v.src = URL.createObjectURL(file);
    } catch (err) { composerVideoDuration = null; }
    return;
  }
});

// --- Forms (each checks the role first) ---
function onSubmit(id, fn) {
  document.getElementById(id).addEventListener("submit", function (e) {
    e.preventDefault();
    fn();
    save(state);
    renderAll();
    e.target.reset();
  });
}

onSubmit("profileForm", function () {
  const me = myMember();
  const name = document.getElementById("profileName").value.trim();
  if (!name) return;
  state.you = name;
  const menuName = document.getElementById("menuName");
  if (menuName) menuName.textContent = name;
  if (!me) return;
  if (sharedMode) {
    // Your name lives on your member record, so it goes through the
    // membership transaction — routine saves no longer write members.
    runMembershipChange(function (ctx) {
      const target = ctx.members.find(function (x) { return x.id === me.id; });
      if (!target) return { write: null, outcome: "gone" };
      target.displayName = name;
      target.name = name;
      return { write: membershipWrite(ctx.members, undefined, undefined), outcome: "renamed" };
    }).then(function (res) { if (res && res.changed) applyMembershipResult(res); })
      .catch(function (e) { console.error("Could not save the name:", e); showNotice("Sorry, your name couldn't be saved. Please try again."); });
    return;
  }
  me.displayName = name; me.name = name;
});

onSubmit("inviteForm", function () {
  if (!can("manage")) return deny();
  // Local circles only — shared circles grow by invite code.
  const roleMap = { adult: "adult", leader: "adult", supervisor: "adult", host: "adult", member: "member", viewer: "viewer" };
  const picked = document.getElementById("inviteRole").value;
  state.members.push({
    id: state.nextId++,
    name: document.getElementById("inviteName").value.trim(),
    displayName: document.getElementById("inviteName").value.trim(),
    role: roleMap[picked] || "member",
    pending: true,
    sharing: { location: true, schedule: true, money: true }
  });
});

onSubmit("availExceptionForm", function () {
  if (!can("availability")) return deny();
  state.availExceptions.push({
    id: state.nextId++,
    uid: currentUser ? currentUser.uid : null,
    who: myDisplayName(),
    date: document.getElementById("availExDate").value,
    slot: document.getElementById("availExSlot").value,
    status: document.getElementById("availExStatus").value,
    note: document.getElementById("availExNote").value.trim()
  });
});

onSubmit("helpForm", function () {
  if (!can("requests")) return deny("Your role in this circle can't post requests yet. Ask the Host if you need it changed.");
  const parts = document.getElementById("helpParts").value
    .split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  const title = document.getElementById("helpTitle").value.trim();
  const whenSel = document.getElementById("helpWhen");
  state.helpRequests.push({
    id: state.nextId++,
    title: title,
    who: document.getElementById("helpWho").value.trim(),
    by: myDisplayName(),
    when: whenSel ? whenSel.value : "",
    parts: parts.map(function (label) {
      return { id: state.nextId++, label: label, claimedBy: null, done: false };
    })
  });
  logActivity("help", "New request: " + title);
});

onSubmit("chatForm", function () {
  // Starting a new message follows strict posting; replying to a
  // message is always allowed, even in a strict group.
  const replying = chatReplyTo !== null;
  if (!replying && !can("chat")) return deny("Only selected members can start new messages in this circle — tap Reply on a message to join in.");
  if (replying && !can("reply")) return deny();
  const text = document.getElementById("chatInput").value.trim();
  if (!text) return;
  state.messages.push({
    id: state.nextId++,
    who: myDisplayName(),
    text: text,
    at: Date.now(),
    likes: [],
    replyTo: replying ? { who: chatReplyTo.who, text: chatReplyTo.text } : null
  });
  logActivity("chat", myDisplayName() + ": " + text);
  chatReplyTo = null;
  const bar = document.getElementById("chatReplyBar");
  if (bar) bar.hidden = true;
});

onSubmit("dmForm", function () {
  const text = document.getElementById("dmInput").value.trim();
  if (!text) return;
  sendDm(text);
});

onSubmit("checkinForm", function () {
  if (!can("checkins")) return deny("Your role in this circle can't post check-ins yet. Ask the Host if you need it changed.");
  const where = document.getElementById("checkinWhere").value.trim();
  // Coordinates only travel on the check-in when the person tapped
  // "Use my location" — they are added as plain lat/lng fields, so
  // old and typed check-ins (no lat/lng) keep working as before.
  const entry = {
    id: state.nextId++,
    who: myDisplayName(),
    where: where,
    at: Date.now()
  };
  if (pendingCheckinLoc) { entry.lat = pendingCheckinLoc.lat; entry.lng = pendingCheckinLoc.lng; }
  state.checkins.push(entry);
  pendingCheckinLoc = null;
  updateCheckinLocUI();
  logActivity("checkin", myDisplayName() + " is at " + where);
});

// Shrink a photo in the browser before uploading it (max side 1200px,
// JPEG). Returns a Blob, or null if the photo couldn't be read.
function resizeImage(file, maxDim, quality, cb) {
  try {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = function () {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      if (canvas.toBlob) canvas.toBlob(function (b) { cb(b); }, "image/jpeg", quality);
      else cb(null);
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(null); };
    img.src = url;
  } catch (e) { cb(null); }
}

// --- Create composer: one place to post a Story (text, picture, video) ---
// There is no bare Story text box on the Stories tab any more —
// posting goes through this composer only. A few words are always
// optional alongside a photo or video; the type buttons pick the media.
let composerType = "text";
let composerVideoDuration = null; // seconds, checked when a video is picked

// Show the Picture / Video choices only when Storage is actually
// available (see STORAGE_ENABLED above). While it is off, the two
// buttons are hidden and a plain note says why, so the composer
// never offers a button that silently posts text-only instead.
// The Poll choice is not a media choice: it is shown whenever this
// person's role can post polls (same permission as posting a
// request — Child/Viewer is off by default unless the Host allows
// it), and hidden with no dead button otherwise.
function updateComposerMedia() {
  const available = storageAvailable();
  const pollAllowed = can("requests");
  document.querySelectorAll("[data-composer-type]").forEach(function (b) {
    if (b.dataset.composerType === "photo" || b.dataset.composerType === "video") b.hidden = !available;
    if (b.dataset.composerType === "poll") b.hidden = !pollAllowed;
  });
  const note = document.getElementById("composerMediaNote");
  if (note) note.hidden = available;
}

function openComposer() {
  // The composer is the way in for Stories and for Polls. Either
  // permission opens it; the Poll choice itself is hidden when this
  // person's role can't post polls (see updateComposerMedia).
  if (!can("story") && !can("requests")) return deny("Only selected members can start new posts in this circle — but you can still reply and react. Ask the Host if you need it changed.");
  const ov = document.getElementById("composerOverlay");
  if (!ov) return;
  setComposerType("text");
  updateComposerMedia();
  const msg = document.getElementById("composerMsg");
  if (msg) msg.textContent = "";
  ov.hidden = false;
  const t = document.getElementById("composerText");
  if (t) t.focus();
}
function closeComposer() {
  const ov = document.getElementById("composerOverlay");
  if (ov) ov.hidden = true;
  const text = document.getElementById("composerText");
  if (text) text.value = "";
  ["composerPhoto", "composerVideo"].forEach(function (id) {
    const input = document.getElementById(id);
    if (input) input.value = "";
  });
  ["composerPhotoPreview", "composerVideoPreview"].forEach(function (id) {
    const prev = document.getElementById(id);
    if (prev) { prev.hidden = true; prev.removeAttribute("src"); }
  });
  const msg = document.getElementById("composerMsg");
  if (msg) msg.textContent = "";
  composerVideoDuration = null;
  // Poll fields start fresh every time the composer closes.
  resetPollOptionRows();
  const pq = document.getElementById("composerPollQuestion");
  if (pq) pq.value = "";
}
function setComposerType(t) {
  if ((t === "photo" || t === "video") && !storageAvailable()) {
    showNotice("Photos and videos need Storage turned on — ask the Host to turn it on. You can post text for now.");
    t = "text";
  }
  if (t === "poll" && !can("requests")) {
    showNotice("Your role in this circle can't post polls yet. Ask the Host if you need it changed.");
    t = "text";
  }
  composerType = t;
  document.querySelectorAll(".composer-type").forEach(function (b) {
    b.classList.toggle("active", b.dataset.composerType === t);
  });
  const photoWrap = document.getElementById("composerPhotoWrap");
  const videoWrap = document.getElementById("composerVideoWrap");
  if (photoWrap) photoWrap.hidden = t !== "photo";
  if (videoWrap) videoWrap.hidden = t !== "video";
  // A poll has its own fields (question + options) instead of the
  // Story text box, and it posts to Chat, not to Stories.
  const textWrap = document.getElementById("composerTextWrap");
  if (textWrap) textWrap.hidden = t === "poll";
  const pollWrap = document.getElementById("composerPollWrap");
  if (pollWrap) pollWrap.hidden = t !== "poll";
  const hint = document.getElementById("composerHint");
  if (hint) hint.textContent = t === "poll"
    ? "Posts a poll to Chat, for this circle only."
    : "Posts to Stories, for this circle only.";
}
function videoExt(name) {
  const m = String(name || "").match(/\.(mp4|webm|mov|m4v)$/i);
  return m ? "." + m[1].toLowerCase() : ".mp4";
}

document.getElementById("composerCancelBtn").addEventListener("click", closeComposer);
document.getElementById("composerOverlay").addEventListener("click", function (e) {
  if (e.target === e.currentTarget) closeComposer();
});
document.getElementById("editSaveBtn").addEventListener("click", applyEdit);
document.getElementById("editCancelBtn").addEventListener("click", closeEdit);
document.getElementById("editOverlay").addEventListener("click", function (e) {
  if (e.target === e.currentTarget) closeEdit();
});
document.getElementById("composerPostBtn").addEventListener("click", function () {
  const msg = document.getElementById("composerMsg");
  function fail(text) { if (msg) msg.textContent = text; }
  // Poll: asked in the composer, posted to Chat as a poll post.
  if (composerType === "poll") {
    const question = (document.getElementById("composerPollQuestion").value || "").trim();
    const labels = pollOptionRows().filter(function (r) { return !r.hidden; })
      .map(function (r) { const inp = r.querySelector ? r.querySelector("input") : null; return inp ? inp.value.trim() : ""; })
      .filter(Boolean);
    const poll = createPoll(question, labels);
    if (!poll) {
      // createPoll already explained why in the app notice; mirror
      // it under the composer fields too, so it is seen here.
      const appNote = document.getElementById("notice");
      if (msg && appNote && appNote.textContent) msg.textContent = appNote.textContent;
      return;
    }
    state.messages.push({
      id: state.nextId++,
      who: myDisplayName(),
      text: "",
      at: Date.now(),
      likes: [],
      replyTo: null,
      pollId: poll.id
    });
    logActivity("poll", "New poll: " + poll.question);
    save(state);
    renderAll();
    closeComposer();
    return;
  }
  if (!can("story")) return deny("Only selected members can start new posts in this circle — but you can still reply and react. Ask the Host if you need it changed.");
  const text = (document.getElementById("composerText").value || "").trim();
  const photoInput = document.getElementById("composerPhoto");
  const videoInput = document.getElementById("composerVideo");
  const photoFile = composerType === "photo" && photoInput && photoInput.files ? photoInput.files[0] : null;
  const videoFile = composerType === "video" && videoInput && videoInput.files ? videoInput.files[0] : null;
  if (!text && !photoFile && !videoFile) { fail("Write a few words, or pick a photo or a video."); return; }
  if ((composerType === "photo" || composerType === "video") && !storageAvailable()) {
    fail("Photos and videos need Storage turned on — ask the Host to turn it on. You can post text for now.");
    return;
  }
  if (composerType === "photo" && !photoFile && !text) { fail("Pick a photo, or add a few words."); return; }
  if (composerType === "video" && !videoFile && !text) { fail("Pick a video, or add a few words."); return; }
  if (photoFile) {
    if (photoFile.size > 5 * 1024 * 1024) { fail("That photo is bigger than 5 MB. Please pick a smaller one."); return; }
    if (photoFile.type && photoFile.type.indexOf("image/") !== 0) { fail("Please pick a photo file."); return; }
  }
  if (videoFile) {
    if (videoFile.size > 50 * 1024 * 1024) { fail("That video is bigger than 50 MB. Please pick a shorter one."); return; }
    if (videoFile.type && videoFile.type.indexOf("video/") !== 0) { fail("Please pick a video file."); return; }
    if (composerVideoDuration !== null && composerVideoDuration > 60) { fail("That clip is longer than 60 seconds. Please pick a shorter one."); return; }
  }
  const story = { id: state.nextId++, who: myDisplayName(), text: text, photoURL: null, photoPath: null, videoURL: null, videoPath: null, mediaType: composerType, likes: [], at: Date.now() };
  function finish() {
    state.stories.push(story);
    logActivity("story", story.videoURL ? myDisplayName() + " shared a video" : story.photoURL ? myDisplayName() + " shared a photo" : myDisplayName() + ": " + text);
    save(state);
    renderAll();
    closeComposer();
  }
  // Photo: shrink in the browser, then store with the circle (shared)
  // or keep on this device (local-only), as before.
  if (photoFile) {
    resizeImage(photoFile, 1200, 0.8, function (blob) {
      if (!blob) { showNotice("That photo couldn't be added, so your update was posted as text."); return finish(); }
      if (sharedMode && storage && circleDocId) {
        const path = "circles/" + circleDocId + "/stories/" + story.id + ".jpg";
        storage.ref(path).put(blob).then(function () {
          return storage.ref(path).getDownloadURL();
        }).then(function (url) {
          story.photoURL = url;
          story.photoPath = path;
          finish();
        }).catch(function (err) {
          console.error("Photo upload failed:", err);
          showNotice("The photo couldn't be added, so your update was posted as text.");
          finish();
        });
      } else {
        const reader = new FileReader();
        reader.onload = function () {
          if (String(reader.result).length > 500000) {
            showNotice("That photo is too big to keep on this device, so your update was posted as text.");
          } else {
            story.photoURL = String(reader.result);
          }
          finish();
        };
        reader.onerror = function () { finish(); };
        reader.readAsDataURL(blob);
      }
    });
    return;
  }
  // Video: short clips, stored with the circle (shared) or kept on
  // this device if small enough (local-only).
  if (videoFile) {
    if (sharedMode && storage && circleDocId) {
      const path = "circles/" + circleDocId + "/videos/" + story.id + videoExt(videoFile.name);
      storage.ref(path).put(videoFile).then(function () {
        return storage.ref(path).getDownloadURL();
      }).then(function (url) {
        story.videoURL = url;
        story.videoPath = path;
        finish();
      }).catch(function (err) {
        console.error("Video upload failed:", err);
        showNotice("The video couldn't be added, so your update was posted as text.");
        finish();
      });
    } else {
      if (videoFile.size > 8 * 1024 * 1024) {
        showNotice("That video is too big to keep on this device, so your update was posted as text.");
        return finish();
      }
      const reader = new FileReader();
      reader.onload = function () { story.videoURL = String(reader.result); finish(); };
      reader.onerror = function () { finish(); };
      reader.readAsDataURL(videoFile);
    }
    return;
  }
  finish();
});

onSubmit("moneyForm", function () {
  if (!can("money")) return deny("Your role in this circle can't add money entries yet. Ask the Host if you need it changed.");
  const what = document.getElementById("moneyWhat").value.trim();
  const amount = parseFloat(document.getElementById("moneyAmount").value) || 0;
  const paidBy = document.getElementById("moneyWho").value || myDisplayName();
  if (!what || amount <= 0 || !paidBy) { showNotice("Add what it was for, how much, and who paid."); return; }
  const category = document.getElementById("moneyCategory") ? document.getElementById("moneyCategory").value : "Other";
  const splitType = document.getElementById("moneySplitType") ? document.getElementById("moneySplitType").value : "even";
  const people = moneyForPeople();
  if (!people.length) { showNotice("Tick who this expense was for first."); return; }
  const split = { type: splitType, for: people };
  if (splitType !== "even") {
    const detailEl = document.getElementById("moneySplitDetail");
    const detail = parseSplitDetail(detailEl ? detailEl.value : "", splitType, people);
    if (!detail) return;
    if (splitType === "percent") {
      const sum = people.reduce(function (s, p) { return s + (Number(detail[p]) || 0); }, 0);
      if (Math.abs(sum - 100) > 0.01) { showNotice("Percents need to add to 100 — right now they add to " + sum + "."); return; }
    }
    if (splitType === "exact") {
      const sum = people.reduce(function (s, p) { return s + (Number(detail[p]) || 0); }, 0);
      if (Math.abs(sum - amount) > 0.01) { showNotice("Exact amounts need to add to " + money(amount) + " — right now they add to " + money(sum) + "."); return; }
    }
    split.detail = detail;
  }
  const entry = {
    id: state.nextId++,
    what: what,
    amount: amount,
    paidBy: paidBy,
    category: category,
    split: split,
    at: Date.now()
  };
  normalizeMoneyEntry(entry, state.members);
  state.money.push(entry);
  logActivity("money", what + " — " + money(amount) + " paid by " + paidBy);
});

onSubmit("moneyRecurringForm", function () {
  if (!can("money")) return deny("Your role in this circle can't add money entries yet. Ask the Host if you need it changed.");
  const what = document.getElementById("recWhat").value.trim();
  const amount = parseFloat(document.getElementById("recAmount").value) || 0;
  const paidBy = document.getElementById("recWho").value || myDisplayName();
  if (!what || amount <= 0 || !paidBy) { showNotice("Add what it is, how much, and who pays it."); return; }
  const startEl = document.getElementById("recStart");
  const start = (startEl && startEl.value) ? startEl.value : moneyTodayStr();
  state.moneyRecurring.push({
    id: state.nextId++,
    what: what,
    amount: amount,
    paidBy: paidBy,
    category: document.getElementById("recCategory") ? document.getElementById("recCategory").value : "Other",
    frequency: document.getElementById("recFreq") ? document.getElementById("recFreq").value : "monthly",
    nextDate: start,
    active: true,
    split: { type: "even", for: moneyMemberNames(state.members) }
  });
  logActivity("money", "Repeating expense added: " + what + " — " + money(amount) + " " + (document.getElementById("recFreq") ? document.getElementById("recFreq").value : "monthly"));
  // If the first date is today or past, the entry appears straight away.
  postDueRecurring();
});

onSubmit("moneySettleForm", function () {
  if (!can("money")) return deny("Your role in this circle can't mark money as paid yet. Ask the Host if you need it changed.");
  if (!settleFrom || !settleTo) { showNotice("Pick a balance to settle first — tap Settle up next to it."); return; }
  const amount = parseFloat(document.getElementById("settleAmount").value) || 0;
  if (amount <= 0) { showNotice("Enter how much was paid back."); return; }
  if (amount > settleBalance + 0.01) { showNotice(settleFrom + " only owes " + money(settleBalance) + " — enter that amount or less."); return; }
  state.moneySettlements.push({
    id: state.nextId++,
    from: settleFrom,
    to: settleTo,
    amount: Math.round(amount * 100) / 100,
    at: Date.now()
  });
  logActivity("money", settleFrom + " paid " + settleTo + " " + money(amount));
  const form = document.getElementById("moneySettleForm");
  if (form) form.hidden = true;
  settleFrom = ""; settleTo = ""; settleBalance = 0;
});

onSubmit("goalForm", function () {
  if (!can("goals")) return deny("Your role in this circle can't add goals yet. Ask the Host if you need it changed.");
  const title = document.getElementById("goalTitle").value.trim();
  const targetRaw = (document.getElementById("goalTarget").value || "").trim();
  const target = targetRaw ? parseInt(targetRaw, 10) : null;
  state.goals.push({
    id: state.nextId++,
    title: title,
    who: myDisplayName(),
    current: 0,
    target: target,
    unit: (document.getElementById("goalUnit").value || "").trim(),
    dueDate: document.getElementById("goalDue").value || "",
    undoStack: []
  });
  logActivity("goal", "New goal: " + title);
});

onSubmit("transferForm", function () {
  if (!isHost()) return deny("Only the person who runs this circle can pass it on.");
  const newAdminUid = document.getElementById("transferSelect").value;
  if (!newAdminUid) { showNotice("Pick an Adult or Leader to pass the circle to first."); return; }
  const me = myMember();
  const next = state.members.find(function (m) { return m.uid === newAdminUid; });
  if (!next) return;
  runMembershipChange(function (ctx) {
    const target = ctx.members.find(function (m) { return m.uid === newAdminUid; });
    if (!target) return { write: null, outcome: "gone" };
    const self = me ? ctx.members.find(function (m) { return m.id === me.id; }) : null;
    target.role = "admin";
    if (self) self.role = "adult";
    const write = membershipWrite(ctx.members, undefined, undefined, {
      ownerUid: newAdminUid,
      ownerName: memberDisplayName(target)
    });
    // The "now run by" note rides in this same transaction.
    write.activity = activityWith(ctx, "member", "The circle is now run by " + memberDisplayName(target), myDisplayName(), currentUser ? currentUser.uid : null);
    return { write: write, outcome: "passed" };
  }).then(function (res) {
    if (!res || res.outcome === "gone") { showNotice("That member is no longer in this circle."); return; }
    if (res.outcome === "offline") { showNotice("Sharing isn't available right now — please try again."); return; }
    applyMembershipResult(res);
    showScreen();
    showNotice("The circle is now run by " + memberDisplayName(next) + ". You're an Adult now.");
  }).catch(function (err) {
    console.error("Could not pass the circle on:", err);
    showNotice("Sorry, the circle couldn't be passed on. Please try again.");
  });
});

// --- Leave, delete (shared), and start over (local) ---
function leaveCircle() {
  if (!state.circle) return;
  if (myRole() === "admin") {
    showNotice("You're the person running this circle. Pass it on to another Adult or Leader first, then you can leave.");
    return;
  }
  showConfirm("Leave “" + state.circle.name + "”? You won't be able to open it again unless someone invites you back.", function () {
    const me = myMember();
    const myId = me ? me.id : null;
    const myUid = currentUser ? currentUser.uid : null;
    runMembershipChange(function (ctx) {
      const target = ctx.members.find(function (x) { return (myUid && x.uid === myUid) || (myId !== null && x.id === myId); });
      if (!target) return { write: null, outcome: "gone" };
      const members = ctx.members.filter(function (x) { return x.id !== target.id; });
      return { write: membershipWrite(members, undefined, undefined), outcome: "left" };
    }).then(function (res) {
      if (!res) return;
      if (res.outcome === "offline") { showNotice("Sharing isn't available right now — please try again."); return; }
      if (sharedMode && db && circleDocId) forgetCircle(circleDocId);
      detachShared();
      state = emptyState();
      saveLocal(state);
      showScreen();
    }).catch(function (err) {
      console.error("Could not leave the circle:", err);
      showNotice("Sorry, you couldn't leave just now. Please try again.");
    });
  }, "Leave");
}

function deleteSharedCircle() {
  if (myRole() !== "admin") return deny("Only the person who runs this circle can delete it.");
  if (!sharedMode || !db || !circleDocId) return;
  showConfirm("Delete “" + state.circle.name + "” for everyone? This removes the circle, its chat, Request Board, Stories, money and goals for all members. This can't be undone.", function () {
    showConfirm("Are you sure? Everyone in the circle will lose access.", function () {
      deleteSharedCircleNow();
    }, "Yes, delete it");
  }, "Delete");
}
function deleteSharedCircleNow() {
  const docId = circleDocId;
  const code = state.circle.inviteCode;
  db.collection("circles").doc(docId).delete().then(function () {
    return deleteInviteDoc(code);
  }).then(function () {
    forgetCircle(docId);
    detachShared();
    state = emptyState();
    saveLocal(state);
    showScreen();
    showNotice("The circle has been deleted.");
  }).catch(function (err) {
    console.error("Could not delete the circle:", err);
    showNotice("Sorry, the circle couldn't be deleted. Please try again.");
  });
}

document.getElementById("leaveBtn").addEventListener("click", leaveCircle);
document.getElementById("deleteSharedBtn").addEventListener("click", deleteSharedCircle);
document.getElementById("resetInviteBtn").addEventListener("click", resetInviteCode);

// --- Delete circle and start over (local circles) ---
document.getElementById("freshBtn").addEventListener("click", function () {
  showConfirm("Delete this circle and start over? This clears everything on this device.", function () {
    // Leaves a shared circle behind in Firestore (other members keep
    // it) — this only leaves it on this device and clears the local copy.
    detachShared();
    state = emptyState();
    save(state);
    showScreen();
  }, "Delete");
});

// --- Shared-circle buttons ---
document.getElementById("createSharedBtn").addEventListener("click", createSharedCircle);
document.getElementById("joinForm").addEventListener("submit", function (e) {
  e.preventDefault();
  joinSharedCircle(
    document.getElementById("joinCode").value,
    document.getElementById("joinName").value.trim()
  );
});
document.getElementById("shareLocalBtn").addEventListener("click", shareLocalCircle);
document.getElementById("copyInviteBtn").addEventListener("click", function () {
  const code = state.circle && state.circle.inviteCode ? state.circle.inviteCode : "";
  if (!code) return;
  function done() { document.getElementById("copyInviteBtn").textContent = "Copied!"; setTimeout(function () { document.getElementById("copyInviteBtn").textContent = "Copy code"; }, 1500); }
  copyText(code, function (ok) {
    if (ok) done();
    else showNotice("Couldn't copy automatically — your invite code is " + code + ".");
  });
});

document.getElementById("copyInviteLinkBtn").addEventListener("click", function () {
  const link = inviteLink();
  if (!link) return;
  function done() { document.getElementById("copyInviteLinkBtn").textContent = "Copied!"; setTimeout(function () { document.getElementById("copyInviteLinkBtn").textContent = "Copy link"; }, 1500); }
  copyText(link, function (ok) {
    if (ok) done();
    else showNotice("Couldn't copy automatically — your invite link is " + link + ".");
  });
});
document.getElementById("chatReplyCancel").addEventListener("click", function () {
  chatReplyTo = null;
  const bar = document.getElementById("chatReplyBar");
  if (bar) bar.hidden = true;
  applyPermissions();
});
// Direct messages: back to the conversation list, or clear the open
// thread (someone who runs the circle only — see clearDmThread).
document.getElementById("dmBackBtn").addEventListener("click", function () {
  activeDmId = null;
  renderDms();
});
document.getElementById("dmClearBtn").addEventListener("click", function () {
  const th = activeDmThread();
  if (th) clearDmThread(th.id);
});
document.getElementById("notifBtn").addEventListener("click", function () {
  const panel = document.getElementById("notifPanel");
  if (!panel) return;
  panel.hidden = !panel.hidden;
  if (!panel.hidden) renderNotifications();
});
document.getElementById("markReadBtn").addEventListener("click", markAllRead);
document.getElementById("muteBtn").addEventListener("click", toggleMute);
document.getElementById("helpSearch").addEventListener("input", function (e) { helpQuery = e.target.value; renderHelp(); });
document.getElementById("chatSearch").addEventListener("input", function (e) { chatQuery = e.target.value; renderChat(); });
document.getElementById("moneyPerson").addEventListener("change", function (e) { moneyPerson = e.target.value; renderMoney(); });
document.getElementById("moneyMonth").addEventListener("change", function (e) { moneyMonth = e.target.value; renderMoney(); });
document.getElementById("moneyExportBtn").addEventListener("click", downloadMoneyCsv);
document.getElementById("settleCancelBtn").addEventListener("click", function () {
  const form = document.getElementById("moneySettleForm");
  if (form) form.hidden = true;
  settleFrom = ""; settleTo = ""; settleBalance = 0;
});
document.getElementById("moneySplitType").addEventListener("change", updateMoneySplitUI);

// --- Profile menu (header): avatar button opens it, any click elsewhere closes it ---
document.getElementById("menuBtn").addEventListener("click", function (e) {
  e.stopPropagation();
  const menu = document.getElementById("profileMenu");
  if (!menu) return;
  menu.hidden = !menu.hidden;
  if (!menu.hidden) { renderSwitcher(); updateModeUI(); applyTheme(); }
});
document.addEventListener("click", function (e) {
  const menu = document.getElementById("profileMenu");
  const btn = document.getElementById("menuBtn");
  if (!menu || menu.hidden) return;
  if (btn && btn.contains(e.target)) return;
  menu.hidden = true;
});
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") { const menu = document.getElementById("profileMenu"); if (menu) menu.hidden = true; closeComposer(); closeConfirm(); }
});
document.getElementById("shareInviteBtn").addEventListener("click", function () {
  const link = inviteLink();
  if (!link) return;
  if (navigator.share) {
    navigator.share({ title: "Join my Circall circle", text: "Join my circle on Circall", url: link }).catch(function () { /* dismissed */ });
  } else {
    copyText(link, function (ok) {
      if (ok) showNotice("Invite link copied — send it to your people.");
      else showNotice("Couldn't copy automatically — your invite link is " + link + ".");
    });
  }
});

// --- Google sign-in buttons ---
document.getElementById("googleBtn").addEventListener("click", signInWithGoogle);
document.getElementById("signOutBtn").addEventListener("click", signOutGoogle);
const setupGoogleBtn = document.getElementById("googleBtnSetup");
if (setupGoogleBtn) setupGoogleBtn.addEventListener("click", signInWithGoogle);

// --- Colour mode (Light / Dark / Follow system) in the profile menu ---
const themeSel = document.getElementById("themeSelect");
if (themeSel) themeSel.addEventListener("change", function () { setThemeChoice(themeSel.value); });

// First paint: setup screen if no circle yet, otherwise the app.
applyTheme();
handleInviteParam();
showScreen();
initAuth();
updateAuthUI();
