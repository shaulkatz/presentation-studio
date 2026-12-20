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
  fs.writeFileSync(path.join(studio, "index.html"), "<html>studio</html>");
  fs.writeFileSync(path.join(studio, "css", "app.css"), "body{}");
  fs.writeFileSync(path.join(studio, "js", "app.js"), "void 0;");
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
    assert.strictEqual(health.version, 11);
    assert.strictEqual(health.capabilities.remote, true);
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
      ["ok", "pairingRequired", "service", "version"],
      "unauthenticated remote health is minimal");
    assert.strictEqual(minimal.pairingRequired, true);
    assert.strictEqual(minimal.version, 11);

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
    assert.strictEqual(fullHealth.remote.pairingCode, undefined,
      "pairing code never sent to a remote device");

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
    console.log("✓ paired phone: full health w/o code, decks, origin still gated");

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

    console.log("All companion remote tests passed.");
  } finally {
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
