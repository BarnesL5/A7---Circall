// DOM-stub functional tests for Circall v2 Phase 4 — polls.
// Run: node tests/polls-dom-stub-tests.js  (no browser, no Firebase needed)
// Loads the real app.js in a vm context with stubbed DOM/storage and
// exercises the reworked design: NO dedicated Polls tab — polls are
// created in the "Create a post" composer (Poll choice alongside
// Text / Picture / Video) and posted to Chat as a poll post, where
// everyone votes inline. Covers: create (2-6 options, fewer refused,
// permission), one vote per member, changing a vote, counts and
// percentages, voter names and non-voters, close (winner marked,
// voting stops), delete (poll + Chat post removed), old circles
// without polls, composer gating for Child/Viewer, dark-mode styling
// and phone layout. No native dialogs, no Firebase changes.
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
// Fake composer-type chips, so updateComposerMedia's hiding of the
// Poll choice can be observed (the default stub returns no elements).
let chipStubs = null;
const documentStub = {
  getElementById: (id) => getEl(id),
  querySelectorAll: (sel) => (sel === "[data-composer-type]" && chipStubs ? chipStubs : []),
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

// --- seed a circle: Alex (you, admin) + Jordan (member) + Sam (viewer) ---
vm.runInContext(`
state = emptyState();
state.circle = { name: "Test Circle", kind: "Family" };
state.you = "Alex";
state.members = [
  { id: 1, name: "Alex", displayName: "Alex", role: "admin", you: true, uid: null, photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true } },
  { id: 2, name: "Jordan", displayName: "Jordan", role: "member", you: false, uid: "u-jordan", photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true } },
  { id: 3, name: "Sam", displayName: "Sam", role: "viewer", you: false, uid: "u-sam", photoURL: null, pending: false, sharing: { location: true, schedule: true, money: true } }
];
state.nextId = 4;
rebuildMemberLists();
showScreen();
`, sandbox);

function switchUser(name) {
  vm.runInContext(
    "state.members.forEach(function (m) { m.you = (m.displayName === '" + name + "'); }); state.you = '" + name + "';",
    sandbox
  );
}
function chatHtml() { return ctx("document.getElementById('chatLog').innerHTML"); }

// --- reworked design: no dedicated Polls tab ---
check("No dedicated Polls tab button", html.indexOf('data-tab="polls"') === -1);
check("No dedicated Polls tab section", html.indexOf('id="tab-polls"') === -1);
check("Composer has a Poll choice alongside Text / Picture / Video",
  html.indexOf('data-composer-type="poll"') !== -1 &&
  html.indexOf('data-composer-type="text"') !== -1 &&
  html.indexOf('data-composer-type="photo"') !== -1 &&
  html.indexOf('data-composer-type="video"') !== -1);
check("Composer has poll question + option fields",
  html.indexOf('id="composerPollQuestion"') !== -1 &&
  html.indexOf('id="composerPollOptions"') !== -1 &&
  html.indexOf('id="composerPollAddOptionBtn"') !== -1);
check("Chat hint says polls appear there", html.indexOf("polls appear here too") !== -1);

// --- migration: old circles without polls ---
check("Old circle without polls gets an empty polls list",
  (function () {
    ctx("delete state.polls; migrateState(state);");
    return Array.isArray(ctx("state.polls")) && ctx("state.polls").length === 0;
  })());
check("Old poll without vote lists gets them",
  (function () {
    ctx("state.polls = [{ id: 99, question: 'Old?', by: 'Alex', options: [{ id: 100, label: 'A' }] }]; migrateState(state);");
    const p = ctx("state.polls[0]");
    return p.closed === false && Array.isArray(p.options[0].votes) && typeof p.at === "number";
  })());
ctx("state.polls = [];");

// --- createPoll: validation ---
check("Create with too few options is refused",
  ctx("createPoll('Dinner?', ['Friday'])") === null && ctx("state.polls.length") === 0);
check("Create with no question is refused",
  ctx("createPoll('  ', ['Friday', 'Saturday'])") === null && ctx("state.polls.length") === 0);
check("Create with 2 options works",
  (function () {
    const p = ctx("createPoll('What night works for dinner?', ['Friday', 'Saturday'])");
    return !!p && p.question === "What night works for dinner?" && p.options.length === 2 &&
      p.options[0].votes.length === 0 && p.closed === false && ctx("state.polls.length") === 1;
  })());
check("Create with 7 options caps at 6",
  (function () {
    const p = ctx("createPoll('Pick one', ['A', 'B', 'C', 'D', 'E', 'F', 'G'])");
    return !!p && p.options.length === 6;
  })());
ctx("state.polls = [];");

// --- create permission: Child/Viewer can't create polls ---
switchUser("Sam");
check("Viewer cannot create a poll",
  ctx("createPoll('Dinner?', ['Friday', 'Saturday'])") === null && ctx("state.polls.length") === 0);
check("Viewer sees a plain note, not a silent failure",
  getEl("notice").textContent.indexOf("can't post polls yet") !== -1);
switchUser("Alex");

// --- composer Poll type: fields show, Story box hides ---
ctx("setComposerType('poll')");
check("Choosing Poll shows the poll fields and hides the Story text box",
  getEl("composerPollWrap").hidden === false && getEl("composerTextWrap").hidden === true);
check("Choosing Poll says it posts to Chat",
  getEl("composerHint").textContent.indexOf("Posts a poll to Chat") !== -1);
ctx("setComposerType('poll')");
check("Viewer choosing Poll falls back to Text",
  (function () {
    switchUser("Sam");
    ctx("setComposerType('poll')");
    const t = ctx("composerType");
    switchUser("Alex");
    return t === "text";
  })());
// Poll choice hidden from the viewer in the composer type row.
chipStubs = ["text", "photo", "video", "poll"].map(function (t) {
  const el = makeEl("");
  el.dataset = { composerType: t };
  el.hidden = false;
  return el;
});
switchUser("Sam");
ctx("updateComposerMedia()");
check("Poll choice is hidden in the composer for a viewer",
  chipStubs[3].hidden === true && chipStubs[0].hidden === false);
switchUser("Alex");
ctx("updateComposerMedia()");
check("Poll choice is shown in the composer for the admin",
  chipStubs[3].hidden === false);
chipStubs = null;

// --- composer flow: posting a poll puts it in Chat ---
function fakeOptionRows(values) {
  return values.map(function (v) {
    const input = { value: v };
    return {
      hidden: false,
      querySelector: function (sel) { return sel === "input" ? input : null; },
    };
  });
}
getEl("composerPollOptions").querySelectorAll = function () {
  return fakeOptionRows(["Friday", "Saturday"]);
};
getEl("composerPollQuestion").value = "What night works for dinner?";
ctx("setComposerType('poll')");
getEl("composerPostBtn")._fire("click");
check("Posting a poll from the composer creates the poll",
  ctx("state.polls.length") === 1 && ctx("state.polls[0].question") === "What night works for dinner?");
check("Posting a poll adds a poll post to Chat",
  ctx("state.messages.length") === 1 && ctx("state.messages[0].pollId") === ctx("state.polls[0].id"));
check("Composer closes after posting a poll", getEl("composerOverlay").hidden === true);
ctx("renderChat()");
check("Chat shows the poll question and its options",
  chatHtml().indexOf("What night works for dinner?") !== -1 &&
  chatHtml().indexOf("Friday") !== -1 && chatHtml().indexOf("Saturday") !== -1);
check("Poll post is logged in the activity feed",
  ctx("state.activity.some(function (a) { return a.kind === 'poll' && a.text.indexOf('What night works') !== -1; })"));

const pollId = ctx("state.polls[0].id");
const optFriday = ctx("state.polls[0].options[0].id");
const optSaturday = ctx("state.polls[0].options[1].id");

// --- voting: one vote per member, changeable while open ---
check("Alex votes Friday",
  ctx("voteInPoll(" + pollId + ", " + optFriday + ")") === true &&
  ctx("state.polls[0].options[0].votes.length") === 1 &&
  ctx("state.polls[0].options[1].votes.length") === 0);
switchUser("Jordan");
check("Jordan votes Saturday",
  ctx("voteInPoll(" + pollId + ", " + optSaturday + ")") === true &&
  ctx("pollVoterCount(state.polls[0])") === 2);
ctx("renderChat()");
check("Counts and percentages are right (1 of 2 = 50%)",
  chatHtml().indexOf("50%") !== -1 && chatHtml().indexOf("1 vote") !== -1);
check("Voter names are shown",
  chatHtml().indexOf("Alex") !== -1 && chatHtml().indexOf("Jordan") !== -1);
check("Who has not voted yet is shown",
  chatHtml().indexOf("Not voted yet: Sam") !== -1);
check("Jordan changing her vote moves it (Friday 2, Saturday 0)",
  ctx("voteInPoll(" + pollId + ", " + optFriday + ")") === true &&
  ctx("state.polls[0].options[0].votes.length") === 2 &&
  ctx("state.polls[0].options[1].votes.length") === 0 &&
  ctx("pollVoterCount(state.polls[0])") === 2);
check("Voting for a missing option is refused",
  ctx("voteInPoll(" + pollId + ", 99999)") === false);
switchUser("Alex");

// --- voting through the Chat buttons (click delegation) ---
ctx("state.polls[0].options[0].votes = []; state.polls[0].options[1].votes = []; renderChat();");
(function () {
  const target = {
    matches: (sel) => sel === "[data-vote-poll]",
    dataset: { votePoll: String(pollId), voteOption: String(optSaturday) },
    closest: () => null,
  };
  (docListeners.click || []).forEach((fn) => fn({ target: target }));
})();
check("Tapping an option in Chat votes for it",
  ctx("state.polls[0].options[1].votes.length") === 1);

// --- close: only the creator or someone who runs the circle ---
switchUser("Jordan");
check("Jordan (not the creator, not a manager) cannot close the poll",
  ctx("closePoll(" + pollId + ")") === false && ctx("state.polls[0].closed") === false);
switchUser("Alex");
check("Creator closes the poll",
  ctx("closePoll(" + pollId + ")") === true && ctx("state.polls[0].closed") === true);
check("Voting stops once the poll is closed",
  ctx("voteInPoll(" + pollId + ", " + optFriday + ")") === false);
ctx("renderChat()");
check("Closed poll marks the winner in plain words",
  chatHtml().indexOf("Most votes: Saturday") !== -1 && chatHtml().indexOf("Closed") !== -1);
check("Closed poll no longer offers vote buttons",
  chatHtml().indexOf("data-vote-poll") === -1);

// --- delete: poll and its Chat post go together, via the confirm card ---
ctx("deleteItem('poll', " + pollId + ")");
check("Deleting a poll asks in the in-app confirm card",
  getEl("confirmOverlay").hidden === false &&
  getEl("confirmText").textContent.indexOf("What night works for dinner?") !== -1);
getEl("confirmYesBtn").onclick();
check("Poll is gone after confirming",
  ctx("state.polls.length") === 0);
check("Its Chat post is gone too",
  ctx("state.messages.length") === 0);
ctx("renderChat()");
check("Chat is empty again after the poll is deleted",
  chatHtml().indexOf("No messages yet") !== -1);

// --- closed poll with no votes ---
(function () {
  ctx("createPoll('Nobody home?', ['Yes', 'No'])");
  const id = ctx("state.polls[0].id");
  ctx("state.messages.push({ id: state.nextId++, who: 'Alex', text: '', at: Date.now(), likes: [], replyTo: null, pollId: " + id + " });");
  ctx("closePoll(" + id + ")");
  ctx("renderChat()");
})();
check("Closed poll with no votes says so plainly",
  chatHtml().indexOf("Nobody voted on this poll.") !== -1);
ctx("state.polls = []; state.messages = [];");

// --- no native dialogs, source-level checks, dark mode + phone ---
check("No alert()/confirm()/prompt() called anywhere", dialogCalls.length === 0, "calls: " + dialogCalls.join(","));
check("No live alert/confirm/prompt in app.js",
  !/(^|[^A-Za-z0-9_])alert\(|(^|[^A-Za-z0-9_])confirm\(|(^|[^A-Za-z0-9_])prompt\(/.test(code.replace(/\/\/.*$/gm, "")));
check("Polls travel in the circle document (no Firebase change)",
  code.indexOf("polls: s.polls || []") !== -1 &&
  code.indexOf("s.polls = Array.isArray(data.polls) ? data.polls : []") !== -1);
check("Poll styles use theme variables (dark mode works)",
  css.indexOf(".poll-vote") !== -1 &&
  css.indexOf(".poll-bar") !== -1 &&
  css.indexOf("var(--brand-soft)") !== -1 &&
  css.indexOf("var(--track)") !== -1);
check("Poll vote buttons are full-width for phone layout",
  css.indexOf(".poll-vote") !== -1 && css.indexOf("width: 100%") !== -1 &&
  css.indexOf("@media (max-width: 640px)") !== -1);
check("No Google Maps / no live tracking in the poll code",
  code.indexOf("poll") !== -1 && code.indexOf("watchPosition") === -1);

console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
