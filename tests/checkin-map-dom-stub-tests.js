// DOM-stub functional tests for Circall v2 Phase 4 — check-in map.
// Run: node tests/checkin-map-dom-stub-tests.js  (no browser, no Firebase needed)
// Loads the real app.js in a vm context with stubbed DOM/storage, a fake
// Leaflet (window.L) and a controllable navigator.geolocation, and
// exercises: one pin per member for their latest check-in with a
// location, typed check-ins add no pin, location sharing hides a pin
// from others but not from self, "Use my location" (success / denied /
// missing), graceful fallback when Leaflet can't load, and dark-mode
// map styling. No Google Maps, no billing, no live tracking.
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

// --- fake Leaflet: records maps, tile layers, markers and popups ---
const leafletCalls = { maps: [], tileLayers: [], markers: [], invalidated: 0, removedMaps: 0 };
function makeFakeMap() {
  const m = {
    _views: [], _bounds: null,
    setView: (ll, z) => { m._views.push([ll, z]); return m; },
    fitBounds: (b) => { m._bounds = b; return m; },
    removeLayer: (m) => { const i = leafletCalls.markers.indexOf(m); if (i >= 0) leafletCalls.markers.splice(i, 1); },
    remove: () => { leafletCalls.removedMaps++; },
    invalidateSize: () => { leafletCalls.invalidated++; return m; },
  };
  leafletCalls.maps.push(m);
  return m;
}
const fakeLeaflet = {
  map: (id) => makeFakeMap(),
  tileLayer: (url, opts) => {
    leafletCalls.tileLayers.push({ url: url, opts: opts });
    return { addTo: (map) => ({}) };
  },
  marker: (latlng) => {
    const marker = {
      _latlng: latlng, _popup: null,
      addTo: (map) => { leafletCalls.markers.push(marker); return marker; },
      bindPopup: (html) => { marker._popup = html; return marker; },
    };
    return marker;
  },
  latLngBounds: (arr) => ({ pad: (p) => ({ _bounds: arr, _pad: p }) }),
};

// --- controllable geolocation: "success" | "denied" | "missing" ---
let geoMode = "success";
const navigatorStub = {
  geolocation: {
    getCurrentPosition: (ok, err) => {
      if (geoMode === "success") ok({ coords: { latitude: 51.5, longitude: -0.12 } });
      else if (err) err({ code: 1, message: "denied" });
    },
  },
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
  L: fakeLeaflet,
};

const sandbox = {
  console,
  setTimeout: (fn) => 0,
  clearTimeout: () => {},
  document: documentStub,
  window: windowStub,
  localStorage: localStorageStub,
  navigator: navigatorStub,
  history: { replaceState: () => {} },
  alert: makeDialog("alert"),
  confirm: makeDialog("confirm"),
  prompt: makeDialog("prompt"),
  fakeLeaflet: fakeLeaflet,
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

function seedCheckins() {
  vm.runInContext(`
state.checkins = [
  { id: 10, who: "Alex", where: "the store", at: 1000, lat: 51.5, lng: -0.12 },
  { id: 11, who: "Alex", where: "the park", at: 2000, lat: 51.52, lng: -0.1 },
  { id: 12, who: "Jordan", where: "home", at: 1500, lat: 51.49, lng: -0.14 },
  { id: 13, who: "Jordan", where: "the library", at: 1200 }
];
renderCheckins();
`, sandbox);
}

// --- one pin per member: only the latest check-in with a location ---
seedCheckins();
check("Latest check-in per member only (2 pins, not 4)", ctx("mapPins().length") === 2);
check("Alex pin is the latest one (the park)", ctx("mapPins().find(function (c) { return c.who === 'Alex'; }).where") === "the park");
check("Jordan pin is the one with coordinates (home)", ctx("mapPins().find(function (c) { return c.who === 'Jordan'; }).where") === "home");
check("Typed check-in without coordinates adds no pin",
  ctx("mapPins().every(function (c) { return c.where !== 'the library'; })"));

// --- invalid coordinates add no pin ---
vm.runInContext(`
state.checkins.push({ id: 14, who: "Alex", where: "nowhere real", at: 3000, lat: 200, lng: 500 });
renderCheckins();
`, sandbox);
check("Out-of-range coordinates add no pin", ctx("mapPins().length") === 2);
check("Bad coordinates do not replace the good pin",
  ctx("mapPins().find(function (c) { return c.who === 'Alex'; }).where") === "the park");

// --- the map itself: created once, one marker per pin, popups labelled ---
check("Map was created", leafletCalls.maps.length >= 1);
check("One marker per pin", leafletCalls.markers.length === 2);
check("Marker popup names the member, place and time",
  leafletCalls.markers.some(function (m) { return m._popup && m._popup.indexOf("Alex") !== -1 && m._popup.indexOf("the park") !== -1; }) &&
  leafletCalls.markers.some(function (m) { return m._popup && m._popup.indexOf("Jordan") !== -1 && m._popup.indexOf("home") !== -1; }));
check("Tiles are OpenStreetMap", leafletCalls.tileLayers.length >= 1 &&
  leafletCalls.tileLayers[0].url.indexOf("tile.openstreetmap.org") !== -1);
check("Tile layer carries OpenStreetMap attribution",
  leafletCalls.tileLayers[0].opts.attribution.indexOf("OpenStreetMap") !== -1);
const mapsBefore = leafletCalls.maps.length;
ctx("renderCheckinMap()");
check("Re-render reuses the same map", leafletCalls.maps.length === mapsBefore);
check("Opening the tab gives the map its size again",
  (function () { const before = leafletCalls.invalidated; ctx("refreshCheckinMap()"); return leafletCalls.invalidated === before + 1; })());

// --- sharing toggle: Jordan turns off location sharing ---
vm.runInContext(`
state.members[1].sharing.location = false;
renderCheckins();
`, sandbox);
check("Jordan's pin is hidden from Alex when Jordan stops sharing location",
  ctx("mapPins().length") === 1 && ctx("mapPins()[0].who") === "Alex");
check("Jordan's check-in list entry says they aren't sharing",
  ctx("document.getElementById('checkins').innerHTML").indexOf("isn't sharing their location") !== -1);
// Switch the viewer to Jordan: they still see their own pin.
vm.runInContext(`
state.members[0].you = false;
state.members[1].you = true;
state.you = "Jordan";
renderCheckins();
`, sandbox);
check("Jordan still sees their own pin after turning sharing off",
  ctx("mapPins().length") === 2 && ctx("mapPins().some(function (c) { return c.who === 'Jordan'; })"));
// Switch back to Alex.
vm.runInContext(`
state.members[0].you = true;
state.members[1].you = false;
state.you = "Alex";
state.members[1].sharing.location = true;
renderCheckins();
`, sandbox);

// --- no pins at all: plain note, no broken map ---
vm.runInContext(`
state.checkins = [{ id: 20, who: "Alex", where: "somewhere", at: 1000 }];
renderCheckins();
`, sandbox);
check("No pins: map hidden with a plain note",
  getEl("checkinMap").hidden === true &&
  getEl("checkinMapNote").hidden === false &&
  getEl("checkinMapNote").textContent.indexOf("Only check-ins shared with a location show on the map") !== -1);
vm.runInContext(`
state.checkins = [];
renderCheckins();
`, sandbox);
check("No check-ins at all: empty state, no broken map",
  getEl("checkinMap").hidden === true &&
  getEl("checkinMapNote").textContent.indexOf("No check-ins yet") !== -1);

// --- Leaflet can't load: the tab still works as a list ---
ctx("window.L = null");
seedCheckins();
check("Leaflet missing: map hidden, note says it needs a connection",
  getEl("checkinMap").hidden === true &&
  getEl("checkinMapNote").textContent.indexOf("needs an internet connection") !== -1);
check("Leaflet missing: check-in list still renders",
  ctx("document.getElementById('checkins').innerHTML").indexOf("the park") !== -1);
ctx("window.L = fakeLeaflet");
leafletCalls.markers.length = 0;
ctx("renderCheckinMap()");
check("Map comes back once Leaflet is available again", leafletCalls.markers.length === 2);

// --- "Use my location": success, then the check-in carries the pin ---
geoMode = "success";
getEl("checkinLocBtn")._fire("click");
check("Location button stores the location and says so",
  ctx("pendingCheckinLoc && pendingCheckinLoc.lat === 51.5 && pendingCheckinLoc.lng === -0.12") &&
  getEl("checkinLocNote").hidden === false);
getEl("checkinWhere").value = "the cafe";
getEl("checkinForm")._fire("submit", { preventDefault: () => {}, target: getEl("checkinForm") });
check("Check-in posted with its location attached",
  ctx("state.checkins.some(function (c) { return c.where === 'the cafe' && c.lat === 51.5 && c.lng === -0.12; })"));
check("Pending location is cleared after posting",
  ctx("pendingCheckinLoc") === null && getEl("checkinLocBtn").textContent === "Use my location");
check("New check-in with a location becomes the pin",
  ctx("mapPins().find(function (c) { return c.who === 'Alex'; }).where") === "the cafe");

// --- "Use my location": tapping again before posting removes it ---
geoMode = "success";
getEl("checkinLocBtn")._fire("click");
check("Location added again", ctx("pendingCheckinLoc") !== null);
getEl("checkinLocBtn")._fire("click");
check("Tapping again removes the location", ctx("pendingCheckinLoc") === null);

// --- "Use my location": denied, then typed check-in still works ---
geoMode = "denied";
getEl("checkinLocBtn")._fire("click");
check("Declined location shows a plain message and keeps no location",
  getEl("notice").textContent.indexOf("Couldn't get your location") !== -1 &&
  ctx("pendingCheckinLoc") === null);
getEl("checkinWhere").value = "the market";
getEl("checkinForm")._fire("submit", { preventDefault: () => {}, target: getEl("checkinForm") });
check("Typed check-in after a decline has no coordinates",
  ctx("state.checkins.some(function (c) { return c.where === 'the market' && c.lat === undefined; })"));

// --- "Use my location": browser without geolocation ---
navigatorStub.geolocation = undefined;
getEl("checkinLocBtn")._fire("click");
check("No geolocation in the browser shows a plain message",
  getEl("notice").textContent.indexOf("can't share your location") !== -1);
navigatorStub.geolocation = {
  getCurrentPosition: (ok, err) => {
    if (geoMode === "success") ok({ coords: { latitude: 51.5, longitude: -0.12 } });
    else if (err) err({ code: 1, message: "denied" });
  },
};

// --- source-level checks: HTML, CSS, no Google Maps, no dialogs ---
check("HTML loads Leaflet CSS + JS from the public CDN",
  html.indexOf("unpkg.com/leaflet@1.9.4/dist/leaflet.css") !== -1 &&
  html.indexOf("unpkg.com/leaflet@1.9.4/dist/leaflet.js") !== -1);
check("HTML has the map, the note and the location button",
  html.indexOf('id="checkinMap"') !== -1 && html.indexOf('id="checkinMapNote"') !== -1 &&
  html.indexOf('id="checkinLocBtn"') !== -1 && html.indexOf("Use my location") !== -1);
check("No Google Maps wired in (no Maps JS API, no key)",
  code.indexOf("maps.googleapis") === -1 && code.indexOf("maps/api/js") === -1 &&
  html.indexOf("maps.googleapis") === -1 && code.indexOf("GOOGLE_MAPS") === -1);
check("Dark mode darkens the map tiles, no bright white box",
  css.indexOf(".checkin-map") !== -1 &&
  css.indexOf('html[data-theme="dark"] .leaflet-tile-pane') !== -1 &&
  css.indexOf("invert(1)") !== -1);
check("Map is phone-sized (shorter on small screens)",
  css.indexOf("@media (max-width: 640px)") !== -1 && css.indexOf(".checkin-map { height: 240px; }") !== -1);
check("No live alert()/confirm()/prompt() in app.js",
  !/(^|[^A-Za-z0-9_])alert\(|(^|[^A-Za-z0-9_])confirm\(|(^|[^A-Za-z0-9_])prompt\(/.test(code.replace(/\/\/.*$/gm, "")));
check("No browser dialogs were called", dialogCalls.length === 0);

console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
