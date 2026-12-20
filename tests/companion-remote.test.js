"use strict";
/* Companion v11 phone remote control: pairing tokens, static
   studio serving, shared deck library.
   Run: node tests/companion-remote.test.js */
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const root = path.join(__dirname, "..");
const serverPath = path.join(root, "companion", "server.js");
const lib = require(serverPath);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-remote-test-"));

/* ---------- pure helpers ---------- */
{
  assert.strictEqual(lib.isLoopbackAddress("127.0.0.1"), true);
  assert.strictEqual(lib.isLoopbackAddress("127.5.0.9"), true);
  assert.strictEqual(lib.isLoopbackAddress("::1"), true);
  assert.strictEqual(lib.isLoopbackAddress("::ffff:127.0.0.1"), true);
  assert.strictEqual(lib.isLoopbackAddress("localhost"), true);
  assert.strictEqual(lib.isLoopbackAddress("192.168.1.20"), false);
  assert.strictEqual(lib.isLoopbackAddress("100.101.2.3"), false);
  assert.strictEqual(lib.isLoopbackAddress(""), false);
  assert.strictEqual(lib.isLoopbackAddress(undefined), false);

  assert.strictEqual(lib.isTailscaleAddress("100.64.0.1"), true);
  assert.strictEqual(lib.isTailscaleAddress("100.127.255.254"), true);
  assert.strictEqual(lib.isTailscaleAddress("100.128.0.1"), false);
  assert.strictEqual(lib.isTailscaleAddress("192.168.1.1"), false);

  assert.strictEqual(lib.timingSafeEqualString("123456", "123456"), true);
  assert.strictEqual(lib.timingSafeEqualString("123456", "123457"), false);
  assert.strictEqual(lib.timingSafeEqualString("12345", "123456"), false);

  assert.strictEqual(lib.sanitizeDeckId("deck-1_ABC.x"), "deck-1_ABC.x");
  assert.strictEqual(lib.sanitizeDeckId("../etc"), null);
  assert.strictEqual(lib.sanitizeDeckId("a..b"), null);
  assert.strictEqual(lib.sanitizeDeckId("-leading"), null);
  assert.strictEqual(lib.sanitizeDeckId(""), null);
  assert.strictEqual(lib.sanitizeDeckId("a/b"), null);
  console.log("✓ loopback / tailscale / timing-safe / deck-id helpers");
}

{
  const studio = path.join(tmp, "studio");
  fs.mkdirSync(path.join(studio, "css"), { recursive: true });
  fs.mkdirSync(path.join(studio, "js"), { recursive: true });
  fs.mkdirSync(path.join(studio, "companion"), { recursive: true });
  fs.writeFileSync(path.join(studio, "index.html"),
    '<html><head><meta name="viewport" content="width=device-width">' +
    '</head><body>studio' +
    '<script src="js/mobile.js"></script>' +
    '<script src="js/remote.js"></script>' +
    '<script src="js/app.js?v=test-42"></script></body></html>');
  fs.writeFileSync(path.join(studio, "css", "app.css"), "body{}");
  fs.writeFileSync(path.join(studio, "js", "app.js"), "void 0;");
  fs.writeFileSync(path.join(studio, "js", "mobile.js"), "void 0;");
  fs.writeFileSync(path.join(studio, "js", "remote.js"), "void 0;");
  fs.writeFileSync(path.join(studio, "manifest.webmanifest"), "{}");
  fs.writeFileSync(path.join(studio, "companion", "server.js"), "secret");
  fs.writeFileSync(path.join(studio, "companion", ".remote-tokens.json"), "{}");

  const ok = (p) => lib.resolveStaticPath(p, studio);
  assert.strictEqual(ok("/"), path.join(studio, "index.html"));
  assert.strictEqual(ok("/index.html"), path.join(studio, "index.html"));
  assert.strictEqual(ok("/css/app.css"), path.join(studio, "css", "app.css"));
  assert.strictEqual(ok("/js/app.js"), path.join(studio, "js", "app.js"));
  assert.strictEqual(ok("/manifest.webmanifest"),
    path.join(studio, "manifest.webmanifest"));
  assert.strictEqual(ok("/manifest.json"),
    path.join(studio, "manifest.json"));
  /* v16: the notification service worker is studio code */
  assert.strictEqual(ok("/sw.js"), path.join(studio, "sw.js"));

  const blocked = [
    "/companion/server.js",
    "/companion/.remote-tokens.json",
    "/companion/decks/x.json",
    "/../companion/server.js",
    "/css/../companion/server.js",
    "/%2e%2e/companion/server.js",
    "/css/%2e%2e%2fcompanion%2fserver.js",
    "/js/..%5ccompanion%5cserver.js",
    "/.remote-tokens.json",
    "/decks/x.json",
    "/package.json",
    "/README.md",
    "/start-companion.bat",
    "/css/app.js",
    "/js/app.css",
    "/tests/companion.test.js",
    "/tools/x.js"
  ];
  for (const p of blocked)
    assert.strictEqual(ok(p), null, "static guard blocks " + p);
  console.log("✓ static path guard: studio code only, no traversal/companion");

  /* v13 stale-studio guard: the exact failure on the phone --
     companion updated, studio copy next to it old, so no
     pairing screen and a squeezed desktop layout. */
  assert.strictEqual(lib.studioFreshness(studio).fresh, true);
  assert.strictEqual(lib.studioVersion(studio), "test-42",
    "studio version read from index cache-buster");
  const stale = path.join(tmp, "stale-studio");
  fs.mkdirSync(path.join(stale, "js"), { recursive: true });
  fs.mkdirSync(path.join(stale, "css"), { recursive: true });
  fs.writeFileSync(path.join(stale, "index.html"),
    "<html><body>old studio, no phone scripts</body></html>");
  fs.writeFileSync(path.join(stale, "css", "app.css"), "body{}");
  const staleInfo = lib.studioFreshness(stale);
  assert.strictEqual(staleInfo.fresh, false);
  assert.ok(staleInfo.missing.includes("js/remote.js"));
  assert.ok(staleInfo.missing.includes("js/mobile.js"));
  const page = lib.staleStudioPage();
  for (const needle of ['name="viewport"', 'id="code"',
      "/remote/pair", "/remote/update",
      "presentation-studio-remote-token", "צימוד למחשב",
      "עדכן את המחשב עכשיו"])
    assert.ok(page.includes(needle), "stale page missing: " + needle);
  console.log("✓ stale studio detected, pairing+update page ready");
}

{
  const file = path.join(tmp, "tokens", ".remote-tokens.json");
  const store = lib.createTokenStore(file);
  const token = store.issue();
  assert.ok(token.length >= 40, "strong random token");
  assert.strictEqual(store.verify(token), true);
  assert.strictEqual(store.verify(token + "x"), false);
  assert.strictEqual(store.verify(""), false);
  assert.strictEqual(store.verify(null), false);
  const onDisk = fs.readFileSync(file, "utf8");
  assert.ok(!onDisk.includes(token), "only the hash is stored");
  assert.ok(onDisk.includes(lib.hashToken(token)), "hash stored");
  /* a fresh store over the same file = companion restart */
  assert.strictEqual(lib.createTokenStore(file).verify(token), true,
    "paired device survives restart");
  const tokens = [token];
  for (let i = 0; i < 6; i++) tokens.push(store.issue());
  assert.strictEqual(store.count(), 5, "at most 5 paired devices");
  assert.strictEqual(store.verify(tokens[0]), false, "oldest device dropped");
  assert.strictEqual(store.verify(tokens[tokens.length - 1]), true);
  console.log("✓ token store: hashed, persistent, capped at 5 devices");
}

{
  let now = 1000000;
  const limiter = lib.createPairingLimiter(() => now);
  for (let i = 0; i < 5; i++) {
    assert.strictEqual(limiter.isLocked("10.0.0.9"), false);
    limiter.recordFailure("10.0.0.9");
  }
  assert.strictEqual(limiter.isLocked("10.0.0.9"), true,
    "5 failures lock the IP");
  assert.strictEqual(limiter.isLocked("10.0.0.10"), false,
    "other IPs unaffected");
  now += 10 * 60 * 1000 + 1;
  assert.strictEqual(limiter.isLocked("10.0.0.9"), false,
    "lock expires after 10 minutes");
  limiter.recordFailure("10.0.0.9");
  limiter.recordSuccess("10.0.0.9");
  assert.strictEqual(limiter.isLocked("10.0.0.9"), false);
  console.log("✓ pairing limiter: 5 failures / 10 minutes per IP");
}

{
  const store = lib.createDeckStore(path.join(tmp, "decks-unit"));
  assert.deepStrictEqual(store.list(), []);
  const rec = store.put("deck-a", {
    title: "מצגת א", updatedAt: 1000, slideCount: 4, kind: "html",
    deck: { html: "<section/>" }
  });
  assert.strictEqual(rec.id, "deck-a");
  store.put("deck-b", {
    title: "מצגת ב", updatedAt: 2000, slideCount: 8, kind: "html",
    deck: { html: "<section/>" }
  });
  assert.strictEqual(store.put("deck-bad", { title: "בלי תוכן" }), null,
    "record without deck rejected");
  const list = store.list();
  assert.deepStrictEqual(list.map((d) => d.id), ["deck-b", "deck-a"],
    "newest first");
  assert.strictEqual(list[0].deck, undefined, "list is metadata only");
  assert.strictEqual(store.get("deck-a").deck.html, "<section/>");
  assert.strictEqual(store.get("missing"), null);
  for (let i = 0; i < 25; i++)
    store.put("bulk-" + i, { title: "x", updatedAt: 3000 + i, deck: {} });
  assert.strictEqual(store.list().length, 20, "list capped at 20");
  assert.ok(store.get("deck-a"), "capping the list deletes no files");
  assert.strictEqual(store.remove("deck-a"), true);
  assert.strictEqual(store.remove("deck-a"), false);
  const leftovers = fs.readdirSync(path.join(tmp, "decks-unit"))
    .filter((n) => n.includes(".tmp-"));
  assert.deepStrictEqual(leftovers, [], "atomic write leaves no tmp files");
  console.log("✓ deck store: sorted metadata, atomic writes, cap 20");
}

/* ---------- v12: phone task remote (unit) ---------- */
function makeZip(entries) {
  /* Minimal stored-entry ZIP writer for update fixtures. */
  const crcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const data = Buffer.from(text, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

const unitDone = (async () => {
  /* autostart launcher: written once, idempotent, Windows-shaped */
  {
    const appData = path.join(tmp, "appdata");
    const companionDir = path.join(tmp, "autostart-companion");
    fs.mkdirSync(companionDir, { recursive: true });
    fs.writeFileSync(path.join(companionDir, "start-companion.bat"), "@echo off");
    const first = lib.ensureAutostart(
      { platform: "win32", appData, companionDir, force: true });
    assert.strictEqual(first.installed, true);
    const launcher = path.join(appData, "Microsoft", "Windows",
      "Start Menu", "Programs", "Startup",
      "Presentation Studio Companion.vbs");
    assert.ok(fs.existsSync(launcher), "startup launcher written");
    assert.ok(fs.readFileSync(launcher, "utf8")
      .includes("start-companion.bat"), "launcher points at companion");
    const again = lib.ensureAutostart(
      { platform: "win32", appData, companionDir, force: true });
    assert.strictEqual(again.installed, true, "autostart install idempotent");
    assert.strictEqual(lib.ensureAutostart({ platform: "linux" }).installed,
      null, "non-Windows autostart is a no-op");
    console.log("✓ autostart: server installs its own logon launcher");
  }

  /* zip extraction + self-update apply, preserving decks/tokens */
  {
    const dest = path.join(tmp, "zip-out");
    const files = lib.extractZip(makeZip([
      ["presentation-studio-main/index.html", "<html>new</html>"],
      ["presentation-studio-main/companion/server.js",
        "const COMPANION_VERSION = 99;\n"]
    ]), dest);
    assert.strictEqual(files.length, 2);
    assert.ok(lib.findUpdateRoot(dest), "update root found in zip");
    assert.throws(() => lib.extractZip(makeZip([
      ["../evil.txt", "x"]
    ]), path.join(tmp, "zip-evil")), /לא בטוח/,
      "traversal entry rejected");
    assert.strictEqual(lib.updateExcluded("companion/decks/a.json"), true);
    assert.strictEqual(
      lib.updateExcluded("companion/build-checkpoints/a.json"), true,
      "build checkpoints survive self-update");
    assert.strictEqual(lib.updateExcluded("companion/.remote-tokens.json"), true);
    assert.strictEqual(lib.updateExcluded("companion/server.js"), false);
    assert.strictEqual(lib.updateExcluded("js/remote.js"), false);
    console.log("✓ update zip: extract, root, traversal + exclusion guards");
  }
  {
    const studioRoot = path.join(tmp, "update-studio");
    fs.mkdirSync(path.join(studioRoot, "companion", "decks"),
      { recursive: true });
    fs.mkdirSync(path.join(studioRoot, "js"), { recursive: true });
    fs.writeFileSync(path.join(studioRoot, "index.html"), "old index");
    fs.writeFileSync(path.join(studioRoot, "companion", "server.js"),
      "const COMPANION_VERSION = 12;\n");
    fs.writeFileSync(path.join(studioRoot, "companion", "decks", "keep.json"),
      "deck-keep");
    fs.writeFileSync(path.join(studioRoot, "companion", ".remote-tokens.json"),
      "token-keep");
    const zipPath = path.join(tmp, "update.zip");
    fs.writeFileSync(zipPath, makeZip([
      ["presentation-studio-main/index.html", "new index"],
      ["presentation-studio-main/js/remote.js", "new remote"],
      ["presentation-studio-main/companion/server.js",
        "const COMPANION_VERSION = 99;\n"],
      ["presentation-studio-main/companion/decks/evil.json", "overwrite"],
      ["presentation-studio-main/companion/.remote-tokens.json", "overwrite"]
    ]));
    const result = await lib.performSelfUpdate({
      url: zipPath, studioRoot,
      companionDir: path.join(studioRoot, "companion"),
      dataDir: path.join(tmp, "update-data")
    });
    assert.strictEqual(result.toVersion, 99);
    assert.strictEqual(result.studioMode, true);
    assert.strictEqual(fs.readFileSync(
      path.join(studioRoot, "index.html"), "utf8"), "new index");
    assert.strictEqual(fs.readFileSync(
      path.join(studioRoot, "js", "remote.js"), "utf8"), "new remote");
    assert.strictEqual(fs.readFileSync(
      path.join(studioRoot, "companion", "decks", "keep.json"), "utf8"),
      "deck-keep", "shared decks survive self-update");
    assert.strictEqual(fs.existsSync(
      path.join(studioRoot, "companion", "decks", "evil.json")), false,
      "update never writes into decks/");
    assert.strictEqual(fs.readFileSync(
      path.join(studioRoot, "companion", ".remote-tokens.json"), "utf8"),
      "token-keep", "pairing tokens survive self-update");
    assert.ok(fs.existsSync(path.join(result.backupDir, "index.html")),
      "overwritten files backed up");
    console.log("✓ self-update: applies studio+companion, keeps decks/tokens");
  }

  /* v17 long-stage regression: a high-effort Codex stage is
     silent for over five minutes. Node's http requestTimeout
     and undici's headers timeout both default to 300s, so the
     phone build died at ~5 minutes with a bare "fetch failed".
     The server must allow long requests, the engine fetch must
     wait for a slow loopback answer, honour abort, and raw
     network wording must never reach the phone. */
  {
    assert.ok(lib.server.requestTimeout >= 20 * 60 * 1000,
      "server requestTimeout outlives a long Codex stage");
    assert.ok(lib.LONG_CODEX_REQUEST_TIMEOUT_MS > 660000,
      "long-request budget exceeds the studio client timeout");
    /* v18: stage 4 writing the whole document gets 30 minutes,
       a thinking stage 20; the old shared 10-minute cap killed
       a 12-slide build ~28 minutes in, after stages 1-3. */
    assert.ok(lib.BUILD_TIMEOUT_MS >= 30 * 60 * 1000,
      "document build budget is at least 30 minutes");
    assert.ok(lib.PLAN_TIMEOUT_MS >= 20 * 60 * 1000,
      "thinking stage budget is at least 20 minutes");
    assert.ok(lib.server.requestTimeout > lib.BUILD_TIMEOUT_MS,
      "socket budget outlives the document build budget");
    /* Checkpoint round-trip: same brief, same fingerprint,
       API keys never part of identity or storage. */
    const cpOpts = { request: "מצגת בדיקה", slideCount: 12,
      apiKey: "secret-1", sources: [{ name: "a", text: "x" }] };
    const fp1 = lib.buildCheckpointFingerprint(cpOpts);
    const fp2 = lib.buildCheckpointFingerprint(
      Object.assign({}, cpOpts, { apiKey: "secret-2" }));
    assert.strictEqual(fp1, fp2,
      "checkpoint identity ignores API keys");
    assert.notStrictEqual(fp1, lib.buildCheckpointFingerprint(
      Object.assign({}, cpOpts, { slideCount: 13 })),
      "different slide count is a different build");
    const cp = { version: 1, request: "מצגת בדיקה", slideCount: 12,
      phase: "stage-narrative",
      stageOutputs: { material: "מ".repeat(90),
        narrative: "נ".repeat(90) }, html: "" };
    assert.strictEqual(lib.validBuildCheckpoint(cp), true);
    assert.strictEqual(lib.validBuildCheckpoint({}), false);
    try {
      assert.strictEqual(lib.saveBuildCheckpoint(fp1, cp), true);
      assert.deepStrictEqual(lib.loadBuildCheckpoint(fp1), cp,
        "checkpoint survives on disk for the retry");
    } finally {
      lib.clearBuildCheckpoint(fp1);
    }
    assert.strictEqual(lib.loadBuildCheckpoint(fp1), null,
      "cleared checkpoint is gone");
    assert.ok(!/fetch failed/i.test(
      lib.friendlyErrorMessage(new TypeError("fetch failed"))),
      "raw fetch failed is translated");
    assert.ok(/[\u0590-\u05FF]/.test(
      lib.friendlyErrorMessage(new TypeError("fetch failed"))),
      "translated error is Hebrew");
    assert.strictEqual(lib.friendlyErrorMessage(
      new Error("הודעה בעברית למשתמש")), "הודעה בעברית למשתמש",
      "Hebrew user messages pass through");
    assert.ok(!/boom/i.test(lib.friendlyErrorMessage(
      new Error("boom"), "נפילה בעברית")), "unknown errors use fallback");
    assert.strictEqual(lib.publicBuildJob(
      { id: "j1", state: "failed", error: "fetch failed" }).error
      .includes("fetch failed"), false,
      "stored raw job error is sanitized on read");

    const slow = http.createServer((req, res) => {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => {
        /* slower than any short probe; the point is the engine
           fetch waits for headers instead of a 300s-style cut */
        setTimeout(() => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, echo: body }));
        }, 1200);
      });
    });
    await new Promise((r) => slow.listen(0, "127.0.0.1", r));
    try {
      const port = slow.address().port;
      const res = await lib.engineFetch(
        "http://127.0.0.1:" + port + "/stage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: "x" }),
          targetAddressSpace: "loopback", cache: "no-store"
        });
      assert.strictEqual(res.ok, true);
      const data = await res.json();
      assert.strictEqual(data.ok, true);
      assert.ok(data.echo.includes('"prompt"'), "body crossed intact");

      const controller = new AbortController();
      const pending = lib.engineFetch(
        "http://127.0.0.1:" + port + "/stage",
        { method: "POST", body: "{}", signal: controller.signal });
      setTimeout(() => controller.abort(), 100);
      await assert.rejects(pending,
        (err) => err && err.name === "AbortError",
        "caller abort still bounds the engine fetch");
    } finally {
      slow.close();
    }
    console.log("✓ v17/v18 long stage: no 300s cut, 30m document budget, checkpoints");
  }

  /* supervisor: exit 75 restarts, exit 0 stops */
  {
    const counter = path.join(tmp, "supervisor-count.txt");
    const fakeServer = path.join(tmp, "fake-server.js");
    fs.writeFileSync(fakeServer, [
      "const fs = require('fs');",
      "const file = " + JSON.stringify(counter) + ";",
      "let n = 0; try { n = Number(fs.readFileSync(file, 'utf8')); } catch (_) {}",
      "fs.writeFileSync(file, String(n + 1));",
      "process.exit(n === 0 ? 75 : 0);"
    ].join("\n"));
    const supervisor = spawn(process.execPath,
      [path.join(root, "companion", "supervisor.js")], {
        env: Object.assign({}, process.env, {
          PRESENTATION_STUDIO_SUPERVISOR_SERVER: fakeServer
        }),
        stdio: ["ignore", "pipe", "pipe"]
      });
    const code = await new Promise((resolve) =>
      supervisor.on("exit", resolve));
    assert.strictEqual(code, 0, "supervisor stops on intentional exit");
    assert.strictEqual(fs.readFileSync(counter, "utf8"), "2",
      "supervisor restarted the server after exit 75");
    console.log("✓ supervisor: restart on update, stop on exit 0");
  }
})().catch((err) => { console.error(err); process.exit(1); });

/* ---------- HTTP: real server processes ---------- */
function startServer(port, extraEnv) {
  const dataDir = fs.mkdtempSync(path.join(tmp, "data-"));
  const studio = path.join(tmp, "studio");
  const child = spawn(process.execPath, [serverPath], {
    env: Object.assign({}, process.env, {
      PRESENTATION_STUDIO_COMPANION_PORT: String(port),
      PRESENTATION_STUDIO_REMOTE_DATA_DIR: dataDir,
      PRESENTATION_STUDIO_STUDIO_ROOT: studio,
      /* keep health off any real Codex on this machine */
      CODEX_PATH: path.join(tmp, "no-such-codex"),
      PATH: "/usr/bin:/bin"
    }, extraEnv || {}),
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.dataDir = dataDir;
  child.log = "";
  child.stdout.on("data", (d) => { child.log += d; });
  child.stderr.on("data", (d) => { child.log += d; });
  return child;
}

async function waitFor(port, child) {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("server on " + port + " did not start:\n" + child.log);
}

function pairingCodeFromLog(child) {
  /* the banner prints the code spaced out: "1 2 3 4 5 6" */
  const match = child.log.match(/קוד הצימוד לטלפון:\s*\n\s*\n\s*([\d ]+)\n/);
  assert.ok(match, "startup banner prints the pairing code:\n" + child.log);
  return match[1].replace(/\s+/g, "");
}

/* fetch() normalizes dot segments away; traversal probes need a
   raw request line. */
function rawGet(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1", port, path: rawPath, method: "GET"
    }, (res) => {
      let body = "";
      res.on("data", (d) => { body += d; });
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

const children = [];
(async () => {
  try {
    /* --- loopback: everything works with no token, as before --- */
    const local = startServer(18771);
    children.push(local);
    await waitFor(18771, local);
    const health = await (await fetch("http://127.0.0.1:18771/health")).json();
    assert.strictEqual(health.version, 18);
    assert.strictEqual(health.studioVersion, "test-42");
    assert.strictEqual(health.capabilities.remote, true);
    assert.strictEqual(health.capabilities.serverBuild, true);
    assert.strictEqual(health.capabilities.deckSync, true);
    assert.strictEqual(health.remote.enabled, true);
    assert.ok(Array.isArray(health.remote.addresses));
    for (const a of health.remote.addresses) {
      assert.match(a.url, /^http:\/\/\d+\.\d+\.\d+\.\d+:18771$/);
      assert.strictEqual(typeof a.tailscale, "boolean");
    }
    assert.match(health.remote.pairingCode, /^\d{6}$/,
      "loopback health carries the pairing code");
    assert.strictEqual(health.remote.pairingCode, pairingCodeFromLog(local),
      "health code matches the printed code");
    console.log("✓ loopback health: full, capabilities, addresses, code");

    const index = await fetch("http://127.0.0.1:18771/");
    assert.strictEqual(index.status, 200);
    assert.ok((await index.text()).includes("studio"),
      "GET / serves the studio index");
    assert.strictEqual(index.headers.get("cache-control"), "no-cache");
    const css = await fetch("http://127.0.0.1:18771/css/app.css?v=1");
    assert.strictEqual(css.status, 200);
    assert.match(css.headers.get("content-type"), /text\/css/);
    assert.strictEqual(css.headers.get("cache-control"), "no-cache");
    const manifest = await fetch("http://127.0.0.1:18771/manifest.webmanifest");
    assert.strictEqual(manifest.status, 200);
    for (const p of ["/companion/server.js",
                     "/companion/.remote-tokens.json",
                     "/%2e%2e/companion/server.js",
                     "/css/%2e%2e%2fcompanion%2f.remote-tokens.json",
                     "/decks/deck-a.json"]) {
      const res = await rawGet(18771, p);
      assert.strictEqual(res.status, 404, "blocked over HTTP: " + p);
      assert.ok(!res.body.includes("secret"), "no leak: " + p);
    }
    console.log("✓ static studio served, companion/traversal blocked");

    const put = await fetch("http://127.0.0.1:18771/remote/decks/deck-1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "deck-1", title: "מהמחשב", updatedAt: 5000, slideCount: 3,
        kind: "html", deck: { html: "<section>א</section>" }
      })
    });
    assert.strictEqual(put.status, 200, "loopback deck PUT needs no token");
    const list = await (await fetch(
      "http://127.0.0.1:18771/remote/decks")).json();
    assert.strictEqual(list.decks.length, 1);
    assert.strictEqual(list.decks[0].title, "מהמחשב");
    assert.strictEqual(list.decks[0].deck, undefined);
    const one = await (await fetch(
      "http://127.0.0.1:18771/remote/decks/deck-1")).json();
    assert.strictEqual(one.deck.html, "<section>א</section>");
    assert.ok(fs.existsSync(
      path.join(local.dataDir, "decks", "deck-1.json")),
      "deck stored under companion data dir");
    const badId = await fetch(
      "http://127.0.0.1:18771/remote/decks/..%2Fevil", { method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deck: {} }) });
    assert.strictEqual(badId.status, 400, "traversal deck id rejected");
    const del = await fetch("http://127.0.0.1:18771/remote/decks/deck-1",
      { method: "DELETE" });
    assert.strictEqual(del.status, 200);
    assert.strictEqual((await fetch(
      "http://127.0.0.1:18771/remote/decks/deck-1")).status, 404);
    console.log("✓ loopback deck library: PUT/list/GET/DELETE, id sanitized");
    local.kill("SIGTERM");

    /* --- remote (forced non-loopback): pairing gate --- */
    const remote = startServer(18772, {
      PRESENTATION_STUDIO_REMOTE_TEST_FORCE_NONLOOPBACK: "1"
    });
    children.push(remote);
    await waitFor(18772, remote);
    const code = pairingCodeFromLog(remote);
    const selfOrigin = "http://127.0.0.1:18772";

    const minimal = await (await fetch("http://127.0.0.1:18772/health",
      { headers: { Origin: selfOrigin } })).json();
    assert.deepStrictEqual(Object.keys(minimal).sort(),
      ["ok", "pairingRequired", "service", "studioFresh",
       "studioVersion", "version"],
      "unauthenticated remote health is minimal");
    assert.strictEqual(minimal.pairingRequired, true);
    assert.strictEqual(minimal.studioFresh, true);
    assert.strictEqual(minimal.version, 18);
    assert.strictEqual(minimal.studioVersion, "test-42");

    const noToken = await fetch("http://127.0.0.1:18772/remote/decks",
      { headers: { Origin: selfOrigin } });
    assert.strictEqual(noToken.status, 401);
    assert.strictEqual((await noToken.json()).code,
      "REMOTE_PAIRING_REQUIRED");
    const noTokenPlan = await fetch("http://127.0.0.1:18772/plan", {
      method: "POST",
      headers: { Origin: selfOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "x" })
    });
    assert.strictEqual(noTokenPlan.status, 401,
      "Codex API is behind the same gate");
    const staticRemote = await fetch("http://127.0.0.1:18772/");
    assert.strictEqual(staticRemote.status, 200,
      "static studio needs no token");
    console.log("✓ remote without token: minimal health, 401 API, static open");

    const wrongCode = code === "000000" ? "000001" : "000000";
    const badPair = await fetch("http://127.0.0.1:18772/remote/pair", {
      method: "POST",
      headers: { Origin: selfOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ code: wrongCode })
    });
    assert.strictEqual(badPair.status, 401);
    assert.strictEqual((await badPair.json()).code, "REMOTE_PAIRING_FAILED");

    const paired = await fetch("http://127.0.0.1:18772/remote/pair", {
      method: "POST",
      headers: { Origin: selfOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ code })
    });
    assert.strictEqual(paired.status, 200);
    const { token } = await paired.json();
    assert.ok(token && token.length >= 40, "pairing issues a strong token");
    const tokenFile = fs.readFileSync(
      path.join(remote.dataDir, ".remote-tokens.json"), "utf8");
    assert.ok(!tokenFile.includes(token), "token itself never on disk");
    console.log("✓ pairing: wrong code 401, right code issues token");

    const auth = { Origin: selfOrigin, "x-ps-remote-token": token };
    const fullHealth = await (await fetch("http://127.0.0.1:18772/health",
      { headers: auth })).json();
    assert.ok(fullHealth.codex, "token health is full");
    assert.strictEqual(fullHealth.capabilities.remote, true);
    assert.match(fullHealth.remote.pairingCode, /^\d{6}$/,
      "paired phone can read the pairing code away from the computer");
    assert.strictEqual(fullHealth.capabilities.remoteUpdate, true);
    assert.strictEqual(fullHealth.capabilities.devTasks, true);
    assert.strictEqual(fullHealth.studioVersion, "test-42");

    /* v15: a phone page left open across a self-update (old JS,
       no version header) must not start a phone-orchestrated
       long build that dies on disconnect; it is told to refresh.
       The current page version passes the gate (and then fails
       only because this test server has no Codex). */
    const staleStage = await fetch("http://127.0.0.1:18772/stage", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, auth),
      body: JSON.stringify({ prompt: "x".repeat(200), stage: "material" })
    });
    assert.strictEqual(staleStage.status, 409,
      "stale phone page blocked from long build");
    assert.strictEqual((await staleStage.json()).code,
      "STUDIO_PAGE_STALE");
    const freshStage = await fetch("http://127.0.0.1:18772/stage", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json",
        "x-ps-studio-version": "test-42" }, auth),
      body: JSON.stringify({ prompt: "x".repeat(200), stage: "material" })
    });
    assert.notStrictEqual(freshStage.status, 409,
      "current phone page passes the stale gate");
    await freshStage.text();
    console.log("✓ v15 stale phone page: refresh, not a doomed build");

    const remotePut = await fetch(
      "http://127.0.0.1:18772/remote/decks/from-phone", {
        method: "PUT",
        headers: Object.assign({ "Content-Type": "application/json" }, auth),
        body: JSON.stringify({
          id: "from-phone", title: "מהטלפון", updatedAt: 9000,
          slideCount: 5, kind: "html", deck: { html: "<section>ב</section>" }
        })
      });
    assert.strictEqual(remotePut.status, 200,
      "paired phone writes decks with self origin");
    const remoteList = await (await fetch(
      "http://127.0.0.1:18772/remote/decks", { headers: auth })).json();
    assert.strictEqual(remoteList.decks[0].id, "from-phone");

    const badToken = await fetch("http://127.0.0.1:18772/remote/decks",
      { headers: { Origin: selfOrigin, "x-ps-remote-token": "nope" } });
    assert.strictEqual(badToken.status, 401);
    const evilOrigin = await fetch("http://127.0.0.1:18772/remote/decks",
      { headers: { Origin: "https://evil.example",
                   "x-ps-remote-token": token } });
    assert.strictEqual(evilOrigin.status, 403,
      "valid token does not open arbitrary origins");
    console.log("✓ paired phone: full health with code, decks, origin still gated");

    /* rate limit: 5 wrong codes, then 429 even for the right code */
    for (let i = 0; i < 5; i++) {
      const res = await fetch("http://127.0.0.1:18772/remote/pair", {
        method: "POST",
        headers: { Origin: selfOrigin, "Content-Type": "application/json" },
        body: JSON.stringify({ code: wrongCode })
      });
      assert.strictEqual(res.status, 401, "failure " + (i + 1));
    }
    const locked = await fetch("http://127.0.0.1:18772/remote/pair", {
      method: "POST",
      headers: { Origin: selfOrigin, "Content-Type": "application/json" },
      body: JSON.stringify({ code })
    });
    assert.strictEqual(locked.status, 429, "6th attempt is rate-limited");
    assert.strictEqual((await locked.json()).code,
      "REMOTE_PAIRING_RATE_LIMITED");
    console.log("✓ pairing rate limit over HTTP: 5 failures then 429");

    /* restart with the same data dir: the phone stays paired */
    remote.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
    const restarted = spawn(process.execPath, [serverPath], {
      env: Object.assign({}, process.env, {
        PRESENTATION_STUDIO_COMPANION_PORT: "18772",
        PRESENTATION_STUDIO_REMOTE_DATA_DIR: remote.dataDir,
        PRESENTATION_STUDIO_STUDIO_ROOT: path.join(tmp, "studio"),
        PRESENTATION_STUDIO_REMOTE_TEST_FORCE_NONLOOPBACK: "1",
        CODEX_PATH: path.join(tmp, "no-such-codex"),
        PATH: "/usr/bin:/bin"
      }),
      stdio: ["ignore", "pipe", "pipe"]
    });
    restarted.log = "";
    restarted.stdout.on("data", (d) => { restarted.log += d; });
    restarted.stderr.on("data", (d) => { restarted.log += d; });
    children.push(restarted);
    await waitFor(18772, restarted);
    const afterRestart = await fetch("http://127.0.0.1:18772/remote/decks",
      { headers: auth });
    assert.strictEqual(afterRestart.status, 200,
      "token still valid after companion restart");
    assert.strictEqual(
      (await afterRestart.json()).decks[0].id, "from-phone",
      "shared decks survive restart too");
    console.log("✓ restart: pairing and decks persist");

    /* --- v13: stale studio copy -> pairing page, not old UI --- */
    {
      const staleRoot = path.join(tmp, "stale-http");
      fs.mkdirSync(path.join(staleRoot, "js"), { recursive: true });
      fs.mkdirSync(path.join(staleRoot, "css"), { recursive: true });
      fs.writeFileSync(path.join(staleRoot, "index.html"),
        "<html><body>OLD DESKTOP STUDIO</body></html>");
      fs.writeFileSync(path.join(staleRoot, "css", "app.css"), "body{}");
      const freshZip = path.join(tmp, "fresh-update.zip");
      fs.writeFileSync(freshZip, makeZip([
        ["presentation-studio-main/index.html",
          '<html><head><meta name="viewport" content="width=device-width">' +
          "</head><body>FRESH STUDIO" +
          '<script src="js/mobile.js"></script>' +
          '<script src="js/remote.js"></script></body></html>'],
        ["presentation-studio-main/js/mobile.js", "void 0;"],
        ["presentation-studio-main/js/remote.js", "void 0;"],
        ["presentation-studio-main/css/app.css", "body{}"],
        ["presentation-studio-main/companion/server.js",
          "const COMPANION_VERSION = 13;\n"]
      ]));
      const staleSrv = startServer(18774, {
        PRESENTATION_STUDIO_REMOTE_TEST_FORCE_NONLOOPBACK: "1",
        PRESENTATION_STUDIO_STUDIO_ROOT: staleRoot,
        PRESENTATION_STUDIO_UPDATE_URL: freshZip,
        PRESENTATION_STUDIO_UPDATE_NO_RESTART: "1"
      });
      children.push(staleSrv);
      await waitFor(18774, staleSrv);
      const staleCode = pairingCodeFromLog(staleSrv);
      const origin74 = "http://127.0.0.1:18774";
      const stalePage = await fetch("http://127.0.0.1:18774/");
      assert.strictEqual(stalePage.status, 200);
      const staleHtml = await stalePage.text();
      assert.ok(!staleHtml.includes("OLD DESKTOP STUDIO"),
        "old studio is never served to the phone");
      assert.ok(staleHtml.includes("צימוד למחשב") &&
        staleHtml.includes('id="code"'),
        "pairing screen is served instead");
      const staleHealth = await (await fetch(
        "http://127.0.0.1:18774/health",
        { headers: { Origin: origin74 } })).json();
      assert.strictEqual(staleHealth.pairingRequired, true);
      assert.strictEqual(staleHealth.studioFresh, false);
      const stalePair = await fetch(
        "http://127.0.0.1:18774/remote/pair", {
          method: "POST",
          headers: { Origin: origin74,
            "Content-Type": "application/json" },
          body: JSON.stringify({ code: staleCode })
        });
      assert.strictEqual(stalePair.status, 200,
        "pairing works from the stale-studio page");
      assert.ok(staleSrv.log.includes("WARNING: the studio files"),
        "companion window warns about the old studio copy");
      /* Full recovery exactly as on his phone: pair on the
         built-in page, tap update, fresh studio takes over. */
      const staleToken = (await stalePair.json()).token;
      const auth74 = { Origin: origin74,
        "x-ps-remote-token": staleToken,
        "Content-Type": "application/json" };
      const staleUpdate = await fetch(
        "http://127.0.0.1:18774/remote/update",
        { method: "POST", headers: auth74, body: "{}" });
      assert.strictEqual(staleUpdate.status, 202);
      let fresh = false;
      for (let i = 0; i < 50 && !fresh; i++) {
        const h = await (await fetch("http://127.0.0.1:18774/health",
          { headers: auth74 })).json();
        fresh = h.studioFresh === true;
        if (!fresh) await new Promise((r) => setTimeout(r, 100));
      }
      assert.strictEqual(fresh, true,
        "phone update installs the fresh studio");
      const freshPage = await (await fetch(
        "http://127.0.0.1:18774/")).text();
      assert.ok(freshPage.includes("FRESH STUDIO"),
        "after update the real studio is served");
      console.log("✓ stale studio: pairing page, pair, update, fresh studio");
      staleSrv.kill("SIGTERM");
    }

    /* --- v12: status, dev task, self-update from the phone --- */
    {
      const fakeCodex = path.join(tmp, "fake-codex");
      fs.writeFileSync(fakeCodex, [
        "#!/usr/bin/env node",
        "const fs = require('fs');",
        "const args = process.argv.slice(2);",
        "if (args[0] === '--version') { console.log('codex 1.0'); process.exit(0); }",
        "if (args[0] === 'login') { console.log('Logged in'); process.exit(0); }",
        "if (args[0] === 'features') { console.log('image_generation stable true'); process.exit(0); }",
        "let input = '';",
        "process.stdin.on('data', (d) => { input += d; });",
        "process.stdin.on('end', () => {",
        "  fs.writeFileSync('dev-done.txt', input.includes('תקן את הכפתור') ? 'done' : 'missing');",
        "  const out = args[args.indexOf('-o') + 1];",
        "  fs.writeFileSync(out, 'המשימה הושלמה: הכפתור תוקן, הבדיקות עברו.');",
        "});"
      ].join("\n"));
      fs.chmodSync(fakeCodex, 0o755);
      const codexHome = path.join(tmp, "codex-home");
      fs.mkdirSync(codexHome, { recursive: true });
      fs.writeFileSync(path.join(codexHome, "auth.json"), "{}");
      const zipPath = path.join(tmp, "http-update.zip");
      fs.writeFileSync(zipPath, makeZip([
        ["presentation-studio-main/index.html", "<html>studio v99</html>"],
        ["presentation-studio-main/companion/server.js",
          "const COMPANION_VERSION = 99;\n"]
      ]));
      const tasks = startServer(18773, {
        PRESENTATION_STUDIO_REMOTE_TEST_FORCE_NONLOOPBACK: "1",
        CODEX_PATH: fakeCodex,
        CODEX_HOME: codexHome,
        PRESENTATION_STUDIO_UPDATE_URL: zipPath,
        PRESENTATION_STUDIO_UPDATE_NO_RESTART: "1"
      });
      children.push(tasks);
      await waitFor(18773, tasks);
      const taskCode = pairingCodeFromLog(tasks);
      const origin73 = "http://127.0.0.1:18773";

      const denied = await fetch("http://127.0.0.1:18773/remote/status",
        { headers: { Origin: origin73 } });
      assert.strictEqual(denied.status, 401,
        "unpaired device gets no status/link/code");
      const deniedUpdate = await fetch(
        "http://127.0.0.1:18773/remote/update", {
          method: "POST",
          headers: { Origin: origin73, "Content-Type": "application/json" },
          body: "{}"
        });
      assert.strictEqual(deniedUpdate.status, 401,
        "unpaired device cannot trigger an update");
      const deniedDev = await fetch("http://127.0.0.1:18773/remote/dev", {
        method: "POST",
        headers: { Origin: origin73, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "x" })
      });
      assert.strictEqual(deniedDev.status, 401,
        "unpaired device cannot send dev tasks");

      const pair73 = await fetch("http://127.0.0.1:18773/remote/pair", {
        method: "POST",
        headers: { Origin: origin73, "Content-Type": "application/json" },
        body: JSON.stringify({ code: taskCode })
      });
      const token73 = (await pair73.json()).token;
      const auth73 = { Origin: origin73, "x-ps-remote-token": token73 };

      const status = await (await fetch(
        "http://127.0.0.1:18773/remote/status",
        { headers: auth73 })).json();
      assert.strictEqual(status.version, 18);
      assert.strictEqual(status.studioVersion, "test-42");
      assert.strictEqual(status.pairingCode, taskCode,
        "paired phone sees the pairing code");
      assert.ok(Array.isArray(status.addresses),
        "paired phone sees the addresses");
      assert.strictEqual(status.update.state, "idle");
      assert.deepStrictEqual(status.devJobs, []);

      const devPost = await fetch("http://127.0.0.1:18773/remote/dev", {
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json" }, auth73),
        body: JSON.stringify({ prompt: "תקן את הכפתור בעורך" })
      });
      assert.strictEqual(devPost.status, 202);
      const jobId = (await devPost.json()).job.id;
      let job = null;
      for (let i = 0; i < 50; i++) {
        job = (await (await fetch(
          "http://127.0.0.1:18773/remote/dev/" + jobId,
          { headers: auth73 })).json()).job;
        if (job.state === "done" || job.state === "failed") break;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.strictEqual(job.state, "done",
        "dev task completes: " + JSON.stringify(job));
      assert.ok(job.result.includes("הושלמה"), "dev result back on phone");
      assert.strictEqual(fs.readFileSync(
        path.join(tmp, "studio", "dev-done.txt"), "utf8"), "done",
        "Codex task ran in the studio folder on the computer");

      const updatePost = await fetch(
        "http://127.0.0.1:18773/remote/update", {
          method: "POST",
          headers: Object.assign({ "Content-Type": "application/json" }, auth73),
          body: "{}"
        });
      assert.strictEqual(updatePost.status, 202);
      let update = null;
      for (let i = 0; i < 50; i++) {
        update = (await (await fetch(
          "http://127.0.0.1:18773/remote/update",
          { headers: auth73 })).json()).update;
        if (update.state === "done" || update.state === "failed") break;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.strictEqual(update.state, "done",
        "phone-triggered update completes: " + JSON.stringify(update));
      assert.strictEqual(update.toVersion, 99);
      assert.ok(fs.readFileSync(
        path.join(tmp, "studio", "index.html"), "utf8").includes("v99"),
        "studio files updated on the computer");
      console.log("✓ v12 phone tasks: status/code, dev task, self-update, gate");
      tasks.kill("SIGTERM");
    }


    /* --- v14 server-side build: submit once, disconnect, the
       computer finishes and the deck lands in the shared
       library. Real studio engine files + fake Codex. --- */
    {
      const fakeCodex = path.join(tmp, "fake-codex-build");
      fs.writeFileSync(fakeCodex, `#!/usr/bin/env node
const fs = require("fs");
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("codex-cli 9.9.9-test"); process.exit(0); }
if (args[0] === "login") { console.log("Logged in using ChatGPT"); process.exit(0); }
if (args[0] === "features") {
  console.log("image_generation stable true"); process.exit(0);
}
let prompt = "";
process.stdin.on("data", (d) => { prompt += d; });
process.stdin.on("end", () => {
  const oi = args.indexOf("-o");
  const out = (text) => {
    if (oi >= 0) fs.writeFileSync(args[oi + 1], text);
    console.log(text);
  };
  /* slow enough that the "phone" can disconnect mid-build */
  setTimeout(() => {
    if (prompt.includes("__PS_GOTO__")) {
      const slides = [0,1,2,3].map((i) =>
        '<section class="slide" data-slide style="background:#f4ead8;color:#1c2a24">' +
        "<h1>שקופית " + (i + 1) + " על מזגן</h1>" +
        '<p style="font-size:22px">הסבר קונקרטי עם דוגמה מהחיים, שלב ' + (i + 1) + ".</p>" +
        '<div class="step" data-step="1">שכבה ראשונה</div>' +
        '<div class="step" data-step="2">שכבה שנייה עם תווית</div>' +
        '<svg viewBox="0 0 400 200"><rect width="400" height="200" fill="#7ec8f7"/></svg>' +
        '<aside class="notes">הערות דובר לשקופית ' + (i + 1) + ", שני משפטים.</aside>" +
        "</section>").join("");
      out('<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="UTF-8">' +
        "<title>איך מזגן עובד</title><style>.slide{width:1280px;height:720px}" +
        "@keyframes flow{0%{transform:translateX(0)}100%{transform:translateX(240px)}}" +
        ".step.visible{animation:flow 2.4s ease both;transition:transform 1.6s ease}" +
        "</style></head><body>" + slides +
        "<script>window.__PS_GOTO__=function(){};<\\/script></body></html>");
      return;
    }
    out("תיק עבודה מפורט על החומר, העלילה והעיצוב, עם מנגנון, ראיות, " +
      "רצף שקפים, עולם חזותי מקורי והנפשות שמסבירות את הנושא לעומק. " +
      "שקופית 1: שער. שקופית 2: מנגנון. שקופית 3: דוגמה. שקופית 4: סיום.");
  }, 300);
});
`, { mode: 0o755 });
      const buildServer = startServer(18774, {
        PRESENTATION_STUDIO_STUDIO_ROOT: root,
        CODEX_PATH: fakeCodex,
        PATH: process.env.PATH
      });
      children.push(buildServer);
      await waitFor(18774, buildServer);

      const empty = await fetch("http://127.0.0.1:18774/remote/build", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opts: { request: "  " } })
      });
      assert.strictEqual(empty.status, 400, "empty build request rejected");

      const submit = await fetch("http://127.0.0.1:18774/remote/build", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opts: {
          request: "מצגת שמסבירה איך מזגן עובד, 4 שקופיות",
          slideCount: 4, planner: "codex", buildMode: "scratch",
          visualMode: "none", selfReview: true, sources: [],
          clientBuildId: "phone-test-1"
        } })
      });
      assert.strictEqual(submit.status, 202, "build accepted by computer");
      const buildJobId = (await submit.json()).job.id;
      assert.ok(buildJobId, "build job id returned");
      /* Lost response + resubmit with the same client id: same
         job back, never a second build. */
      const resubmit = await fetch("http://127.0.0.1:18774/remote/build", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opts: {
          request: "מצגת שמסבירה איך מזגן עובד, 4 שקופיות",
          slideCount: 4, planner: "codex", buildMode: "scratch",
          visualMode: "none", selfReview: true, sources: [],
          clientBuildId: "phone-test-1"
        } })
      });
      assert.strictEqual(resubmit.status, 202);
      assert.strictEqual((await resubmit.json()).job.id, buildJobId,
        "resubmit with same client id returns same job");

      /* The phone disconnects here: no polling at all while the
         computer keeps building. */
      await new Promise((r) => setTimeout(r, 1500));

      let buildJob = null;
      for (let i = 0; i < 100; i++) {
        buildJob = (await (await fetch(
          "http://127.0.0.1:18774/remote/build/" + buildJobId)).json()).job;
        if (buildJob.state === "done" || buildJob.state === "failed") break;
        await new Promise((r) => setTimeout(r, 200));
      }
      assert.strictEqual(buildJob.state, "done",
        "build finished on the computer after disconnect: " +
        JSON.stringify(buildJob) + "\n" + buildServer.log);
      assert.ok(buildJob.deckId, "finished job names its deck");
      assert.strictEqual(buildJob.slideCount, 4);

      /* Shared library: the deck is there for computer and phone. */
      const library = await (await fetch(
        "http://127.0.0.1:18774/remote/decks")).json();
      assert.ok(library.decks.some((d) => d.id === buildJob.deckId),
        "built deck appears in the shared library");
      const record = await (await fetch(
        "http://127.0.0.1:18774/remote/decks/" + buildJob.deckId)).json();
      assert.strictEqual(record.deck.slides.length, 4,
        "shared deck carries all 4 slides");
      const jobs = await (await fetch(
        "http://127.0.0.1:18774/remote/build")).json();
      assert.ok(jobs.buildJobs.some((j) => j.id === buildJobId &&
        j.state === "done"), "build job listed for reattach");
      const missing = await fetch(
        "http://127.0.0.1:18774/remote/build/no-such-job");
      assert.strictEqual(missing.status, 404);
      console.log("✓ v14 server build: disconnect-proof, shared library");
      buildServer.kill("SIGTERM");
    }

    console.log("All companion remote tests passed.");
  } finally {
    await unitDone;
    for (const child of children) {
      try { child.kill("SIGTERM"); } catch (_) {}
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  for (const child of children)
    if (child.log) console.error("--- server log ---\n" + child.log);
  process.exit(1);
});
