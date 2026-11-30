// DOM-stub functional tests for Circall v2 Phase 4 — dark mode.
// Run: node tests/dark-mode-dom-stub-tests.js  (no browser, no Firebase needed)
// Loads the real app.js in a vm context with stubbed DOM/storage and
// exercises: system preference applies by default, Light / Dark /
// Follow-system override works and persists in localStorage, switching
// the system while on "Follow system" follows it live, the choice
// never lands in the shared circle document, and the dark palette's
// key text/background pairs meet 4.5:1 contrast.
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
    _attrs: attrs,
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

// System colour preference, controllable from the tests.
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
};
function fireSystemChange(dark) {
  systemDark = dark;
  mediaListeners.slice().forEach((fn) => fn({ matches: dark }));
}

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
function theme() { return documentElement.getAttribute("data-theme"); }
function metaColor() { return metaEl.getAttribute("content"); }
function selValue() { return getEl("themeSelect").value; }

// --- defaults: no saved choice, system light ---
check("Default with system light is light", ctx("applyTheme()") === "light" && theme() === "light");
check("Default meta theme-color is brand purple", metaColor() === "#8f2ec7");
check("Default select shows Follow system", selValue() === "system");
check("No theme saved yet in localStorage", store["circall-theme-v1"] === undefined);

// --- system dark, no saved choice: dark applies ---
systemDark = true;
check("System dark with no saved choice is dark", ctx("applyTheme()") === "dark" && theme() === "dark");
check("Dark meta theme-color is the dark background", metaColor() === "#17121d");
systemDark = false;
check("Back to system light is light again", ctx("applyTheme()") === "light" && theme() === "light");

// --- manual overrides persist and win over the system ---
ctx('setThemeChoice("dark")');
check("Manual Dark wins over a light system", theme() === "dark" && selValue() === "dark");
check("Manual Dark is saved in localStorage", store["circall-theme-v1"] === "dark");
systemDark = true;
check("Manual Dark still wins when the system is dark too", ctx("applyTheme()") === "dark");
ctx('setThemeChoice("light")');
check("Manual Light wins over a dark system", theme() === "light" && selValue() === "light");
check("Manual Light is saved in localStorage", store["circall-theme-v1"] === "light");

// --- Follow system: live-follows the device, no reload ---
ctx('setThemeChoice("system")');
check("Follow system is saved as system", store["circall-theme-v1"] === "system");
check("Follow system on a dark system is dark", theme() === "dark");
fireSystemChange(false);
check("System flipping to light follows live", theme() === "light" && metaColor() === "#8f2ec7");
fireSystemChange(true);
check("System flipping to dark follows live", theme() === "dark" && metaColor() === "#17121d");

// --- the override is a device preference, not circle data ---
check("Theme choice is NOT stored on the circle state", ctx("state && state.theme") === undefined);
check("Theme key is a device-only localStorage key", ctx("THEME_KEY") === "circall-theme-v1");

// --- a bad saved value falls back to the system ---
store["circall-theme-v1"] = "banana";
systemDark = false;
check("Bad saved value falls back to system (light)", ctx("applyTheme()") === "light");
systemDark = true;
check("Bad saved value falls back to system (dark)", ctx("applyTheme()") === "dark");
delete store["circall-theme-v1"];
systemDark = false;

// --- the select itself drives the change (as a user would) ---
getEl("themeSelect").value = "dark";
getEl("themeSelect")._fire("change");
check("Changing the menu select to Dark applies dark", theme() === "dark" && store["circall-theme-v1"] === "dark");
getEl("themeSelect").value = "system";
getEl("themeSelect")._fire("change");
check("Changing the menu select back to Follow system applies", theme() === "light" && store["circall-theme-v1"] === "system");

// --- source-level checks: HTML, CSS, no-flash script ---
check("Profile menu has the Appearance select with all three options",
  html.includes('id="themeSelect"') && html.includes('value="system"') &&
  html.includes('value="light"') && html.includes('value="dark"') &&
  html.includes("Follow system"));
check("No-flash script runs in the head before the page shows",
  html.indexOf("circall-theme-v1") !== -1 && html.indexOf("circall-theme-v1") < html.indexOf('<script src="app.js"'));
check("Dark theme block exists in CSS with dark colour scheme",
  css.includes('html[data-theme="dark"]') && css.includes("color-scheme: dark"));
check("Light mode is unchanged (cream bg, purple brand)",
  css.includes("--bg: #faf6ef") && css.includes("--brand: #8f2ec7"));
check("Purple #8f2ec7 is still the brand in dark mode",
  css.indexOf('html[data-theme="dark"]') < css.indexOf("--brand: #8f2ec7", css.indexOf('html[data-theme="dark"]')));
check("No native dialogs anywhere in app.js",
  !/(^|[^A-Za-z0-9_])alert\(|(^|[^A-Za-z0-9_])confirm\(|(^|[^A-Za-z0-9_])prompt\(/.test(code.replace(/\/\/.*$/gm, "")));

// --- contrast: key dark-mode text/background pairs must be 4.5:1 or better ---
function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const hi = Math.max(lum(a), lum(b)), lo = Math.min(lum(a), lum(b));
  return (hi + 0.05) / (lo + 0.05);
}
const darkPairs = [
  ["main text on card", "#f3eef6", "#221a2b"],
  ["main text on page", "#f3eef6", "#17121d"],
  ["muted text on card", "#b9aec0", "#221a2b"],
  ["muted text on page", "#b9aec0", "#17121d"],
  ["purple label on pale purple", "#dcbcf7", "#3a2350"],
  ["notice text on notice bg", "#f2d68a", "#3a2f14"],
  ["free text on free cell", "#8fd8ae", "#1e3a2c"],
  ["busy text on busy cell", "#b9aec0", "#2e2438"],
  ["sand text on sand fill", "#e8d9b0", "#3a3226"],
  ["white on brand purple", "#ffffff", "#8f2ec7"],
  ["white on green badge", "#ffffff", "#2e7d5b"],
  ["white on red badge", "#ffffff", "#a83c34"],
  ["green text on card", "#8fd8ae", "#221a2b"],
  ["purple button text on card", "#c98ae8", "#221a2b"],
  ["red button text on card", "#f08078", "#221a2b"],
  ["text in a field", "#f3eef6", "#2b2136"],
];
darkPairs.forEach(([name, fg, bg]) => {
  const r = ratio(fg, bg);
  check("Dark contrast 4.5:1 — " + name + " (" + r.toFixed(2) + ":1)", r >= 4.5);
});

console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
