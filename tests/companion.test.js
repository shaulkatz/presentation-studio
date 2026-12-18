"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const root = path.join(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-companion-test-"));
const fakeCodex = path.join(tmp, "codex");
const codexHome = path.join(tmp, "codex-home");
fs.mkdirSync(codexHome, { recursive: true });

fs.writeFileSync(fakeCodex, `#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("codex-cli 9.9.9-test"); process.exit(0); }
if (args[0] === "login") { console.log("Logged in using ChatGPT"); process.exit(0); }
if (args[0] === "features") { console.log("image_generation stable true"); process.exit(0); }
if (args[0] === "exec") {
  let prompt = "";
  process.stdin.on("data", (d) => { prompt += d; });
  process.stdin.on("end", () => {
    if (!prompt.includes("specific test scene")) {
      console.error("prompt was not delivered on stdin");
      process.exit(2);
    }
    const png = Buffer.alloc(4096);
    Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]).copy(png);
    fs.writeFileSync(path.join(process.cwd(), "result.png"), png);
    console.error("session id: 123e4567-e89b-12d3-a456-426614174000");
    console.log("./result.png");
  });
  return;
}
console.error("unknown fake codex command", args);
process.exit(1);
`, { mode: 0o755 });

const port = 18765;
const server = spawn(process.execPath, [path.join(root, "companion", "server.js")], {
  env: Object.assign({}, process.env, {
    CODEX_PATH: fakeCodex,
    CODEX_HOME: codexHome,
    PRESENTATION_STUDIO_COMPANION_PORT: String(port)
  }),
  stdio: ["ignore", "pipe", "pipe"]
});
let serverLog = "";
server.stdout.on("data", (d) => { serverLog += d; });
server.stderr.on("data", (d) => { serverLog += d; });

async function waitForHealth() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { Origin: "https://shaulkatz.github.io" }
      });
      if (res.ok) return res;
    } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("companion did not start. Log:\n" + serverLog);
}

(async () => {
  try {
    const healthRes = await waitForHealth();
    assert.strictEqual(
      healthRes.headers.get("access-control-allow-origin"),
      "https://shaulkatz.github.io");
    assert.strictEqual(
      healthRes.headers.get("access-control-allow-private-network"), "true");
    const health = await healthRes.json();
    assert.strictEqual(health.codex.ready, true);
    assert.strictEqual(health.codex.loggedIn, true);
    assert.strictEqual(health.codex.imageGeneration, true);
    console.log("✓ companion health with fake Codex");

    const blocked = await fetch(`http://127.0.0.1:${port}/health`, {
      headers: { Origin: "https://evil.example" }
    });
    assert.strictEqual(blocked.status, 403);
    console.log("✓ companion rejects disallowed origin");

    const illustrated = await fetch(`http://127.0.0.1:${port}/illustrate`, {
      method: "POST",
      headers: {
        Origin: "https://shaulkatz.github.io",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: "a specific test scene" })
    });
    assert.strictEqual(illustrated.status, 200);
    const payload = await illustrated.json();
    assert.strictEqual(payload.provider, "codex");
    assert.strictEqual(payload.mime, "image/png");
    assert.ok(Buffer.from(payload.image, "base64").length >= 4096);
    console.log("✓ companion generates through fake Codex and returns base64");

    const badCloudflare = await fetch(`http://127.0.0.1:${port}/cloudflare`, {
      method: "POST",
      headers: {
        Origin: "null",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        accountId: "not-an-account",
        token: "x",
        model: "@cf/black-forest-labs/flux-1-schnell",
        prompt: "test"
      })
    });
    assert.strictEqual(badCloudflare.status, 400);
    const badPayload = await badCloudflare.json();
    assert.strictEqual(badPayload.code, "CLOUDFLARE_BAD_ACCOUNT");
    console.log("✓ companion validates Cloudflare proxy input");

    console.log("All companion mock tests passed.");
  } finally {
    server.kill("SIGTERM");
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  console.error(serverLog);
  process.exit(1);
});
