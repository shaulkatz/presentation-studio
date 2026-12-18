#!/usr/bin/env node
/*
 * Presentation Studio local companion.
 *
 * Runs only on 127.0.0.1 and lets the static studio use the locally
 * installed, subscription-authenticated Muse for illustrations.
 * It also proxies Cloudflare Workers AI, because api.cloudflare.com
 * does not provide the CORS headers a browser page needs.
 *
 * No dependencies. Requires Node.js 18+ (for global fetch).
 */
"use strict";

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const HOST = "127.0.0.1";
const PORT = Number(process.env.PRESENTATION_STUDIO_COMPANION_PORT || 17321);
const CODEX_TIMEOUT_MS = Number(process.env.PRESENTATION_STUDIO_CODEX_TIMEOUT_MS || 300000);
const COMMAND_TIMEOUT_MS = 15000;
const MAX_BODY_BYTES = 128 * 1024;
const MAX_PROMPT_CHARS = 6000;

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

function corsHeaders(req) {
  const origin = req.headers.origin || "";
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (origin && isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function sendJson(req, res, status, body) {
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

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        const err = new Error("הבקשה גדולה מדי.");
        err.status = 413;
        err.code = "BODY_TOO_LARGE";
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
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
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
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
      err.stdout = stdout;
      err.stderr = stderr;
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: code == null ? 1 : code, stdout, stderr });
    });

    if (options.stdin != null) child.stdin.end(options.stdin);
    else child.stdin.end();
  });
}

let healthCache = null;
let healthCacheAt = 0;
async function codexHealth(force) {
  if (!force && healthCache && Date.now() - healthCacheAt < 30000) return healthCache;
  const codexPath = findCodex();
  const health = {
    ok: true,
    service: "presentation-studio-companion",
    version: 1,
    codex: {
      found: !!codexPath,
      path: codexPath || null,
      version: null,
      loggedIn: false,
      imageGeneration: null,
      ready: false,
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
    const text = features.stdout + "\n" + features.stderr;
    if (/image_generation/.test(text)) {
      health.codex.imageGeneration = !/image_generation[^\n]*(false|disabled|off)/i.test(text);
    }
  } catch (_) { /* older builds may not expose the list */ }

  health.codex.ready = health.codex.found && health.codex.loggedIn &&
    health.codex.imageGeneration !== false;
  health.codex.message = health.codex.ready
    ? "Codex מקומי מוכן ליצירת איורים מהמנוי."
    : !health.codex.loggedIn
      ? "Codex מותקן אבל לא מחובר. הריצו פעם אחת: codex login"
      : "יצירת תמונות אינה מופעלת ב־Codex CLI הזה. עדכנו את Codex או הפעילו image_generation.";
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
          if (stat.mtimeMs >= sinceMs - 5000 && (!best || stat.mtimeMs > best.mtimeMs))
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

  const sessionMatch = String(outputText || "").match(/session id:\s*([0-9a-f-]{36})/i);
  const sessionId = sessionMatch ? sessionMatch[1] : "";
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  if (sessionId) {
    const generated = newestImageIn(path.join(codexHome, "generated_images", sessionId), startedAt);
    if (generated) return generated;
    const fromRollout = extractBase64ImageFromRollout(sessionId);
    if (fromRollout) return fromRollout;
  }
  // Some builds do not print a parseable session id in the captured stream.
  return newestImageIn(path.join(codexHome, "generated_images"), startedAt);
}

function classifyCodexFailure(text, code) {
  const lower = String(text || "").toLowerCase();
  if (/not logged|logged out|login required|unauthenticated|401|403/.test(lower))
    return { status: 503, code: "CODEX_NOT_LOGGED_IN",
      message: "Codex לא מחובר למנוי. הריצו פעם אחת במחשב: codex login" };
  if (/image_generation|image generation/.test(lower) &&
      /disabled|not available|unknown feature|unsupported/.test(lower))
    return { status: 503, code: "CODEX_IMAGE_GENERATION_UNAVAILABLE",
      message: "יצירת תמונות אינה זמינה ב־Codex CLI המותקן. עדכנו את Codex ונסו שוב." };
  if (/rate limit|quota|usage limit|too many requests|429/.test(lower))
    return { status: 429, code: "CODEX_QUOTA",
      message: "מכסת Codex במנוי נגמרה או הוגבלה זמנית." };
  return { status: 502, code: "CODEX_FAILED",
    message: "Codex לא הצליח ליצור את האיור" + (code != null ? " (קוד יציאה " + code + ")" : "") + "." };
}

async function generateWithCodex(prompt) {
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
  if (health.codex.imageGeneration === false) {
    const err = new Error(health.codex.message);
    err.status = 503; err.code = "CODEX_IMAGE_GENERATION_UNAVAILABLE";
    throw err;
  }

  const codexPath = health.codex.path;
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "presentation-studio-codex-"));
  const startedAt = Date.now();
  const instruction = [
    "You DO have a built-in image generation tool. Use it now; do not say you cannot create images.",
    "Generate exactly ONE landscape raster illustration for a presentation slide.",
    "Save or copy the final image to ./result.png in the current working directory.",
    "Do not create SVG, HTML, code, diagrams made of shapes, or a placeholder.",
    "No text, letters, numbers, signs, logos or watermark in the image.",
    "Illustration brief:",
    prompt,
    "When finished, reply with only the file path."
  ].join("\n");

  const baseArgs = [
    "exec",
    "--skip-git-repo-check",
    "--sandbox", "workspace-write",
    "--cd", workDir,
    "-c", "project_doc_max_bytes=0",
    "-c", 'model_reasoning_effort="low"',
    "-o", path.join(workDir, "last-message.txt")
  ];

  try {
    let result = await runCommand(
      codexPath,
      baseArgs.concat(["--enable", "image_generation", "-"]),
      { cwd: workDir, stdin: instruction, timeoutMs: CODEX_TIMEOUT_MS }
    );
    let combined = result.stdout + "\n" + result.stderr;
    if (result.code !== 0 && /unknown (argument|flag|feature)|unexpected argument|--enable/i.test(combined)) {
      result = await runCommand(codexPath, baseArgs.concat(["-"]),
        { cwd: workDir, stdin: instruction, timeoutMs: CODEX_TIMEOUT_MS });
      combined = result.stdout + "\n" + result.stderr;
    }

    const image = harvestCodexImage(workDir, combined, startedAt);
    if (image) return image;

    const failure = classifyCodexFailure(combined, result.code);
    const err = new Error(result.code === 0
      ? "Codex סיים בלי להחזיר קובץ תמונה. ייתכן שיצירת התמונות כבויה או שהמכסה נגמרה."
      : failure.message);
    err.status = result.code === 0 ? 502 : failure.status;
    err.code = result.code === 0 ? "CODEX_NO_IMAGE" : failure.code;
    throw err;
  } catch (err) {
    if (err && err.code === "TIMEOUT") {
      const timeout = new Error("יצירת האיור ב־Codex לקחה יותר מדי זמן ועצרה.");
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

async function generateWithCloudflare(body) {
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
        { method: "POST", headers: { Authorization: "Bearer " + token }, body: form }
      );
    } else {
      const payload = { prompt: prompt.slice(0, 2048) };
      if (model.endsWith("flux-1-schnell")) payload.steps = 4;
      response = await fetch(
        "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/ai/run/" + model,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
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

/* Serialize Codex jobs: one subscription session at a time keeps quota
   and latency predictable. Cloudflare proxy calls can run in parallel. */
let codexQueue = Promise.resolve();
function enqueueCodex(prompt) {
  const job = codexQueue.then(() => generateWithCodex(prompt));
  codexQueue = job.catch(() => {});
  return job;
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || "";
  if (origin && !isAllowedOrigin(origin)) {
    sendError(req, res, 403, "ORIGIN_NOT_ALLOWED", "מקור הדף אינו מורשה להשתמש בשרת המקומי.");
    return;
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  const url = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
  try {
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      const health = await codexHealth(url.searchParams.get("force") === "1");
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
        sendJson(req, res, 200, health);
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/illustrate") {
      const body = await readJsonBody(req);
      const prompt = String(body.prompt || "").trim();
      if (!prompt) return sendError(req, res, 400, "NO_PROMPT", "חסר תיאור לאיור.");
      if (prompt.length > MAX_PROMPT_CHARS)
        return sendError(req, res, 400, "PROMPT_TOO_LONG", "תיאור האיור ארוך מדי.");
      const image = await enqueueCodex(prompt);
      sendJson(req, res, 200, {
        ok: true,
        provider: "codex",
        mime: image.mime,
        image: image.buffer.toString("base64")
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/cloudflare") {
      const body = await readJsonBody(req);
      const image = await generateWithCloudflare(body);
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
      err.message || "שגיאה בשרת המלווה.");
  }
});

if (require.main === module) {
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error("הפורט " + PORT + " כבר תפוס. כנראה השרת המלווה כבר פועל.");
    } else {
      console.error("השרת המלווה לא הצליח להתחיל:", err.message);
    }
    process.exit(1);
  });
  server.listen(PORT, HOST, async () => {
    console.log("Presentation Studio companion: http://" + HOST + ":" + PORT);
    const health = await codexHealth(true);
    console.log(health.codex.message);
    if (health.codex.path) console.log("Codex:", health.codex.path);
    console.log("השאירו את החלון פתוח בזמן בניית מצגות. לעצירה: Ctrl+C");
  });
}

module.exports = {
  server,
  findCodex,
  codexHealth,
  generateWithCodex,
  generateWithCloudflare,
  harvestCodexImage,
  extractBase64ImageFromRollout,
  imageMime,
  isAllowedOrigin
};
