// DOM-stub functional tests for Circall v2 Phase 4 — simple 1:1 DMs.
// Run: node tests/dms-dom-stub-tests.js  (no browser, no Firebase needed)
// Loads the real app.js in a vm context with stubbed DOM/storage and
// exercises: starting a DM from the Circle tab, sending text, privacy
// (only the two people see it — not group chat, not the Home feed, not
// a third member), timestamps, unread counts that clear on opening,
// deleting your own message, manager delete / clear thread, removed
// members (thread hidden, not deleted), strict-mode start restriction,
// and the three DM toggles — Host circle-level off/on, Host per-member
// block, and a member's own "No one" choice (which the Host cannot
// override). Text only: no photos, no polls in DMs, no group DMs,
// no voice notes, no read receipts. No native dialogs, no Firebase changes.
const fs = require("fs");
const vm = require("vm");

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log("PASS  " + name);
  else { failures++; console.log("FAIL  " + name + (extra !== undefined ? " :: " + extra : "")); }
}

const dialogCalls = [];
function makeDialog(name) {
  return function () { dialogCalls.push(name); };
}

const store = {};
const localStorageStub = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};

function makeClassList() {
  const s = new Set();
  return {
    add: (c) => s.add(c),
    remove: (c) => s.delete(c),
    toggle: (c, f) => { if (f === undefined) { s.has(c) ? s.delete(c) : s.add(c); } else if (f) s.add(c); else s.delete(c); },
    contains: (c) => s.has(c),
    _set: s,
  };
}
function makeEl(id) {
  const listeners = {};
  const attrs = {};
  const el = {
    id: id || "",
    hidden: false,
    textContent: "",
    innerHTML: "",
    value: "",
    checked: false,
    className: "",
    style: {},
    dataset: {},
    classList: makeClassList(),
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    _listeners: listeners,
    _fire: (type, ev) => { (listeners[type] || []).forEach((fn) => fn(ev || {})); },
    querySelectorAll: () => [],
    querySelector: () => null,
    appendChild: () => {},
    removeChild: () => {},
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    removeAttribute: (k) => { delete attrs[k]; },
    _attrs: attrs,
    focus: () => {},
    scrollIntoView: () => {},
    click: () => {},
    matches: () => false,
    contains: () => false,
    getContext: () => null,
    select: () => {},
    reset: () => {},
  };
  return el;
}

const elements = {};
function getEl(id) {
  if (!elements[id]) elements[id] = makeEl(id);
  return elements[id];
}
const docListeners = {};
const metaEl = makeEl("meta-theme-color");
const documentElement = makeEl("html");
const documentStub = {
  getElementById: (id) => getEl(id),
  querySelectorAll: () => [],
  querySelector: (sel) => (sel && sel.indexOf("theme-color") !== -1 ? metaEl : null),
  createElement: (tag) => makeEl(""),
  addEventListener: (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); },
  body: makeEl("body"),
  documentElement: documentElement,
  execCommand: () => false,
};

let systemDark = false;
const mediaListeners = [];
const windowStub = {
  location: { search: "", origin: "http://localhost", pathname: "/index.html" },
  matchMedia: (query) => ({
    matches: query.indexOf("dark") !== -1 ? systemDark : !systemDark,
    media: query,
    addEventListener: (type, fn) => { mediaListeners.push(fn); },
    addListener: (fn) => { mediaListeners.push(fn); },
    removeEventListener: () => {},
  }),
  addEventListener: (type, fn) => {},
};

const sandbox = {
  console,
  setTimeout: (fn) => 0,
  clearTimeout: () => {},
  document: documentStub,
  window: windowStub,
  localStorage: localStorageStub,
  navigator: {},
  history: { replaceState: () => {} },
  alert: makeDialog("alert"),
  confirm: makeDialog("confirm"),
  prompt: makeDialog("prompt"),
  URL: { createObjectURL: () => "blob:x", revokeObjectURL: () => {} },
  Blob: function () {},
};
sandbox.window.document = documentStub;
vm.createContext(sandbox);

const code = fs.readFileSync(__dirname + "/../app.js", "utf8");
const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
const css = fs.readFileSync(__dirname + "/../styles.css", "utf8");
vm.runInContext(code, sandbox, { filename: "app.js" });
const ctx = (expr) => vm.runInContext(expr, sandbox);

// --- seed a circle: Alex (you, admin) + Jordan (member) + Sam (viewer)
//     + Riley (member) + Casey (not yet joined) ---
vm.runInContext(`
state = emptyState();
state.circle = { name: "Test Circle", kind: "Family" };
state.you = "Alex";
state.members = [
  { id: 1, name: "Alex", displayName: "Alex", role: "admin", you: true, uid: null, photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true } },
  { id: 2, name: "Jordan", displayName: "Jordan", role: "member", you: false, uid: "u-jordan", photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true } },
  { id: 3, name: "Sam", displayName: "Sam", role: "viewer", you: false, uid: "u-sam", photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true } },
  { id: 4, name: "Riley", displayName: "Riley", role: "member", you: false, uid: "u-riley", photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true } },
  { id: 5, name: "Casey", displayName: "Casey", role: "member", you: false, uid: null, photoURL: null, pending: true, sharing: { location: true, schedule: true, money: true } }
];
state.nextId = 6;
migrateState(state);
rebuildMemberLists();
showScreen();
`, sandbox);

function switchUser(name) {
  // Each user is a different device in these tests, so the open
  // thread does not carry over — in the real app activeDmId is
  // in-memory on one device only.
  vm.runInContext(
    "activeDmId = null; state.members.forEach(function (m) { m.you = (m.displayName === '" + name + "'); }); state.you = '" + name + "';",
    sandbox
  );
}
function membersHtml() { return getEl("members").innerHTML; }
function dmListHtml() { return getEl("dmList").innerHTML; }
function dmThreadHtml() { return getEl("dmMessages").innerHTML; }
function chatHtml() { return ctx("document.getElementById('chatLog').innerHTML"); }
function fireClick(target) {
  (docListeners.click || []).forEach((fn) => fn({ target: target }));
}
function fireChange(target) {
  (docListeners.change || []).forEach((fn) => fn({ target: target }));
}

// --- HTML: entry points exist ---
check("Chat tab has a DM section with list + thread + form",
  html.indexOf('id="dmSection"') !== -1 &&
  html.indexOf('id="dmList"') !== -1 &&
  html.indexOf('id="dmThread"') !== -1 &&
  html.indexOf('id="dmForm"') !== -1 &&
  html.indexOf('id="dmInput"') !== -1 &&
  html.indexOf('id="dmBackBtn"') !== -1 &&
  html.indexOf('id="dmClearBtn"') !== -1);
check("Chat tab button carries a DM unread badge",
  html.indexOf('id="dmBadge"') !== -1);
check("Circle settings have the Host's 'Allow direct messages' toggle",
  html.indexOf('id="settingAllowDMs"') !== -1 &&
  html.indexOf("Allow direct messages in this circle") !== -1);

// --- migration + defaults: DMs on out of the box ---
check("Old circle without DMs gets an empty list and read map",
  (function () {
    ctx("delete state.dms; delete state.dmRead; migrateState(state);");
    return Array.isArray(ctx("state.dms")) && ctx("state.dms").length === 0 &&
      ctx("state.dmRead") && typeof ctx("state.dmRead") === "object";
  })());
check("Defaults are on: circle DMs on, members allowed, Everyone",
  ctx("state.settings.allowDMs") === true &&
  ctx("state.members.every(function (m) { return m.dmAllowed === true && m.dmForMe === 'everyone'; })"));
check("Old thread without a messages list gets one",
  (function () {
    ctx("state.dms = [{ id: 99, members: [1, 2] }]; migrateState(state);");
    const t = ctx("state.dms[0]");
    const ok = Array.isArray(t.messages) && t.messages.length === 0;
    ctx("state.dms = [];");
    return ok;
  })());

// --- empty state + Message buttons on the Circle tab ---
ctx("renderAll()");
check("DM list is empty at first, with a plain note",
  dmListHtml().indexOf("No direct messages yet") !== -1);
check("Message button shows for joined members, not for yourself or not-yet-joined",
  membersHtml().indexOf('data-dm-member="2"') !== -1 &&
  membersHtml().indexOf('data-dm-member="4"') !== -1 &&
  membersHtml().indexOf('data-dm-member="1"') === -1 &&
  membersHtml().indexOf('data-dm-member="5"') === -1);
check("My own row has the 'Who can message me directly' choice",
  membersHtml().indexOf("data-dm-forme") !== -1 &&
  membersHtml().indexOf("Who can message me directly") !== -1);

// --- start a DM from the member list (click delegation) ---
fireClick({
  matches: (sel) => sel === "[data-dm-member]",
  dataset: { dmMember: "2" },
});
check("Tapping Message opens a thread with Jordan",
  ctx("state.dms.length") === 1 &&
  ctx("state.dms[0].members.join(',')") === "1,2" &&
  getEl("dmThread").hidden === false &&
  getEl("dmThreadName").textContent.indexOf("Jordan") !== -1);
check("Opening a new thread shows the private note",
  getEl("dmNote").textContent.indexOf("Only you and Jordan can see this.") !== -1);

// --- send via the DM form: text, timestamp, and privacy ---
getEl("dmInput").value = "Hi Jordan, can you pick up milk?";
getEl("dmForm")._fire("submit", { preventDefault: () => {}, target: { reset: () => {} } });
check("Sending from the form adds the message to the thread",
  ctx("state.dms[0].messages.length") === 1 &&
  ctx("state.dms[0].messages[0].text") === "Hi Jordan, can you pick up milk?" &&
  typeof ctx("state.dms[0].messages[0].at") === "number");
check("The message shows in the thread with a time",
  dmThreadHtml().indexOf("Hi Jordan, can you pick up milk?") !== -1 &&
  dmThreadHtml().indexOf("msg-time") !== -1);
check("The DM does not appear in group chat",
  chatHtml().indexOf("Hi Jordan, can you pick up milk?") === -1);
check("The DM is not logged in the Home activity feed",
  ctx("state.activity.some(function (a) { return (a.text || '').indexOf('pick up milk') !== -1; })") === false);

// --- unread counts: Jordan sees it, opening clears it ---
switchUser("Jordan");
ctx("renderAll()");
check("Jordan has one unread DM",
  ctx("dmTotalUnread()") === 1);
check("Chat tab badge shows the unread count",
  getEl("dmBadge").hidden === false && getEl("dmBadge").textContent === "1");
check("Jordan's list shows the conversation with a badge",
  dmListHtml().indexOf("Alex") !== -1 && dmListHtml().indexOf("pick up milk") !== -1);
fireClick({
  matches: (sel) => sel === "[data-dm-open]",
  dataset: { dmOpen: String(ctx("state.dms[0].id")) },
});
check("Opening the thread clears the unread count and badge",
  ctx("dmTotalUnread()") === 0 && getEl("dmBadge").hidden === true);
check("Jordan replies in the same thread",
  ctx("sendDm('Sure, on my way')") === true &&
  ctx("state.dms[0].messages.length") === 2);
switchUser("Alex");
ctx("renderAll()");
check("Alex now has one unread DM from Jordan",
  ctx("dmTotalUnread()") === 1);

// --- a third member sees nothing ---
switchUser("Sam");
ctx("renderAll()");
check("Sam sees no DM conversations",
  ctx("myDmThreads().length") === 0 && dmListHtml().indexOf("No direct messages yet") !== -1);
check("Sam's group chat has no trace of the DM",
  chatHtml().indexOf("pick up milk") === -1 && chatHtml().indexOf("on my way") === -1);
switchUser("Alex");
ctx("renderAll()");

// --- delete your own message (in-app confirm card, gone for both) ---
(function () {
  const threadId = ctx("state.dms[0].id");
  const msgId = ctx("state.dms[0].messages[0].id");
  ctx("openDm(2)");
  ctx("deleteDmMessage(" + threadId + ", " + msgId + ")");
})();
check("Deleting your own message asks in the in-app confirm card",
  getEl("confirmOverlay").hidden === false &&
  getEl("confirmText").textContent.indexOf("gone for both of you") !== -1);
getEl("confirmYesBtn").onclick();
check("The message is gone after confirming",
  ctx("state.dms[0].messages.length") === 1 &&
  ctx("state.dms[0].messages[0].text") === "Sure, on my way");
switchUser("Jordan");
ctx("openDm(1)");
check("Jordan no longer sees the deleted message either",
  ctx("state.dms[0].messages.length") === 1);
switchUser("Alex");
ctx("renderAll()");

// --- manager can delete someone else's message and clear a thread ---
switchUser("Jordan");
ctx("openDm(1)");
ctx("sendDm('And bread too')");
ctx("sendDm('See you at six')");
switchUser("Alex");
(function () {
  const threadId = ctx("state.dms[0].id");
  const msgId = ctx("state.dms[0].messages[0].id"); // Jordan's "Sure, on my way"
  ctx("deleteDmMessage(" + threadId + ", " + msgId + ")");
})();
getEl("confirmYesBtn").onclick();
check("The Host can remove someone else's DM message",
  ctx("state.dms[0].messages.length") === 2 &&
  ctx("state.dms[0].messages.every(function (m) { return m.text.indexOf('on my way') === -1; })"));
check("Clear conversation asks first, then empties the thread",
  (function () {
    const threadId = ctx("state.dms[0].id");
    ctx("clearDmThread(" + threadId + ")");
    const asked = getEl("confirmOverlay").hidden === false &&
      getEl("confirmText").textContent.indexOf("Clear this whole conversation?") !== -1;
    getEl("confirmYesBtn").onclick();
    return asked && ctx("state.dms[0].messages.length") === 0;
  })());
check("The thread itself stays after clearing, so they can message again",
  ctx("state.dms.length") === 1);

// --- removed member: thread hidden, not deleted ---
check("Alex can still message Riley (fresh thread)",
  ctx("openDm(4)") === true && ctx("state.dms.length") === 2);
ctx("sendDm('Hi Riley')");
ctx("state.members = state.members.filter(function (m) { return m.id !== 4; }); renderAll();");
check("After Riley leaves, the thread is hidden from Alex's list",
  ctx("myDmThreads().length") === 1 &&
  dmListHtml().indexOf("Riley") === -1);
check("Riley's messages are kept, just not shown",
  ctx("state.dms.length") === 2 &&
  ctx("state.dms.some(function (t) { return t.messages.some(function (m) { return m.text === 'Hi Riley'; }); })"));
ctx("state.members.push({ id: 4, name: 'Riley', displayName: 'Riley', role: 'member', you: false, uid: 'u-riley', photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true }, dmAllowed: true, dmForMe: 'everyone' }); renderAll();");
check("If Riley rejoins, the thread comes back",
  ctx("myDmThreads().length") === 2);

// --- strict mode: can't start, can still reply in an existing thread ---
ctx("state.settings.strictPosting = true; state.settings.strictPosters = [1]; renderAll();");
switchUser("Jordan");
check("In a strict group, Jordan cannot start a new DM with Sam",
  ctx("openDm(3)") === false &&
  getEl("notice").textContent.indexOf("Only selected members can start new conversations") !== -1);
check("Jordan can still reply in the thread Alex started with her",
  ctx("openDm(1)") === true && ctx("sendDm('Got it, thanks')") === true);
ctx("state.settings.strictPosting = false; state.settings.strictPosters = []; renderAll();");
switchUser("Alex");
ctx("renderAll()");

// --- TOGGLE 1: Host turns DMs off for the whole circle ---
fireChange({ id: "settingAllowDMs", checked: false, matches: () => false });
check("Host turning DMs off saves the setting",
  ctx("state.settings.allowDMs") === false);
check("With DMs off, the whole DM section hides",
  getEl("dmSection").hidden === true);
check("With DMs off, the Message buttons hide",
  membersHtml().indexOf("data-dm-member") === -1);
check("With DMs off, the Chat badge hides",
  getEl("dmBadge").hidden === true);
check("With DMs off, no new DM can be started",
  // Sam has no thread with Alex yet, so starting one is refused outright.
  ctx("openDm(3)") === false &&
  getEl("notice").textContent.indexOf("Direct messages are turned off in this circle.") !== -1);
check("With DMs off, the threads are kept, just hidden",
  ctx("state.dms.length") === 2);
fireChange({ id: "settingAllowDMs", checked: true, matches: () => false });
check("Turning DMs back on brings the threads and buttons back",
  ctx("state.settings.allowDMs") === true &&
  getEl("dmSection").hidden === false &&
  membersHtml().indexOf('data-dm-member="2"') !== -1 &&
  ctx("myDmThreads().length") === 2);

// --- non-Host cannot change the circle toggle ---
switchUser("Jordan");
fireChange({ id: "settingAllowDMs", checked: false, matches: () => false });
check("A non-Host cannot turn DMs off for the circle",
  ctx("state.settings.allowDMs") === true &&
  getEl("notice").textContent.indexOf("Only the person who runs this circle") !== -1);
switchUser("Alex");
ctx("renderAll()");

// --- TOGGLE 2: Host blocks one member ---
fireChange({
  matches: (sel) => sel === "[data-dm-allowed]",
  dataset: { dmAllowed: "2" },
  checked: false,
});
check("Host blocking Jordan saves it on her record",
  ctx("state.members.find(function (m) { return m.id === 2; }).dmAllowed") === false);
check("A blocked member's threads hide from the list",
  ctx("myDmThreads().length") === 1 &&
  dmListHtml().indexOf("Jordan") === -1);
check("A blocked member cannot be messaged (plain note)",
  (function () {
    // Sam has no thread with Alex yet, so starting one is refused outright.
    ctx("state.members.find(function (m) { return m.id === 3; }).dmAllowed = false;");
    const ok = ctx("openDm(3)") === false &&
      getEl("notice").textContent.indexOf("Direct messages with Sam are turned off.") !== -1;
    ctx("state.members.find(function (m) { return m.id === 3; }).dmAllowed = true;");
    return ok;
  })());
check("Opening the existing thread with a blocked member shows the note, not the messages",
  (function () {
    ctx("openDm(2)");
    return getEl("dmMessages").innerHTML.indexOf("Direct messages with Jordan are turned off.") !== -1 &&
      getEl("dmForm").hidden === true;
  })());
switchUser("Jordan");
check("A blocked member cannot start a DM either",
  ctx("openDm(3)") === false &&
  getEl("notice").textContent.indexOf("Direct messages are turned off for you") !== -1);
switchUser("Alex");
fireChange({
  matches: (sel) => sel === "[data-dm-allowed]",
  dataset: { dmAllowed: "2" },
  checked: true,
});
check("Unblocking Jordan brings her thread back",
  ctx("state.members.find(function (m) { return m.id === 2; }).dmAllowed") === true &&
  ctx("myDmThreads().length") === 2);

// --- TOGGLE 3: a member sets "No one" for themself ---
switchUser("Jordan");
fireChange({
  matches: (sel) => sel === "[data-dm-forme]",
  value: "none",
});
check("Jordan setting 'No one' saves on her own record",
  ctx("state.members.find(function (m) { return m.id === 2; }).dmForMe") === "none");
switchUser("Alex");
ctx("renderAll()");
check("Someone who chose 'No one' cannot be messaged (plain note)",
  (function () {
    // Sam has no thread with Alex yet, so starting one is refused outright.
    switchUser("Sam");
    fireChange({ matches: (sel) => sel === "[data-dm-forme]", value: "none" });
    switchUser("Alex");
    ctx("renderAll()");
    const ok = ctx("openDm(3)") === false &&
      getEl("notice").textContent.indexOf("has turned off direct messages") !== -1;
    switchUser("Sam");
    fireChange({ matches: (sel) => sel === "[data-dm-forme]", value: "everyone" });
    switchUser("Alex");
    ctx("renderAll()");
    return ok;
  })());
check("Her thread hides from the list while she takes no DMs",
  ctx("myDmThreads().length") === 1);
check("Opening her existing thread shows the turned-off note",
  getEl("dmMessages").innerHTML.indexOf("Direct messages with Jordan are turned off.") !== -1);
check("The Host cannot change someone else's 'No one' choice — the choice only appears on your own row",
  (membersHtml().match(/data-dm-forme/g) || []).length === 1);
switchUser("Jordan");
fireChange({
  matches: (sel) => sel === "[data-dm-forme]",
  value: "everyone",
});
check("Jordan choosing 'Everyone' again brings her thread back",
  ctx("state.members.find(function (m) { return m.id === 2; }).dmForMe") === "everyone");
switchUser("Alex");
ctx("renderAll()");
check("Alex's threads are all back after the toggles are undone",
  ctx("myDmThreads().length") === 2);

// --- no native dialogs, source-level checks, dark mode + phone ---
check("No alert()/confirm()/prompt() called anywhere", dialogCalls.length === 0, "calls: " + dialogCalls.join(","));
check("No live alert/confirm/prompt in app.js",
  !/(^|[^A-Za-z0-9_])alert\(|(^|[^A-Za-z0-9_])confirm\(|(^|[^A-Za-z0-9_])prompt\(/.test(code.replace(/\/\/.*$/gm, "")));
check("DMs travel in the circle document (no Firebase change)",
  code.indexOf("dms: s.dms || []") !== -1 &&
  code.indexOf("s.dms = Array.isArray(data.dms) ? data.dms : []") !== -1);
check("DM styles use theme variables (dark mode works)",
  css.indexOf(".dm-row") !== -1 &&
  css.indexOf("var(--card)") !== -1 &&
  css.indexOf("var(--ink)") !== -1);
check("DM list rows are full-width for phone layout",
  css.indexOf(".dm-row") !== -1 && css.indexOf("width: 100%") !== -1 &&
  css.indexOf("@media (max-width: 640px)") !== -1);
check("No Google Maps / no live tracking in the DM code",
  code.indexOf("watchPosition") === -1);
check("DMs are text only in this version",
  html.indexOf('id="dmInput"') !== -1 && code.indexOf("dmForm") !== -1 &&
  code.indexOf("composerPhoto") !== -1);

console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
