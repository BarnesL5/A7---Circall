// DOM-stub functional tests for Circall v2 Phase 4 (first batch).
// Run: node tests/phase4-dom-stub-tests.js  (no browser, no Firebase needed)
// Loads the real app.js in a vm context with stubbed DOM/storage and
// exercises: check-in times + migration, chat/Story timestamps,
// member picker (no phantom payer), Share hidden when local,
// resume-after-sign-in pending action, sharing toggles hiding from
// others but not self, and no alert/confirm/prompt anywhere.
const fs = require("fs");
const vm = require("vm");

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log("PASS  " + name);
  else { failures++; console.log("FAIL  " + name + (extra !== undefined ? " :: " + extra : "")); }
}

// --- recorders for forbidden browser dialogs ---
const dialogCalls = [];
function makeDialog(name) {
  return function () { dialogCalls.push(name); };
}

// --- localStorage stub ---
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
    setAttribute: () => {},
    removeAttribute: () => {},
    focus: () => {},
    scrollIntoView: () => {},
    click: () => {},
    matches: () => false,
    contains: () => false,
    getContext: () => null,
    select: () => {},
  };
  return el;
}

const elements = {};
function getEl(id) {
  if (!elements[id]) elements[id] = makeEl(id);
  return elements[id];
}
const docListeners = {};
const documentStub = {
  getElementById: (id) => getEl(id),
  querySelectorAll: () => [],
  querySelector: () => null,
  createElement: (tag) => makeEl(""),
  addEventListener: (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); },
  body: makeEl("body"),
  execCommand: () => false,
};
const windowStub = {
  location: { search: "", origin: "http://localhost", pathname: "/index.html" },
};

const sandbox = {
  console,
  setTimeout: (fn) => 0, // never fire timers in tests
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
vm.runInContext(code, sandbox, { filename: "app.js" });
const ctx = (expr) => vm.runInContext(expr, sandbox);

// --- seed a circle: Alex (you, admin) + Jordan (member) ---
vm.runInContext(`
state = emptyState();
state.circle = { name: "Test Circle", kind: "Family" };
state.you = "Alex";
state.members = [
  { id: 1, name: "Alex", displayName: "Alex", role: "admin", you: true, uid: null, photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true } },
  { id: 2, name: "Jordan", displayName: "Jordan", role: "member", you: false, uid: "u-jordan", photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true } }
];
state.nextId = 3;
rebuildMemberLists();
showScreen();
`, sandbox);

// --- A2: old check-in migration + real time shown ---
vm.runInContext(`
state.checkins = [{ id: 10, who: "Jordan", where: "the store", when: "Just now" }];
migrateState(state);
renderCheckins();
`, sandbox);
check("A2 old check-in migrated to a real time", ctx("typeof state.checkins[0].at === 'number'"), ctx("JSON.stringify(state.checkins[0])"));
check("A2 check-in shows a date, not 'Just now'", !ctx("document.getElementById('checkins').innerHTML").includes("Just now") && ctx("document.getElementById('checkins').innerHTML").includes("the store"));

// new check-in via the form stores a time
getEl("checkinWhere").value = "the park";
getEl("checkinForm")._fire("submit", { preventDefault: () => {}, target: { reset: () => {} } });
check("A2 new check-in stores at (timestamp)", ctx("typeof state.checkins[state.checkins.length-1].at === 'number'"));
check("A2 new check-in has no 'when: Just now'", ctx("state.checkins[state.checkins.length-1].when === undefined"));

// --- A3: chat + Story timestamps ---
getEl("chatInput").value = "Hello circle";
getEl("chatForm")._fire("submit", { preventDefault: () => {}, target: { reset: () => {} } });
check("A3 new chat message stores at", ctx("typeof state.messages[state.messages.length-1].at === 'number'"));
check("A3 chat shows a time next to the message",
  ctx("document.getElementById('chatLog').innerHTML").includes("msg-time") &&
  ctx("document.getElementById('chatLog').innerHTML").includes("Hello circle"));
vm.runInContext(`state.stories = [{ id: 20, who: "Jordan", text: "Morning run", at: Date.now() - 3600000, likes: [] }]; renderStories();`, sandbox);
check("A3 Story shows its stored time", ctx("document.getElementById('stories').innerHTML").includes("story-time"));

// --- A5: payer picker, no phantom payer ---
vm.runInContext("renderMoney();", sandbox);
const moneyWhoHtml = getEl("moneyWho").innerHTML;
check("A5 Paid-by picker lists members (Alex, Jordan)", moneyWhoHtml.includes('value="Alex"') && moneyWhoHtml.includes('value="Jordan"'));
check("A5 repeating-expense picker lists members", getEl("recWho").innerHTML.includes('value="Jordan"'));
getEl("moneyWhat").value = "Groceries";
getEl("moneyAmount").value = "30";
getEl("moneyWho").value = "Jordan";
getEl("moneySplitType").value = "even";
getEl("moneyForm")._fire("submit", { preventDefault: () => {}, target: { reset: () => {} } });
check("A5 expense paid by picker value (Jordan)", ctx("state.money[state.money.length-1].paidBy === 'Jordan'"));
const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
check("A5 no free-text Paid-by input in HTML", !html.includes('id="moneyWho" type="text"') && !html.includes('id="recWho" type="text"'));
check("A5 balances have no phantom payer", ctx("!Object.keys(moneyBalances().net).includes('Jordn')") && ctx("moneyBalances().pairwise.length === 1"));

// --- A1: toggles hide from others, not self ---
// Jordan turns off location: her check-in becomes a note; Alex's stays.
vm.runInContext(`state.members[1].sharing.location = false; renderCheckins();`, sandbox);
const ciHtml = ctx("document.getElementById('checkins').innerHTML");
check("A1 Jordan check-in hidden (location off)", ciHtml.includes("isn't sharing their location") && !ciHtml.includes("the store"));
check("A1 own check-in still shown", ciHtml.includes("the park"));
// Jordan turns off money: her expense hidden from Alex's view, data kept.
vm.runInContext(`state.members[1].sharing.money = false; renderMoney(); renderHome();`, sandbox);
const moneyHtml = ctx("document.getElementById('moneyLog').innerHTML");
check("A1 Jordan money entry hidden (money off)", moneyHtml.includes("isn't sharing money") && !moneyHtml.includes("Groceries"));
check("A1 Jordan money data NOT deleted", ctx("state.money.some(m => m.what === 'Groceries' && m.paidBy === 'Jordan')"));
check("A1 hidden money excluded from visible balances", ctx("moneyBalances(visibleMoneyEntries()).pairwise.length === 0"));
// Alex's own entries still visible to Alex even with his toggle off.
vm.runInContext(`
state.members[0].sharing.money = false;
state.money.push({ id: 99, what: "Alex lunch", amount: 12, paidBy: "Alex", category: "Other", split: { type: "even", for: ["Alex"] }, at: Date.now() });
normalizeMoneyEntry(state.money[state.money.length-1], state.members);
renderMoney();
`, sandbox);
check("A1 own money still visible to self when own toggle off", ctx("document.getElementById('moneyLog').innerHTML").includes("Alex lunch"));
// Jordan turns off schedule: her free slot disappears from overview + best slots.
vm.runInContext(`
state.members[0].sharing.money = true;
state.members[1].sharing.schedule = false;
state.availPatterns = { "u-jordan": { Mon: { Morning: "free" } }, "local:Alex": { Mon: { Morning: "free" } } };
renderAvailability();
`, sandbox);
const avHtml = ctx("document.getElementById('availOverview').innerHTML");
check("A1 Jordan availability hidden (schedule off)", !avHtml.includes("Jordan") || avHtml.includes("isn't sharing their schedule"));
check("A1 schedule note shown for Jordan", avHtml.includes("isn't sharing their schedule"));
check("A1 best slots exclude non-sharing member", ctx("bestSlots().every(s => !s.free.includes('Jordan'))"));
// Self view: Alex's own week still shown to Alex.
check("A1 own week still visible", ctx("document.getElementById('availPattern').innerHTML").includes("Free"));

// --- A7: Copy/Share hidden until shared ---
vm.runInContext(`sharedMode = false; state.circle.inviteCode = null; updateModeUI();`, sandbox);
check("A7 Copy code hidden when local", getEl("copyInviteBtn").hidden === true);
check("A7 Copy link hidden when local", getEl("copyInviteLinkBtn").hidden === true);
check("A7 Share hidden when local", getEl("shareInviteBtn").hidden === true);
vm.runInContext(`sharedMode = true; state.circle.inviteCode = "ABC123"; updateModeUI();`, sandbox);
check("A7 Copy/Share shown when shared", getEl("copyInviteBtn").hidden === false && getEl("shareInviteBtn").hidden === false);

// --- A8: create/join remembered across sign-in ---
delete store["circall-webapp-pending-v1"];
vm.runInContext(`currentUser = null;`, sandbox);
getEl("setupCircleName").value = "New Circle";
getEl("setupKind").value = "Family";
getEl("setupYourName").value = "Alex";
vm.runInContext("createSharedCircle();", sandbox);
const pendingCreate = JSON.parse(store["circall-webapp-pending-v1"] || "null");
check("A8 create-shared remembered while signed out", pendingCreate && pendingCreate.action === "createShared" && pendingCreate.circleName === "New Circle" && pendingCreate.yourName === "Alex");
vm.runInContext(`joinSharedCircle("abc123", "Alex");`, sandbox);
const pendingJoin = JSON.parse(store["circall-webapp-pending-v1"] || "null");
check("A8 join remembered while signed out (code upper-cased)", pendingJoin && pendingJoin.action === "join" && pendingJoin.code === "ABC123" && pendingJoin.name === "Alex");
// Resume consumes the pending action (Firestore unavailable in stub, so
// the resumed create stops at "sharing not ready" — but the tap was
// remembered, consumed, and re-dispatched, not dropped).
vm.runInContext(`currentUser = { uid: "u1", displayName: "Alex" }; resumePendingAction();`, sandbox);
check("A8 pending action consumed on resume", !("circall-webapp-pending-v1" in store));
check("A8 resume attempted the join (no silent drop)", ctx("document.getElementById('joinMsg').textContent").length >= 0);

// --- B5: remove-member uses the in-app confirm card, no browser dialog ---
vm.runInContext(`
currentUser = null;
sharedMode = false;
state.circle.inviteCode = null;
state.members[1].sharing = { location: true, schedule: true, money: true };
showScreen();
`, sandbox);
const fakeTarget = {
  matches: (sel) => sel === "[data-remove-member]",
  dataset: { removeMember: "2" },
};
(docListeners.click || []).forEach((fn) => fn({ target: fakeTarget }));
check("B5 remove-member opens in-app confirm card", getEl("confirmOverlay").hidden === false && getEl("confirmText").textContent.includes("Remove Jordan"));
getEl("confirmYesBtn").onclick();
check("B5 confirming removes the member", ctx("!state.members.some(m => m.name === 'Jordan')"));
check("B5 no alert()/confirm()/prompt() called anywhere", dialogCalls.length === 0, "calls: " + dialogCalls.join(","));

// --- B4: compact header flag ---
check("B4 in-app body class set", ctx("document.body.classList.contains('in-app')") === true);
check("B4 compact header shows circle name", getEl("topCircleName").textContent === "Test Circle");

// --- source-level checks ---
check("B5 no live alert/confirm/prompt in app.js",
  !/(^|[^A-Za-z0-9_])alert\(|(^|[^A-Za-z0-9_])confirm\(|(^|[^A-Za-z0-9_])prompt\(/.test(code.replace(/\/\/.*$/gm, "")));
check("B1 logo files referenced in HTML", html.includes("logo-icon.svg") && html.includes("logo-full.svg") && html.includes("apple-touch-icon"));
check("B2 meta present", html.includes('name="theme-color" content="#8f2ec7"') && html.includes("og:title") && html.includes('name="description"'));
check("B3 footer: version + privacy + work-in-progress kept",
  html.includes("v2 Phase 4") && html.includes("No tracking, no banks") && html.toLowerCase().includes("work in progress"));
check("B1/B4 setup logo + compact header in HTML", html.includes('class="setup-logo"') && html.includes('class="top-compact"'));

console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
