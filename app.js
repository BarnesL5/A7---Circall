// Circall — webapp v2 Phase 2: Usable day to day (Phase 1 foundations kept)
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
      if (currentUser && !sharedMode) tryReattachShared();
      else if (currentUser && sharedMode) syncMyRole();
    });
  } catch (e) { /* stay on local profile if Firebase cannot start */ }
}

// Plain-language notice shown in the app header (never a raw error).
let noticeTimer = null;
function showNotice(msg) {
  const el = document.getElementById("notice");
  if (!el) { if (msg) alert(msg); return; }
  if (!msg) { el.hidden = true; el.textContent = ""; return; }
  el.hidden = false;
  el.textContent = msg;
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(function () { el.hidden = true; }, 8000);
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
    alert("Google sign-in couldn't load. Check your connection and try again.");
    return;
  }
  const provider = new firebase.auth.GoogleAuthProvider();
  firebase.auth().signInWithPopup(provider).catch(function (err) {
    console.error("Google sign-in failed:", err);
    alert("Google sign-in didn't work. Please try again.");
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
    strictPosters: []       // member ids the Host picked (Host always allowed)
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
    goals: [],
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
    db.collection("circles").doc(circleDocId).set(toFirestoreDoc(state), { merge: true });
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
    goals: s.goals || [],
    nextId: s.nextId || 1,
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  };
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
  s.activity = Array.isArray(data.activity) ? data.activity : [];
  s.availPatterns = data.availPatterns || {};
  s.availExceptions = Array.isArray(data.availExceptions) ? data.availExceptions : [];
  s.availability = Array.isArray(data.availability) ? data.availability : [];
  s.helpRequests = Array.isArray(data.helpRequests) ? data.helpRequests : [];
  s.messages = Array.isArray(data.messages) ? data.messages : [];
  s.checkins = Array.isArray(data.checkins) ? data.checkins : [];
  s.stories = Array.isArray(data.stories) ? data.stories : [];
  s.money = Array.isArray(data.money) ? data.money : [];
  s.goals = Array.isArray(data.goals) ? data.goals : [];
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
  state.activity.push({
    id: "a" + Date.now().toString(36) + Math.floor(Math.random() * 1000),
    kind: kind,
    text: text,
    by: myDisplayName(),
    byUid: currentUser ? currentUser.uid : null,
    at: Date.now()
  });
  if (state.activity.length > 60) state.activity = state.activity.slice(-60);
}

// --- Setup screen vs app screen ---
function showScreen() {
  const hasCircle = Boolean(state.circle);
  document.getElementById("setupScreen").hidden = hasCircle;
  document.getElementById("appScreen").hidden = !hasCircle;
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
  if (m && currentUser) {
    let changed = false;
    if (!m.uid) { m.uid = currentUser.uid; m.pending = false; changed = true; }
    if (currentUser.photoURL && m.photoURL !== currentUser.photoURL) { m.photoURL = currentUser.photoURL; changed = true; }
    if (changed) { rebuildMemberLists(); save(state); renderAll(); }
  }
}

// Keep memberUids / adminUids in step with the member list.
function rebuildMemberLists() {
  state.memberUids = state.members.filter(function (m) { return m.uid && !m.pending; }).map(function (m) { return m.uid; });
  state.adminUids = state.members.filter(function (m) { return m.uid && !m.pending && m.role === "admin"; }).map(function (m) { return m.uid; });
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
      showNotice("You're not a member of that circle, so you can't open it.");
      forgetCircle(docId);
      renderMyCircles();
      return;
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
    alert("Sharing isn't available right now. Your circle will stay on this device for now — please try again later.");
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
  if (!currentUser) {
    if (msg) msg.textContent = "Please sign in with Google first, then tap “Create a shared circle” again.";
    signInWithGoogle();
    return;
  }
  if (!firestoreReady()) return;
  const fields = readSetupFields();
  if (!fields.circleName || !fields.yourName) {
    if (msg) msg.textContent = "Fill in the circle name and your name above first.";
    return;
  }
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
  if (!currentUser) {
    if (msg) msg.textContent = "Please sign in with Google first, then tap “Join a shared circle” again.";
    signInWithGoogle();
    return Promise.resolve(false);
  }
  if (!firestoreReady()) return Promise.resolve(false);
  const clean = String(code || "").trim().toUpperCase();
  if (!clean || !yourName) {
    if (msg) msg.textContent = "Enter an invite code and your name.";
    return Promise.resolve(false);
  }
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
    return db.collection("circles").doc(inv.circleId).get().then(function (doc) {
      if (!doc.exists) {
        if (msg) msg.textContent = "That circle couldn't be found. Ask someone in the circle for a new code.";
        return false;
      }
      const data = doc.data();
      // If you are already a member, just open the circle.
      if (data.memberUids && data.memberUids.indexOf(currentUser.uid) >= 0) {
        state = fromFirestoreDoc(doc.id, data);
        state.you = myDisplayName() || yourName;
        saveLocal(state);
        attachSharedCircle(doc.id);
        showScreen();
        try { history.replaceState(null, "", window.location.pathname); } catch (e) { /* ignore */ }
        if (msg) msg.textContent = "You're already in “" + state.circle.name + "”.";
        return true;
      }
      // Ask-to-join is on: send a request instead of joining straight
      // away. The request holds only your name, account and photo, and
      // someone who runs the circle approves or declines it in the app.
      if (data.settings && data.settings.requireApproval) {
        const requests = Array.isArray(data.joinRequests) ? data.joinRequests : [];
        if (requests.some(function (r) { return r.uid === currentUser.uid; })) {
          if (msg) msg.textContent = "Your request to join is already waiting. Someone who runs the circle will approve it.";
          return false;
        }
        const req = { id: "jr-" + Date.now().toString(36) + Math.floor(Math.random() * 1000), uid: currentUser.uid, name: yourName, photoURL: currentUser.photoURL || null, at: Date.now() };
        return doc.ref.update({ joinRequests: requests.concat([req]) }).then(function () {
          if (msg) msg.textContent = "Request sent. Someone who runs the circle will approve it — you'll see the circle in “Your circles” once you're in.";
          try { history.replaceState(null, "", window.location.pathname); } catch (e) { /* ignore */ }
          return false;
        });
      }
      // Add yourself as a Member. The sharing rules allow this one
      // self-join (you add your own account, and only yours).
      const newMember = {
        id: (data.nextId || 1),
        name: yourName,
        displayName: yourName,
        role: "member",
        you: true,
        uid: currentUser.uid,
        photoURL: currentUser.photoURL || null,
        pending: false,
        sharing: { location: true, schedule: true, money: true }
      };
      const members = Array.isArray(data.members) ? data.members.concat([newMember]) : [newMember];
      const memberUids = Array.isArray(data.memberUids) ? data.memberUids.concat([currentUser.uid]) : [currentUser.uid];
      return doc.ref.update({
        members: members,
        memberUids: memberUids,
        nextId: (data.nextId || 1) + 1
      }).then(function () {
        return doc.ref.get();
      }).then(function (fresh) {
        state = fromFirestoreDoc(fresh.id, fresh.data());
        state.you = yourName;
        saveLocal(state);
        attachSharedCircle(fresh.id);
        showScreen();
        logActivity("join", yourName + " joined the circle");
        save(state);
        try { history.replaceState(null, "", window.location.pathname); } catch (e) { /* ignore */ }
        if (msg) msg.textContent = "Joined “" + state.circle.name + "”.";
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
function approveJoinRequest(reqId) {
  if (!can("manage")) return deny();
  const req = (state.joinRequests || []).find(function (r) { return r.id === reqId; });
  if (!req) return;
  const newMember = {
    id: state.nextId++,
    name: req.name,
    displayName: req.name,
    role: "member",
    you: false,
    uid: req.uid,
    photoURL: req.photoURL || null,
    pending: false,
    sharing: { location: true, schedule: true, money: true }
  };
  state.members.push(newMember);
  state.joinRequests = state.joinRequests.filter(function (r) { return r.id !== reqId; });
  rebuildMemberLists();
  logActivity("join", req.name + " joined the circle");
  save(state); renderAll();
  showNotice(req.name + " is now in the circle.");
}
function declineJoinRequest(reqId) {
  if (!can("manage")) return deny();
  const req = (state.joinRequests || []).find(function (r) { return r.id === reqId; });
  if (!req) return;
  state.joinRequests = state.joinRequests.filter(function (r) { return r.id !== reqId; });
  logActivity("join", "A request to join was declined.");
  save(state); renderAll();
  showNotice("Request declined.");
}

// Move the current local-only circle up to Firestore, then switch
// this browser to shared mode. The local data becomes the shared data.
function shareLocalCircle() {
  if (!currentUser) { signInWithGoogle(); return; }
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
    alert("This circle is now shared. Invite code: " + inviteCode + " — share it with your people.");
  }).catch(function (err) {
    console.error("Could not share this circle:", err);
    alert("Sorry, we couldn't share this circle. Please try again.");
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
  save(state);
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
  const items = (state.activity || []).slice().reverse().slice(0, 12);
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
    '<p class="small">This summary lives in the app for now — emailed summaries come later.</p>' +
    '<label class="small">How often do you want a summary? <select id="digestPref">' +
    [["inapp", "Just in the app"], ["daily", "Daily"], ["weekly", "Weekly"], ["off", "Off"]].map(function (o) {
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
  const total = state.money.reduce(function (sum, m) { return sum + Number(m.amount); }, 0);
  const perPerson = state.members.length ? total / state.members.length : 0;
  const el = document.getElementById("homeSummary");
  if (el) {
    el.innerHTML =
      '<div class="card summary-card"><p class="summary-num">' + open + '</p><p class="summary-label">Open request parts</p><p class="small">' + state.helpRequests.length + ' request' + (state.helpRequests.length === 1 ? "" : "s") + ' on the Request Board</p></div>' +
      '<div class="card summary-card"><p class="summary-num">' + money(total) + '</p><p class="summary-label">Spent so far</p><p class="small">' + money(perPerson) + ' each if split evenly</p></div>' +
      '<div class="card summary-card"><p class="summary-num">' + state.members.length + '</p><p class="summary-label">Members</p><p class="small">' + state.members.filter(function (m) { return !m.pending; }).length + ' joined · ' + state.members.filter(function (m) { return m.pending; }).length + ' not yet joined</p></div>' +
      '<div class="card summary-card"><p class="summary-num">' + state.goals.length + '</p><p class="summary-label">Goals</p><p class="small">' + state.goals.filter(function (g) { return g.current >= g.target; }).length + ' reached</p></div>';
  }
  const act = document.getElementById("homeActivity");
  if (act) {
    const log = (state.activity || []).slice().reverse();
    if (log.length) {
      act.innerHTML = log.slice(0, 8).map(function (a) {
        return '<div class="card activity-row"><span class="activity-tag">' + esc(activityLabel(a.kind)) + '</span><span>' + esc(a.text) + '</span></div>';
      }).join("");
    } else {
      const items = [];
      state.messages.slice(-3).reverse().forEach(function (m) { items.push({ label: "Chat", text: memberDisplayName({ name: m.who }) + ": " + m.text }); });
      state.stories.slice(-3).reverse().forEach(function (s) { items.push({ label: "Story", text: memberDisplayName({ name: s.who }) + ": " + (s.text || (s.videoURL ? "shared a video" : s.photoURL ? "shared a photo" : "")) }); });
      state.helpRequests.slice(-3).reverse().forEach(function (r) { items.push({ label: "Request", text: r.title + " — for " + r.who }); });
      state.checkins.slice(-3).reverse().forEach(function (c) { items.push({ label: "Check-in", text: memberDisplayName({ name: c.who }) + " is at " + c.where }); });
      state.money.slice(-3).reverse().forEach(function (m) { items.push({ label: "Money", text: m.what + " — " + money(m.amount) + " paid by " + m.paidBy }); });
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
      controls += '<button type="button" class="small-btn secondary" data-remove-member="' + m.id + '"' + (isLastAdmin ? " disabled" : "") + '>Remove</button>';
    }
    const pendingNote = m.pending ? '<p class="small">Not yet joined — share the invite code so they can join with their own account.</p>' : "";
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
      '</div>' : "") + (controls ? '<div class="member-controls">' + controls + '</div>' : "") +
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
          const p = (state.availPatterns || {})[availKeyFor(m)];
          return p && p[day] && p[day][slot] === "free";
        }).map(function (m) { return memberDisplayName(m); });
        if (free.length) html += '<div class="card avail-row"><span><strong>' + day + ' ' + slot + '</strong> — ' + esc(free.join(", ")) + ' free</span></div>';
      });
    });
    ov.innerHTML = html || "<p>No usual times set yet — set your week above and they'll show up here.</p>";
  }
  const ex = document.getElementById("availExceptions");
  if (ex) {
    const list = state.availExceptions || [];
    ex.innerHTML = list.length ? list.map(function (e) {
      return '<div class="card avail-row"><span><strong>' + esc(e.date) + ' ' + esc(e.slot) + '</strong> — ' + esc(e.who) + ' is ' + esc(e.status) + (e.note ? ' · ' + esc(e.note) : '') + '</span>' +
        ' <button type="button" class="small-btn secondary" data-remove-exception="' + e.id + '">Remove</button></div>';
    }).join("") : "<p>No one-off changes.</p>";
  }
  const leg = document.getElementById("availLegacy");
  if (leg) {
    leg.innerHTML = state.availability.length ? state.availability.map(function (a) {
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
  badge.textContent = n ? String(n) : "";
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
    return '<div class="card"><h3>' + esc(r.title) + '</h3>' +
      '<p class="small">For: ' + esc(r.who) + (r.when ? ' · Good time: ' + esc(r.when) : '') + '</p>' +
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
        const likes = Array.isArray(m.likes) ? m.likes : [];
        const liked = likes.indexOf(me) >= 0;
        const reply = m.replyTo
          ? '<span class="reply-quote">↩ ' + esc(m.replyTo.who) + ': ' + esc(m.replyTo.text) + "</span><br>"
          : "";
        return "<p>" + reply + "<strong>" + esc(m.who) + ":</strong> " + esc(m.text) +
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
        return '<div class="card"><strong>' + esc(c.who) + '</strong> is at ' + esc(c.where) +
          ' <span class="small">(' + esc(c.when) + ')</span></div>';
      }).join("")
    : "<p>No check-ins yet — let the circle know where you are.</p>";
}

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
        return '<div class="card"><strong>' + esc(s.who) + '</strong>' + media +
          (s.text ? '<p>' + esc(s.text) + '</p>' : "") +
          '<p><button type="button" class="small-btn' + (liked ? " liked" : "") + '" data-like-story="' + i + '">♥ ' + (likes.length ? likes.length : "Like") + "</button>" +
          (canMod ? ' <button type="button" class="small-btn secondary" data-delete-story="' + i + '">Remove</button>' : "") + "</p></div>";
      }).join("")
    : "<p>No Stories yet — tap “Create a post” above to share your first one.</p>";
}

function moneyMonthOf(m) {
  if (!m.at) return "";
  const d = new Date(m.at);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}
function renderMoney() {
  const total = state.money.reduce(function (sum, m) { return sum + Number(m.amount); }, 0);
  const perPerson = state.members.length ? total / state.members.length : 0;
  document.getElementById("moneySummary").innerHTML =
    '<div class="card"><strong>Total spent: ' + money(total) + '</strong><br>' +
    'Even split (' + state.members.length + ' people): ' + money(perPerson) + ' each</div>';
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
  document.getElementById("moneyLog").innerHTML = shown.length
    ? shown.map(function (m) {
        return '<div class="card">' + esc(m.what) + ' — <strong>' + money(m.amount) +
          '</strong> <span class="small">paid by ' + esc(m.paidBy) + '</span></div>';
      }).join("")
    : (state.money.length ? "<p>Nothing matches those filters.</p>" : "<p>No expenses yet — add the first one below.</p>");
}

function renderGoals() {
  document.getElementById("goals").innerHTML = state.goals.length
    ? state.goals.map(function (g) {
        const pct = Math.min(100, Math.round((g.current / g.target) * 100));
        return '<div class="card"><h3>' + esc(g.title) + '</h3>' +
          '<p>' + g.current + ' of ' + g.target + ' (' + pct + '%)</p>' +
          '<div class="progress"><div style="width:' + pct + '%"></div></div>' +
          '<p><button type="button" class="small-btn" data-goal-plus="' + g.id + '">+1 progress</button></p></div>';
      }).join("")
    : "<p>No goals yet — add something to work toward together.</p>";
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
}

function renderAll() {
  renderHome();
  renderMembers();
  renderJoinRequests();
  renderAvailability();
  renderHelp();
  renderChat();
  renderCheckins();
  renderStories();
  renderMoney();
  renderGoals();
  applyPermissions();
}

// --- Tabs ---
document.querySelectorAll(".tabs button").forEach(function (btn) {
  btn.addEventListener("click", function () {
    document.querySelectorAll(".tabs button").forEach(function (b) { b.classList.remove("active"); });
    document.querySelectorAll(".tab").forEach(function (t) { t.classList.remove("active"); });
    btn.classList.add("active");
    document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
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
  if (t.matches("[data-share]")) {
    const m = state.members.find(function (x) { return x.id === Number(t.dataset.member); });
    const me = myMember();
    if (m && (me && (m.id === me.id || can("roles")))) {
      m.sharing[t.dataset.share] = t.checked;
      save(state);
    } else {
      t.checked = !t.checked;
      deny("You can only change your own sharing choices.");
    }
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
    if (!confirm("Remove " + memberDisplayName(m) + " from this circle? They'll lose access straight away. Their past messages, claims and money entries stay with their name.")) return;
    state.members = state.members.filter(function (x) { return x.id !== m.id; });
    rebuildMemberLists();
    logActivity("member", memberDisplayName(m) + " was removed from the circle");
    save(state);
    renderAll();
    updateModeUI();
    return;
  }
  // Moderate: remove a chat message or a Story (Admin/Adult only).
  if (t.matches("[data-delete-msg]")) {
    if (!can("manage")) return deny();
    state.messages.splice(Number(t.dataset.deleteMsg), 1);
    save(state); renderChat(); renderHome();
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
  if (t.matches("[data-goal-plus]")) {
    if (!can("participate")) return deny();
    const g = state.goals.find(function (x) { return x.id === Number(t.dataset.goalPlus); });
    if (g) { g.current += 1; save(state); renderGoals(); renderHome(); }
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
    m.role = newRole;
    rebuildMemberLists();
    save(state);
    renderAll();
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
  if (me) { me.displayName = name; me.name = name; }
  state.you = name;
  const menuName = document.getElementById("menuName");
  if (menuName) menuName.textContent = name;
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
    likes: [],
    replyTo: replying ? { who: chatReplyTo.who, text: chatReplyTo.text } : null
  });
  logActivity("chat", myDisplayName() + ": " + text);
  chatReplyTo = null;
  const bar = document.getElementById("chatReplyBar");
  if (bar) bar.hidden = true;
});

onSubmit("checkinForm", function () {
  if (!can("checkins")) return deny("Your role in this circle can't post check-ins yet. Ask the Host if you need it changed.");
  const where = document.getElementById("checkinWhere").value.trim();
  state.checkins.push({
    id: state.nextId++,
    who: myDisplayName(),
    where: where,
    when: "Just now"
  });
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

function openComposer() {
  if (!can("story")) return deny("Only selected members can start new posts in this circle — but you can still reply and react. Ask the Host if you need it changed.");
  const ov = document.getElementById("composerOverlay");
  if (!ov) return;
  setComposerType("text");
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
}
function setComposerType(t) {
  composerType = t;
  document.querySelectorAll(".composer-type").forEach(function (b) {
    b.classList.toggle("active", b.dataset.composerType === t);
  });
  const photoWrap = document.getElementById("composerPhotoWrap");
  const videoWrap = document.getElementById("composerVideoWrap");
  if (photoWrap) photoWrap.hidden = t !== "photo";
  if (videoWrap) videoWrap.hidden = t !== "video";
}
function videoExt(name) {
  const m = String(name || "").match(/\.(mp4|webm|mov|m4v)$/i);
  return m ? "." + m[1].toLowerCase() : ".mp4";
}

document.getElementById("composerCancelBtn").addEventListener("click", closeComposer);
document.getElementById("composerCloseBtn").addEventListener("click", closeComposer);
document.getElementById("composerOverlay").addEventListener("click", function (e) {
  if (e.target === e.currentTarget) closeComposer();
});
document.getElementById("composerPostBtn").addEventListener("click", function () {
  if (!can("story")) return deny("Only selected members can start new posts in this circle — but you can still reply and react. Ask the Host if you need it changed.");
  const msg = document.getElementById("composerMsg");
  function fail(text) { if (msg) msg.textContent = text; }
  const text = (document.getElementById("composerText").value || "").trim();
  const photoInput = document.getElementById("composerPhoto");
  const videoInput = document.getElementById("composerVideo");
  const photoFile = composerType === "photo" && photoInput && photoInput.files ? photoInput.files[0] : null;
  const videoFile = composerType === "video" && videoInput && videoInput.files ? videoInput.files[0] : null;
  if (!text && !photoFile && !videoFile) { fail("Write a few words, or pick a photo or a video."); return; }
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
  const paidBy = document.getElementById("moneyWho").value.trim();
  state.money.push({
    id: state.nextId++,
    what: what,
    amount: amount,
    paidBy: paidBy,
    at: Date.now()
  });
  logActivity("money", what + " — " + money(amount) + " paid by " + paidBy);
});

onSubmit("goalForm", function () {
  if (!can("goals")) return deny("Your role in this circle can't add goals yet. Ask the Host if you need it changed.");
  const title = document.getElementById("goalTitle").value.trim();
  state.goals.push({
    id: state.nextId++,
    title: title,
    current: 0,
    target: parseInt(document.getElementById("goalTarget").value, 10) || 1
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
  next.role = "admin";
  if (me) me.role = "adult";
  logActivity("member", "The circle is now run by " + memberDisplayName(next));
  state.circle.ownerUid = newAdminUid;
  state.circle.ownerName = memberDisplayName(next);
  rebuildMemberLists();
  save(state);
  showScreen();
  showNotice("The circle is now run by " + memberDisplayName(next) + ". You're an Adult now.");
});

// --- Leave, delete (shared), and start over (local) ---
function leaveCircle() {
  if (!state.circle) return;
  if (myRole() === "admin") {
    showNotice("You're the person running this circle. Pass it on to another Adult or Leader first, then you can leave.");
    return;
  }
  if (!confirm("Leave “" + state.circle.name + "”? You won't be able to open it again unless someone invites you back.")) return;
  const me = myMember();
  if (me) state.members = state.members.filter(function (x) { return x.id !== me.id; });
  rebuildMemberLists();
  if (sharedMode && db && circleDocId) {
    saveSharedNow();
    forgetCircle(circleDocId);
  }
  detachShared();
  state = emptyState();
  saveLocal(state);
  showScreen();
}

function deleteSharedCircle() {
  if (myRole() !== "admin") return deny("Only the person who runs this circle can delete it.");
  if (!sharedMode || !db || !circleDocId) return;
  if (!confirm("Delete “" + state.circle.name + "” for everyone? This removes the circle, its chat, Request Board, Stories, money and goals for all members. This can't be undone.")) return;
  if (!confirm("Are you sure? Everyone in the circle will lose access.")) return;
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
  if (confirm("Delete this circle and start over? This clears everything on this device.")) {
    // Leaves a shared circle behind in Firestore (other members keep
    // it) — this only leaves it on this device and clears the local copy.
    detachShared();
    state = emptyState();
    save(state);
    showScreen();
  }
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
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).then(done, function () { prompt("Copy this invite code:", code); });
  } else {
    prompt("Copy this invite code:", code);
  }
});

document.getElementById("copyInviteLinkBtn").addEventListener("click", function () {
  const link = inviteLink();
  if (!link) return;
  function done() { document.getElementById("copyInviteLinkBtn").textContent = "Copied!"; setTimeout(function () { document.getElementById("copyInviteLinkBtn").textContent = "Copy link"; }, 1500); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(done, function () { prompt("Copy this invite link:", link); });
  } else {
    prompt("Copy this invite link:", link);
  }
});
document.getElementById("chatReplyCancel").addEventListener("click", function () {
  chatReplyTo = null;
  const bar = document.getElementById("chatReplyBar");
  if (bar) bar.hidden = true;
  applyPermissions();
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

// --- Profile menu (header): avatar button opens it, any click elsewhere closes it ---
document.getElementById("menuBtn").addEventListener("click", function (e) {
  e.stopPropagation();
  const menu = document.getElementById("profileMenu");
  if (!menu) return;
  menu.hidden = !menu.hidden;
  if (!menu.hidden) { renderSwitcher(); updateModeUI(); }
});
document.addEventListener("click", function (e) {
  const menu = document.getElementById("profileMenu");
  const btn = document.getElementById("menuBtn");
  if (!menu || menu.hidden) return;
  if (btn && btn.contains(e.target)) return;
  menu.hidden = true;
});
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") { const menu = document.getElementById("profileMenu"); if (menu) menu.hidden = true; closeComposer(); }
});
document.getElementById("shareInviteBtn").addEventListener("click", function () {
  const link = inviteLink();
  if (!link) return;
  if (navigator.share) {
    navigator.share({ title: "Join my Circall circle", text: "Join my circle on Circall", url: link }).catch(function () { /* dismissed */ });
  } else if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(function () { showNotice("Invite link copied — send it to your people."); }, function () { prompt("Copy this invite link:", link); });
  } else {
    prompt("Copy this invite link:", link);
  }
});

// --- Google sign-in buttons ---
document.getElementById("googleBtn").addEventListener("click", signInWithGoogle);
document.getElementById("signOutBtn").addEventListener("click", signOutGoogle);
const setupGoogleBtn = document.getElementById("googleBtnSetup");
if (setupGoogleBtn) setupGoogleBtn.addEventListener("click", signInWithGoogle);

// First paint: setup screen if no circle yet, otherwise the app.
handleInviteParam();
showScreen();
initAuth();
updateAuthUI();
