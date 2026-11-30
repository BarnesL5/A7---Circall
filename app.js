// Circall — webapp v2 Phase 1: Trustworthy foundations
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
// viewer: Child / Viewer — view-only, unless a circle setting allows more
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

function initAuth() {
  try {
    if (typeof firebase === "undefined" || !firebase.apps || !firebase.apps.length) {
      if (typeof firebase !== "undefined") firebase.initializeApp(firebaseConfig);
      else return; // SDK did not load (offline / file://) — local profile still works
    }
    initFirestore();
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
  if (!btn) return;
  if (currentUser) {
    btn.hidden = true;
    if (outBtn) outBtn.hidden = false;
    if (status) status.textContent = "(signed in with Google as " + (currentUser.email || currentUser.displayName || "") + ")";
    if (photo) {
      if (currentUser.photoURL) { photo.src = currentUser.photoURL; photo.hidden = false; }
      else photo.hidden = true;
    }
    const setupName = document.getElementById("setupYourName");
    if (setupName && !setupName.value && currentUser.displayName) setupName.value = currentUser.displayName;
    if (!state.you && currentUser.displayName) {
      state.you = currentUser.displayName;
      const who = document.getElementById("whoami");
      if (who) who.textContent = state.you;
    }
  } else {
    btn.hidden = false;
    if (outBtn) outBtn.hidden = true;
    if (status) status.textContent = "(Not signed in — sign in with Google to share your circle)";
    if (photo) photo.hidden = true;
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
function emptyState() {
  return {
    circle: null, // { name, kind, id?, inviteCode?, inviteExpiresAt?, ownerUid?, ownerName? }
    you: "",
    members: [], // { id, uid?, name, displayName?, photoURL?, role, you?, pending?, sharing }
    memberUids: [],
    adminUids: [],
    settings: { childCanPostStories: false, childCanSetAvailability: false },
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
  if (!s.settings) { s.settings = { childCanPostStories: false, childCanSetAvailability: false }; changed = true; }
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
    settings: s.settings || { childCanPostStories: false, childCanSetAvailability: false },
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
  s.settings = data.settings || { childCanPostStories: false, childCanSetAvailability: false };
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
function can(action) {
  const role = myRole();
  if (!role) return false;
  const level = ROLE_LEVEL[role] || 0;
  if (action === "manage") return level >= 2; // invite, remove, roles, settings, moderate
  if (action === "deleteCircle") return role === "admin";
  if (action === "post") return level >= 1; // help, claim, chat, money, goals
  if (action === "story") {
    if (level >= 1) return true;
    return !!(state.settings && state.settings.childCanPostStories);
  }
  if (action === "availability") {
    if (level >= 1) return true;
    return !!(state.settings && state.settings.childCanSetAvailability);
  }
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

// --- Setup screen vs app screen ---
function showScreen() {
  const hasCircle = Boolean(state.circle);
  document.getElementById("setupScreen").hidden = hasCircle;
  document.getElementById("appScreen").hidden = !hasCircle;
  if (hasCircle) {
    document.getElementById("circleTitle").textContent = state.circle.name;
    document.getElementById("circleKind").textContent = "· " + state.circle.kind + " circle";
    document.getElementById("whoami").textContent = myDisplayName() || state.you;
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
  const wrap = document.getElementById("switcherWrap");
  const sel = document.getElementById("circleSwitcher");
  const card = document.getElementById("myCirclesCard");
  const listEl = document.getElementById("myCirclesList");
  const list = loadMyCircles();
  if (sel) {
    if (currentUser && list.length > 1) {
      wrap.hidden = false;
      sel.innerHTML = list.map(function (c) {
        return '<option value="' + esc(c.docId) + '"' + (circleDocId === c.docId ? " selected" : "") + '>' + esc(c.name) + '</option>';
      }).join("");
    } else wrap.hidden = true;
  }
  if (card && listEl) {
    if (currentUser && list.length) {
      card.hidden = false;
      listEl.innerHTML = list.map(function (c) {
        return '<button type="button" class="circle-pick" data-open-circle="' + esc(c.docId) + '">' + esc(c.name) + ' <span class="small">· ' + esc(c.kind) + ' circle</span></button>';
      }).join("");
    } else {
      card.hidden = true;
      listEl.innerHTML = "";
    }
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
        if (msg) msg.textContent = "You're already in “" + state.circle.name + "”.";
        return true;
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
      '<div class="card summary-card"><p class="summary-num">' + open + '</p><p class="summary-label">Open help parts</p><p class="small">' + state.helpRequests.length + ' request' + (state.helpRequests.length === 1 ? "" : "s") + ' on the board</p></div>' +
      '<div class="card summary-card"><p class="summary-num">' + money(total) + '</p><p class="summary-label">Spent so far</p><p class="small">' + money(perPerson) + ' each if split evenly</p></div>' +
      '<div class="card summary-card"><p class="summary-num">' + state.members.length + '</p><p class="summary-label">Members</p><p class="small">' + state.members.filter(function (m) { return !m.pending; }).length + ' joined · ' + state.members.filter(function (m) { return m.pending; }).length + ' not yet joined</p></div>' +
      '<div class="card summary-card"><p class="summary-num">' + state.goals.length + '</p><p class="summary-label">Goals</p><p class="small">' + state.goals.filter(function (g) { return g.current >= g.target; }).length + ' reached</p></div>';
  }
  const act = document.getElementById("homeActivity");
  if (act) {
    const items = [];
    state.messages.slice(-3).reverse().forEach(function (m) { items.push({ label: "Chat", text: memberDisplayName({ name: m.who }) + ": " + m.text }); });
    state.stories.slice(-3).reverse().forEach(function (s) { items.push({ label: "Story", text: memberDisplayName({ name: s.who }) + ": " + s.text }); });
    state.helpRequests.slice(-3).reverse().forEach(function (r) { items.push({ label: "Help", text: r.title + " — for " + r.who }); });
    state.checkins.slice(-3).reverse().forEach(function (c) { items.push({ label: "Check-in", text: memberDisplayName({ name: c.who }) + " is at " + c.where }); });
    state.money.slice(-3).reverse().forEach(function (m) { items.push({ label: "Money", text: m.what + " — " + money(m.amount) + " paid by " + m.paidBy }); });
    act.innerHTML = items.length
      ? items.slice(0, 5).map(function (it) { return '<div class="card activity-row"><span class="activity-tag">' + esc(it.label) + '</span><span>' + esc(it.text) + '</span></div>'; }).join("")
      : "<p>Nothing yet — when your circle posts, claims or shares, it will show up here.</p>";
  }
}

function renderMembers() {
  const el = document.getElementById("members");
  const kind = state.circle ? state.circle.kind : "Family";
  el.innerHTML = state.members.length ? state.members.map(function (m) {
    const canManage = can("manage");
    const isSelf = myMember() && myMember().id === m.id;
    const isLastAdmin = m.role === "admin" && state.members.filter(function (x) { return x.role === "admin" && !x.pending; }).length === 1;
    let controls = "";
    if (canManage && !isSelf) {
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
      '<div class="toggles">' +
      ["location", "schedule", "money"].map(function (key) {
        return '<label><input type="checkbox" data-member="' + m.id +
          '" data-share="' + key + '"' + (m.sharing[key] ? " checked" : "") +
          '> Share ' + key + '</label>';
      }).join("") +
      '</div>' + (controls ? '<div class="member-controls">' + controls + '</div>' : "") +
      '</div></div>';
  }).join("") : "<p>No members yet — add your first member below.</p>";

  // Profile form + settings, kept in step with the current member.
  const pf = document.getElementById("profileName");
  if (pf && myMember()) pf.value = memberDisplayName(myMember());
  const settings = document.getElementById("circleSettings");
  if (settings) {
    settings.hidden = !can("manage");
    const s1 = document.getElementById("settingStories");
    const s2 = document.getElementById("settingAvailability");
    if (s1) s1.checked = !!(state.settings && state.settings.childCanPostStories);
    if (s2) s2.checked = !!(state.settings && state.settings.childCanSetAvailability);
    const tw = document.getElementById("transferWrap");
    if (tw) {
      tw.hidden = myRole() !== "admin";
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

function renderAvailability() {
  const el = document.getElementById("availability");
  el.innerHTML = state.availability.length ? state.availability.map(function (a) {
    return '<div class="card"><strong>' + esc(a.who) + '</strong> — ' + esc(a.when) +
      '<br>' + esc(a.note || "") + '</div>';
  }).join("") : "<p>Nothing shared yet — add when you're free below.</p>";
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
  const el = document.getElementById("helpBoard");
  el.innerHTML = state.helpRequests.length ? state.helpRequests.map(function (r) {
    return '<div class="card"><h3>' + esc(r.title) + '</h3>' +
      '<p class="small">For: ' + esc(r.who) + '</p>' +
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
  }).join("") : "<p>No help requests yet — post the first one below.</p>";
}

function renderChat() {
  const canMod = can("manage");
  document.getElementById("chatLog").innerHTML = state.messages.length
    ? state.messages.map(function (m, i) {
        return "<p><strong>" + esc(m.who) + ":</strong> " + esc(m.text) +
          (canMod ? ' <button type="button" class="small-btn secondary" data-delete-msg="' + i + '">Remove</button>' : "") + "</p>";
      }).join("")
    : "<p>No messages yet — say hello to your circle.</p>";
}

function renderCheckins() {
  const canMod = can("manage");
  document.getElementById("checkins").innerHTML = state.checkins.length
    ? state.checkins.map(function (c) {
        return '<div class="card"><strong>' + esc(c.who) + '</strong> is at ' + esc(c.where) +
          ' <span class="small">(' + esc(c.when) + ')</span></div>';
      }).join("")
    : "<p>No check-ins yet — let the circle know where you are.</p>";
  document.getElementById("stories").innerHTML = state.stories.length
    ? state.stories.map(function (s, i) {
        return '<div class="card"><strong>' + esc(s.who) + '</strong><p>' + esc(s.text) + '</p>' +
          (canMod ? '<p><button type="button" class="small-btn secondary" data-delete-story="' + i + '">Remove</button></p>' : "") + '</div>';
      }).join("")
    : "<p>No Stories yet — share a quick update below.</p>";
}

function renderMoney() {
  const total = state.money.reduce(function (sum, m) { return sum + Number(m.amount); }, 0);
  const perPerson = state.members.length ? total / state.members.length : 0;
  document.getElementById("moneySummary").innerHTML =
    '<div class="card"><strong>Total spent: ' + money(total) + '</strong><br>' +
    'Even split (' + state.members.length + ' people): ' + money(perPerson) + ' each</div>';
  document.getElementById("moneyLog").innerHTML = state.money.length
    ? state.money.map(function (m) {
        return '<div class="card">' + esc(m.what) + ' — <strong>' + money(m.amount) +
          '</strong> <span class="small">paid by ' + esc(m.paidBy) + '</span></div>';
      }).join("")
    : "<p>No expenses yet — add the first one below.</p>";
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

// Grey out (or hide) what this person's role can't use, in plain words.
function applyPermissions() {
  const role = myRole();
  const viewerNote = "Your role in this circle is view-only for this. Ask someone who runs the circle if you need it changed.";
  function gate(formId, noteId, allowed, note) {
    const form = document.getElementById(formId);
    const noteEl = noteId ? document.getElementById(noteId) : null;
    if (form) {
      form.querySelectorAll("input, select, button").forEach(function (el) { el.disabled = !allowed; });
    }
    if (noteEl) noteEl.textContent = allowed ? "" : (note || viewerNote);
  }
  gate("helpForm", "helpNote", can("post"));
  gate("chatForm", "chatNote", can("post"));
  gate("moneyForm", "moneyNote", can("post"));
  gate("goalForm", "goalNote", can("post"));
  gate("availForm", "availPermNote", can("availability"), can("availability") ? "" : "Your role in this circle can't set availability. Ask someone who runs the circle if you need it changed.");
  gate("storyForm", "storyNote", can("story"), can("story") ? "" : "Your role in this circle can't post Stories. Ask someone who runs the circle if you need it changed.");
  gate("checkinForm", null, can("post"));
}

function renderAll() {
  renderHome();
  renderMembers();
  renderAvailability();
  renderHelp();
  renderChat();
  renderCheckins();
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

  if (t.matches("[data-open-circle]")) {
    openCircle(t.dataset.openCircle);
    return;
  }
  // Sharing toggle: your own, or anyone's if you run the circle.
  if (t.matches("[data-share]")) {
    const m = state.members.find(function (x) { return x.id === Number(t.dataset.member); });
    const me = myMember();
    if (m && (me && (m.id === me.id || can("manage")))) {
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
    state.stories.splice(Number(t.dataset.deleteStory), 1);
    save(state); renderCheckins(); renderHome();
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
    if (!can("post")) return deny();
    const p = findPart(t.dataset.claim);
    if (p) { p.claimedBy = myDisplayName(); save(state); renderHelp(); renderHome(); }
  }
  if (t.matches("[data-release]")) {
    if (!can("post")) return deny();
    const p = findPart(t.dataset.release);
    if (p) { p.claimedBy = null; save(state); renderHelp(); renderHome(); }
  }
  if (t.matches("[data-done]")) {
    if (!can("post")) return deny();
    const p = findPart(t.dataset.done);
    if (p) { p.done = true; save(state); renderHelp(); renderHome(); }
  }
  if (t.matches("[data-goal-plus]")) {
    if (!can("post")) return deny();
    const g = state.goals.find(function (x) { return x.id === Number(t.dataset.goalPlus); });
    if (g) { g.current += 1; save(state); renderGoals(); renderHome(); }
  }
});

// Role changes + circle settings (change events).
document.addEventListener("change", function (e) {
  const t = e.target;
  if (t.matches("[data-role-change]")) {
    if (!can("manage")) { renderMembers(); return deny(); }
    const m = state.members.find(function (x) { return x.id === Number(t.dataset.roleChange); });
    if (!m) return;
    const newRole = t.value;
    if (newRole === "admin" && myRole() !== "admin") {
      renderMembers();
      return deny("Only the person who runs this circle can make someone else an Admin.");
    }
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
  if (t.id === "settingStories" || t.id === "settingAvailability") {
    if (!can("manage")) { renderMembers(); return deny(); }
    state.settings.childCanPostStories = document.getElementById("settingStories").checked;
    state.settings.childCanSetAvailability = document.getElementById("settingAvailability").checked;
    save(state);
    applyPermissions();
    return;
  }
  if (t.id === "circleSwitcher") {
    openCircle(t.value);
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
  const who = document.getElementById("whoami");
  if (who) who.textContent = name;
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

onSubmit("availForm", function () {
  if (!can("availability")) return deny();
  state.availability.push({
    id: state.nextId++,
    who: document.getElementById("availWho").value.trim(),
    when: document.getElementById("availWhen").value.trim(),
    note: document.getElementById("availNote").value.trim()
  });
});

onSubmit("helpForm", function () {
  if (!can("post")) return deny();
  const parts = document.getElementById("helpParts").value
    .split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  state.helpRequests.push({
    id: state.nextId++,
    title: document.getElementById("helpTitle").value.trim(),
    who: document.getElementById("helpWho").value.trim(),
    parts: parts.map(function (label) {
      return { id: state.nextId++, label: label, claimedBy: null, done: false };
    })
  });
});

onSubmit("chatForm", function () {
  if (!can("post")) return deny();
  state.messages.push({
    id: state.nextId++,
    who: myDisplayName(),
    text: document.getElementById("chatInput").value.trim()
  });
});

onSubmit("checkinForm", function () {
  if (!can("post")) return deny();
  state.checkins.push({
    id: state.nextId++,
    who: myDisplayName(),
    where: document.getElementById("checkinWhere").value.trim(),
    when: "Just now"
  });
});

onSubmit("storyForm", function () {
  if (!can("story")) return deny();
  // Stories are text updates in this version. No photo/video upload yet.
  state.stories.push({
    id: state.nextId++,
    who: myDisplayName(),
    text: document.getElementById("storyInput").value.trim()
  });
});

onSubmit("moneyForm", function () {
  if (!can("post")) return deny();
  state.money.push({
    id: state.nextId++,
    what: document.getElementById("moneyWhat").value.trim(),
    amount: parseFloat(document.getElementById("moneyAmount").value) || 0,
    paidBy: document.getElementById("moneyWho").value.trim()
  });
});

onSubmit("goalForm", function () {
  if (!can("post")) return deny();
  state.goals.push({
    id: state.nextId++,
    title: document.getElementById("goalTitle").value.trim(),
    current: 0,
    target: parseInt(document.getElementById("goalTarget").value, 10) || 1
  });
});

onSubmit("transferForm", function () {
  if (myRole() !== "admin") return deny("Only the person who runs this circle can pass it on.");
  const newAdminUid = document.getElementById("transferSelect").value;
  if (!newAdminUid) { showNotice("Pick an Adult or Leader to pass the circle to first."); return; }
  const me = myMember();
  const next = state.members.find(function (m) { return m.uid === newAdminUid; });
  if (!next) return;
  next.role = "admin";
  if (me) me.role = "adult";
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
  if (!confirm("Delete “" + state.circle.name + "” for everyone? This removes the circle, its chat, help board, Stories, money and goals for all members. This can't be undone.")) return;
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
  function done() { document.getElementById("copyInviteBtn").textContent = "Copied!"; setTimeout(function () { document.getElementById("copyInviteBtn").textContent = "Copy invite code"; }, 1500); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).then(done, function () { prompt("Copy this invite code:", code); });
  } else {
    prompt("Copy this invite code:", code);
  }
});

// --- Google sign-in buttons ---
document.getElementById("googleBtn").addEventListener("click", signInWithGoogle);
document.getElementById("signOutBtn").addEventListener("click", signOutGoogle);
const setupGoogleBtn = document.getElementById("googleBtnSetup");
if (setupGoogleBtn) setupGoogleBtn.addEventListener("click", signInWithGoogle);

// First paint: setup screen if no circle yet, otherwise the app.
showScreen();
initAuth();
updateAuthUI();
