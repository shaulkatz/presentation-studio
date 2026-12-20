"use strict";
/* Phone app contract: bottom tab bar driving one panel under
   an always-visible stage, compact top bar with connection
   pill, "more" sheet firing the desktop buttons, big presenter
   controls, pairing styles, and a PWA manifest + icon.
   CSS/JS/manifest assertions, no browser here. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
const css = fs.readFileSync(path.join(root, "css/app.css"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const mobile = fs.readFileSync(path.join(root, "js/mobile.js"), "utf8");
const scratch = fs.readFileSync(path.join(root, "js/scratch.js"), "utf8");
const remote = fs.readFileSync(path.join(root, "js/remote.js"), "utf8");

/* --- index integration (parent-owned, asserted as contract) --- */
assert(index.includes("viewport-fit=cover"), "viewport-fit for notched phones");
assert(index.includes('rel="manifest"'), "manifest linked");
assert(index.includes("apple-mobile-web-app-capable"),
  "iOS standalone meta");
assert(index.includes('name="theme-color" content="#101218"'),
  "theme-color matches the app background");
assert(index.includes("js/mobile.js"), "mobile.js loaded");

/* --- desktop stays untouched: phone chrome inert, tab rules
       only inside the phone media query --- */
const phoneAt = css.indexOf("@media (max-width: 860px)");
assert(phoneAt > 0, "phone media query exists");
const desktopCss = css.slice(0, phoneAt);
assert(desktopCss.includes(
  "#mobileNav, #mobileMoreSheet, #remoteStatus,"),
  "phone chrome hidden by default on desktop");
assert(!desktopCss.includes('body[data-mobile-tab="'),
  "no tab panel rules outside the phone media query");
assert(css.includes("@media (max-width: 1100px)"),
  "small-desktop column widths kept");

/* --- phone layout --- */
const phone = css.slice(phoneAt);
for (const needle of [
  /* compact top bar: actions to the sheet, present stays */
  ".top-actions { display: contents; }",
  ".top-actions > *:not(#presentBtn) { display: none; }",
  "#remoteStatus {",
  '#remoteStatus[data-state="ok"] .remote-dot',
  '#remoteStatus[data-state="warn"] .remote-dot',
  '#remoteStatus[data-state="off"] .remote-dot',
  /* stage always visible, one panel per tab */
  "#workspace { flex-direction: column; min-height: 0; }",
  "#stageCol { order: 1; flex: none; }",
  'body[data-mobile-tab="slides"] #rail',
  'body[data-mobile-tab="tools"] #toolRail { display: grid; }',
  'body[data-mobile-tab="tools"] #props,',
  'body[data-mobile-tab="ai"] #props { display: block; }',
  "body:not([data-mobile-tab]) #rail",
  /* slides grid + tools grid */
  "#thumbs {",
  "grid-template-columns: repeat(2, 1fr)",
  "grid-template-columns: repeat(5, 1fr)",
  /* bottom tab bar + more sheet */
  "#mobileNav {",
  ".mobile-tab {",
  "min-height: 56px",
  ".mobile-tab.on {",
  "#mobileMoreSheet { display: block; position: fixed;",
  ".mobile-sheet {",
  ".mobile-sheet-item {",
  "min-height: 58px",
  /* touch targets and no iOS field zoom */
  "input, select, textarea { font-size: 16px; }",
  ".mini-btn {",
  "width: 48px; height: 48px",
  ".thumb-actions button {",
  ".rail-tool {",
  "min-height: 64px",
  ".seg button { min-height: 48px;",
  ".prop-actions button { min-height: 52px;",
  ".layer-row { min-height: 54px;",
  ".chip { min-height: 48px;",
  ".icon-btn { width: 48px; height: 48px;",
  /* safe areas: notch, home indicator, landscape sides */
  "env(safe-area-inset-top)",
  "env(safe-area-inset-bottom)",
  "env(safe-area-inset-right)",
  "env(safe-area-inset-left)",
  /* modals as full-screen sheets with sticky actions */
  ".modal-card, .modal-wide {",
  "height: 100dvh",
  ".modal-actions .btn { flex: 1; min-height: 54px;",
  ".style-grid { grid-template-columns: 1fr 1fr;",
  /* presenter: big nav, clear exit, notes above the buttons */
  "#mobilePresenterNav {",
  ".mpn-prev {",
  ".mpn-next {",
  ".mpn-exit, .mpn-notes {",
  ".hud-hint { display: none; }",
  "#presenterNotes {"
]) assert(phone.includes(needle), "phone CSS missing: " + needle);
assert(css.includes(
  "@media (max-width: 860px) and (orientation: landscape)"),
  "landscape phone: stage and panel side by side");
assert(css.includes("orientation: landscape"), "landscape layout exists");

/* --- pairing + settings styles (any size, js/remote.js) --- */
for (const needle of [
  ".remote-pair-overlay {",
  ".remote-pair-card {",
  ".remote-pair-code {",
  "direction: ltr",
  "letter-spacing: .38em",
  "font-size: 34px",
  ".remote-pair-error {",
  ".remote-pair-go {",
  ".remote-pair-hint {",
  ".remote-settings-box {",
  ".remote-address {",
  ".remote-pairing-code {"
]) assert(css.includes(needle), "remote CSS missing: " + needle);

/* --- mobile.js behaviour contract --- */
new vm.Script(mobile); /* syntax check, like node --check */
for (const needle of [
  '"mobileNav"',
  '"mobileMoreSheet"',
  '"remoteStatus"',
  '"mobilePresenterNav"',
  "PS.setRemoteStatus = function",
  "PS.setMobileTab = function",
  "PS.getMobileTab = function",
  "PS.openMobileMore",
  "PS.closeMobileMore",
  "document.body.dataset.mobileTab",
  /* five tabs */
  'tabBtn("slides", "שקפים"',
  'tabBtn("tools", "כלים"',
  'tabBtn("ai", "עריכת AI"',
  'tabBtn("new", "מצגת חדשה"',
  'tabBtn("more", "עוד"',
  /* actions fire the existing desktop buttons */
  'clickById("generatorBtn")',
  'clickById("recentBtn")',
  'clickById("presentBtn")',
  'clickById("settingsBtn")',
  '"undoBtn"',
  '"redoBtn"',
  /* export expands from the real menu */
  '#exportMenu [data-export="',
  /* AI tab scrolls to the box */
  'document.querySelector(".ai-edit-box")',
  "scrollIntoView",
  /* presenter buttons send the presenter's own keys */
  'presenterKey("ArrowLeft")',
  'presenterKey("ArrowRight")',
  'presenterKey("Escape")',
  'presenterKey("n")',
  "e.stopPropagation()"
]) assert(mobile.includes(needle), "mobile.js missing: " + needle);
/* The AI tab must never open the keyboard by itself. */
assert(!mobile.includes(".focus("),
  "mobile.js never focuses a field on its own");

/* --- phone control center (js/remote.js, companion v12) --- */
new vm.Script(remote); /* syntax check, like node --check */
for (const needle of [
  /* server contract */
  '"/remote/status"',
  '"/remote/update"',
  '"/remote/dev"',
  '"/cancel"',
  "remoteUpdate",
  "devTasks",
  /* lives in the existing settings box */
  '"remoteSettingsBox"',
  "מרכז שליטה במחשב",
  /* addresses as links, pairing code visible when paired */
  'target="_blank"',
  "remote-pairing-code",
  "העתק קוד",
  /* Codex + autostart facts */
  "Codex מוכן על המחשב",
  "הפעלה אוטומטית",
  /* update: confirm first, then watch through the restart */
  "עדכן את המחשב עכשיו",
  "בטוח? לחצו שוב כדי לעדכן",
  "updateWatch",
  "sawDown",
  "UPDATE_GIVE_UP_MS",
  /* dev tasks: draft survives re-render/polling, cancel works */
  'id="remoteDevPrompt"',
  "presentation-studio-dev-draft",
  "data-cancel-job",
  "שלח למחשב",
  /* old server: one last manual update to v17, then phone-only */
  "update-companion.bat",
  "לגרסה 17",
  /* v14 server-side build: submit once, poll short, reattach */
  '"/remote/build"',
  "buildDeckOnComputer",
  "presentation-studio-build-job",
  "resumeBuildJob",
  "SERVER_BUILD_UNSUPPORTED",
  "ממשיכה על המחשב עד הסוף",
  "syncLibraryFromRemote",
  /* v15: stale page across self-update reloads itself, draft
     preserved, instead of dying as "server unavailable" */
  "maybeReloadForNewStudio",
  "presentation-studio-build-draft",
  "restoreBuildDraft",
  "clientBuildId",
  "x-ps-studio-version"
]) assert(remote.includes(needle), "remote.js missing: " + needle);
/* The build button routes to the computer when the companion
   serves the studio, and only falls back on an old server. */
{
  const app = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
  assert(app.includes("PS.remoteServedByCompanion && PS.buildDeckOnComputer"),
    "app.js routes phone builds to the computer");
  assert(!app.includes("בונה כאן"),
    "app.js never falls back to phone-orchestrated building");
}
/* --- build-outcome notifications (v16) ---
   System notification only where the platform allows it
   (secure context + permission, via sw.js); everywhere else
   an in-app banner with sound/vibration, and on reopen after
   a lock/close. Deduped by job tag. The settings box states
   the plain-http iOS limit instead of promising push. */
for (const needle of [
  "PS.requestBuildNotifications",
  "PS.notifyBuildOutcome",
  "PS.buildNotificationState",
  "presentation-studio-notified-builds",
  "build-outcome-banner",
  "התראות סיום בנייה",
  "אפשר התראות",
  "האייפון לא מאפשר",
  "ההודעה תופיע מיד בפתיחה מחדש",
  'tag: "build-" + id + "-done"',
  'tag: "build-" + id + "-failed"',
  "navigator.vibrate",
  "showNotification",
  'register("sw.js")'
]) assert(remote.includes(needle), "remote.js notify missing: " + needle);
for (const needle of [
  ".build-outcome-banner {",
  '.build-outcome-banner[data-kind="error"]',
  ".build-outcome-close {",
  ".remote-notify-state {"
]) assert(css.includes(needle), "notify CSS missing: " + needle);
assert(phone.includes(
  "bottom: calc(76px + env(safe-area-inset-bottom))"),
  "outcome banner clears the phone tab bar");
{
  const app = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
  assert(app.includes("PS.requestBuildNotifications()"),
    "build click asks for notifications inside the gesture");
  assert(app.includes("!PS.remoteServedByCompanion && PS.notifyBuildOutcome"),
    "local builds announce here, remote builds in remote.js only");
  const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  new vm.Script(sw); /* syntax check */
  for (const needle of ["notificationclick", "showNotification",
      "skipWaiting", "clients.claim"])
    assert(sw.includes(needle), "sw.js missing: " + needle);
  assert(!/caches\.open|cache\.add/.test(sw),
    "sw.js caches nothing, studio never served stale from it");
}
/* Behaviour: permission request, one notification per job
   tag (done and failed), banner + vibration + system
   notification through the service worker. */
{
  const store = new Map();
  const banners = [];
  const shown = [];
  const vibrated = [];
  function fakeEl() {
    return {
      className: "", dataset: {}, children: [], textContent: "",
      appendChild(c) { this.children.push(c); },
      addEventListener() {}, setAttribute() {},
      remove() { this.removed = true; }
    };
  }
  const sandbox = {
    console, setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval: () => {},
    Promise, JSON, Math, Date, Object, Array, String, Error,
    TypeError, URL, AbortController,
    fetch: () => Promise.reject(new TypeError("offline")),
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    sessionStorage: {
      getItem: () => null, setItem() {}, removeItem() {}
    },
    location: {
      port: "", protocol: "https:", hostname: "example.test",
      origin: "https://example.test", href: "https://example.test/"
    },
    document: {
      readyState: "complete", title: "סטודיו מצגות", hidden: false,
      body: { appendChild(el) { banners.push(el); } },
      createElement: fakeEl,
      querySelector: () => null,
      getElementById: () => null,
      addEventListener() {}
    },
    navigator: {
      vibrate: (p) => vibrated.push(p),
      setAppBadge() {}, clearAppBadge() {},
      serviceWorker: {
        register: (url) => {
          assert.strictEqual(url, "sw.js");
          return Promise.resolve({
            showNotification: (title, options) => {
              shown.push({ title, options });
              return Promise.resolve();
            }
          });
        }
      }
    },
    Notification: class {
      static permission = "default";
      static requestPermission() {
        sandbox.Notification.permission = "granted";
        return Promise.resolve("granted");
      }
    },
    AudioContext: class {
      constructor() {
        this.state = "running"; this.currentTime = 0;
        this.destination = {};
      }
      resume() { return Promise.resolve(); }
      createOscillator() {
        return { type: "", frequency: { value: 0 },
          connect() {}, start() {}, stop() {} };
      }
      createGain() {
        return { gain: { setValueAtTime() {},
          exponentialRampToValueAtTime() {} }, connect() {} };
      }
    },
    PS: { state: {} },
    isSecureContext: true,
    matchMedia: () => ({ matches: true }),
    addEventListener() {}, focus() {}
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(remote, sandbox);
  (async () => {
    const state = await sandbox.PS.requestBuildNotifications();
    assert.strictEqual(state.permission, "granted",
      "permission requested from the gesture");
    assert.strictEqual(sandbox.PS.notifyBuildOutcome({
      ok: true, tag: "build-1-done",
      title: "המצגת מוכנה", body: "לב (12 שקופיות)"
    }), true, "done outcome announced");
    assert.strictEqual(sandbox.PS.notifyBuildOutcome({
      ok: true, tag: "build-1-done",
      title: "המצגת מוכנה", body: "שוב"
    }), false, "same job never announced twice");
    assert.strictEqual(sandbox.PS.notifyBuildOutcome({
      ok: false, tag: "build-2-failed",
      title: "הבנייה נכשלה", body: "שגיאה"
    }), true, "failed outcome announced");
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(banners.length, 2, "one banner per outcome");
    assert.strictEqual(banners[0].dataset.kind, "ok");
    assert.strictEqual(banners[1].dataset.kind, "error");
    assert.strictEqual(vibrated.length, 2, "vibration per outcome");
    assert.strictEqual(shown.length, 2,
      "system notification per outcome via service worker");
    assert.strictEqual(shown[0].title, "המצגת מוכנה");
    assert.strictEqual(shown[1].title, "הבנייה נכשלה");
    console.log("✓ build notifications: permission, dedupe, done+failed");
  })().catch((err) => { console.error(err); process.exit(1); });
}
/* The draft textarea is built once with the skeleton; polling
   repaints only the dynamic regions around it. */
assert(remote.includes("if (!ctl.el || ctl.el.box !== box) buildBox(box);"),
  "settings skeleton built once, draft never rebuilt");
assert.strictEqual(
  (remote.match(/el\.prompt\.value =/g) || []).length, 2,
  "textarea value written only at build (restore) and after send");
for (const needle of [
  ".remote-ctl-note {",
  '.remote-ctl-note[data-kind="warn"]',
  ".remote-ctl-block h3 {",
  ".remote-ctl-address .remote-address {",
  ".remote-ctl-pairrow {",
  ".remote-ctl-fact {",
  '.remote-ctl-dot[data-state="running"]',
  ".remote-ctl-actions .btn {",
  "min-height: 56px",
  ".remote-dev-prompt {",
  "min-height: 118px",
  ".remote-job {",
  ".remote-job .remote-job-cancel {",
  ".remote-job-details pre {",
  "prefers-reduced-motion"
]) assert(css.includes(needle), "control-center CSS missing: " + needle);
for (const needle of [
  ".remote-ctl-actions .btn { flex-basis: 100%; min-height: 58px; }",
  ".remote-dev-prompt { min-height: 132px; font-size: 16px; }"
]) assert(phone.includes(needle), "phone control-center CSS: " + needle);

/* --- PWA manifest + icon --- */
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "manifest.webmanifest"), "utf8"));
assert.strictEqual(manifest.name, "סטודיו מצגות");
assert.strictEqual(manifest.short_name, "סטודיו מצגות");
assert.strictEqual(manifest.lang, "he");
assert.strictEqual(manifest.dir, "rtl");
assert.strictEqual(manifest.display, "standalone");
assert.strictEqual(manifest.orientation, "any");
assert.strictEqual(manifest.theme_color, "#101218");
assert.strictEqual(manifest.background_color, "#101218");
assert.strictEqual(manifest.start_url, ".");
assert.strictEqual(manifest.scope, ".");
assert(Array.isArray(manifest.icons) && manifest.icons.length >= 3,
  "manifest icons present");
const svgIcon = manifest.icons.find((i) => i.type === "image/svg+xml");
assert(svgIcon && svgIcon.src === "icon.svg", "svg icon registered");
assert(svgIcon.purpose.includes("any") &&
  svgIcon.purpose.includes("maskable"), "svg icon purpose any maskable");
for (const size of ["192x192", "512x512"]) {
  const png = manifest.icons.find((i) => i.sizes === size);
  assert(png, "png icon " + size + " present");
  assert(png.src.startsWith("data:image/png;base64,"),
    "png icon " + size + " embedded as data URI (text-only upload)");
  const bytes = Buffer.from(png.src.split(",")[1], "base64");
  assert.strictEqual(bytes.slice(1, 4).toString(), "PNG",
    "png icon " + size + " is a real PNG");
  assert.strictEqual(bytes.readUInt32BE(16), parseInt(size, 10),
    "png icon " + size + " width");
  assert.strictEqual(bytes.readUInt32BE(20), parseInt(size, 10),
    "png icon " + size + " height");
}
const iconSvg = fs.readFileSync(path.join(root, "icon.svg"), "utf8");
assert(iconSvg.includes('viewBox="0 0 512 512"'), "icon.svg viewBox");
assert(iconSvg.includes("#101218"), "icon.svg dark background");
assert(iconSvg.includes("#d4a94e"), "icon.svg gold mark");
assert(!/gradient/i.test(iconSvg), "icon.svg has no gradient");

assert(scratch.includes(".ps-drag-handle{position:fixed;left:0;top:0;width:32px"),
  "touch-sized selection handles inside the scaled deck");
console.log("mobile.test.js ok");
