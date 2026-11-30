// DOM-stub functional tests for Circall v2 Phase 4 (second batch).
// Run: node tests/phase4-batch2-dom-stub-tests.js  (no browser, no Firebase needed)
// Loads the real app.js in a vm context with stubbed DOM/storage and
// exercises: edit/delete money (balances recomputed), edit/delete
// requests (parts keep claim status), edit/delete goals (unit, target
// date, undo), edit/delete check-ins, old items getting ids in
// migration, digest wording (no email promise), Picture/Video hidden
// while Storage is off, and edit permissions (owner or manager only).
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
vm.runInContext(code, sandbox, { filename: "app.js" });
const ctx = (expr) => vm.runInContext(expr, sandbox);
function clickFake(sel, dataset) {
  const fakeTarget = { matches: (s) => s === sel, dataset: dataset || {} };
  (docListeners.click || []).forEach((fn) => fn({ target: fakeTarget }));
}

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

// --- migration: old items without ids get stable ids ---
vm.runInContext(`
state.money = [{ what: "Old expense", amount: 10, paidBy: "Alex", at: Date.now() }];
state.helpRequests = [{ title: "Old request", who: "Alex", parts: [{ label: "buy", claimedBy: null, done: false }] }];
state.goals = [{ title: "Old goal", current: 2, target: 5 }];
state.checkins = [{ who: "Alex", where: "the store", at: Date.now() }];
migrateState(state);
`, sandbox);
check("B2 migration gives old money entry an id", ctx("typeof state.money[0].id === 'number'"));
check("B2 migration gives old request + part ids", ctx("typeof state.helpRequests[0].id === 'number' && typeof state.helpRequests[0].parts[0].id === 'number'"));
check("B2 migration gives old goal an id + unit/dueDate/undoStack", ctx("typeof state.goals[0].id === 'number' && state.goals[0].unit === '' && state.goals[0].dueDate === '' && Array.isArray(state.goals[0].undoStack)"));
check("B2 migration gives old check-in an id", ctx("typeof state.checkins[0].id === 'number'"));

// --- edit a money entry: amount + payer change, balances recomputed ---
vm.runInContext(`
state.money = [{ id: 5, what: "Groceries", amount: 30, paidBy: "Jordan", category: "Other", split: { type: "even", for: ["Alex", "Jordan"] }, at: Date.now(), owedBy: { Alex: 15, Jordan: 15 } }];
state.nextId = 6;
renderMoney();
`, sandbox);
check("B2 money entry shows Edit/Delete for the admin", ctx("document.getElementById('moneyLog').innerHTML").includes('data-edit-money="5"') && ctx("document.getElementById('moneyLog').innerHTML").includes('data-delete-money="5"'));
ctx("openEdit('money', 5)");
check("B2 edit card opens for money", getEl("editOverlay").hidden === false && getEl("editTitle").textContent === "Edit expense");
getEl("editWhat").value = "Groceries edited";
getEl("editAmount").value = "40";
getEl("editWho").value = "Alex";
getEl("editCategory").value = "Groceries";
getEl("editSplitType").value = "even";
getEl("editSplitDetail").value = "";
getEl("editSaveBtn")._fire("click");
check("B2 edited money entry saved", ctx("state.money[0].what === 'Groceries edited' && state.money[0].amount === 40 && state.money[0].paidBy === 'Alex'"));
check("B2 edited money balances recomputed (Jordan owes Alex 20)", ctx("moneyBalances().pairwise.length === 1 && moneyBalances().pairwise[0].from === 'Jordan' && moneyBalances().pairwise[0].to === 'Alex' && moneyBalances().pairwise[0].amount === 20"), ctx("JSON.stringify(moneyBalances().pairwise)"));
check("B2 edited money shows in CSV", ctx("buildMoneyCsv().includes('Groceries edited') && buildMoneyCsv().includes('40.00')"));

// --- edit a money entry with a bad split is refused ---
ctx("openEdit('money', 5)");
getEl("editWhat").value = "Groceries edited";
getEl("editAmount").value = "40";
getEl("editWho").value = "Alex";
getEl("editCategory").value = "Groceries";
getEl("editSplitType").value = "percent";
getEl("editSplitDetail").value = "Alex:60, Jordan:30";
getEl("editSaveBtn")._fire("click");
check("B2 percent split not adding to 100 is refused", ctx("state.money[0].amount === 40 && state.money[0].split.type === 'even'"), "edit msg: " + getEl("editMsg").textContent);
ctx("closeEdit()");

// --- delete a money entry: balances go back to settled ---
clickFake("[data-delete-money]", { deleteMoney: "5" });
check("B2 delete money asks in the in-app confirm card", getEl("confirmOverlay").hidden === false && getEl("confirmText").textContent.includes("Groceries edited"));
getEl("confirmYesBtn").onclick();
check("B2 money entry deleted", ctx("state.money.length === 0"));
check("B2 balances settled after delete", ctx("moneyBalances().pairwise.length === 0"));

// --- edit a request: parts keep claim status when wording stays ---
vm.runInContext(`
state.helpRequests = [{ id: 8, title: "Food shop", who: "Alex", by: "Alex", when: "", parts: [
  { id: 11, label: "buy", claimedBy: null, done: false },
  { id: 12, label: "deliver", claimedBy: "Jordan", done: false }
] }];
state.nextId = 13;
renderHelp();
`, sandbox);
check("B2 request shows Edit/Delete for its maker", ctx("document.getElementById('helpBoard').innerHTML").includes('data-edit-help="8"'));
ctx("openEdit('help', 8)");
getEl("editTitle2").value = "Food shop Saturday";
getEl("editWho").value = "Alex";
getEl("editWhen").value = "";
getEl("editParts").value = "buy, collect";
getEl("editSaveBtn")._fire("click");
check("B2 request edited (title + parts)", ctx("state.helpRequests[0].title === 'Food shop Saturday' && state.helpRequests[0].parts.length === 2 && state.helpRequests[0].parts[1].label === 'collect'"));
check("B2 unchanged part keeps its id", ctx("state.helpRequests[0].parts[0].id === 11"));
check("B2 removed part is gone", ctx("!state.helpRequests[0].parts.some(p => p.label === 'deliver')"));
// delete the request
clickFake("[data-delete-help]", { deleteHelp: "8" });
getEl("confirmYesBtn").onclick();
check("B2 request deleted", ctx("state.helpRequests.length === 0"));

// --- goals: +1, undo, edit (unit + target date), delete, old goal renders ---
vm.runInContext(`
state.goals = [{ id: 7, title: "Walk", who: "Alex", current: 3, target: 10, unit: "walks", dueDate: "2026-12-31", undoStack: [] }];
state.nextId = 8;
renderGoals();
`, sandbox);
check("B2 goal shows unit + target", ctx("document.getElementById('goals').innerHTML").includes("3 of 10 walks"));
check("B2 goal shows target date", ctx("document.getElementById('goals').innerHTML").includes("Target date:"));
clickFake("[data-goal-plus]", { goalPlus: "7" });
check("B2 goal +1 works", ctx("state.goals[0].current === 4"));
check("B2 Undo button appears after +1", ctx("document.getElementById('goals').innerHTML").includes('data-goal-undo="7"'));
clickFake("[data-goal-undo]", { goalUndo: "7" });
check("B2 goal undo takes the last step back", ctx("state.goals[0].current === 3"));
ctx("openEdit('goal', 7)");
getEl("editTitle2").value = "Walk more";
getEl("editTarget").value = "12";
getEl("editUnit").value = "walks";
getEl("editDue").value = "2027-01-15";
getEl("editSaveBtn")._fire("click");
check("B2 goal edited (title, target, unit, date)", ctx("state.goals[0].title === 'Walk more' && state.goals[0].target === 12 && state.goals[0].unit === 'walks' && state.goals[0].dueDate === '2027-01-15'"));
check("B2 edited goal renders new progress", ctx("document.getElementById('goals').innerHTML").includes("3 of 12 walks"));
// old goal with no unit / date / target renders without "of"
vm.runInContext(`state.goals = [{ id: 9, title: "Read", who: "", current: 2, target: null, unit: "", dueDate: "", undoStack: [] }]; renderGoals();`, sandbox);
check("B2 old goal without target renders as a plain count", ctx("document.getElementById('goals').innerHTML").includes(">2<") || ctx("document.getElementById('goals').innerHTML").includes("2</p>"), ctx("document.getElementById('goals').innerHTML"));
// goal form adds unit + date
getEl("goalTitle").value = "Save";
getEl("goalTarget").value = "5";
getEl("goalUnit").value = "walks";
getEl("goalDue").value = "2027-02-01";
getEl("goalForm")._fire("submit", { preventDefault: () => {}, target: { reset: () => {} } });
check("B2 new goal stores unit + target date", ctx("state.goals.some(g => g.title === 'Save' && g.unit === 'walks' && g.dueDate === '2027-02-01' && g.target === 5)"));
// delete a goal
clickFake("[data-delete-goal]", { deleteGoal: "9" });
getEl("confirmYesBtn").onclick();
check("B2 goal deleted", ctx("!state.goals.some(g => g.id === 9)"));

// --- check-ins: edit + delete ---
vm.runInContext(`
state.checkins = [{ id: 20, who: "Alex", where: "the store", at: Date.now() }];
state.nextId = 21;
renderCheckins();
`, sandbox);
check("B2 check-in shows Edit/Delete for its maker", ctx("document.getElementById('checkins').innerHTML").includes('data-edit-checkin="20"'));
ctx("openEdit('checkin', 20)");
getEl("editWhere").value = "the park";
getEl("editSaveBtn")._fire("click");
check("B2 check-in edited", ctx("state.checkins[0].where === 'the park'"));
clickFake("[data-delete-checkin]", { deleteCheckin: "20" });
getEl("confirmYesBtn").onclick();
check("B2 check-in deleted", ctx("state.checkins.length === 0"));

// --- permissions: a member who didn't make it and doesn't run the circle sees no Edit ---
vm.runInContext(`
state.money = [
  { id: 30, what: "Alex lunch", amount: 12, paidBy: "Alex", category: "Other", split: { type: "even", for: ["Alex"] }, at: Date.now(), owedBy: { Alex: 12 } },
  { id: 31, what: "Jordan lunch", amount: 12, paidBy: "Jordan", category: "Other", split: { type: "even", for: ["Jordan"] }, at: Date.now(), owedBy: { Jordan: 12 } }
];
state.members[0].you = false;
state.members[1].you = true;
state.you = "Jordan";
renderMoney();
`, sandbox);
const jordanMoneyHtml = ctx("document.getElementById('moneyLog').innerHTML");
check("B2 Jordan sees Edit on her own entry", jordanMoneyHtml.includes('data-edit-money="31"'));
check("B2 Jordan sees NO Edit on Alex's entry", !jordanMoneyHtml.includes('data-edit-money="30"'), jordanMoneyHtml);
check("B2 non-owner non-manager cannot open the edit card", (() => { ctx("openEdit('money', 30)"); return getEl("editOverlay").hidden === true; })());
vm.runInContext(`
state.members[0].you = true;
state.members[1].you = false;
state.you = "Alex";
renderMoney();
`, sandbox);

// --- digest: no email promise anywhere ---
vm.runInContext("renderDigest();", sandbox);
const digestHtml = getEl("digestCard").innerHTML;
check("B2 digest says nothing is sent by email", digestHtml.includes("nothing is sent by email"));
check("B2 digest explains Daily / Weekly as last day / last 7 days", digestHtml.includes("Daily shows you the last day") && digestHtml.includes("Weekly shows you the last 7 days"));
check("B2 digest has no emailed promise", !digestHtml.toLowerCase().includes("emailed"));
check("B2 app code has no emailed-summaries promise", !code.includes("emailed summaries come later"));
check("B2 README has no emailed-summaries promise", !fs.readFileSync(__dirname + "/../README.md", "utf8").includes("emailed summaries come later"));

// --- composer: Picture/Video hidden while Storage is off ---
ctx("openComposer()");
check("B2 media note shown while Storage is off", getEl("composerMediaNote").hidden === false && html.includes("Photos and videos need Storage turned on"));
ctx("setComposerType('photo')");
check("B2 picking Picture falls back to Text while Storage is off", ctx("composerType === 'text'"));
check("B2 Storage flag is off (single flag to flip later)", ctx("STORAGE_ENABLED === false"));
check("B2 composer HTML still has the photo/video code for later", html.includes('data-composer-type="photo"') && html.includes('data-composer-type="video"'));

// --- no browser dialogs anywhere ---
check("B2 no alert()/confirm()/prompt() called anywhere", dialogCalls.length === 0, "calls: " + dialogCalls.join(","));
check("B2 no live alert/confirm/prompt in app.js",
  !/(^|[^A-Za-z0-9_])alert\(|(^|[^A-Za-z0-9_])confirm\(|(^|[^A-Za-z0-9_])prompt\(/.test(code.replace(/\/\/.*$/gm, "")));
check("B2 goal form has unit + target date inputs", html.includes('id="goalUnit"') && html.includes('id="goalDue"'));
check("B2 edit overlay exists in HTML", html.includes('id="editOverlay"') && html.includes('id="editSaveBtn"'));

console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
