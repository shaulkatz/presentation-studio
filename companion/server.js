#!/usr/bin/env node
/*
 * Presentation Studio local companion.
 *
 * Lets the static studio use the locally installed,
 * subscription-authenticated Muse both to plan the whole deck
 * (story, style, layouts, content) and to illustrate it. The studio
 * is only the mediator: it sends the brief, renders the structured
 * plan Codex returns, and falls back to a Gemini/OpenAI API key when
 * Codex is unavailable or out of quota. It also proxies Cloudflare
 * Workers AI, because api.cloudflare.com does not provide the CORS
 * headers a browser page needs.
 *
 * v14: server-side deck builds. A paired phone submits the build
 * brief once (POST /remote/build) and this computer runs the whole
 * staged build to completion -- learning, narrative, design
 * thinking, HTML design, quality controls, illustrations -- even
 * if the phone disconnects, locks, or closes the app mid-build.
 * The finished deck is saved into the shared library
 * (companion/decks/), so it appears on the computer and on the
 * phone; the phone only polls short status requests and can
 * reattach to the job when it comes back. Before this, the phone
 * browser orchestrated the build over minutes-long fetches, so a
 * disconnect aborted the Codex run and the build died with
 * "local server unavailable" while this server was serving it.
 *
 * v13: stale-studio guard. update-companion.bat used to update
 * only companion/, so a phone could be served an old studio copy
 * from the folder above companion/ -- desktop layout squeezed on
 * the phone and no pairing screen at all, because the old copy
 * predates js/remote.js and js/mobile.js. The updater now also
 * updates the studio files next to companion/, and the server
 * itself detects a stale copy and serves a built-in phone
 * pairing + update page instead of the old studio, so pairing
 * and a phone-triggered update always work.
 *
 * v12: phone task remote. A paired phone can see the addresses
 * and pairing code, trigger a self-update of the computer (download
 * the latest studio+companion from GitHub, back up, apply, restart
 * through the supervisor), and send development tasks that Codex
 * runs in the studio folder on this computer, with job status and
 * results back on the phone. On Windows the server also installs
 * its own logon autostart launcher once, and companion/
 * supervisor.js restarts it after crashes and self-updates, so it
 * comes up by itself. The computer still has to be on and awake.
 *
 * v11: phone remote control. By default the server listens on the
 * whole local network (0.0.0.0: LAN + Tailscale) and serves the
 * studio itself, so a phone opens http://<computer-ip>:17321 and
 * drives the Codex running here, like a remote control. Loopback
 * requests keep working with no authentication, exactly as before.
 * Non-loopback API requests must carry a pairing token
 * (x-ps-remote-token) obtained once by entering the 6-digit code
 * printed in this window; only token hashes are stored, in
 * companion/.remote-tokens.json, so a paired phone stays paired
 * across restarts. Decks saved through /remote/decks live in
 * companion/decks/ and are shared between computer and phone.
 * PRESENTATION_STUDIO_REMOTE=0 restores loopback-only listening.
 *
 * No dependencies. Requires Node.js 18+ (for global fetch).
 */
"use strict";

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const vm = require("vm");

const REMOTE_ENABLED = process.env.PRESENTATION_STUDIO_REMOTE !== "0";
const HOST = REMOTE_ENABLED ? "0.0.0.0" : "127.0.0.1";
/* Test hook (tests/companion-remote.test.js): treat every request
   as non-loopback, so the pairing flow can be exercised from
   127.0.0.1. Never set in normal use. */
const FORCE_NONLOOPBACK =
  process.env.PRESENTATION_STUDIO_REMOTE_TEST_FORCE_NONLOOPBACK === "1";
/* Where pairing-token hashes and shared decks live. Defaults to
   this companion folder; tests point it at a temp directory. */
const REMOTE_DATA_DIR = process.env.PRESENTATION_STUDIO_REMOTE_DATA_DIR
  ? path.resolve(process.env.PRESENTATION_STUDIO_REMOTE_DATA_DIR)
  : __dirname;
/* The studio the phone is served: the folder above companion/.
   Tests point it at a fixture tree. */
const STUDIO_ROOT = process.env.PRESENTATION_STUDIO_STUDIO_ROOT
  ? path.resolve(process.env.PRESENTATION_STUDIO_STUDIO_ROOT)
  : path.resolve(__dirname, "..");
const PORT = Number(process.env.PRESENTATION_STUDIO_COMPANION_PORT || 17321);
const CODEX_TIMEOUT_MS = Number(process.env.PRESENTATION_STUDIO_CODEX_TIMEOUT_MS || 300000);
/* One image should be a ~20s job. 90s is the hard ceiling for the
   illustration path, not the 5-minute text-job budget: a stuck
   image must fail over, not hold the editor for minutes. */
const ILLUSTRATE_TIMEOUT_MS = Number(
  process.env.PRESENTATION_STUDIO_ILLUSTRATE_TIMEOUT_MS || 90000);
/* One thinking stage / plan at high effort legitimately runs
   far past the old 10-minute cap: a 12-slide phone build spent
   ~18 minutes on stages 1-3 and then stage 4 (the whole HTML
   document) was killed at exactly 600s, losing every completed
   stage because they lived only in memory. Budgets are now per
   job kind: 20 minutes for a thinking stage or plan, 30 for
   writing the whole deck document. The studio checkpoints each
   completed stage on this computer and resumes from it, so a
   timeout in one stage never restarts the build from zero. */
const PLAN_TIMEOUT_MS = Number(
  process.env.PRESENTATION_STUDIO_PLAN_TIMEOUT_MS || 20 * 60 * 1000);
const BUILD_TIMEOUT_MS = Number(
  process.env.PRESENTATION_STUDIO_BUILD_TIMEOUT_MS || 30 * 60 * 1000);
/* One /stage, /plan or /build-html request may also queue behind
   another text job before its own Codex run starts. Node's
   default http requestTimeout (300s) silently destroyed such
   requests mid-stage. Allow an hour at the socket layer; the
   Codex run budget and the client timeout remain the bounds. */
const LONG_CODEX_REQUEST_TIMEOUT_MS = Math.max(
  60 * 60 * 1000, BUILD_TIMEOUT_MS + 30 * 60 * 1000,
  PLAN_TIMEOUT_MS + 30 * 60 * 1000);
/* v5: fast illustration path. Illustrations run on their own
   queue (never behind a minutes-long plan/build/edit job),
   cancelled browser requests kill the Codex child instead of
   leaving a zombie job blocking the queue, and image generation
   runs at minimal effort for one 1024x576 image. The version is
   shown in the studio status so a stale instance still holding
   the port is visible instead of silently making things slow. */
/* v7: image generation is never blocked pre-emptively by a
   cached health verdict. A feature flag that is off in config
   can still be turned on for one run with --enable, and a run
   that ends without an image is retried once inside the server
   with the flag forced and slightly higher effort before the
   studio ever falls back to the free providers. */
/* v11: phone remote control (see the header): LAN/Tailscale
   listening, pairing-code tokens for non-loopback API requests,
   the studio served statically to the phone, and a shared deck
   library under companion/decks/.
   v10: staged building and explicit Codex model selection.
   /stage runs one thinking stage (material, narrative, design
   thinking) as its own Codex run; /plan and /build-html accept
   the studio-selected model and effort, defaulting to
   gpt-6.3-astra on high for whole-deck work. Scoped fragment
   edits keep the fast effort the studio sends, illustrations
   keep the minimal-effort image path.
   v9: whole-deck building runs at high effort by default and
   the fields prompt gives creative freedom with one visual
   language per deck, instead of a design ban list. Scoped
   fragment edits keep the effort the studio sends.
   v8: brief fidelity. The user's exact request dominates the
   illustration brief (a plasticine heart must come back
   plasticine, not the previous realistic anatomical render),
   and image harvesting only accepts this run's own output,
   never a previous job's image from a global scan. */
/* v16: sw.js (build-outcome notifications) is servable studio
   code. The notification itself is client-side; on the plain
   http LAN address iOS allows no system notification, so the
   phone shows an in-app banner/sound and announces on reopen.
   v17: long Codex stages survive past five minutes. Node's http
   server default requestTimeout is 300s and undici's default
   headers/body timeout is also 300s, while one thinking stage
   legitimately runs up to PLAN_TIMEOUT_MS (600s) at high effort.
   A phone build therefore died at ~5 minutes with a bare
   "fetch failed" even though Codex and the server were fine.
   The server now allows long requests, and the server-side
   build engine talks to this companion over a plain loopback
   http request with no 300s undici ceiling (the caller's own
   AbortSignal still bounds it). Raw network errors are also
   translated to Hebrew before they can reach the phone.
   v18: a whole-deck stage-4 build is no longer killed at ten
   minutes (30-minute document budget, 20 for thinking stages),
   completed build stages are checkpointed on this computer
   under companion/build-checkpoints/, and a retry of the same
   request resumes from the last completed stage or HTML
   instead of starting over. Partial Codex output that already
   contains a usable stage/document is salvaged on timeout. */
const COMPANION_VERSION = 18;
const DEFAULT_CODEX_MODEL = "gpt-6.3-astra";
const CODEX_EFFORTS = new Set([
  "minimal", "low", "medium", "high", "xhigh", "max"
]);
const COMMAND_TIMEOUT_MS = 15000;
const MAX_BODY_BYTES = 128 * 1024;
const MAX_PLAN_BODY_BYTES = 4 * 1024 * 1024;
const MAX_PROMPT_CHARS = 6000;
const MAX_PLAN_PROMPT_CHARS = 500000;
/* An AI edit prompt carries the whole deck HTML, embedded
   base64 illustrations included, and easily passes 1MB. The old
   1MB cap destroyed the socket mid-request, so the browser saw
   a bare TypeError and the studio reported "server unavailable"
   while the companion window sat open and running. */
const MAX_BUILD_BODY_BYTES = 16 * 1024 * 1024;
const MAX_BUILD_PROMPT_CHARS = 4000000;
/* A saved deck record carries the whole deck HTML with embedded
   base64 illustrations; 32MB is the shared-library ceiling. */
const MAX_DECK_BODY_BYTES = 32 * 1024 * 1024;

const DEFAULT_ALLOWED_ORIGINS = new Set([
  "https://shaulkatz.github.io",
  "null" // file:// pages send Origin: null
]);
String(process.env.PRESENTATION_STUDIO_ALLOWED_ORIGINS || "")
  .split(",").map((s) => s.trim()).filter(Boolean)
  .forEach((origin) => DEFAULT_ALLOWED_ORIGINS.add(origin));

const CLOUDFLARE_MODELS = new Set([
  "@cf/black-forest-labs/flux-1-schnell",
  "@cf/black-forest-labs/flux-2-klein-4b",
  "@cf/black-forest-labs/flux-2-klein-9b",
  "@cf/leonardo/phoenix-1.0",
  "@cf/leonardo/lucid-origin"
]);

function isAllowedOrigin(origin) {
  if (!origin) return true; // curl / local tools; browsers always send Origin here
  if (DEFAULT_ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    return (url.protocol === "http:" || url.protocol === "https:") &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1");
  } catch (_) {
    return false;
  }
}

/* v11: the phone loads the studio from this server itself, so its
   Origin is this server's own address (http://192.168.x.x:17321 or
   the Tailscale address). That origin is allowed only together
   with a valid pairing token (or for the pairing/health/static
   routes that are open by design); an arbitrary origin without a
   token stays rejected. */
function isSelfOrigin(origin, hostHeader) {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:") return false;
    if (hostHeader && url.host === String(hostHeader).toLowerCase()) return true;
    return Number(url.port || 80) === PORT &&
      localAddresses().some((entry) => entry.address === url.hostname);
  } catch (_) {
    return false;
  }
}

function corsHeaders(req) {
  const origin = req.headers.origin || "";
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    /* Echo what the browser asked for: a fixed list can fail a
       preflight that requests anything extra. */
    "Access-Control-Allow-Headers":
      req.headers["access-control-request-headers"] || "Content-Type",
    /* Private Network Access: the studio is a public HTTPS page
       calling 127.0.0.1. Chrome sends a PNA preflight and only
       lets the real request through with this header back. */
    "Access-Control-Allow-Private-Network": "true",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin, Access-Control-Request-Headers, " +
      "Access-Control-Request-Private-Network"
  };
  if (origin && (isAllowedOrigin(origin) ||
      isSelfOrigin(origin, req.headers.host)))
    headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function sendJson(req, res, status, body) {
  if (res.destroyed || res.writableEnded) return;
  const text = JSON.stringify(body);
  res.writeHead(status, Object.assign({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store"
  }, corsHeaders(req)));
  res.end(text);
}

function sendError(req, res, status, code, message) {
  sendJson(req, res, status, { ok: false, code, error: message });
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0, tooLarge = false;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > (maxBytes || MAX_BODY_BYTES)) {
        /* Drain and discard, answer 413 at the end. Destroying
           the socket here made the browser report a network
           failure ("server unavailable") instead of the real
           reason, with the server visibly running. */
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) {
        const err = new Error("הבקשה גדולה מדי לשרת המקומי.");
        err.status = 413;
        err.code = "BODY_TOO_LARGE";
        reject(err);
        return;
      }
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (_) {
        const err = new Error("גוף הבקשה אינו JSON תקין.");
        err.status = 400;
        err.code = "BAD_JSON";
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

/* ---- phone remote control (v11) ----
   Loopback is trusted exactly as before. Anything else on the
   network must pair once with the 6-digit code printed at startup
   and then present the issued token on every API request. Static
   studio files are public code and need no token; the API does. */

function isLoopbackAddress(address) {
  let addr = String(address || "").trim().toLowerCase();
  if (addr.startsWith("::ffff:")) addr = addr.slice(7);
  if (addr === "::1" || addr === "localhost") return true;
  const parts = addr.split(".");
  return parts.length === 4 && parts[0] === "127" &&
    parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

/* Tailscale hands out addresses from the CGNAT range 100.64.0.0/10. */
function isTailscaleAddress(address) {
  const parts = String(address || "").split(".").map(Number);
  return parts.length === 4 && parts[0] === 100 &&
    parts[1] >= 64 && parts[1] <= 127;
}

/* Every non-internal IPv4 this computer can be reached at, as
   ready-to-open phone URLs, Tailscale entries flagged. */
function localAddresses(port) {
  const entries = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const info of interfaces[name] || []) {
      if (info.family !== "IPv4" || info.internal) continue;
      entries.push({
        url: "http://" + info.address + ":" + (port || PORT),
        address: info.address,
        name,
        tailscale: isTailscaleAddress(info.address)
      });
    }
  }
  /* Home LAN first, Tailscale after: at home the LAN address is
     the one to type; away from home only Tailscale answers. */
  entries.sort((a, b) => Number(a.tailscale) - Number(b.tailscale));
  return entries;
}

function timingSafeEqualString(a, b) {
  const bufA = Buffer.from(String(a == null ? "" : a), "utf8");
  const bufB = Buffer.from(String(b == null ? "" : b), "utf8");
  if (bufA.length !== bufB.length) {
    /* Still burn one comparison so length leaks nothing useful. */
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/* One pairing code per server start, printed in the window and
   handed to loopback /health so the studio on the computer can
   show it. A restart rotates the code; issued tokens survive. */
const PAIRING_CODE = String(crypto.randomInt(0, 1000000)).padStart(6, "0");

const MAX_PAIRED_DEVICES = 5;
function hashToken(token) {
  return crypto.createHash("sha256").update(String(token), "utf8").digest("hex");
}

/* Token store: only SHA-256 hashes on disk, at most
   MAX_PAIRED_DEVICES devices (oldest dropped). A phone therefore
   stays paired across companion restarts, and reading the file
   does not hand out a usable token. */
function createTokenStore(file) {
  let cache = null;
  function load() {
    if (cache) return cache;
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      cache = Array.isArray(data.tokens)
        ? data.tokens.filter((t) => t && typeof t.hash === "string")
        : [];
    } catch (_) {
      cache = [];
    }
    return cache;
  }
  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, JSON.stringify({ tokens: cache }, null, 2));
    fs.renameSync(tmp, file);
  }
  return {
    issue() {
      const token = crypto.randomBytes(32).toString("base64url");
      const tokens = load();
      tokens.push({ hash: hashToken(token), createdAt: Date.now() });
      while (tokens.length > MAX_PAIRED_DEVICES) tokens.shift();
      save();
      return token;
    },
    verify(token) {
      if (!token || typeof token !== "string") return false;
      const presented = hashToken(token);
      let ok = false;
      for (const entry of load())
        if (timingSafeEqualString(presented, entry.hash)) ok = true;
      return ok;
    },
    count() { return load().length; }
  };
}
const tokenStore = createTokenStore(
  path.join(REMOTE_DATA_DIR, ".remote-tokens.json"));

/* Pairing attempts: 5 failures per IP inside 10 minutes lock that
   IP out of /remote/pair (429) until the window passes. A success
   clears the slate. The 6-digit code is only safe with this. */
const PAIR_MAX_FAILURES = 5;
const PAIR_WINDOW_MS = 10 * 60 * 1000;
function createPairingLimiter(now) {
  const clock = now || Date.now;
  const failures = new Map(); // ip -> [failure timestamps]
  function recent(ip) {
    const cutoff = clock() - PAIR_WINDOW_MS;
    const list = (failures.get(ip) || []).filter((t) => t > cutoff);
    if (list.length) failures.set(ip, list); else failures.delete(ip);
    return list;
  }
  return {
    isLocked(ip) { return recent(ip).length >= PAIR_MAX_FAILURES; },
    recordFailure(ip) {
      const list = recent(ip);
      list.push(clock());
      failures.set(ip, list);
      return list.length;
    },
    recordSuccess(ip) { failures.delete(ip); }
  };
}
const pairingLimiter = createPairingLimiter();

/* ---- static studio serving ----
   Only the studio's own public code: index.html at the root, css/
   and js/ assets, and the web app manifest. Never companion/
   (server, .bat files, token hashes, decks), never tests/tools,
   never arbitrary .json. Returns the absolute file path, or null
   when the path is not servable. */
const STATIC_CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8"
};
function resolveStaticPath(pathname, root) {
  let decoded;
  try { decoded = decodeURIComponent(String(pathname || "/")); }
  catch (_) { return null; }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  if (decoded === "/" || decoded === "") decoded = "/index.html";
  const segments = decoded.split("/").filter(Boolean);
  if (!segments.length) return null;
  if (segments.some((s) => s === "." || s === ".." || s.startsWith(".")))
    return null;
  const ext = path.extname(segments[segments.length - 1]).toLowerCase();
  if (segments.length === 1) {
    const name = segments[0];
    const isManifest = name === "manifest.json" || name === "manifest.webmanifest";
    if (name !== "index.html" && name !== "icon.svg" &&
        name !== "sw.js" && !isManifest)
      return null;
  } else if (segments[0] === "css") {
    if (ext !== ".css") return null;
  } else if (segments[0] === "js") {
    if (ext !== ".js") return null;
  } else {
    return null;
  }
  const base = path.resolve(root || STUDIO_ROOT);
  const file = path.resolve(base, ...segments);
  if (file !== base && !file.startsWith(base + path.sep)) return null;
  return file;
}
function serveStaticFile(req, res, file) {
  let stat;
  try { stat = fs.statSync(file); } catch (_) { return false; }
  if (!stat.isFile()) return false;
  const ext = path.extname(file).toLowerCase();
  const headers = Object.assign({
    "Content-Type": STATIC_CONTENT_TYPES[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    /* The phone must never run a stale studio against a newer
       companion; revalidate html/js/css every load. */
    "Cache-Control": "no-cache"
  }, corsHeaders(req));
  res.writeHead(200, headers);
  if (req.method === "HEAD") { res.end(); return true; }
  fs.createReadStream(file).on("error", () => {
    if (!res.writableEnded) res.destroy();
  }).pipe(res);
  return true;
}

/* The studio copy's cache-buster version, read from index.html.
   Health/status report it so a phone page left open across a
   self-update can tell it is running stale JS (which still
   orchestrates builds in the phone browser and dies when Safari
   kills the long fetch) and reload itself into the new studio
   instead of failing with "local server unavailable". */
let studioVersionCache = { mtimeMs: 0, version: "" };
function studioVersion(root) {
  const file = path.join(path.resolve(root || STUDIO_ROOT), "index.html");
  try {
    const stat = fs.statSync(file);
    if (studioVersionCache.mtimeMs === stat.mtimeMs)
      return studioVersionCache.version;
    const match = fs.readFileSync(file, "utf8")
      .match(/js\/app\.js\?v=([A-Za-z0-9._-]+)/);
    studioVersionCache = { mtimeMs: stat.mtimeMs,
      version: match ? match[1] : "" };
  } catch (_) {
    studioVersionCache = { mtimeMs: 0, version: "" };
  }
  return studioVersionCache.version;
}

/* ---- stale-studio guard (v13) ----
   The phone is served the studio copy in the folder above
   companion/. If that copy predates the phone remote (no
   js/remote.js / js/mobile.js), the phone got a squeezed
   desktop layout and no pairing screen, while /health still
   said pairingRequired -- a dead end. Detect that copy and
   serve a built-in pairing + update page instead: pair with
   the code from this window, tap update, the self-update
   installs the current studio, and the page reloads into it. */
function studioFreshness(root) {
  const base = path.resolve(root || STUDIO_ROOT);
  const missing = [];
  let index = "";
  try {
    index = fs.readFileSync(path.join(base, "index.html"), "utf8");
  } catch (_) {
    missing.push("index.html");
  }
  if (index) {
    if (!index.includes("js/remote.js")) missing.push("js/remote.js");
    if (!index.includes("js/mobile.js")) missing.push("js/mobile.js");
    if (!/name="viewport"/.test(index)) missing.push("viewport");
  }
  for (const rel of ["js/remote.js", "js/mobile.js", "css/app.css"]) {
    if (!existingFile(path.join(base, ...rel.split("/"))))
      missing.push(rel);
  }
  return { fresh: missing.length === 0, missing };
}

function staleStudioPage() {
  return "<!doctype html><html lang=\"he\" dir=\"rtl\"><head>" +
    "<meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width, " +
    "initial-scale=1, viewport-fit=cover\">" +
    "<title>צימוד למחשב — סטודיו מצגות</title><style>" +
    "*{box-sizing:border-box}body{margin:0;min-height:100dvh;" +
    "display:grid;place-items:center;padding:20px;" +
    "background:#101218;color:#e8eaf2;" +
    "font-family:system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".card{width:min(440px,100%);background:#1a1d29;" +
    "border:1px solid #343952;border-radius:20px;" +
    "padding:28px 24px;text-align:center}" +
    "h1{font-size:24px;margin:0 0 12px}" +
    "p{color:#a7abc0;font-size:16px;line-height:1.7;margin:0 0 16px}" +
    "input{width:100%;min-height:72px;text-align:center;direction:ltr;" +
    "font-size:36px;font-weight:800;letter-spacing:.35em;" +
    "text-indent:.35em;border-radius:14px;background:#101218;" +
    "border:1.5px solid #343952;color:#f0d48a;margin-bottom:14px}" +
    "button{width:100%;min-height:58px;font-size:18px;font-weight:800;" +
    "border:none;border-radius:14px;background:#d4a94e;color:#191204}" +
    "button:disabled{opacity:.55}" +
    ".err{color:#ffb4b4;background:rgba(195,59,46,.14);" +
    "border:1px solid rgba(255,138,138,.45);border-radius:10px;" +
    "padding:10px 14px;font-size:15px}" +
    ".hidden{display:none}</style></head><body><main class=\"card\">" +
    "<h1>צימוד למחשב</h1>" +
    "<p id=\"lead\">קבצי הסטודיו על המחשב ישנים, לכן אין כאן עדיין " +
    "מסך צימוד וממשק טלפון. הקלידו את קוד הצימוד בן 6 הספרות " +
    "מחלון השרת על המחשב, ואז עדכנו את המחשב מכאן. אחרי העדכון " +
    "הסטודיו ייפתח כאן בממשק טלפון מלא.</p>" +
    "<input id=\"code\" inputmode=\"numeric\" autocomplete=\"one-time-code\" " +
    "maxlength=\"6\" placeholder=\"000000\" aria-label=\"קוד צימוד\">" +
    "<p id=\"error\" class=\"err hidden\"></p>" +
    "<button id=\"go\" type=\"button\">צמד למחשב</button>" +
    "<button id=\"update\" type=\"button\" class=\"hidden\">" +
    "עדכן את המחשב עכשיו</button>" +
    "<p id=\"status\"></p></main><script>" +
    "var KEY='presentation-studio-remote-token';" +
    "var code=document.getElementById('code')," +
    "go=document.getElementById('go')," +
    "upd=document.getElementById('update')," +
    "err=document.getElementById('error')," +
    "status=document.getElementById('status')," +
    "lead=document.getElementById('lead');" +
    "function token(){try{return localStorage.getItem(KEY)||''}" +
    "catch(e){return ''}}" +
    "function fail(t){err.textContent=t;err.classList.remove('hidden')}" +
    "function health(){var h={};var t=token();" +
    "if(t)h['x-ps-remote-token']=t;" +
    "return fetch('/health',{headers:h}).then(function(r){return r.json()})}" +
    "function readyToUpdate(){" +
    "code.classList.add('hidden');go.classList.add('hidden');" +
    "err.classList.add('hidden');upd.classList.remove('hidden');" +
    "lead.textContent='הטלפון מצומד למחשב. עכשיו עדכנו את המחשב " +
    "מכאן, והסטודיו החדש ייפתח כאן מעצמו.'}" +
    "health().then(function(h){" +
    "if(h.studioFresh){location.reload();return}" +
    "if(!h.pairingRequired)readyToUpdate();" +
    "}).catch(function(){});" +
    "go.addEventListener('click',function(){" +
    "var c=code.value.replace(/\\D/g,'');" +
    "if(c.length!==6){fail('הקוד הוא 6 ספרות, כמו בחלון השרת על המחשב.');return}" +
    "go.disabled=true;go.textContent='מצמד…';" +
    "fetch('/remote/pair',{method:'POST'," +
    "headers:{'Content-Type':'application/json'}," +
    "body:JSON.stringify({code:c})})" +
    ".then(function(r){return r.json().then(function(d){" +
    "return{ok:r.ok,data:d}})})" +
    ".then(function(out){" +
    "if(out.ok&&out.data.token){" +
    "try{localStorage.setItem(KEY,out.data.token)}catch(e){}" +
    "readyToUpdate();return}" +
    "go.disabled=false;go.textContent='צמד למחשב';" +
    "fail((out.data&&out.data.error)||'הצימוד נכשל. בדקו את הקוד ונסו שוב.');" +
    "}).catch(function(){go.disabled=false;" +
    "go.textContent='צמד למחשב';" +
    "fail('המחשב לא ענה. ודאו שחלון השרת פתוח ושהטלפון על אותה רשת.');});" +
    "});" +
    "code.addEventListener('keydown',function(e){" +
    "if(e.key==='Enter')go.click()});" +
    "upd.addEventListener('click',function(){" +
    "upd.disabled=true;upd.textContent='מעדכן את המחשב…';" +
    "status.textContent='השרת יתאתחל באמצע העדכון, זה צפוי. '+" +
    "'המסך יתעדכן מעצמו כשהסטודיו החדש מוכן.';" +
    "var h={'Content-Type':'application/json'};var t=token();" +
    "if(t)h['x-ps-remote-token']=t;" +
    "fetch('/remote/update',{method:'POST',headers:h,body:'{}'})" +
    ".catch(function(){});" +
    "var tries=0;var timer=setInterval(function(){tries++;" +
    "health().then(function(hh){" +
    "if(hh.studioFresh){clearInterval(timer);location.reload()}" +
    "}).catch(function(){});" +
    "if(tries>80){clearInterval(timer);upd.disabled=false;" +
    "upd.textContent='עדכן את המחשב עכשיו';" +
    "fail('העדכון לוקח יותר מהרגיל. בדקו שהמחשב דולק וחלון השרת פתוח, ורעננו את הדף.');}" +
    "},3000);});" +
    "</script></body></html>";
}

function serveStaleStudioPage(req, res) {
  const html = staleStudioPage();
  res.writeHead(200, Object.assign({
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(html),
    "Cache-Control": "no-store"
  }, corsHeaders(req)));
  if (req.method === "HEAD") { res.end(); return true; }
  res.end(html);
  return true;
}

/* ---- shared deck library ----
   One JSON record per deck under companion/decks/<id>.json:
   {id,title,updatedAt,slideCount,kind,deck}. Computer and phone
   read/write the same records, so a deck built on one shows up on
   the other. Writes are atomic (tmp + rename in the same folder). */
const MAX_DECK_LIST = 20;
function sanitizeDeckId(id) {
  const clean = String(id || "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(clean)) return null;
  if (clean.includes("..")) return null;
  return clean;
}
function deckMetadata(record) {
  return {
    id: record.id,
    title: record.title,
    updatedAt: record.updatedAt,
    slideCount: record.slideCount,
    kind: record.kind
  };
}
function normalizeDeckRecord(id, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (!body.deck || typeof body.deck !== "object") return null;
  const updatedAt = Number(body.updatedAt);
  const slideCount = parseInt(body.slideCount, 10);
  return {
    id,
    title: String(body.title || "").slice(0, 300),
    updatedAt: Number.isFinite(updatedAt) && updatedAt > 0
      ? updatedAt : Date.now(),
    slideCount: Number.isFinite(slideCount) && slideCount >= 0
      ? slideCount : 0,
    kind: String(body.kind || "deck").slice(0, 40),
    deck: body.deck
  };
}
function createDeckStore(dir) {
  function fileFor(id) { return path.join(dir, id + ".json"); }
  function readRecord(id) {
    try {
      const record = JSON.parse(fs.readFileSync(fileFor(id), "utf8"));
      return record && typeof record === "object" ? record : null;
    } catch (_) {
      return null;
    }
  }
  return {
    list() {
      let names;
      try { names = fs.readdirSync(dir); } catch (_) { return []; }
      const records = [];
      for (const name of names) {
        if (!name.endsWith(".json")) continue;
        const id = sanitizeDeckId(name.slice(0, -5));
        if (!id) continue;
        const record = readRecord(id);
        if (record) records.push(deckMetadata(
          Object.assign({}, record, { id })));
      }
      records.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      /* Cap the listing only; older files stay on disk. */
      return records.slice(0, MAX_DECK_LIST);
    },
    get(id) {
      const record = readRecord(id);
      return record ? Object.assign({}, record, { id }) : null;
    },
    put(id, body) {
      const record = normalizeDeckRecord(id, body);
      if (!record) return null;
      fs.mkdirSync(dir, { recursive: true });
      const tmp = fileFor(id) + ".tmp-" + process.pid + "-" +
        crypto.randomBytes(4).toString("hex");
      fs.writeFileSync(tmp, JSON.stringify(record));
      fs.renameSync(tmp, fileFor(id));
      return record;
    },
    remove(id) {
      try { fs.unlinkSync(fileFor(id)); return true; }
      catch (_) { return false; }
    }
  };
}
const deckStore = createDeckStore(path.join(REMOTE_DATA_DIR, "decks"));

/* Who is asking, and what may they see? Loopback: everything, no
   token, as before. Remote with a valid token: the full API.
   Remote without: static files, /remote/pair, and a minimal
   /health that only says pairing is required. */
function requestAccess(req) {
  const remoteAddress = req.socket && req.socket.remoteAddress;
  const loopback = !FORCE_NONLOOPBACK && isLoopbackAddress(remoteAddress);
  const token = req.headers["x-ps-remote-token"];
  const tokenValid = !loopback && tokenStore.verify(
    Array.isArray(token) ? token[0] : token);
  return { loopback, tokenValid, authorized: loopback || tokenValid };
}

function healthForRequest(health, access) {
  if (!access.authorized) {
    return {
      ok: true,
      service: "presentation-studio-companion",
      version: COMPANION_VERSION,
      pairingRequired: true,
      studioVersion: studioVersion(),
      studioFresh: studioFreshness().fresh
    };
  }
  const remote = {
    enabled: REMOTE_ENABLED,
    addresses: REMOTE_ENABLED ? localAddresses() : []
  };
  /* The pairing code goes to loopback and to an already-paired
     phone (access.authorized is checked by the caller path that
     builds this object for /health): the owner away from the
     computer can read the link and code on the phone and pair
     another device. An unpaired remote device never sees it;
     its health stays minimal. */
  if (access.authorized) remote.pairingCode = PAIRING_CODE;
  remote.studioFresh = studioFreshness().fresh;
  return Object.assign({}, health, { remote,
    studioVersion: studioVersion(),
    studioFresh: remote.studioFresh });
}

function existingFile(file) {
  try {
    return !!file && fs.statSync(file).isFile();
  } catch (_) {
    return false;
  }
}

function findInPath(names) {
  const dirs = String(process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existingFile(candidate)) return candidate;
    }
  }
  return "";
}

function findRecursive(root, names, maxDepth) {
  if (!root || maxDepth < 0) return "";
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (_) { return ""; }
  for (const entry of entries) {
    if (entry.isFile() && names.includes(entry.name)) return path.join(root, entry.name);
  }
  if (maxDepth === 0) return "";
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findRecursive(path.join(root, entry.name), names, maxDepth - 1);
    if (found) return found;
  }
  return "";
}

let cachedCodexPath = null;
function findCodex() {
  if (cachedCodexPath !== null) return cachedCodexPath;
  const explicit = process.env.CODEX_PATH || process.env.PRESENTATION_STUDIO_CODEX_PATH || "";
  if (existingFile(explicit)) return (cachedCodexPath = explicit);

  const names = process.platform === "win32"
    ? ["codex.exe", "codex.cmd", "codex.bat", "codex"]
    : ["codex"];
  let found = findInPath(names);

  if (!found && process.platform === "win32") {
    const roots = [
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "OpenAI", "Codex"),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "OpenAI", "Codex"),
      process.env.APPDATA && path.join(process.env.APPDATA, "npm"),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, "OpenAI", "Codex")
    ];
    for (const root of roots) {
      found = findRecursive(root, names, 5);
      if (found) break;
    }
  }
  if (!found) {
    const home = os.homedir();
    const candidates = [
      path.join(home, ".local", "bin", "codex"),
      path.join(home, ".npm-global", "bin", "codex"),
      "/opt/homebrew/bin/codex",
      "/usr/local/bin/codex"
    ];
    found = candidates.find(existingFile) || "";
  }
  cachedCodexPath = found || "";
  return cachedCodexPath;
}

function killTree(child) {
  if (!child || child.killed) return;
  if (process.platform === "win32" && child.pid) {
    try {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        windowsHide: true, stdio: "ignore"
      });
      return;
    } catch (_) { /* fall through */ }
  }
  try { child.kill("SIGTERM"); } catch (_) {}
  setTimeout(() => { try { child.kill("SIGKILL"); } catch (_) {} }, 3000).unref();
}

function runCommand(command, args, options) {
  options = options || {};
  return new Promise((resolve, reject) => {
    let child;
    const isCmd = process.platform === "win32" && /\.(cmd|bat)$/i.test(command);
    try {
      if (isCmd) {
        // Arguments here are fixed flags/paths, never the user prompt:
        // the prompt is delivered on stdin.
        const quote = (s) => '"' + String(s).replace(/"/g, '\\"') + '"';
        child = spawn(process.env.ComSpec || "cmd.exe",
          ["/d", "/s", "/c", quote(command) + " " + args.map(quote).join(" ")],
          { cwd: options.cwd, windowsHide: true, env: process.env });
      } else {
        child = spawn(command, args, {
          cwd: options.cwd, windowsHide: true, env: process.env
        });
      }
    } catch (err) {
      reject(err);
      return;
    }

    let stdout = "", stderr = "", settled = false;
    const timeoutMs = options.timeoutMs || COMMAND_TIMEOUT_MS;
    /* Browser cancel / race loser / tab refresh aborts the fetch;
       kill the Codex child with it. Without this the cancelled
       job kept running for minutes and every later job queued
       behind a zombie nobody was waiting for. */
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killTree(child);
      const err = new Error("הבקשה בוטלה.");
      err.code = "ABORTED";
      err.stdout = stdout;
      err.stderr = stderr;
      reject(err);
    };
    if (options.signal) {
      if (options.signal.aborted) { killTree(child); }
      else options.signal.addEventListener("abort", onAbort, { once: true });
    }
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (options.signal) options.signal.removeEventListener("abort", onAbort);
      killTree(child);
      const err = new Error("הפקודה לא הסתיימה בזמן.");
      err.code = "TIMEOUT";
      err.stdout = stdout;
      err.stderr = stderr;
      reject(err);
    }, timeoutMs);

    child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (options.signal) options.signal.removeEventListener("abort", onAbort);
      err.stdout = stdout;
      err.stderr = stderr;
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (options.signal) options.signal.removeEventListener("abort", onAbort);
      resolve({ code: code == null ? 1 : code, stdout, stderr });
    });

    if (options.signal && options.signal.aborted) { onAbort(); return; }
    if (options.stdin != null) child.stdin.end(options.stdin);
    else child.stdin.end();
  });
}

let healthCache = null;
let healthCacheAt = 0;
let healthRefresh = null;
/* Instant health from disk only: Codex binary presence plus the
   auth file login writes. No CLI spawn, so /health and /ping
   answer in milliseconds even while Codex is busy. */
function quickHealth() {
  if (healthCache) return healthCache;
  const codexPath = findCodex();
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  const loggedIn = existingFile(path.join(codexHome, "auth.json"));
  return {
    ok: true,
    service: "presentation-studio-companion",
    version: COMPANION_VERSION,
    capabilities: { illustrate: true, fastIllustrate: true, plan: true, buildHtml: true, fragmentEdit: true, stagedBuild: true, codexModel: true, cloudflareProxy: true, remote: true, deckSync: true, remoteUpdate: true, devTasks: true, serverBuild: true },
    codex: {
      found: !!codexPath,
      path: codexPath || null,
      version: null,
      loggedIn,
      imageGeneration: null,
      ready: !!codexPath && loggedIn,
      planningReady: !!codexPath && loggedIn,
      message: codexPath
        ? (loggedIn
          ? "Codex מקומי מוכן לתכנון המצגת וליצירת איורים מהמנוי."
          : "Codex מותקן אבל לא מחובר. הריצו פעם אחת: codex login")
        : "Codex CLI לא נמצא במחשב. התקינו אותו או הגדירו CODEX_PATH."
    },
    cloudflareProxy: true,
    queues: typeof codexQueueDepth !== "undefined"
      ? Object.assign({}, codexQueueDepth) : { text: 0, illustration: 0 }
  };
}
/* The full health shells out to the Codex CLI three times
   (version, login, features), each up to 15s on Windows. The
   old /health blocked on that whenever the 30s cache expired,
   with no dedup: concurrent probes each spawned their own CLI
   trio, slowed each other down, and the browser probe timed
   out, so a running server looked dead. Now the probe answers
   instantly from cache/disk and the CLI refresh runs once, in
   the background. */
function refreshHealth() {
  if (!healthRefresh) {
    healthRefresh = codexHealth(true)
      .catch(() => healthCache || quickHealth())
      .then((h) => { healthRefresh = null; return h; });
  }
  return healthRefresh;
}
function fastHealth() {
  const stale = !healthCache || Date.now() - healthCacheAt > 30000;
  if (stale) refreshHealth();
  return quickHealth();
}
/* Parse `codex features list` for image_generation. The old
   regex scanned the whole line for the substrings false /
   disabled / off, so any line merely containing those letters
   (or a description column) read as "disabled" and every
   illustration was blocked before Codex ran. Only the enabled
   column, as a whole token, counts. Returns true / false /
   null (not listed, unknown). */
function parseImageGenerationFeature(text) {
  const lines = String(text || "").split(/\r?\n/);
  for (const line of lines) {
    const tokens = line.trim().split(/\s+/);
    if (tokens[0] !== "image_generation") continue;
    const last = String(tokens[tokens.length - 1] || "").toLowerCase();
    if (last === "true" || last === "enabled" || last === "on") return true;
    if (last === "false" || last === "disabled" || last === "off") return false;
    return null;
  }
  return null;
}
async function codexHealth(force) {
  if (!force && healthCache && Date.now() - healthCacheAt < 300000) {
    if (Date.now() - healthCacheAt > 30000) refreshHealth();
    return healthCache;
  }
  if (!force && healthRefresh) return healthCache || quickHealth();
  const codexPath = findCodex();
  const health = {
    ok: true,
    service: "presentation-studio-companion",
    version: COMPANION_VERSION,
    capabilities: { illustrate: true, fastIllustrate: true, plan: true, buildHtml: true, fragmentEdit: true, stagedBuild: true, codexModel: true, cloudflareProxy: true, remote: true, deckSync: true, remoteUpdate: true, devTasks: true, serverBuild: true },
    codex: {
      found: !!codexPath,
      path: codexPath || null,
      version: null,
      loggedIn: false,
      imageGeneration: null,
      ready: false,
      planningReady: false,
      message: ""
    },
    cloudflareProxy: true
  };
  if (!codexPath) {
    health.codex.message = "Codex CLI לא נמצא במחשב. התקינו אותו או הגדירו CODEX_PATH.";
    healthCache = health; healthCacheAt = Date.now();
    return health;
  }
  try {
    const version = await runCommand(codexPath, ["--version"], { timeoutMs: COMMAND_TIMEOUT_MS });
    health.codex.version = (version.stdout || version.stderr).trim().split(/\r?\n/)[0] || null;
  } catch (_) { /* version is informational */ }

  try {
    const login = await runCommand(codexPath, ["login", "status"], { timeoutMs: COMMAND_TIMEOUT_MS });
    const text = (login.stdout + "\n" + login.stderr).toLowerCase();
    health.codex.loggedIn = login.code === 0 &&
      !/not logged|logged out|no credentials|unauthenticated/.test(text);
  } catch (_) {
    health.codex.loggedIn = false;
  }

  try {
    const features = await runCommand(codexPath, ["features", "list"], { timeoutMs: COMMAND_TIMEOUT_MS });
    health.codex.imageGeneration =
      parseImageGenerationFeature(features.stdout + "\n" + features.stderr);
  } catch (_) { /* older builds may not expose the list */ }

  /* ready keeps its v1 meaning (illustrations) so an older studio
     page keeps working against this companion. planningReady is the
     v2 addition: deck planning needs only a logged-in Codex, not
     image generation. A feature flag that is off in config does
     NOT make Codex unready: --enable image_generation turns it on
     for the illustration run itself. Blocking on the cached flag
     was the pre-emptive failure: Codex never even got to try. */
  health.codex.ready = health.codex.found && health.codex.loggedIn;
  health.codex.planningReady = health.codex.found && health.codex.loggedIn;
  health.codex.message = health.codex.ready
    ? "Codex מקומי מוכן לתכנון המצגת וליצירת איורים מהמנוי."
    : !health.codex.loggedIn
      ? "Codex מותקן אבל לא מחובר. הריצו פעם אחת: codex login"
      : "Codex אינו מוכן. עדכנו את Codex CLI ונסו שוב.";
  healthCache = health; healthCacheAt = Date.now();
  return health;
}

function imageMime(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47)
    return "image/png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    return "image/jpeg";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP")
    return "image/webp";
  return null;
}

function readImageFile(file) {
  try {
    const buffer = fs.readFileSync(file);
    const mime = imageMime(buffer);
    if (!mime || buffer.length < 1024) return null;
    return { buffer, mime };
  } catch (_) {
    return null;
  }
}

function newestImageIn(dir, sinceMs) {
  let best = null;
  function walk(current, depth) {
    if (depth < 0) return;
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch (_) { return; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full, depth - 1);
      else if (/\.(png|jpe?g|webp)$/i.test(entry.name)) {
        try {
          const stat = fs.statSync(full);
          /* No grace window: an image from a previous job
             (the realistic heart generated seconds before a
             plasticine request) must never be harvested as
             this run's result. */
          if (stat.mtimeMs >= sinceMs && (!best || stat.mtimeMs > best.mtimeMs))
            best = { file: full, mtimeMs: stat.mtimeMs };
        } catch (_) {}
      }
    }
  }
  walk(dir, 3);
  return best ? readImageFile(best.file) : null;
}

function extractBase64ImageFromRollout(sessionId) {
  if (!sessionId) return null;
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  const sessionsRoot = path.join(codexHome, "sessions");
  let rollout = null;
  function walk(dir, depth) {
    if (rollout || depth < 0) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, depth - 1);
      else if (entry.name.includes(sessionId) && entry.name.endsWith(".jsonl")) rollout = full;
      if (rollout) return;
    }
  }
  walk(sessionsRoot, 5);
  if (!rollout) return null;

  let text;
  try { text = fs.readFileSync(rollout, "utf8"); } catch (_) { return null; }
  const candidates = [];
  const re = /"result"\s*:\s*"([A-Za-z0-9+/=]{20000,})"/g;
  let match;
  while ((match = re.exec(text)) !== null) candidates.push(match[1]);
  candidates.sort((a, b) => b.length - a.length);
  for (const candidate of candidates) {
    try {
      const buffer = Buffer.from(candidate, "base64");
      const mime = imageMime(buffer);
      if (mime && buffer.length >= 1024) return { buffer, mime };
    } catch (_) {}
  }
  return null;
}

function harvestCodexImage(workDir, outputText, startedAt) {
  for (const name of ["result.png", "result.jpg", "result.jpeg", "result.webp",
                      "illustration.png", "illustration.jpg", "illustration.webp"]) {
    const image = readImageFile(path.join(workDir, name));
    if (image) return image;
  }
  const inWorkDir = newestImageIn(workDir, startedAt);
  if (inWorkDir) return inWorkDir;

  /* The model sometimes reports the generated file's absolute
     path instead of copying it into the work dir. That path is
     a real image the run produced; harvest it rather than
     declaring NO_IMAGE and falling back to a free provider. */
  const pathMatches = String(outputText || "")
    .match(/(?:[A-Za-z]:\\|\/)[^\s"'<>]+\.(?:png|jpe?g|webp)/gi) || [];
  for (const candidate of pathMatches) {
    const image = readImageFile(candidate.replace(/[),.;]+$/, ""));
    if (image) return image;
  }

  const sessionMatch = String(outputText || "").match(/session id:\s*([0-9a-f-]{36})/i);
  const sessionId = sessionMatch ? sessionMatch[1] : "";
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  if (sessionId) {
    const generated = newestImageIn(path.join(codexHome, "generated_images", sessionId), startedAt);
    if (generated) return generated;
    const fromRollout = extractBase64ImageFromRollout(sessionId);
    if (fromRollout) return fromRollout;
  }
  /* No global generated_images scan: without a session id it
     can harvest another job's image (a previous realistic
     heart returned for a plasticine request). Work dir,
     reported path and this session's folder are the only
     sources; anything else is an honest no-image retry. */
  return null;
}

function classifyCodexFailure(text, code) {
  const lower = String(text || "").toLowerCase();
  if (/not logged|logged out|login required|unauthenticated|401|403/.test(lower))
    return { status: 503, code: "CODEX_NOT_LOGGED_IN",
      message: "Codex לא מחובר למנוי. הריצו פעם אחת במחשב: codex login" };
  /* Narrow on purpose: the full exec output echoes the brief
     ("image generation tool... do not say you cannot") and tool
     chatter, so any co-occurrence of "image generation" with
     "not available" anywhere used to classify a transient
     no-image run as a permanent missing feature. Only an
     explicit statement that the feature itself is off counts. */
  if (/unknown feature[:\s]+image_generation/.test(lower) ||
      /image[_ ]generation( tool)? (is )?(disabled|not available|unavailable|unsupported|turned off)/.test(lower))
    return { status: 503, code: "CODEX_IMAGE_GENERATION_UNAVAILABLE",
      message: "יצירת תמונות אינה זמינה ב־Codex CLI המותקן. עדכנו את Codex ונסו שוב." };
  if (/rate limit|quota|usage limit|too many requests|429/.test(lower))
    return { status: 429, code: "CODEX_QUOTA",
      message: "מכסת Codex במנוי נגמרה או הוגבלה זמנית." };
  return { status: 502, code: "CODEX_FAILED",
    message: "Codex לא הצליח ליצור את האיור" + (code != null ? " (קוד יציאה " + code + ")" : "") + "." };
}

async function generateWithCodex(prompt, opts) {
  opts = opts || {};
  /* Non-blocking health: disk state (binary + auth file) is
     enough to start; the full CLI refresh runs in the
     background. Nothing here blocks on a cached verdict: a
     feature flag that is off in config is turned on for this
     run with --enable image_generation, and a run that ends
     without an image is retried once with the flag forced and
     slightly higher effort. Blocking on the cached flag was
     the pre-emptive failure the user kept hitting: Codex
     "failed" before it ever ran, and a pale free fallback
     took its place. */
  const health = fastHealth();
  if (!health.codex.found) {
    const err = new Error(health.codex.message);
    err.status = 503; err.code = "CODEX_NOT_FOUND";
    throw err;
  }
  if (!health.codex.loggedIn) {
    const err = new Error(health.codex.message);
    err.status = 503; err.code = "CODEX_NOT_LOGGED_IN";
    throw err;
  }
  if (opts.signal && opts.signal.aborted) {
    const err = new Error("הבקשה בוטלה.");
    err.code = "ABORTED";
    throw err;
  }

  const codexPath = health.codex.path;
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "presentation-studio-codex-"));
  const startedAt = Date.now();
  const timeoutMs = Math.max(15000, Math.min(180000,
    Number(opts.timeoutMs) || ILLUSTRATE_TIMEOUT_MS));
  const deadline = startedAt + timeoutMs;
  /* One image, minimal agent work around it: exactly one
     1024x576 medium-quality image, one copy command, no
     inspection, reply DONE. The retry instruction is firmer
     about actually calling the tool, because the common
     no-image failure is the model answering in text (or
     drawing in code) instead of generating. */
  function instructionFor(attempt) {
    const lines = [
      attempt === 0
        ? "Use the built-in image generation tool exactly once. Do not say you cannot create images."
        : "Your first action MUST be one call to the built-in image generation tool. Do not answer in text, do not draw with SVG or code, do not say image generation is unavailable: it is enabled for this run.",
      "Generate ONE 1024x576 landscape image, medium quality, fast.",
      "Brief fidelity is absolute: pass the brief to the image tool complete and unchanged in meaning. The user's requested material/style/subject/details dominate; never substitute a realistic or photographic rendering for a requested material (plasticine, Lego, watercolor...), and never drop or soften any detail the brief asks for.",
      "Vivid saturated colours and strong contrast within the brief's exact material/style. Never pale or washed out, and never more realistic than the brief asks for.",
      "No text, letters, numbers, signs, logos or watermark in the image.",
      "Background rule from the brief is strict: if it names an exact background colour, fill the ENTIRE background with that one flat solid colour edge to edge; if it asks for no background, isolate the subject on transparency or that exact flat colour. Never a white or foreign rectangle, gradient, vignette or backdrop the brief did not ask for.",
      "Brief: " + prompt,
      "Then copy the generated image file to ./result.png with one shell command. If the copy fails, reply with the generated file's full path instead.",
      "Do not inspect the image, do not regenerate, do not run any other command.",
      "Reply with only: DONE"
    ];
    return lines.join("\n");
  }
  function argsFor(attempt, enable) {
    const args = [
      "exec",
      "--skip-git-repo-check",
      "--sandbox", "workspace-write",
      "--cd", workDir,
      "-c", "project_doc_max_bytes=0",
      "-c", 'model_reasoning_effort="' + (attempt === 0 ? "minimal" : "low") + '"',
      "-c", 'model_verbosity="low"',
      "-o", path.join(workDir, "last-message.txt")
    ];
    if (enable) args.push("--enable", "image_generation");
    args.push("-");
    return args;
  }
  /* Only failures a changed second attempt can fix are retried:
     no image returned, feature reported off, generic failure.
     Quota, login, missing binary, abort and timeout are final:
     retrying them only burns the user's time. */
  const RETRYABLE = {
    CODEX_NO_IMAGE: true,
    CODEX_IMAGE_GENERATION_UNAVAILABLE: true,
    CODEX_FAILED: true
  };

  try {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadline - Date.now();
      if (attempt > 0 && remaining < 15000) break;
      /* Pass --enable whenever health does not already confirm
         the feature, and always on the retry. An unknown-flag
         failure exits before any generation, so rerunning
         without the flag never double-generates. */
      const enable = attempt > 0 || health.codex.imageGeneration !== true;
      let result = await runCommand(codexPath, argsFor(attempt, enable),
        { cwd: workDir, stdin: instructionFor(attempt),
          timeoutMs: Math.max(10000, remaining), signal: opts.signal });
      let combined = result.stdout + "\n" + result.stderr;
      if (result.code !== 0 && enable &&
          /unknown (argument|flag|feature)|unexpected argument/i.test(combined) &&
          /--enable|image_generation/.test(combined)) {
        result = await runCommand(codexPath, argsFor(attempt, false),
          { cwd: workDir, stdin: instructionFor(attempt),
            timeoutMs: Math.max(10000, deadline - Date.now()),
            signal: opts.signal });
        combined = result.stdout + "\n" + result.stderr;
      }
      /* The -o last-message file carries the model's final text,
         which is where a reported image path or a refusal
         lives; stdout alone does not always include it. */
      try {
        combined += "\n" + fs.readFileSync(
          path.join(workDir, "last-message.txt"), "utf8");
      } catch (_) { /* no last message written */ }

      const image = harvestCodexImage(workDir, combined, startedAt);
      if (image) {
        console.log("illustrate: Codex image in " +
          Math.round((Date.now() - startedAt) / 1000) + "s" +
          (attempt ? " (attempt " + (attempt + 1) + ")" : "") + ", " +
          Math.round(image.buffer.length / 1024) + "KB");
        return image;
      }

      const failure = classifyCodexFailure(combined, result.code);
      const err = new Error(result.code === 0
        ? "Codex סיים בלי להחזיר קובץ תמונה."
        : failure.message);
      err.status = result.code === 0 ? 502 : failure.status;
      err.code = result.code === 0 ? "CODEX_NO_IMAGE" : failure.code;
      lastErr = err;
      if (!RETRYABLE[err.code] || attempt === 1) throw err;
      console.log("illustrate: Codex attempt 1 failed (" + err.code +
        "), retrying once with image_generation forced on");
    }
    throw lastErr;
  } catch (err) {
    if (err && err.code === "TIMEOUT") {
      const timeout = new Error("יצירת האיור ב־Codex לקחה יותר מ־" +
        Math.round(timeoutMs / 1000) + " שניות ועצרה.");
      timeout.status = 504;
      timeout.code = "CODEX_TIMEOUT";
      throw timeout;
    }
    if (err && err.code === "ENOENT") {
      cachedCodexPath = "";
      healthCache = null;
      const missing = new Error("Codex CLI לא נמצא במחשב. התקינו אותו או הגדירו CODEX_PATH.");
      missing.status = 503;
      missing.code = "CODEX_NOT_FOUND";
      throw missing;
    }
    throw err;
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
}

/* ---- deck planning through local Codex (companion v2) ----
   The studio sends one planning prompt (story arc, free-hand
   styleBrief, per-slide composition + visualPlan, content) and
   Codex returns the whole structured outline as JSON. The studio
   only mediates: it renders what Codex planned. A fields-only body
   is also accepted, for tools that do not build their own prompt. */
function extractPlanJson(text) {
  const cleaned = String(text || "").replace(/```(?:json)?/g, "").trim();
  if (!cleaned) return null;
  try { return JSON.parse(cleaned); } catch (_) { /* fall through */ }
  const start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (_) {}
  }
  return null;
}

/* Model/effort selection from the studio settings. An absent
   model means the studio default (GPT-6.3 Astra); an explicitly
   empty model means "use this computer's Codex default" and no
   -m flag is passed. Anything that is not a plain model id is
   rejected instead of reaching the CLI. */
function normalizeCodexModel(body) {
  if (!body || !Object.prototype.hasOwnProperty.call(body, "model") ||
      body.model === undefined || body.model === null)
    return process.env.PRESENTATION_STUDIO_CODEX_MODEL ||
      DEFAULT_CODEX_MODEL;
  const model = String(body.model).trim();
  if (!model) return "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(model)) {
    const err = new Error("שם מודל Codex אינו תקין.");
    err.status = 400; err.code = "CODEX_BAD_MODEL";
    throw err;
  }
  return model;
}
function normalizeCodexEffort(body, fallback) {
  const effort = String((body && body.effort) || "").trim().toLowerCase();
  if (CODEX_EFFORTS.has(effort)) return effort;
  const env = String(fallback || "").trim().toLowerCase();
  return CODEX_EFFORTS.has(env) ? env : "high";
}
function codexExecArgs(body, effort, workDir, lastMessage) {
  const args = [
    "exec",
    "--skip-git-repo-check",
    "--sandbox", "read-only",
    "--cd", workDir,
    "-c", "project_doc_max_bytes=0"
  ];
  const model = normalizeCodexModel(body);
  if (model) args.push("-m", model);
  args.push(
    "-c", 'model_reasoning_effort="' + effort + '"',
    "-o", lastMessage,
    "-"
  );
  return args;
}

function buildPlanPromptFromFields(body) {
  const slideCount = Math.max(4, Math.min(40, parseInt(body.slideCount, 10) || 12));
  const contentCount = Math.max(1, slideCount - 2);
  const lines = [
    "You are the art director and storyteller for a presentation. Plan the WHOLE deck yourself: narrative arc, visual identity, per-slide composition, visual story and content. The rendering system only mediates your plan.",
    "User request: \"" + String(body.request || "").trim() + "\"",
    body.audience ? "Audience: " + String(body.audience).trim() : "",
    "Exactly " + slideCount + " slides total: a cover, " + contentCount +
      " content slides in the slides array, and a closing (closingHeading/closingText).",
    "Write in the language of the request. Headlines are claims, not generic labels. Concrete examples, varied bullet lengths, no emoji, no rule-of-three everywhere, no empty importance claims.",
    "Professional terms in the form the field actually uses, never a literal translation: if the accepted term is English, write it in English; if there is an established Hebrew term, write Hebrew with the English in parentheses, e.g. רשתית (retina); if the Hebrew translation is rare or not immediately understood, never leave it alone, e.g. קנים (rods) ומדוכים (cones), not מדוכים וקנים without rods/cones. Same rule in headings, bullets, labels and speaker notes: full clear form at first mention, then the accepted short form consistently.",
    "Invent a free-hand styleBrief for this specific deck (name, concept, palette with hex colours you invent, typography, material, composition, illustrationStyle, motif, avoid). Do not copy a stock dark-navy-and-gold look; the identity must grow out of the topic.",
    "Vary the composition from slide to slide so no two adjacent slides look alike. Each content slide gets composition one of: bleed (huge illustration to the slide edge, headline beside it), poster (giant headline over a large illustration and colour rail), split (large illustration one side, text the other), stage (wide visual stage with a step rail). Use at least three different compositions across the deck, never the same one twice in a row. The illustration is large and dominant on every slide, never a small picture centred in empty space.",
    "Every content slide also gets a visualPlan that explains the idea by itself: {type: layered-build|annotated-diagram|exploded-view|process-flow|comparison|data-story|hero-image, baseScene: one single complete scene in English, whole subject inside the frame with empty margins, same camera and background across steps, never a grid or collage, no text of any size in the image, steps: [{title, caption, scene, labels: [{text, x, y, side}]}]} with 2-4 steps, each adding one component, labels at exact x/y fractions on the part itself. A label and the part it describes appear together in the same step: put a label only in the step where its part is added or already visible, never in an earlier step pointing at empty space while the part arrives later. If the whole scene is visible from the start, labels may reveal one by one, but only onto parts already visible.",
    "Slide kinds: mostly bullets, section to open a chapter, stat for a striking number, quote, twoCol for comparison, chart only with real numbers. No two adjacent slides share a kind. Each slide: heading, bullets (2-5, varied lengths), notes (2-3 speaker sentences), illustrationPrompt (one concrete scene in English, literally what the slide is about), icon, imageQuery (2-4 English words), composition, visualPlan.",
    "Return ONLY valid JSON: {\"title\":\"...\",\"subtitle\":\"...\",\"styleBrief\":{...},\"visualStyle\":\"same as illustrationStyle\",\"slides\":[...exactly " + contentCount + " content slides...],\"closingHeading\":\"...\",\"closingText\":\"...\"}"
  ];
  return lines.filter(Boolean).join("\n");
}

async function planWithCodex(body, opts) {
  opts = opts || {};
  const health = await codexHealth(false);
  if (!health.codex.found) {
    const err = new Error(health.codex.message);
    err.status = 503; err.code = "CODEX_NOT_FOUND";
    throw err;
  }
  if (!health.codex.loggedIn) {
    const err = new Error(health.codex.message);
    err.status = 503; err.code = "CODEX_NOT_LOGGED_IN";
    throw err;
  }
  let prompt = String(body.prompt || "").trim();
  if (!prompt) {
    if (!String(body.request || "").trim()) {
      const err = new Error("חסרה בקשת תכנון למצגת.");
      err.status = 400; err.code = "NO_PLAN_REQUEST";
      throw err;
    }
    prompt = buildPlanPromptFromFields(body);
  }
  if (prompt.length > MAX_PLAN_PROMPT_CHARS) {
    const err = new Error("בקשת התכנון ארוכה מדי.");
    err.status = 400; err.code = "PLAN_PROMPT_TOO_LONG";
    throw err;
  }
  const instruction = [
    "Plan a complete presentation and return ONLY the JSON object the brief asks for.",
    "Do not create or edit files. Do not use image generation. Do not wrap the JSON in Markdown fences or add any explanation before or after it.",
    "",
    prompt
  ].join("\n");

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "presentation-studio-plan-"));
  const lastMessage = path.join(workDir, "last-message.txt");
  try {
    const effort = normalizeCodexEffort(body,
      process.env.PRESENTATION_STUDIO_PLAN_EFFORT || "high");
    const result = await runCommand(health.codex.path,
      codexExecArgs(body, effort, workDir, lastMessage),
      { cwd: workDir, stdin: instruction, timeoutMs: PLAN_TIMEOUT_MS,
        signal: opts.signal });
    const combined = result.stdout + "\n" + result.stderr;
    let lastText = "";
    try { lastText = fs.readFileSync(lastMessage, "utf8"); } catch (_) {}
    const data = extractPlanJson(lastText) || extractPlanJson(result.stdout);
    if (data && typeof data === "object") return data;
    if (result.code !== 0) {
      const failure = classifyCodexFailure(combined, result.code);
      const err = new Error(failure.code === "CODEX_FAILED"
        ? "Codex לא הצליח לתכנן את המצגת" +
          (result.code != null ? " (קוד יציאה " + result.code + ")" : "") + "."
        : failure.message);
      err.status = failure.status;
      err.code = failure.code;
      throw err;
    }
    const err = new Error("Codex החזיר תכנון שאינו JSON תקין. אפשר לנסות שוב, או לתכנן ב־Gemini.");
    err.status = 502; err.code = "CODEX_BAD_PLAN";
    throw err;
  } catch (err) {
    if (err && err.code === "TIMEOUT") {
      const salvaged = salvagePlanJson(err, lastMessage);
      if (salvaged) return salvaged;
      const timeout = new Error("תכנון המצגת ב־Codex לקח יותר מדי זמן ועצר.");
      timeout.status = 504;
      timeout.code = "CODEX_TIMEOUT";
      throw timeout;
    }
    if (err && err.code === "ENOENT") {
      cachedCodexPath = "";
      healthCache = null;
      const missing = new Error("Codex CLI לא נמצא במחשב. התקינו אותו או הגדירו CODEX_PATH.");
      missing.status = 503;
      missing.code = "CODEX_NOT_FOUND";
      throw missing;
    }
    throw err;
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
}


/* ---- one thinking stage of the staged build (v10) ----
   Stages 1-3 (learn the material, plot the narrative, think
   through the design) are separate Codex runs whose written
   output the studio feeds into the next stage. Stage 4 is the
   HTML design through /build-html. Quality controls are not a
   stage and run afterwards in the studio. */
async function thinkWithCodex(body, opts) {
  opts = opts || {};
  const health = await codexHealth(false);
  if (!health.codex.found) {
    const err = new Error(health.codex.message);
    err.status = 503; err.code = "CODEX_NOT_FOUND";
    throw err;
  }
  if (!health.codex.loggedIn) {
    const err = new Error(health.codex.message);
    err.status = 503; err.code = "CODEX_NOT_LOGGED_IN";
    throw err;
  }
  const prompt = String(body.prompt || "").trim();
  if (!prompt) {
    const err = new Error("חסרה בקשת שלב חשיבה לבניית המצגת.");
    err.status = 400; err.code = "NO_STAGE_REQUEST";
    throw err;
  }
  if (prompt.length > MAX_BUILD_PROMPT_CHARS) {
    const err = new Error("בקשת שלב החשיבה ארוכה מדי.");
    err.status = 400; err.code = "STAGE_PROMPT_TOO_LONG";
    throw err;
  }
  const instruction = [
    "Complete exactly this one thinking stage of building a presentation, and return ONLY the stage output the brief asks for.",
    "Do not create or edit files. Do not use image generation. Do not return HTML unless the brief explicitly asks for it. No Markdown fences around the whole answer and no explanation before or after it.",
    "",
    prompt
  ].join("\n");
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "presentation-studio-stage-"));
  const lastMessage = path.join(workDir, "last-message.txt");
  try {
    const effort = normalizeCodexEffort(body,
      process.env.PRESENTATION_STUDIO_STAGE_EFFORT || "high");
    const result = await runCommand(health.codex.path,
      codexExecArgs(body, effort, workDir, lastMessage),
      { cwd: workDir, stdin: instruction, timeoutMs: PLAN_TIMEOUT_MS,
        signal: opts.signal });
    const combined = result.stdout + "\n" + result.stderr;
    let lastText = "";
    try { lastText = fs.readFileSync(lastMessage, "utf8"); } catch (_) {}
    const text = String(lastText || result.stdout || "").trim();
    if (text.length >= 80 && result.code === 0) return text;
    if (result.code !== 0) {
      const failure = classifyCodexFailure(combined, result.code);
      const err = new Error(failure.code === "CODEX_FAILED"
        ? "Codex לא השלים את שלב החשיבה" +
          (result.code != null ? " (קוד יציאה " + result.code + ")" : "") + "."
        : failure.message);
      err.status = failure.status;
      err.code = failure.code;
      throw err;
    }
    const err = new Error("Codex החזיר שלב חשיבה קצר מדי. אפשר לנסות שוב, או לבנות ב־Gemini.");
    err.status = 502; err.code = "CODEX_BAD_STAGE";
    throw err;
  } catch (err) {
    if (err && err.code === "TIMEOUT") {
      const salvaged = salvageStageText(err, lastMessage);
      if (salvaged) return salvaged;
      const timeout = new Error("שלב החשיבה בבניית המצגת ב־Codex לקח יותר מדי זמן ועצר.");
      timeout.status = 504;
      timeout.code = "CODEX_TIMEOUT";
      throw timeout;
    }
    if (err && err.code === "ENOENT") {
      cachedCodexPath = "";
      healthCache = null;
      const missing = new Error("Codex CLI לא נמצא במחשב. התקינו אותו או הגדירו CODEX_PATH.");
      missing.status = 503;
      missing.code = "CODEX_NOT_FOUND";
      throw missing;
    }
    throw err;
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
}

/* ---- from-scratch HTML building through local Codex (v3) ----
   Codex writes the WHOLE deck as one standalone HTML document:
   design, layout, animation and staged reveal, no studio
   templates. The studio only mediates: sanitize, exact slide
   count, review, illustration placeholders, present, save, export.
   A fields-only body is also accepted. */
function extractHtmlDocument(text) {
  const cleaned = String(text || "").replace(/```(?:html)?/gi, "").trim();
  const start = cleaned.search(/<!doctype html|<html[\s>]/i);
  if (start < 0) return "";
  let html = cleaned.slice(start);
  const end = html.toLowerCase().lastIndexOf("</html>");
  if (end >= 0) html = html.slice(0, end + 7);
  return html.trim();
}

/* Scoped AI edit: the studio sends one element (or one slide)
   and expects only that fragment back. Forcing a full document
   here made a one-element change re-emit the whole deck and
   take minutes. Fragment mode returns the fragment as-is; the
   studio validates and splices it byte-for-byte. */
function extractHtmlFragment(text) {
  const cleaned = String(text || "").replace(/```(?:html)?/gi, "").trim();
  const doc = extractHtmlDocument(cleaned);
  if (doc) return doc; /* studio lifts the addressed fragment out */
  const start = cleaned.search(/<[a-zA-Z][\w:-]*(?:\s|>|\/>)/);
  if (start < 0) return "";
  return cleaned.slice(start).trim();
}

/* On timeout the Codex child is killed, but its stdout or the
   last-message file may already hold a complete usable answer
   (the model finished writing, the process just had not exited
   cleanly). Salvage it instead of discarding minutes of work. */
function salvageStageText(err, lastMessage) {
  let lastText = "";
  try { lastText = fs.readFileSync(lastMessage, "utf8"); } catch (_) {}
  const text = String(lastText || (err && err.stdout) || "").trim();
  return text.length >= 80 ? text : "";
}
function salvageBuildHtml(err, lastMessage, mode) {
  let lastText = "";
  try { lastText = fs.readFileSync(lastMessage, "utf8"); } catch (_) {}
  const html = mode === "document"
    ? (extractHtmlDocument(lastText) ||
       extractHtmlDocument(err && err.stdout))
    : (extractHtmlFragment(lastText) ||
       extractHtmlFragment(err && err.stdout));
  return html && html.length > (mode === "document" ? 200 : 10)
    ? html : "";
}
function salvagePlanJson(err, lastMessage) {
  let lastText = "";
  try { lastText = fs.readFileSync(lastMessage, "utf8"); } catch (_) {}
  const data = extractPlanJson(lastText) ||
    extractPlanJson(err && err.stdout);
  return data && typeof data === "object" ? data : null;
}

function buildHtmlPromptFromFields(body) {
  const slideCount = Math.max(4, Math.min(40, parseInt(body.slideCount, 10) || 12));
  const lines = [
    "Build a complete presentation from scratch as ONE standalone HTML document. There is no template and no design system: invent the visual world, structure, typography, colours, animation and staged reveal yourself, out of the topic.",
    "User request: \"" + String(body.request || "").trim() + "\"",
    body.audience ? "Audience: " + String(body.audience).trim() : "",
    "Exactly " + slideCount + " slides. Write in the language of the request (Hebrew: lang=\"he\" dir=\"rtl\").",
    "You have absolute creative freedom in the route: no prescribed template, structure, style, medium, material, composition, typography, motion language or way of teaching the material. Every example or direction in this brief is a starting point for judgement, never a recipe, checklist or limit on imagination. If another route gives a better, more original and clearer deck, take it even if it breaks a design convention or the usual shape of a presentation. The expectation is a high-level, original, as-perfect-as-possible deck: every decision of content, structure, visual, motion and pace serves this audience's understanding and experience of this topic, one complete work born for this exact moment. The only boundaries are the user's explicit request, truth and sources, readability and accessibility, the exact slide count, and the technical contract that lets the deck present, edit and export. Within those, your creative judgement is the authority. Any tool, a background behind words, a panel, a gradient, giant letters, a chip label, is legitimate when it is born from this specific deck. A solution repeated unchanged in every deck, whatever the topic, is the sign the freedom went unused.",
    "One visual language for the whole deck, invented for this topic before coding: one medium and material, an exact palette, one light and shadow direction, one finish level, a recurring motif or character, one label treatment. Compositions change slide to slide, the language stays the same, so the deck reads as one work and not slides from different sources. SVG diagrams are drawn in the same medium, line, shading, texture and palette as generated images, at the same finish. The medium itself is free, plasticine, watercolour, technical drawing, paper collage, documentary photography, realistic render; when the image is the evidence itself, a clinical finding that must be seen as it is, photography can be the language of the whole deck, with diagrams and labels integrated into it instead of a second language landing mid-deck.",
    "The visual explains the content itself: layered diagrams built part by part, cutaways with labels on the parts, processes that advance over time with intermediate stages. Labels sit on the parts they describe, at least 16px, body text at least 18px, readable easily on whatever is behind it, nothing overflowing, overlapping or hidden behind an illustration.",
    "A label and the part or image it describes appear together, in exactly the same reveal step: label, leader line and anchor dot enter with the part itself, same data-step, same moment, no transition-delay separating them. Never a label pointing at empty space with the part arriving in a later step. If the whole image is visible from the start, labels may reveal one by one, but only onto parts already visible; a part that enters or moves inside a mechanism gets its label together with it, moving with it.",
    "Professional terms in the form the field actually uses, never a literal translation: if the accepted term is English, write it in English; if there is an established Hebrew term, write Hebrew with the English in parentheses, e.g. רשתית (retina); if the Hebrew translation is rare or not immediately understood, never leave it alone, e.g. קנים (rods) ומדוכים (cones), not מדוכים וקנים without rods/cones. Same rule in headings, body text, labels and speaker notes: full clear form at first mention or in the label that introduces it, then the accepted short form consistently, without parentheses on every repetition.",
    "Original explanatory animation, not entrance decoration: invent two or three signature animations from this subject's material, mechanism or data, for example a structure opening into layers, a path drawing while a particle travels it, a cutaway zooming to a detail and back, a chart growing to its real values, two states morphing or wiping into each other, one object travelling between slides and changing role, or a material folding, melting or crystallising as the idea changes. These are directions to think from, not a menu to copy. Every animation must teach cause and effect, change over time, flow, accumulation, scale, decomposition or comparison; if the audience learns nothing from the motion that the still frame did not teach, remove it. Fade and slide-up entrances are transitions only, never the deck's explanatory animation, and the same entrance must not repeat on every slide. Build motion from what the document already has: layered named SVG components, @keyframes with intermediate stops, transform, clip-path, mask, stroke-dashoffset, offset-path, colour and shape transitions, charts filling to value, and one step triggering a whole motion story. Labels move with their part or arrive when it lands. Motion stays faithful to direction, order, proportions and data.",
    "Staged reveal: every slide opens complete. Elements with class=\"step\" and data-step=\"1\",\"2\",... are revealed on click/arrow before moving to the next slide only when the order itself teaches, a mechanism or structure building part by part with labels. Lists, tables and domain conclusions are visible from the opening for comparison; at most one small final reveal on an ordinary slide.",
    "Technical contract: one complete HTML document, all CSS in one <style>, all JS in one <script> at the end of body, no external files except Google Fonts. Each slide is exactly one <section class=\"slide\" data-slide>, " + slideCount + " of them, no nested sections, each 1280x720 and scaled to screen by the document itself. Navigation: arrows, space, click, touch; forward reveals the next step first. Expose window.__PS_GOTO__(i) to jump to slide i in its initial state, postMessage({type:'ps-slide',index:i},'*') on every slide change, start from window.__PS_START__ if set. No fetch, no forms, no iframes, no external links, no onclick attributes, addEventListener only.",
    "Visuals: diagrams as inline SVG with labels in the deck language on the parts, drawn in the deck's one visual language. Where a generated illustration helps, put <img data-illustration=\"STYLE ANCHOR: <the identical anchor phrase in every placeholder: medium, material, palette, light, finish> | <the specific scene in English, no text in the image>\" alt=\"...\"> with no src; the studio generates and embeds it. The anchor is word-for-word identical in every placeholder, only the scene changes, because each image is generated independently and the anchor is what brings them back from the same hand. An illustration can be background, atmosphere or the central subject itself, as the slide asks.",
    "Speaker notes of 2-3 sentences per slide inside <aside class=\"notes\">, hidden while presenting. <title> with the deck name.",
    "Before returning, check yourself: exactly " + slideCount + " section.slide elements, no text under 16px, no overlaps, every label on the part it describes and appearing together with it in the same step, never pointing at empty space, every professional term in its accepted form, English when that is the accepted term, Hebrew with English in parentheses when the Hebrew is established, no rare Hebrew translation left alone, every visual in the same language at the same finish, every illustration placeholder opening with the identical STYLE ANCHOR, and nothing in the deck that could move unchanged into a deck on another topic.",
    "Return ONLY the HTML document, no explanations, no Markdown fences."
  ];
  return lines.filter(Boolean).join("\n");
}

async function buildHtmlWithCodex(body, opts) {
  opts = opts || {};
  const health = await codexHealth(false);
  if (!health.codex.found) {
    const err = new Error(health.codex.message);
    err.status = 503; err.code = "CODEX_NOT_FOUND";
    throw err;
  }
  if (!health.codex.loggedIn) {
    const err = new Error(health.codex.message);
    err.status = 503; err.code = "CODEX_NOT_LOGGED_IN";
    throw err;
  }
  let prompt = String(body.prompt || "").trim();
  if (!prompt) {
    if (!String(body.request || "").trim()) {
      const err = new Error("חסרה בקשת בנייה למצגת.");
      err.status = 400; err.code = "NO_BUILD_REQUEST";
      throw err;
    }
    prompt = buildHtmlPromptFromFields(body);
  }
  if (prompt.length > MAX_BUILD_PROMPT_CHARS) {
    const err = new Error("בקשת הבנייה ארוכה מדי.");
    err.status = 400; err.code = "BUILD_PROMPT_TOO_LONG";
    throw err;
  }
  const mode = ["element", "slide"].includes(body.mode)
    ? body.mode : "document";
  const effort = normalizeCodexEffort(body,
    process.env.PRESENTATION_STUDIO_BUILD_EFFORT ||
      (mode === "document" ? "high" : "medium"));
  const instruction = mode === "document" ? [
    "Build a complete presentation as one standalone HTML document, exactly as the brief asks.",
    "Do not create or edit files. Do not use image generation; illustration placeholders and inline SVG only.",
    "Realistic or photographic replacement: NEVER hand-draw a detailed SVG. Return only an <img data-illustration=\"specific scene in English, no text in the image\" alt=\"...\"> placeholder with the original class and size; the studio fills it through its illustration chain. Keep every scoped edit as short as possible.",
    "Return ONLY the HTML document, from <!DOCTYPE html> to </html>, with no Markdown fences and no explanation before or after it.",
    "",
    prompt
  ].join("\n") : [
    "Apply the scoped edit in the brief exactly as asked. Change only what the brief asks; nothing else.",
    "Do not create or edit files. Do not use image generation; illustration placeholders and inline SVG only.",
    "Realistic or photographic replacement: NEVER hand-draw a detailed SVG. Return only an <img data-illustration=\"specific scene in English, no text in the image\" alt=\"...\"> placeholder with the original class and size; the studio fills it through its illustration chain. Keep every scoped edit as short as possible.",
    mode === "element"
      ? "Return ONLY the one replacement element (optionally preceded by one scoped <style>), with no HTML document, no section.slide, no Markdown fences and no explanation before or after it."
      : "Return ONLY the one replacement <section class=\"slide\" data-slide>...</section>, with no HTML document, no other slides, no Markdown fences and no explanation before or after it.",
    "",
    prompt
  ].join("\n");

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "presentation-studio-build-"));
  const lastMessage = path.join(workDir, "last-message.txt");
  try {
    const result = await runCommand(health.codex.path,
      codexExecArgs(body, effort, workDir, lastMessage),
      { cwd: workDir, stdin: instruction,
        timeoutMs: mode === "document" ? BUILD_TIMEOUT_MS
          : PLAN_TIMEOUT_MS,
        signal: opts.signal });
    const combined = result.stdout + "\n" + result.stderr;
    let lastText = "";
    try { lastText = fs.readFileSync(lastMessage, "utf8"); } catch (_) {}
    const html = mode === "document"
      ? (extractHtmlDocument(lastText) || extractHtmlDocument(result.stdout))
      : (extractHtmlFragment(lastText) || extractHtmlFragment(result.stdout));
    if (html && html.length > (mode === "document" ? 200 : 10)) return html;
    if (result.code !== 0) {
      const failure = classifyCodexFailure(combined, result.code);
      const err = new Error(failure.code === "CODEX_FAILED"
        ? "Codex לא הצליח לבנות את המצגת מאפס" +
          (result.code != null ? " (קוד יציאה " + result.code + ")" : "") + "."
        : failure.message);
      err.status = failure.status;
      err.code = failure.code;
      throw err;
    }
    const err = new Error(mode === "document" ? "Codex החזיר בנייה שאינה HTML תקין. אפשר לנסות שוב, או לבנות ב־Gemini." : "Codex החזיר עריכה שאינה פרגמנט HTML תקין. אפשר לנסות שוב, או לערוך ב־Gemini.");
    err.status = 502; err.code = "CODEX_BAD_HTML";
    throw err;
  } catch (err) {
    if (err && err.code === "TIMEOUT") {
      const salvaged = salvageBuildHtml(err, lastMessage, mode);
      if (salvaged) return salvaged;
      const timeout = new Error("בניית המצגת מאפס ב־Codex לקחה יותר מדי זמן ועצרה.");
      timeout.status = 504;
      timeout.code = "CODEX_TIMEOUT";
      throw timeout;
    }
    if (err && err.code === "ENOENT") {
      cachedCodexPath = "";
      healthCache = null;
      const missing = new Error("Codex CLI לא נמצא במחשב. התקינו אותו או הגדירו CODEX_PATH.");
      missing.status = 503;
      missing.code = "CODEX_NOT_FOUND";
      throw missing;
    }
    throw err;
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
}

async function generateWithCloudflare(body, opts) {
  opts = opts || {};
  const accountId = String(body.accountId || "").trim();
  const token = String(body.token || "").trim();
  const model = String(body.model || "@cf/black-forest-labs/flux-1-schnell").trim();
  const prompt = String(body.prompt || "").trim();
  if (!/^[a-f0-9]{32}$/i.test(accountId)) {
    const err = new Error("Account ID של Cloudflare אינו תקין.");
    err.status = 400; err.code = "CLOUDFLARE_BAD_ACCOUNT";
    throw err;
  }
  if (!token) {
    const err = new Error("חסר טוקן Cloudflare Workers AI.");
    err.status = 400; err.code = "CLOUDFLARE_NO_TOKEN";
    throw err;
  }
  if (!CLOUDFLARE_MODELS.has(model)) {
    const err = new Error("מודל Cloudflare אינו ברשימת המודלים המורשים.");
    err.status = 400; err.code = "CLOUDFLARE_BAD_MODEL";
    throw err;
  }
  if (!prompt) {
    const err = new Error("חסר תיאור לאיור.");
    err.status = 400; err.code = "NO_PROMPT";
    throw err;
  }

  const isFlux2 = model.includes("flux-2-");
  let response;
  try {
    if (isFlux2) {
      const form = new FormData();
      form.append("prompt", prompt.slice(0, 2048));
      form.append("width", "1024");
      form.append("height", "1024");
      response = await fetch(
        "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/ai/run/" + model,
        { method: "POST", headers: { Authorization: "Bearer " + token },
          body: form, signal: opts.signal }
      );
    } else {
      const payload = { prompt: prompt.slice(0, 2048) };
      if (model.endsWith("flux-1-schnell")) payload.steps = 8; /* schnell max: 4 steps came out pale */
      response = await fetch(
        "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/ai/run/" + model,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload),
          signal: opts.signal
        }
      );
    }
  } catch (_) {
    const err = new Error("אין חיבור ל־Cloudflare מהמחשב המקומי.");
    err.status = 502; err.code = "CLOUDFLARE_NETWORK";
    throw err;
  }

  const contentType = response.headers.get("content-type") || "";
  if (response.ok && contentType.startsWith("image/")) {
    const buffer = Buffer.from(await response.arrayBuffer());
    const mime = imageMime(buffer) || contentType.split(";")[0];
    if (buffer.length >= 1024) return { buffer, mime };
  }

  let data = null;
  try { data = await response.json(); } catch (_) {}
  const base64 = data && data.result && data.result.image;
  if (response.ok && typeof base64 === "string" && base64.length > 1000) {
    const buffer = Buffer.from(base64, "base64");
    return { buffer, mime: imageMime(buffer) || "image/jpeg" };
  }

  const detail = data && Array.isArray(data.errors) && data.errors[0] && data.errors[0].message;
  let message;
  let code = "CLOUDFLARE_FAILED";
  if (response.status === 401 || response.status === 403) {
    code = "CLOUDFLARE_AUTH";
    message = "טוקן Cloudflare לא התקבל. בדקו שיש לו הרשאת Workers AI וש־Account ID נכון.";
  } else if (response.status === 429) {
    code = "CLOUDFLARE_QUOTA";
    message = "מכסת Cloudflare Workers AI היומית נגמרה. היא מתחדשת בחצות UTC.";
  } else if (response.status === 404) {
    code = "CLOUDFLARE_MODEL_NOT_FOUND";
    message = "מודל Cloudflare שנבחר אינו זמין בחשבון הזה.";
  } else {
    message = "Cloudflare לא הצליח ליצור את האיור (שגיאה " + response.status + ")." +
      (detail ? " " + detail : "");
  }
  const err = new Error(message);
  err.status = response.status >= 400 && response.status < 600 ? response.status : 502;
  err.code = code;
  throw err;
}

/* Two queues, not one. Text jobs (plan/build/edit) serialize
   among themselves, and illustrations serialize among
   themselves, but an illustration never waits behind a
   minutes-long text job. That shared queue was the 150s heart:
   a cancelled SVG-drawing edit kept running on the server and
   the image request sat behind it. A job cancelled while queued
   is skipped without ever spawning Codex. */
const codexQueues = { text: Promise.resolve(), illustration: Promise.resolve() };
const codexQueueDepth = { text: 0, illustration: 0 };
function enqueueCodexJob(fn, opts) {
  opts = opts || {};
  const lane = opts.lane === "illustration" ? "illustration" : "text";
  codexQueueDepth[lane]++;
  const queuedAt = Date.now();
  const job = codexQueues[lane].then(() => {
    if (opts.signal && opts.signal.aborted) {
      const err = new Error("הבקשה בוטלה לפני שהתחילה.");
      err.code = "ABORTED";
      throw err;
    }
    const waited = Math.round((Date.now() - queuedAt) / 1000);
    if (waited >= 2)
      console.log("codex " + lane + " job waited " + waited + "s in queue");
    return fn();
  });
  codexQueues[lane] = job.catch(() => {});
  return job.finally(() => { codexQueueDepth[lane]--; });
}
function enqueueCodex(prompt, opts) {
  opts = opts || {};
  return enqueueCodexJob(
    () => generateWithCodex(prompt, opts),
    { lane: "illustration", signal: opts.signal });
}

/* ---- phone task remote (v12) ----
   A paired phone is the owner's remote control, not just a deck
   viewer: it can read the link + pairing code, order this
   computer to update itself, and send development tasks that
   Codex runs here in the studio folder. Everything below sits
   behind the same gate as the rest of the API: loopback, or a
   paired device token. An unpaired device gets none of it. */
const zlib = require("zlib");
const COMPANION_DIR = process.env.PRESENTATION_STUDIO_COMPANION_DIR
  ? path.resolve(process.env.PRESENTATION_STUDIO_COMPANION_DIR)
  : __dirname;
const UPDATE_ZIP_URL = process.env.PRESENTATION_STUDIO_UPDATE_URL ||
  "https://github.com/shaulkatz/presentation-studio/archive/refs/heads/main.zip";
const DEV_TASK_TIMEOUT_MS = Number(
  process.env.PRESENTATION_STUDIO_DEV_TIMEOUT_MS || 30 * 60 * 1000);
const MAX_DEV_PROMPT_CHARS = 8000;
const MAX_UPDATE_ZIP_BYTES = 64 * 1024 * 1024;
const SERVER_STARTED_AT = Date.now();

/* Logon autostart, installed by the server itself once (Windows):
   a hidden VBS launcher in the user's Startup folder pointing at
   start-companion.bat (which runs the supervisor). After the one
   manual update to v12 the owner never has to start the server
   by hand again; signing in to Windows brings it up, and the
   supervisor brings it back after crashes and self-updates.
   PRESENTATION_STUDIO_NO_AUTOSTART_INSTALL=1 opts out. */
function autostartLauncherContent(companionDir) {
  const bat = path.join(companionDir, "start-companion.bat")
    .replace(/"/g, '""');
  return "' Presentation Studio companion: start minimized at logon.\r\n" +
    "CreateObject(\"Wscript.Shell\").Run \"\"\"" + bat + "\"\"\", 7, False\r\n";
}
function autostartPaths(opts) {
  opts = opts || {};
  const appData = opts.appData || process.env.APPDATA || "";
  const startupDir = appData
    ? path.join(appData, "Microsoft", "Windows", "Start Menu",
        "Programs", "Startup")
    : "";
  return {
    startupDir,
    launcher: startupDir
      ? path.join(startupDir, "Presentation Studio Companion.vbs") : ""
  };
}
function ensureAutostart(opts) {
  opts = opts || {};
  const platform = opts.platform || process.platform;
  if (platform !== "win32")
    return { installed: null,
      message: "הפעלה אוטומטית מותקנת ב־Windows בלבד." };
  if (!opts.force &&
      process.env.PRESENTATION_STUDIO_NO_AUTOSTART_INSTALL === "1")
    return { installed: false,
      message: "התקנת ההפעלה האוטומטית כובתה בהגדרות השרת." };
  const companionDir = opts.companionDir || COMPANION_DIR;
  if (!existingFile(path.join(companionDir, "start-companion.bat")))
    return { installed: false,
      message: "לא נמצא start-companion.bat ליד השרת, ההפעלה האוטומטית לא הותקנה." };
  const paths = autostartPaths(opts);
  if (!paths.launcher)
    return { installed: false,
      message: "לא נמצאה תיקיית Startup של Windows." };
  try {
    fs.mkdirSync(paths.startupDir, { recursive: true });
    const content = autostartLauncherContent(companionDir);
    let current = "";
    try { current = fs.readFileSync(paths.launcher, "utf8"); } catch (_) {}
    if (current !== content) fs.writeFileSync(paths.launcher, content);
    return { installed: true,
      message: "השרת עולה לבד בכל התחברות ל־Windows." };
  } catch (err) {
    return { installed: false,
      message: "התקנת ההפעלה האוטומטית נכשלה: " + err.message };
  }
}
let autostartStatus = { installed: null, message: "טרם נבדק." };

/* ---- job state (update + development tasks) ---- */
const JOBS_FILE = path.join(REMOTE_DATA_DIR, ".remote-jobs.json");
let updateJob = { state: "idle", message: "לא הופעל עדכון מהטלפון עדיין.",
  startedAt: null, finishedAt: null,
  fromVersion: COMPANION_VERSION, toVersion: null };
let devJobs = [];
const devAborters = new Map();
let buildJobs = [];
function publicBuildJob(job) {
  return {
    id: job.id, state: job.state,
    request: String(job.request || "").slice(0, 300),
    statusText: job.statusText || "",
    createdAt: job.createdAt, startedAt: job.startedAt || null,
    finishedAt: job.finishedAt || null,
    deckId: job.deckId || null, title: job.title || "",
    slideCount: job.slideCount || 0,
    planner: job.planner || "",
    needsCompletion: !!job.needsCompletion,
    checkpointPhase: job.checkpointPhase || "",
    resumedFromCheckpoint: !!job.resumedFromCheckpoint,
    requestedSlideCount: job.requestedSlideCount || null,
    error: job.error ? friendlyErrorMessage(
      { message: job.error },
      "הבנייה על המחשב נכשלה. נסו שוב; הבקשה נשמרה במסך.") : ""
  };
}
function saveJobs() {
  if (require.main !== module) return; /* unit tests import, not serve */
  try {
    fs.mkdirSync(path.dirname(JOBS_FILE), { recursive: true });
    const tmp = JOBS_FILE + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(
      { updateJob, devJobs: devJobs.slice(0, 20),
        buildJobs: buildJobs.slice(0, 20).map(publicBuildJob) },
      null, 2));
    fs.renameSync(tmp, JOBS_FILE);
  } catch (_) { /* job state is a convenience, never fatal */ }
}
function loadJobs() {
  try {
    const data = JSON.parse(fs.readFileSync(JOBS_FILE, "utf8"));
    if (data.updateJob && typeof data.updateJob === "object")
      updateJob = Object.assign({}, updateJob, data.updateJob);
    if (Array.isArray(data.devJobs)) devJobs = data.devJobs;
    if (Array.isArray(data.buildJobs)) buildJobs = data.buildJobs;
  } catch (_) { /* first run */ }
  /* A job that was running when the server stopped (self-update
     restart included) did not finish; say so instead of leaving
     the phone polling a ghost forever. */
  let changed = false;
  if (updateJob.state === "running") {
    updateJob.state = "done";
    updateJob.message = "העדכון הושלם והשרת הופעל מחדש. " +
      "אם הגרסה למטה חדשה, העדכון הצליח.";
    updateJob.finishedAt = updateJob.finishedAt || Date.now();
    changed = true;
  }
  for (const job of devJobs) {
    if (job.state === "running" || job.state === "queued") {
      job.state = "failed";
      job.error = "השרת הופעל מחדש באמצע המשימה, היא לא הושלמה.";
      job.finishedAt = job.finishedAt || Date.now();
      changed = true;
    }
  }
  for (const job of buildJobs) {
    if (job.state === "running" || job.state === "queued") {
      job.state = "failed";
      job.error = "השרת הופעל מחדש באמצע הבנייה, היא לא הושלמה. " +
        "אפשר לבנות שוב; הבקשה נשמרה במסך הבנייה.";
      job.finishedAt = job.finishedAt || Date.now();
      changed = true;
    }
  }
  if (changed) saveJobs();
}
loadJobs();
function publicDevJob(job) {
  return {
    id: job.id, prompt: job.prompt, state: job.state,
    createdAt: job.createdAt, startedAt: job.startedAt || null,
    finishedAt: job.finishedAt || null,
    result: job.result || "", error: job.error || ""
  };
}
function remoteStatus() {
  const health = fastHealth();
  return {
    ok: true,
    version: COMPANION_VERSION,
    studioVersion: studioVersion(),
    startedAt: SERVER_STARTED_AT,
    pairingCode: PAIRING_CODE,
    addresses: REMOTE_ENABLED ? localAddresses() : [],
    codex: {
      ready: !!(health.codex.ready || health.codex.planningReady),
      message: health.codex.message
    },
    update: updateJob,
    devJobs: devJobs.slice(0, 20).map(publicDevJob),
    buildJobs: buildJobs.slice(0, 20).map(publicBuildJob),
    autostart: autostartStatus
  };
}

/* ---- development tasks from the phone ----
   Codex runs in the studio folder on this computer, workspace-
   write, one task at a time in the text queue (never colliding
   with a deck build). The phone polls the job and reads the
   result; cancel kills the Codex process. */
async function runDevTask(job, body) {
  const health = await codexHealth(false);
  if (!health.codex.found || !health.codex.loggedIn) {
    const err = new Error(health.codex.message);
    err.status = 503;
    err.code = health.codex.found ? "CODEX_NOT_LOGGED_IN" : "CODEX_NOT_FOUND";
    throw err;
  }
  const instruction = [
    "You are developing the Presentation Studio in this folder, from a task the owner sent from their phone while away from the computer.",
    "Work only inside this studio folder. Read the relevant code first, make the change generally (fix the rule, not one deck), run the relevant tests (node tests/<name>.test.js) and node --check on changed JS, and rebuild the standalone file with node tools/build-standalone.js when studio code changed.",
    "Do NOT push to GitHub and do not commit; the owner reviews and publishes. Do not touch companion/decks, token files, or anything outside this folder.",
    "Finish with a short summary in Hebrew: what changed, which files, which tests passed, and anything the owner must do on the computer (for example run update-companion.bat) or test.",
    "",
    "Owner task (verbatim):",
    job.prompt
  ].join("\n");
  const tmpDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "presentation-studio-dev-"));
  const lastMessage = path.join(tmpDir, "last-message.txt");
  const effort = normalizeCodexEffort(body,
    process.env.PRESENTATION_STUDIO_DEV_EFFORT || "high");
  const args = ["exec", "--skip-git-repo-check",
    "--sandbox", "workspace-write", "--cd", STUDIO_ROOT,
    "-c", "project_doc_max_bytes=0"];
  const model = normalizeCodexModel(body);
  if (model) args.push("-m", model);
  args.push("-c", 'model_reasoning_effort="' + effort + '"',
    "-o", lastMessage, "-");
  try {
    const aborter = devAborters.get(job.id);
    const result = await runCommand(health.codex.path, args, {
      cwd: STUDIO_ROOT, stdin: instruction,
      timeoutMs: DEV_TASK_TIMEOUT_MS,
      signal: aborter ? aborter.signal : undefined
    });
    let lastText = "";
    try { lastText = fs.readFileSync(lastMessage, "utf8"); } catch (_) {}
    const text = String(lastText || result.stdout || "").trim();
    if (result.code === 0 && text) return text.slice(0, 12000);
    const failure = classifyCodexFailure(
      result.stdout + "\n" + result.stderr, result.code);
    const err = new Error(failure.code === "CODEX_FAILED"
      ? "Codex לא השלים את משימת הפיתוח" +
        (result.code != null ? " (קוד יציאה " + result.code + ")" : "") + "."
      : failure.message);
    err.status = failure.status;
    err.code = failure.code;
    throw err;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
}
function startDevTask(body) {
  const prompt = String((body && body.prompt) || "").trim();
  if (!prompt) {
    const err = new Error("חסרה משימת פיתוח.");
    err.status = 400; err.code = "NO_DEV_TASK";
    throw err;
  }
  if (prompt.length > MAX_DEV_PROMPT_CHARS) {
    const err = new Error("משימת הפיתוח ארוכה מדי.");
    err.status = 400; err.code = "DEV_TASK_TOO_LONG";
    throw err;
  }
  normalizeCodexModel(body || {}); /* validate before queueing */
  if (updateJob.state === "running") {
    const err = new Error("עדכון מחשב רץ עכשיו. חכו שיסתיים ואז שלחו את המשימה.");
    err.status = 409; err.code = "UPDATE_RUNNING";
    throw err;
  }
  const job = {
    id: "dev-" + Date.now().toString(36) + "-" +
      crypto.randomBytes(3).toString("hex"),
    prompt, state: "queued", createdAt: Date.now(),
    startedAt: null, finishedAt: null, result: "", error: ""
  };
  const aborter = new AbortController();
  devAborters.set(job.id, aborter);
  devJobs.unshift(job);
  devJobs = devJobs.slice(0, 20);
  saveJobs();
  enqueueCodexJob(async () => {
    job.state = "running";
    job.startedAt = Date.now();
    saveJobs();
    console.log("remote dev task started:", prompt.slice(0, 120));
    return runDevTask(job, body || {});
  }, { signal: aborter.signal }).then((text) => {
    job.state = "done";
    job.result = text;
    job.finishedAt = Date.now();
    console.log("remote dev task done:", job.id);
  }).catch((err) => {
    job.finishedAt = Date.now();
    if (err && err.code === "ABORTED") {
      job.state = "cancelled";
      job.error = "המשימה בוטלה מהטלפון.";
    } else if (err && err.code === "TIMEOUT") {
      job.state = "failed";
      job.error = "משימת הפיתוח לקחה יותר מדי זמן ועצרה.";
    } else {
      job.state = "failed";
      job.error = (err && err.message) || "משימת הפיתוח נכשלה.";
    }
    console.log("remote dev task " + job.state + ":", job.id, job.error);
  }).finally(() => {
    devAborters.delete(job.id);
    saveJobs();
  });
  return job;
}
function cancelDevTask(id) {
  const job = devJobs.find((j) => j.id === id);
  if (!job) return null;
  if (job.state === "queued" || job.state === "running") {
    const aborter = devAborters.get(job.id);
    if (aborter) aborter.abort();
    if (job.state === "queued") {
      job.state = "cancelled";
      job.error = "המשימה בוטלה מהטלפון לפני שהתחילה.";
      job.finishedAt = Date.now();
      saveJobs();
    }
  }
  return job;
}


/* ---- server-side deck builds (v14) ----
   The phone used to orchestrate the whole build in its browser:
   four thinking stages, HTML design, quality controls and
   illustrations, each a minutes-long fetch to this server. A
   phone disconnect (screen lock, app switch, network blip,
   Safari killing a long fetch) aborted the fetch, this server
   killed the Codex child on socket close, and the build died
   with "local server unavailable" while the server was visibly
   serving the studio. Now the phone submits the brief once and
   this computer runs the studio's own build engine (the same
   js/ modules, in a vm context) to completion, detached from
   the phone connection. The finished deck lands in the shared
   library, so it appears on the computer and on the phone.
   The phone polls short status requests; a failed poll is a
   reconnect, never a failed build. */
const BUILD_ENGINE_FILES = [
  "js/themes.js", "js/model.js", "js/generator.js",
  "js/style-guide.js", "js/visual-story.js", "js/free-style.js",
  "js/self-review.js", "js/free-illustrations.js", "js/scratch.js",
  "js/sources.js", "js/style-library.js", "js/ai.js", "js/media.js"
];
/* Only these build options cross from the phone. Functions
   (onStatus/onProgress) and anything else stay behind; API keys
   are used in memory for the fallback path and never stored. */
const BUILD_OPTION_FIELDS = [
  "previousDesigns", "buildMode", "planner", "provider", "apiKey",
  "request", "slideCount", "model", "codexModel", "codexEffort",
  "themeKey", "styleMode", "audience", "sources", "sourceScope",
  "styleGuidance", "libraryStyleId", "selfReview", "visualMode",
  "imageModel", "imageApiKey", "freeIllustration", "seed",
  "resumeCheckpoint"
];
/* ---- build checkpoints (v18) ----
   A staged build is four long Codex runs plus controls and
   illustrations. Before v18 the completed stages lived only in
   the build engine's memory, so one stage hitting its time cap
   (stage 4 at ten minutes, ~28 minutes into a phone build)
   threw away all of them and "retry" started from zero. Now
   the engine reports a checkpoint after every completed stage
   and after the HTML exists; it is stored here, keyed by a
   fingerprint of the brief (never API keys), and a retry of
   the same brief resumes from the last completed stage. The
   checkpoint is deleted when the deck lands in the library. */
const BUILD_CHECKPOINT_DIR = path.join(
  REMOTE_DATA_DIR, "build-checkpoints");
const BUILD_CHECKPOINT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
function buildCheckpointFingerprint(opts) {
  opts = opts || {};
  const sources = (Array.isArray(opts.sources) ? opts.sources : [])
    .map((src) => ({
      name: String((src && src.name) || ""),
      kind: String((src && src.kind) || ""),
      text: String((src && src.text) || "")
    }));
  const identity = {
    request: String(opts.request || "").trim(),
    slideCount: Number(opts.slideCount) || 0,
    audience: String(opts.audience || "").trim(),
    buildMode: String(opts.buildMode || ""),
    styleMode: String(opts.styleMode || ""),
    styleGuidance: String(opts.styleGuidance || "").trim(),
    libraryStyleId: String(opts.libraryStyleId || ""),
    sourceScope: String(opts.sourceScope || ""),
    codexModel: String(opts.codexModel || ""),
    codexEffort: String(opts.codexEffort || ""),
    sources
  };
  return crypto.createHash("sha256")
    .update(JSON.stringify(identity)).digest("hex");
}
function buildCheckpointPath(fingerprint) {
  return path.join(BUILD_CHECKPOINT_DIR, fingerprint + ".json");
}
function validBuildCheckpoint(cp) {
  if (!cp || typeof cp !== "object") return false;
  const stages = cp.stageOutputs;
  const hasStage = stages && typeof stages === "object" &&
    Object.keys(stages).some((k) =>
      typeof stages[k] === "string" && stages[k].trim().length >= 80);
  const hasHtml = typeof cp.html === "string" &&
    cp.html.length > 200 && /<section\b/i.test(cp.html);
  return !!(hasStage || hasHtml);
}
function loadBuildCheckpoint(fingerprint) {
  try {
    const data = JSON.parse(
      fs.readFileSync(buildCheckpointPath(fingerprint), "utf8"));
    if (!data || data.fingerprint !== fingerprint) return null;
    if (Date.now() - Number(data.updatedAt || 0) >
        BUILD_CHECKPOINT_MAX_AGE_MS) {
      clearBuildCheckpoint(fingerprint);
      return null;
    }
    return validBuildCheckpoint(data.checkpoint)
      ? data.checkpoint : null;
  } catch (_) { return null; }
}
function saveBuildCheckpoint(fingerprint, checkpoint) {
  if (!validBuildCheckpoint(checkpoint)) return false;
  try {
    fs.mkdirSync(BUILD_CHECKPOINT_DIR, { recursive: true });
    const file = buildCheckpointPath(fingerprint);
    const tmp = file + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(
      { fingerprint, updatedAt: Date.now(), checkpoint }));
    fs.renameSync(tmp, file);
    return true;
  } catch (_) { return false; }
}
function clearBuildCheckpoint(fingerprint) {
  try { fs.unlinkSync(buildCheckpointPath(fingerprint)); }
  catch (_) {}
}
/* Never hand the phone a raw runtime message ("fetch failed",
   an errno, an undici code). Hebrew messages written for the
   user pass through; network failures become an actionable
   Hebrew sentence; anything else gets the caller's fallback. */
function friendlyErrorMessage(err, fallback) {
  const message = String((err && err.message) || "").trim();
  const cause = err && err.cause;
  const code = String((err && err.code) || (cause && cause.code) || "");
  if (/fetch failed|failed to fetch|networkerror|load failed/i.test(message) ||
      ["UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT",
       "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET", "ECONNRESET",
       "ECONNREFUSED", "EPIPE", "ETIMEDOUT", "ENOTFOUND",
       "EAI_AGAIN"].includes(code))
    return "החיבור לשרת המקומי על המחשב נקטע באמצע העבודה. " +
      "ודאו שהמחשב דולק ולא במצב שינה וחלון השרת פתוח, ונסו " +
      "לבנות שוב. הבקשה נשמרה במסך.";
  if (message && /[\u0590-\u05FF]/.test(message)) return message;
  return fallback || "הבנייה על המחשב נכשלה. נסו שוב; הבקשה נשמרה במסך.";
}
/* Fetch for the server-side build engine. Loopback companion
   calls (/stage, /build-html, /plan, /illustrate, /health) go
   over a plain http request with NO socket timeout: Node's
   global fetch (undici) aborts a response whose headers take
   over 300s by default, and a high-effort Codex stage
   legitimately thinks longer than that before answering, so
   the build died with "fetch failed" at five minutes. The
   studio's own fetchWithTimeout AbortSignal still bounds every
   call. Non-loopback URLs (Gemini, Cloudflare, Wikimedia) keep
   the global fetch exactly as before. */
function engineFetch(url, options) {
  options = options || {};
  let parsed = null;
  try { parsed = new URL(String(url)); } catch (_) { /* global fetch */ }
  const hostname = parsed ? parsed.hostname.replace(/^\[|\]$/g, "") : "";
  const loopback = hostname === "127.0.0.1" ||
    hostname === "localhost" || hostname === "::1";
  if (!parsed || !loopback || parsed.protocol !== "http:")
    return fetch(url, options);
  return new Promise((resolve, reject) => {
    const signal = options.signal || null;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const abortError = () => {
      const err = new Error("The operation was aborted");
      err.name = "AbortError";
      return err;
    };
    if (signal && signal.aborted) { fail(abortError()); return; }
    const headers = Object.assign({}, options.headers || {});
    let body = options.body == null ? null : options.body;
    if (body != null && typeof body !== "string" && !Buffer.isBuffer(body))
      body = Buffer.from(body);
    const hasLength = Object.keys(headers).some(
      (k) => k.toLowerCase() === "content-length");
    if (body != null && !hasLength)
      headers["Content-Length"] = Buffer.byteLength(body);
    const req = http.request({
      hostname: hostname === "localhost" ? "127.0.0.1" : hostname,
      port: Number(parsed.port || 80),
      path: parsed.pathname + parsed.search,
      method: options.method || "GET",
      headers,
      agent: false
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        if (settled) return;
        settled = true;
        const buffer = Buffer.concat(chunks);
        const responseHeaders = {};
        for (const [key, value] of Object.entries(res.headers || {}))
          if (value != null)
            responseHeaders[key] = Array.isArray(value)
              ? value.join(", ") : String(value);
        try {
          resolve(new Response(buffer.length ? buffer : null, {
            status: res.statusCode || 200,
            statusText: res.statusMessage || "",
            headers: responseHeaders
          }));
        } catch (err) { reject(err); }
      });
      res.on("error", (err) => {
        const wrapped = new TypeError("fetch failed");
        wrapped.cause = err;
        fail(wrapped);
      });
    });
    /* No socket timeout at all: a thinking stage is silent for
       minutes by design. fetchWithTimeout in the studio aborts
       through the signal when its own budget expires. */
    req.setTimeout(0);
    const onAbort = () => {
      req.destroy();
      fail(abortError());
    };
    if (signal && signal.addEventListener)
      signal.addEventListener("abort", onAbort, { once: true });
    req.on("error", (err) => {
      if (signal && signal.aborted) { fail(abortError()); return; }
      const wrapped = new TypeError("fetch failed");
      wrapped.cause = err;
      fail(wrapped);
    });
    req.end(body == null ? undefined : body);
  });
}
function loadStudioEngine(opts) {
  const storage = new Map();
  const free = (opts && opts.freeIllustration) || {};
  const seedStorage = {
    "presentation-studio-cloudflare-account-id": free.cloudflareAccountId,
    "presentation-studio-cloudflare-token": free.cloudflareToken,
    "presentation-studio-cloudflare-model": free.cloudflareModel,
    "presentation-studio-cloudflare-worker-url": free.cloudflareWorkerUrl
  };
  for (const key of Object.keys(seedStorage))
    if (seedStorage[key]) storage.set(key, String(seedStorage[key]));
  const context = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    Promise, AbortController, fetch: engineFetch, URL, TextEncoder, TextDecoder,
    btoa, atob,
    localStorage: {
      getItem: (k) => storage.has(k) ? storage.get(k) : null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    /* No DOM on the computer build: illustration background
       blending and other canvas paths check for document/Image
       and degrade to the unblended image, exactly as in tests. */
    document: { getElementById: () => null, querySelectorAll: () => [] }
  };
  context.window = context;
  context.globalThis = context;
  vm.createContext(context);
  for (const rel of BUILD_ENGINE_FILES) {
    const file = path.join(STUDIO_ROOT, ...rel.split("/"));
    if (!existingFile(file))
      throw new Error("קבצי הסטודיו על המחשב חסרים (" + rel +
        "). עדכנו את המחשב מהטלפון (הגדרות ← שלט מהטלפון) ונסו שוב.");
    vm.runInContext(fs.readFileSync(file, "utf8"), context,
      { filename: rel });
  }
  if (!context.PS || typeof context.PS.aiBuildDeck !== "function")
    throw new Error("מנוע הבנייה של הסטודיו לא נטען על המחשב. " +
      "עדכנו את המחשב מהטלפון ונסו שוב.");
  return context.PS;
}
async function runBuildJob(job, rawOpts) {
  const opts = {};
  for (const field of BUILD_OPTION_FIELDS)
    if (rawOpts && rawOpts[field] !== undefined)
      opts[field] = rawOpts[field];
  if (!String(opts.request || "").trim()) {
    const err = new Error("כתבו מה לבנות — למשל: מצגת שמסבירה את בסיס החשמל.");
    err.status = 400; err.code = "NO_BUILD_REQUEST";
    throw err;
  }
  /* Right after a restart/update the Codex login probe may not
     have landed yet, and quick health reads "not logged in"
     from disk. Wait for the real probe (bounded) instead of
     failing the build with a false login error. */
  if (!healthCache || Date.now() - healthCacheAt > 300000) {
    job.statusText = "בודק את Codex על המחשב…";
    await Promise.race([
      refreshHealth(),
      new Promise((resolve) => setTimeout(resolve, 20000))
    ]).catch(() => null);
  }
  /* Resume: a saved checkpoint for this exact brief (same
     request, count, style and sources) means a previous attempt
     already finished some stages on this computer. Continue
     from there instead of paying for them again. */
  const checkpointFingerprint = buildCheckpointFingerprint(opts);
  job.checkpointFingerprint = checkpointFingerprint;
  const savedCheckpoint = loadBuildCheckpoint(checkpointFingerprint);
  if (savedCheckpoint) {
    opts.resumeCheckpoint = savedCheckpoint;
    job.resumedFromCheckpoint = true;
    job.checkpointPhase = savedCheckpoint.phase || "";
    job.statusText = "ממשיך בנייה קודמת מהשלבים שכבר הושלמו " +
      "ונשמרו על המחשב…";
    saveJobs();
  }
  opts.onCheckpoint = (checkpoint) => {
    if (saveBuildCheckpoint(checkpointFingerprint, checkpoint))
      job.checkpointPhase = checkpoint.phase || job.checkpointPhase;
  };
  const PS = loadStudioEngine(opts);
  opts.companionUrl = "http://127.0.0.1:" + PORT;
  opts.onStatus = (text) => {
    job.statusText = String(text || "").slice(0, 500);
  };
  opts.onProgress = (done, total) => {
    job.statusText = "יוצר שכבת איור " + done + " מתוך " + total + "…";
  };
  const deck = await PS.aiBuildDeck(opts);
  if (!deck || typeof deck !== "object")
    throw new Error("הבנייה על המחשב לא החזירה מצגת.");
  deck.id = sanitizeDeckId(deck.id) ||
    ("deck-" + Date.now().toString(36) + "-" +
      crypto.randomBytes(3).toString("hex"));
  deck.updatedAt = Date.now();
  const record = deckStore.put(deck.id, {
    title: deck.title || "מצגת",
    updatedAt: deck.updatedAt,
    slideCount: Array.isArray(deck.slides) ? deck.slides.length : 0,
    kind: deck.kind || "template",
    deck
  });
  if (!record)
    throw new Error("המצגת נבנתה אבל לא נשמרה לספרייה המשותפת על המחשב.");
  clearBuildCheckpoint(checkpointFingerprint);
  job.checkpointPhase = "";
  return { deck, record };
}
function startBuildJob(body) {
  const rawOpts = (body && body.opts && typeof body.opts === "object")
    ? body.opts : (body || {});
  if (!String(rawOpts.request || "").trim()) {
    const err = new Error("כתבו מה לבנות — למשל: מצגת שמסבירה את בסיס החשמל.");
    err.status = 400; err.code = "NO_BUILD_REQUEST";
    throw err;
  }
  /* Idempotent submit: if the phone sent the build, the server
     restarted or the response was lost, and the phone resubmits
     with the same client id, hand back the same job instead of
     building twice or reporting the computer as unavailable. */
  const clientBuildId = String(rawOpts.clientBuildId || "")
    .slice(0, 128);
  if (clientBuildId) {
    const existing = buildJobs.find(
      (j) => j.clientBuildId === clientBuildId);
    if (existing) return existing;
  }
  if (updateJob.state === "running") {
    const err = new Error("עדכון מחשב רץ עכשיו. חכו שיסתיים ואז בנו את המצגת.");
    err.status = 409; err.code = "UPDATE_RUNNING";
    throw err;
  }
  const job = {
    id: "build-" + Date.now().toString(36) + "-" +
      crypto.randomBytes(3).toString("hex"),
    request: String(rawOpts.request).slice(0, 300),
    state: "queued", statusText: "הבנייה נשלחה למחשב…",
    createdAt: Date.now(), startedAt: null, finishedAt: null,
    deckId: null, title: "", slideCount: 0, planner: "",
    needsCompletion: false, requestedSlideCount: null, error: "",
    clientBuildId
  };
  buildJobs.unshift(job);
  buildJobs = buildJobs.slice(0, 20);
  saveJobs();
  /* Detached on purpose: nothing here is tied to the phone
     socket that submitted it. The build runs to completion on
     this computer even if the phone disconnects. */
  Promise.resolve().then(async () => {
    job.state = "running";
    job.startedAt = Date.now();
    job.statusText = "המחשב בונה את המצגת…";
    saveJobs();
    console.log("remote build started:", job.request.slice(0, 120));
    const out = await runBuildJob(job, rawOpts);
    job.state = "done";
    job.deckId = out.record.id;
    job.title = out.record.title;
    job.slideCount = out.record.slideCount;
    job.planner = String(out.deck.planner || "");
    job.needsCompletion = !!out.deck.needsCompletion;
    job.requestedSlideCount = out.deck.requestedSlideCount || null;
    job.statusText = "המצגת נבנתה ונשמרה בספרייה המשותפת.";
    job.finishedAt = Date.now();
    console.log("remote build done:", job.id, job.deckId);
  }).catch((err) => {
    job.state = "failed";
    job.error = friendlyErrorMessage(err,
      "הבנייה על המחשב נכשלה. נסו שוב; הבקשה נשמרה במסך.");
    /* The completed stages are checkpointed on this computer:
       say so, because the retry button now continues from them
       instead of starting the whole build over. */
    if (job.checkpointFingerprint &&
        loadBuildCheckpoint(job.checkpointFingerprint) &&
        !/נשמרו על המחשב/.test(job.error))
      job.error += " השלבים שכבר הושלמו נשמרו על המחשב; " +
        "לחיצה על נסה שוב תמשיך מהם, לא מההתחלה.";
    job.needsCompletion = !!(err && err.needsCompletion);
    job.requestedSlideCount =
      (err && err.requestedSlideCount) || null;
    job.finishedAt = Date.now();
    console.log("remote build failed:", job.id, job.error);
  }).finally(() => { saveJobs(); });
  return job;
}

/* ---- self-update from the phone ----
   Download the latest studio zip, verify it, back up what will
   be overwritten, apply it over this installation (shared decks
   and pairing tokens are never touched), then restart through
   the supervisor. A bad download changes nothing. */
function extractZip(buffer, destDir) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22)
    throw new Error("קובץ העדכון שהורד אינו תקין.");
  /* End of central directory: scan back over the comment. */
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 22 - 65536; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("קובץ העדכון שהורד אינו ZIP תקין.");
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  if (count > 5000) throw new Error("קובץ העדכון גדול מדי.");
  const files = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50)
      throw new Error("קובץ העדכון שהורד פגום.");
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLen)
      .replace(/\\/g, "/");
    offset += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith("/")) continue;
    const segments = name.split("/").filter(Boolean);
    if (name.startsWith("/") || segments.some((s) => s === ".." || s === "."))
      throw new Error("קובץ העדכון מכיל נתיב לא בטוח: " + name);
    total += size;
    if (total > MAX_UPDATE_ZIP_BYTES)
      throw new Error("קובץ העדכון גדול מדי.");
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50)
      throw new Error("קובץ העדכון שהורד פגום.");
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = zlib.inflateRawSync(compressed);
    else throw new Error("שיטת דחיסה לא נתמכת בקובץ העדכון.");
    if (data.length !== size)
      throw new Error("קובץ העדכון שהורד פגום: " + name);
    const target = path.resolve(destDir, ...segments);
    if (!target.startsWith(path.resolve(destDir) + path.sep))
      throw new Error("קובץ העדכון מכיל נתיב לא בטוח: " + name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    files.push(segments.join("/"));
  }
  return files;
}
async function downloadUpdateZip(url) {
  const source = String(url || UPDATE_ZIP_URL);
  if (!/^https?:\/\//i.test(source)) {
    const file = source.startsWith("file://")
      ? new URL(source).pathname : source;
    return fs.readFileSync(file);
  }
  const response = await fetch(source, {
    headers: { "User-Agent": "presentation-studio-companion" }
  });
  if (!response.ok)
    throw new Error("הורדת העדכון נכשלה (שגיאה " + response.status + ").");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_UPDATE_ZIP_BYTES)
    throw new Error("קובץ העדכון גדול מדי.");
  return buffer;
}
function findUpdateRoot(dir) {
  const looksRight = (d) =>
    existingFile(path.join(d, "companion", "server.js")) &&
    existingFile(path.join(d, "index.html"));
  if (looksRight(dir)) return dir;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) {}
  for (const entry of entries) {
    if (entry.isDirectory() && looksRight(path.join(dir, entry.name)))
      return path.join(dir, entry.name);
  }
  return null;
}
const UPDATE_EXCLUDED = [
  /^companion\/decks(\/|$)/,
  /^companion\/build-checkpoints(\/|$)/,
  /^companion\/\.remote-tokens\.json$/,
  /^companion\/\.remote-jobs\.json$/,
  /^companion\/backup-/,
  /^\.git(\/|$)/,
  /(^|\/)node_modules(\/|$)/
];
function updateExcluded(rel) {
  return UPDATE_EXCLUDED.some((re) => re.test(rel));
}
function listTreeFiles(root, prefix) {
  const out = [];
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (_) {
    return out;
  }
  for (const entry of entries) {
    const rel = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.isDirectory()) out.push(...listTreeFiles(
      path.join(root, entry.name), rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}
function copyRelFile(fromRoot, toRoot, rel) {
  const target = path.join(toRoot, ...rel.split("/"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(fromRoot, ...rel.split("/")), target);
}
async function checkJsSyntax(file) {
  const result = await runCommand(process.execPath,
    ["--check", file], { timeoutMs: 30000 });
  if (result.code !== 0)
    throw new Error("קובץ השרת בעדכון נכשל בבדיקת תחביר, שום דבר לא שונה.");
}
async function performSelfUpdate(opts) {
  opts = opts || {};
  const studioRoot = opts.studioRoot || STUDIO_ROOT;
  const companionDir = opts.companionDir || COMPANION_DIR;
  const tmpDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "presentation-studio-update-"));
  try {
    updateJob.message = "מוריד את הגרסה האחרונה מהמחשב…";
    saveJobs();
    const zip = await downloadUpdateZip(opts.url);
    const extractDir = path.join(tmpDir, "extracted");
    fs.mkdirSync(extractDir, { recursive: true });
    extractZip(zip, extractDir);
    const updateRoot = findUpdateRoot(extractDir);
    if (!updateRoot)
      throw new Error("ההורדה לא הכילה סטודיו תקין, שום דבר לא שונה.");
    await checkJsSyntax(path.join(updateRoot, "companion", "server.js"));
    const serverText = fs.readFileSync(
      path.join(updateRoot, "companion", "server.js"), "utf8");
    const versionMatch = serverText.match(/COMPANION_VERSION\s*=\s*(\d+)/);
    updateJob.toVersion = versionMatch ? Number(versionMatch[1]) : null;

    /* Whole-studio install (index.html next to companion/): update
       everything the phone is served, so phone and computer move
       together. Companion-only install: update companion/ only,
       exactly like update-companion.bat, and never scatter studio
       files into an unrelated parent folder. */
    const studioMode = existingFile(path.join(studioRoot, "index.html"));
    const sourceRoot = studioMode ? updateRoot
      : path.join(updateRoot, "companion");
    const targetRoot = studioMode ? studioRoot : companionDir;
    const relFiles = listTreeFiles(sourceRoot)
      .filter((rel) => !updateExcluded(
        studioMode ? rel : "companion/" + rel));
    if (!relFiles.length)
      throw new Error("העדכון ריק, שום דבר לא שונה.");

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupDir = path.join(opts.dataDir || REMOTE_DATA_DIR,
      "backup-update-" + stamp);
    updateJob.message = "מגבה את הקבצים הנוכחיים ומתקין את העדכון…";
    saveJobs();
    const backedUp = [];
    for (const rel of relFiles) {
      if (existingFile(path.join(targetRoot, ...rel.split("/")))) {
        copyRelFile(targetRoot, backupDir, rel);
        backedUp.push(rel);
      }
    }
    try {
      for (const rel of relFiles) copyRelFile(sourceRoot, targetRoot, rel);
      await checkJsSyntax(path.join(
        studioMode ? path.join(targetRoot, "companion") : targetRoot,
        "server.js"));
    } catch (err) {
      for (const rel of backedUp) {
        try { copyRelFile(backupDir, targetRoot, rel); } catch (_) {}
      }
      throw new Error("התקנת העדכון נכשלה והקבצים הקודמים שוחזרו: " +
        err.message);
    }
    updateJob.state = "done";
    updateJob.finishedAt = Date.now();
    updateJob.message = "העדכון הותקן" +
      (updateJob.toVersion ? " לגרסה " + updateJob.toVersion : "") +
      ". השרת מופעל מחדש לבד, חכו כמה שניות ורעננו.";
    saveJobs();
    console.log("remote update installed:", updateJob.message);
    return { studioMode, files: relFiles.length,
      toVersion: updateJob.toVersion, backupDir };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
}
function scheduleServerRestart() {
  if (process.env.PRESENTATION_STUDIO_UPDATE_NO_RESTART === "1") return;
  setTimeout(() => {
    if (process.env.PRESENTATION_STUDIO_SUPERVISED !== "1") {
      /* Started by hand (node server.js): leave a detached helper
         that relaunches the companion after this process exits.
         Under the supervisor, exit code 75 is the restart signal
         and no helper is needed. */
      const helper = path.join(os.tmpdir(),
        "presentation-studio-restart-" + process.pid + ".js");
      const bat = path.join(COMPANION_DIR, "start-companion.bat");
      fs.writeFileSync(helper, [
        "const { spawn } = require('child_process');",
        "setTimeout(() => {",
        "  if (process.platform === 'win32') {",
        "    spawn(process.env.ComSpec || 'cmd.exe',",
        "      ['/c', 'start', '/min', '', " + JSON.stringify(bat) + "],",
        "      { detached: true, stdio: 'ignore', windowsHide: true }).unref();",
        "  } else {",
        "    spawn(process.execPath, [" +
          JSON.stringify(path.join(COMPANION_DIR, "server.js")) + "],",
        "      { cwd: " + JSON.stringify(COMPANION_DIR) +
          ", detached: true, stdio: 'ignore' }).unref();",
        "  }",
        "}, 900);"
      ].join("\n"));
      spawn(process.execPath, [helper],
        { detached: true, stdio: "ignore", windowsHide: true }).unref();
    }
    try { server.close(() => process.exit(75)); } catch (_) {
      process.exit(75);
    }
    setTimeout(() => process.exit(75), 3000).unref();
  }, 1200).unref();
}
function startSelfUpdate() {
  if (updateJob.state === "running") return updateJob;
  if (devJobs.some((j) => j.state === "running" || j.state === "queued") ||
      buildJobs.some((j) => j.state === "running" || j.state === "queued") ||
      codexQueueDepth.text > 0 || codexQueueDepth.illustration > 0) {
    const err = new Error("עבודה רצה עכשיו במחשב (בנייה או משימת פיתוח). חכו שתסתיים ואז עדכנו.");
    err.status = 409; err.code = "DEV_TASK_RUNNING";
    throw err;
  }
  updateJob = { state: "running", message: "מתחיל עדכון…",
    startedAt: Date.now(), finishedAt: null,
    fromVersion: COMPANION_VERSION, toVersion: null };
  saveJobs();
  performSelfUpdate().then(() => {
    scheduleServerRestart();
  }).catch((err) => {
    updateJob.state = "failed";
    updateJob.finishedAt = Date.now();
    updateJob.message = (err && err.message) || "העדכון נכשל.";
    saveJobs();
    console.log("remote update failed:", updateJob.message);
  });
  return updateJob;
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || "";
  /* Visible in the companion window, so a screenshot shows
     whether the studio's requests reach the server at all. */
  res.on("finish", () => {
    console.log(new Date().toLocaleTimeString(), req.method,
      (req.url || "").split("?")[0], res.statusCode,
      origin ? "from " + origin : "");
  });
  const access = requestAccess(req);
  const url = new URL(req.url || "/", "http://" + HOST + ":" + PORT);

  /* Preflight carries no token; it is answered for the known
     studio origins and for this server's own address (the phone).
     The real request still has to pass the token gate below. */
  if (req.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin) &&
        !isSelfOrigin(origin, req.headers.host)) {
      sendError(req, res, 403, "ORIGIN_NOT_ALLOWED", "מקור הדף אינו מורשה להשתמש בשרת המקומי.");
      return;
    }
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  try {
    /* The studio itself, served to the phone (and the computer).
       Public code, no token; resolveStaticPath keeps companion/,
       token hashes and decks unreachable. */
    if (req.method === "GET" || req.method === "HEAD") {
      /* Stale studio copy next to companion/: never serve the
         squeezed desktop layout with no pairing screen. The
         built-in page pairs and updates the computer instead. */
      if ((url.pathname === "/" || url.pathname === "/index.html") &&
          !studioFreshness().fresh) {
        serveStaleStudioPage(req, res);
        return;
      }
      const staticFile = resolveStaticPath(url.pathname);
      if (staticFile && serveStaticFile(req, res, staticFile)) return;
      if (staticFile && url.pathname !== "/") {
        sendError(req, res, 404, "NOT_FOUND", "הקובץ לא נמצא בסטודיו.");
        return;
      }
      /* GET / with no index.html above companion/ falls through
         to the old status page below. */
    }

    /* API origin gate: known studio origins always; this server's
       own address only counts together with a valid token (the
       pairing and minimal-health routes below are the exception,
       they are how a phone earns the token). An arbitrary origin
       without a token is never opened. */
    const selfOrigin = isSelfOrigin(origin, req.headers.host);
    if (origin && !isAllowedOrigin(origin) && !selfOrigin) {
      sendError(req, res, 403, "ORIGIN_NOT_ALLOWED", "מקור הדף אינו מורשה להשתמש בשרת המקומי.");
      return;
    }

    if (req.method === "GET" && url.pathname === "/ping") {
      sendJson(req, res, 200, healthForRequest(fastHealth(), access));
      return;
    }
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      const health = access.authorized && url.searchParams.get("force") === "1"
        ? await refreshHealth() : fastHealth();
      if (url.pathname === "/") {
        const html = "<!doctype html><html lang=\"he\" dir=\"rtl\"><meta charset=\"utf-8\">" +
          "<title>שרת מלווה לסטודיו המצגות</title>" +
          "<body style=\"font-family:system-ui;padding:32px;line-height:1.7\">" +
          "<h1>השרת המלווה פועל</h1><p>" + health.codex.message + "</p>" +
          "<p>אפשר לחזור לסטודיו המצגות ולבנות מצגת. השאירו את החלון הזה פתוח.</p>" +
          "</body></html>";
        res.writeHead(200, Object.assign({
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store"
        }, corsHeaders(req)));
        res.end(html);
      } else {
        sendJson(req, res, 200, healthForRequest(health, access));
      }
      return;
    }

    /* Pairing: the phone trades the 6-digit code from the
       companion window for a long-lived token. Rate-limited per
       IP; the code comparison is timing-safe. */
    if (req.method === "POST" && url.pathname === "/remote/pair") {
      const ip = String((req.socket && req.socket.remoteAddress) || "unknown");
      if (pairingLimiter.isLocked(ip)) {
        sendError(req, res, 429, "REMOTE_PAIRING_RATE_LIMITED",
          "יותר מדי ניסיונות צימוד שגויים. נסו שוב בעוד 10 דקות.");
        return;
      }
      const body = await readJsonBody(req);
      const code = String(body.code == null ? "" : body.code).trim();
      if (!timingSafeEqualString(code, PAIRING_CODE)) {
        pairingLimiter.recordFailure(ip);
        sendError(req, res, 401, "REMOTE_PAIRING_FAILED",
          "קוד הצימוד אינו נכון. הקוד מופיע בחלון השרת במחשב.");
        return;
      }
      pairingLimiter.recordSuccess(ip);
      console.log("remote: מכשיר צומד מהכתובת " + ip);
      sendJson(req, res, 200, { ok: true, token: tokenStore.issue() });
      return;
    }

    /* Everything past here is API: loopback as always, remote
       only with a pairing token. */
    if (!access.authorized) {
      sendError(req, res, 401, "REMOTE_PAIRING_REQUIRED",
        "המכשיר לא מצומד למחשב. פתחו את הסטודיו מהטלפון והזינו את קוד הצימוד מחלון השרת.");
      return;
    }

    /* Stale phone page gate (v15): a page left open across a
       self-update still runs the old JS, which orchestrates the
       whole build in the phone browser with minutes-long fetches
       to /stage and /build-html. Safari kills those on lock or
       app switch and the build dies as "local server
       unavailable" while this server is visibly running. The
       current studio sends its version on every companion call;
       a remote page that does not match the studio copy here is
       told to refresh once, instead of starting a build that is
       doomed to die with the phone connection. Loopback (the
       computer itself, and the server-side build engine calling
       itself) is exempt. */
    if (!access.loopback && req.method === "POST" &&
        (url.pathname === "/stage" || url.pathname === "/build-html" ||
         url.pathname === "/plan")) {
      const pageVersion = String(
        req.headers["x-ps-studio-version"] || "");
      const currentVersion = studioVersion();
      if (currentVersion && pageVersion !== currentVersion) {
        sendError(req, res, 409, "STUDIO_PAGE_STALE",
          "הדף בטלפון הוא גרסה ישנה של הסטודיו, מלפני העדכון. " +
          "רעננו את הדף בטלפון פעם אחת (או סגרו ופתחו את הקיצור), " +
          "ואז בנו שוב. הבנייה תרוץ על המחשב עד הסוף גם אם " +
          "הטלפון יתנתק.");
        return;
      }
    }

    /* Phone task remote (v12): status with link + code, self-
       update, development tasks. All behind the gate above. */
    if (req.method === "GET" && url.pathname === "/remote/status") {
      sendJson(req, res, 200, remoteStatus());
      return;
    }
    if (url.pathname === "/remote/update") {
      if (req.method === "GET") {
        sendJson(req, res, 200, { ok: true, update: updateJob });
        return;
      }
      if (req.method === "POST") {
        await readJsonBody(req).catch(() => ({}));
        const job = startSelfUpdate();
        sendJson(req, res, 202, { ok: true, update: job });
        return;
      }
    }
    if (url.pathname === "/remote/dev") {
      if (req.method === "GET") {
        sendJson(req, res, 200, { ok: true,
          devJobs: devJobs.slice(0, 20).map(publicDevJob) });
        return;
      }
      if (req.method === "POST") {
        const body = await readJsonBody(req);
        const job = startDevTask(body);
        sendJson(req, res, 202, { ok: true, job: publicDevJob(job) });
        return;
      }
    }
    const devMatch = url.pathname.match(/^\/remote\/dev\/([^/]+)(\/cancel)?$/);
    if (devMatch) {
      let id = devMatch[1];
      try { id = decodeURIComponent(id); } catch (_) {}
      if (req.method === "GET" && !devMatch[2]) {
        const job = devJobs.find((j) => j.id === id);
        if (!job) {
          sendError(req, res, 404, "DEV_TASK_NOT_FOUND", "משימת הפיתוח לא נמצאה.");
          return;
        }
        sendJson(req, res, 200, { ok: true, job: publicDevJob(job) });
        return;
      }
      if (req.method === "POST" && devMatch[2]) {
        await readJsonBody(req).catch(() => ({}));
        const job = cancelDevTask(id);
        if (!job) {
          sendError(req, res, 404, "DEV_TASK_NOT_FOUND", "משימת הפיתוח לא נמצאה.");
          return;
        }
        sendJson(req, res, 200, { ok: true, job: publicDevJob(job) });
        return;
      }
    }


    /* Server-side build (v14): submit once, the computer builds
       to completion detached from the phone connection, the deck
       lands in the shared library below. */
    if (url.pathname === "/remote/build") {
      if (req.method === "GET") {
        sendJson(req, res, 200, { ok: true,
          buildJobs: buildJobs.slice(0, 20).map(publicBuildJob) });
        return;
      }
      if (req.method === "POST") {
        const body = await readJsonBody(req, MAX_DECK_BODY_BYTES);
        const job = startBuildJob(body);
        sendJson(req, res, 202, { ok: true, job: publicBuildJob(job) });
        return;
      }
    }
    const buildMatch = url.pathname.match(/^\/remote\/build\/([^/]+)$/);
    if (buildMatch && req.method === "GET") {
      let id = buildMatch[1];
      try { id = decodeURIComponent(id); } catch (_) {}
      const job = buildJobs.find((j) => j.id === id);
      if (!job) {
        sendError(req, res, 404, "BUILD_JOB_NOT_FOUND",
          "משימת הבנייה לא נמצאה על המחשב. ייתכן שהשרת הופעל מחדש; " +
          "בדקו בספרייה אם המצגת כבר שם, או בנו שוב.");
        return;
      }
      sendJson(req, res, 200, { ok: true, job: publicBuildJob(job) });
      return;
    }

    /* Shared deck library (computer + paired phone). */
    if (url.pathname === "/remote/decks" && req.method === "GET") {
      sendJson(req, res, 200, { ok: true, decks: deckStore.list() });
      return;
    }
    const deckMatch = url.pathname.match(/^\/remote\/decks\/([^/]+)$/);
    if (deckMatch) {
      let rawId = deckMatch[1];
      try { rawId = decodeURIComponent(rawId); } catch (_) { /* sanitize rejects */ }
      const id = sanitizeDeckId(rawId);
      if (!id) {
        sendError(req, res, 400, "BAD_DECK_ID", "מזהה המצגת אינו תקין.");
        return;
      }
      if (req.method === "GET") {
        const record = deckStore.get(id);
        if (!record) {
          sendError(req, res, 404, "DECK_NOT_FOUND", "המצגת לא נמצאה בספרייה המשותפת.");
          return;
        }
        sendJson(req, res, 200, Object.assign({ ok: true }, record));
        return;
      }
      if (req.method === "PUT") {
        const body = await readJsonBody(req, MAX_DECK_BODY_BYTES);
        const record = deckStore.put(id, body);
        if (!record) {
          sendError(req, res, 400, "BAD_DECK_RECORD",
            "רשומת המצגת אינה תקינה: חסר תוכן מצגת (deck).");
          return;
        }
        sendJson(req, res, 200, Object.assign(
          { ok: true }, deckMetadata(record)));
        return;
      }
      if (req.method === "DELETE") {
        if (!deckStore.remove(id)) {
          sendError(req, res, 404, "DECK_NOT_FOUND", "המצגת לא נמצאה בספרייה המשותפת.");
          return;
        }
        sendJson(req, res, 200, { ok: true, id });
        return;
      }
    }

    /* Browser cancel/refresh aborts the fetch: propagate it so
       the Codex child dies and the queue frees immediately. */
    const requestAbort = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) requestAbort.abort();
    });

    if (req.method === "POST" && url.pathname === "/illustrate") {
      const body = await readJsonBody(req);
      const prompt = String(body.prompt || "").trim();
      if (!prompt) return sendError(req, res, 400, "NO_PROMPT", "חסר תיאור לאיור.");
      if (prompt.length > MAX_PROMPT_CHARS)
        return sendError(req, res, 400, "PROMPT_TOO_LONG", "תיאור האיור ארוך מדי.");
      const image = await enqueueCodex(prompt, {
        signal: requestAbort.signal,
        timeoutMs: body.timeoutMs
      });
      sendJson(req, res, 200, {
        ok: true,
        provider: "codex",
        mime: image.mime,
        image: image.buffer.toString("base64")
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/plan") {
      const body = await readJsonBody(req, MAX_PLAN_BODY_BYTES);
      const data = await enqueueCodexJob(
        () => planWithCodex(body, { signal: requestAbort.signal }),
        { signal: requestAbort.signal });
      sendJson(req, res, 200, { ok: true, provider: "codex", data });
      return;
    }

    if (req.method === "POST" && url.pathname === "/stage") {
      const body = await readJsonBody(req, MAX_BUILD_BODY_BYTES);
      const text = await enqueueCodexJob(
        () => thinkWithCodex(body, { signal: requestAbort.signal }),
        { signal: requestAbort.signal });
      sendJson(req, res, 200, { ok: true, provider: "codex", text });
      return;
    }

    if (req.method === "POST" && url.pathname === "/build-html") {
      const body = await readJsonBody(req, MAX_BUILD_BODY_BYTES);
      const html = await enqueueCodexJob(
        () => buildHtmlWithCodex(body, { signal: requestAbort.signal }),
        { signal: requestAbort.signal });
      sendJson(req, res, 200, { ok: true, provider: "codex", html });
      return;
    }

    if (req.method === "POST" && url.pathname === "/cloudflare") {
      const body = await readJsonBody(req);
      const image = await generateWithCloudflare(body,
        { signal: requestAbort.signal });
      sendJson(req, res, 200, {
        ok: true,
        provider: "cloudflare",
        mime: image.mime,
        image: image.buffer.toString("base64")
      });
      return;
    }

    sendError(req, res, 404, "NOT_FOUND", "הנתיב לא נמצא בשרת המלווה.");
  } catch (err) {
    sendError(req, res, err.status || 500, err.code || "COMPANION_ERROR",
      friendlyErrorMessage(err, "שגיאה בשרת המלווה. נסו שוב."));
  }
});

/* Long Codex requests must outlive Node's 300s defaults (see
   LONG_CODEX_REQUEST_TIMEOUT_MS): a /stage at high effort is
   silent for minutes and is bounded by the Codex timeout and
   the client's own AbortSignal, not by the socket. */
server.requestTimeout = LONG_CODEX_REQUEST_TIMEOUT_MS;
server.headersTimeout = 120000;
server.timeout = 0;

if (require.main === module) {
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error("הפורט " + PORT + " כבר תפוס: מופע שרת קודם עדיין " +
        "פועל, והוא זה שעונה לסטודיו, לא החלון הזה. אם הוא ישן, " +
        "עריכות יהיו אטיות. סגרו את כל חלונות השרת הישנים והריצו " +
        "שוב את start-companion.bat מהתיקייה החדשה.");
      /* Another instance already serves the studio: exit 0 so
         the supervisor stops instead of restarting into the same
         occupied port forever. */
      process.exit(0);
    }
    console.error("השרת המלווה לא הצליח להתחיל:", err.message);
    process.exit(1);
  });
  /* Intentional stop (Ctrl+C, supervisor shutdown): exit 0 so
     the supervisor knows not to restart. Exit 75 is reserved for
     "restart me" after a self-update. */
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      try { server.close(() => process.exit(0)); } catch (_) {
        process.exit(0);
      }
      setTimeout(() => process.exit(0), 2000).unref();
    });
  }
  autostartStatus = ensureAutostart();
  server.listen(PORT, HOST, async () => {
    console.log("Presentation Studio companion v" + COMPANION_VERSION +
      ": http://127.0.0.1:" + PORT);
    if (REMOTE_ENABLED) {
      const addresses = localAddresses();
      const lan = addresses.filter((a) => !a.tailscale);
      const tailscale = addresses.filter((a) => a.tailscale);
      console.log("");
      console.log("שלט רחוק מהטלפון: פתחו בטלפון את אחת הכתובות:");
      if (lan.length)
        lan.forEach((a) => console.log("  בבית (אותו Wi-Fi):  " + a.url));
      if (tailscale.length)
        tailscale.forEach((a) =>
          console.log("  מכל מקום (Tailscale): " + a.url));
      if (!addresses.length)
        console.log("  לא נמצאה כתובת רשת. בדקו שהמחשב מחובר ל־Wi-Fi או ל־Tailscale.");
      console.log("");
      console.log("קוד הצימוד לטלפון:");
      console.log("");
      console.log("        " + PAIRING_CODE.split("").join(" "));
      console.log("");
      console.log("הזינו את הקוד בסטודיו בטלפון פעם אחת; אחר כך הטלפון נשאר מצומד.");
      console.log("אם Windows שואל על חומת האש, אשרו גישה לרשת פרטית (Private network).");
      console.log("המחשב צריך להישאר דלוק, לא במצב שינה, עם החלון הזה פתוח.");
      console.log("");
    } else {
      console.log("מצב מקומי בלבד (PRESENTATION_STUDIO_REMOTE=0): הטלפון לא יוכל להתחבר.");
    }
    const freshness = studioFreshness();
    if (!freshness.fresh) {
      console.log("");
      console.log("WARNING: the studio files next to companion/ are OLD");
      console.log("(missing: " + freshness.missing.join(", ") + ").");
      console.log("The phone will get a pairing + update page instead");
      console.log("of the old studio. Pair, tap update on the phone, or");
      console.log("run update-companion.bat again to refresh everything.");
      console.log("");
    }
    const health = await refreshHealth();
    console.log(health.codex.message);
    if (health.codex.path) console.log("Codex:", health.codex.path);
    console.log("הפעלה אוטומטית:", autostartStatus.message);
    console.log("מהטלפון המצומד אפשר גם לעדכן את המחשב ולשלוח משימות פיתוח, בהגדרות ← שלט מהטלפון.");
    console.log("השאירו את החלון פתוח בזמן בניית מצגות. לעצירה: Ctrl+C");
  });
}

module.exports = {
  server,
  findCodex,
  codexHealth,
  fastHealth,
  quickHealth,
  generateWithCodex,
  planWithCodex,
  thinkWithCodex,
  buildHtmlWithCodex,
  normalizeCodexModel,
  normalizeCodexEffort,
  codexExecArgs,
  buildHtmlPromptFromFields,
  extractHtmlDocument,
  extractHtmlFragment,
  buildPlanPromptFromFields,
  extractPlanJson,
  generateWithCloudflare,
  parseImageGenerationFeature,
  classifyCodexFailure,
  harvestCodexImage,
  extractBase64ImageFromRollout,
  imageMime,
  isAllowedOrigin,
  /* v11 remote control, exported for tests/companion-remote.test.js */
  isLoopbackAddress,
  isTailscaleAddress,
  isSelfOrigin,
  localAddresses,
  timingSafeEqualString,
  hashToken,
  createTokenStore,
  createPairingLimiter,
  resolveStaticPath,
  sanitizeDeckId,
  normalizeDeckRecord,
  deckMetadata,
  createDeckStore,
  healthForRequest,
  studioFreshness,
  studioVersion,
  staleStudioPage,
  /* v12 phone task remote, exported for tests */
  ensureAutostart,
  autostartLauncherContent,
  extractZip,
  findUpdateRoot,
  updateExcluded,
  performSelfUpdate,
  startSelfUpdate,
  startDevTask,
  cancelDevTask,
  publicDevJob,
  startBuildJob,
  publicBuildJob,
  loadStudioEngine,
  engineFetch,
  friendlyErrorMessage,
  LONG_CODEX_REQUEST_TIMEOUT_MS,
  PLAN_TIMEOUT_MS,
  BUILD_TIMEOUT_MS,
  buildCheckpointFingerprint,
  loadBuildCheckpoint,
  saveBuildCheckpoint,
  clearBuildCheckpoint,
  validBuildCheckpoint,
  remoteStatus,
  PAIRING_CODE,
  REMOTE_ENABLED,
  COMPANION_VERSION
};
