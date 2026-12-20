"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const root = path.join(__dirname, "..");

/* update-companion.bat: ASCII + CRLF only, pure batch with no
   self-extraction. Both earlier designs died on the user's Windows:
   the inline -split '###POWERSHELL###' header with "Unexpected token",
   then marker-line extraction into a temp .ps1 with "Could not extract
   the updater script" (a raw GitHub download can also arrive with LF
   endings, which breaks goto labels). So: no marker, no reading its
   own file, no goto/labels. Download via curl.exe + tar.exe (built
   into Windows 10+), PowerShell only as self-contained one-liners. */
{
  const bat = fs.readFileSync(
    path.join(root, "companion", "update-companion.bat"));
  assert.ok(bat.every((b) => b < 128), "updater is ASCII only");
  const text = bat.toString("ascii");
  assert.ok(!/(^|[^\r])\n/.test(text), "updater uses CRLF line endings");
  assert.ok(!text.includes("-split"), "updater does not use -split");
  assert.ok(!text.includes("POWERSHELL###"), "no split marker token");
  assert.ok(!text.includes("POWERSHELL-START"), "no extraction marker line");
  assert.ok(!text.includes("PS_SELF"), "updater never reads its own file");
  assert.ok(!/^\s*:/m.test(text), "updater has no labels (LF-safe)");
  assert.ok(!/\bgoto\b/i.test(text), "updater has no goto (LF-safe)");
  assert.ok(text.includes("curl.exe -L --fail"),
    "updater downloads with curl.exe");
  assert.ok(text.includes(
    "https://github.com/shaulkatz/presentation-studio/archive/refs/heads/main.zip"),
    "updater downloads the repo zip from GitHub");
  assert.ok(text.includes("tar.exe -xf"), "updater extracts with tar.exe");
  assert.ok(text.includes('start /min "" "start-companion.bat"'),
    "updater restarts the companion minimized");
  console.log("✓ update-companion.bat is pure batch, no self-extraction");
}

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
if (args[0] === "features") {
  const off = process.env.CODEX_HOME &&
    fs.existsSync(path.join(process.env.CODEX_HOME, "features-off"));
  console.log("image_generation stable " + (off ? "false" : "true"));
  process.exit(0);
}
if (args[0] === "exec") {
  let prompt = "";
  process.stdin.on("data", (d) => { prompt += d; });
  process.stdin.on("end", () => {
    if (prompt.includes("1024x576") && process.env.CODEX_HOME) {
      fs.writeFileSync(path.join(process.env.CODEX_HOME, "last-illustrate.json"),
        JSON.stringify({ args, prompt }));
    }
    if ((prompt.includes("STAGE_TEST") || prompt.includes("BUILD_TEST") ||
         prompt.includes("PLAN_TEST")) && process.env.CODEX_HOME) {
      fs.writeFileSync(path.join(process.env.CODEX_HOME, "last-text.json"),
        JSON.stringify({ args, prompt }));
    }
    if (prompt.includes("SLOW_TEXT_TEST")) {
      setTimeout(() => {
        const frag = '<svg class="slow"><path d="M1 1"/></svg>';
        const oi = args.indexOf("-o");
        if (oi >= 0) fs.writeFileSync(args[oi + 1], frag);
        console.log(frag);
      }, 4000);
      return;
    }
    if (prompt.includes("SLOW_IMAGE_TEST")) {
      setTimeout(() => {
        const png = Buffer.alloc(4096);
        Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]).copy(png);
        fs.writeFileSync(path.join(process.cwd(), "result.png"), png);
        console.log("DONE");
      }, 4000);
      return;
    }
    if (prompt.includes("RETRY_IMAGE_TEST")) {
      const countFile = path.join(process.env.CODEX_HOME, "retry-count");
      const n = fs.existsSync(countFile)
        ? Number(fs.readFileSync(countFile, "utf8")) + 1 : 1;
      fs.writeFileSync(countFile, String(n));
      fs.writeFileSync(path.join(process.env.CODEX_HOME, "last-illustrate.json"),
        JSON.stringify({ args, prompt }));
      if (n === 1) { console.log("I cannot create images here."); return; }
      const png2 = Buffer.alloc(4096);
      Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]).copy(png2);
      fs.writeFileSync(path.join(process.cwd(), "result.png"), png2);
      console.log("DONE");
      return;
    }
    if (prompt.includes("STAGE_TEST")) {
      const text = "תוצר שלב חשיבה מפורט על החומר, העלילה והעיצוב, עם מנגנון, ראיות, רצף שקפים, עולם חזותי מקורי והנפשות חתימה שמסבירות את הנושא.";
      const oi = args.indexOf("-o");
      if (oi >= 0) fs.writeFileSync(args[oi + 1], text);
      console.log(text);
      return;
    }
    if (prompt.includes("QUOTA_TEST")) {
      console.error("rate limit: usage limit reached");
      process.exit(1);
    }
    if (prompt.includes("FRAGMENT_TEST")) {
      const frag = '<svg class="heart" aria-label="anatomical heart"><path d="M1 1"/></svg>';
      const oi = args.indexOf("-o");
      if (oi >= 0) fs.writeFileSync(args[oi + 1], frag);
      console.log(frag);
      return;
    }
    if (prompt.includes("BUILD_TEST")) {
      const slides = [0,1,2,3].map((i) =>
        '<section class="slide" data-slide><h1>שקופית ' + (i + 1) + '</h1>' +
        '<aside class="notes">הערות</aside></section>').join("");
      const html = '<!DOCTYPE html><html lang="he" dir="rtl"><head><title>מאפס</title></head><body>' +
        slides + '<script>window.__PS_GOTO__=function(){};<\/script></body></html>';
      const oi = args.indexOf("-o");
      if (oi >= 0) fs.writeFileSync(args[oi + 1], html);
      console.log(html);
      return;
    }
    if (prompt.includes("PLAN_TEST") || prompt.includes("air conditioner")) {
      const plan = {
        title: "מזגן", subtitle: "איך הוא עובד",
        styleBrief: { name: "נחושת קרה", concept: "צינורות נחושת על רקע כהה",
          palette: { background: "#101820", surface: "#1b2836", ink: "#f2f6fa",
            muted: "#a9bccd", accent: "#e08a4c", accent2: "#57b8c9" },
          typography: { display: "grotesque", body: "humanist",
            headlineWeight: 900, headlineScale: 1.2, tracking: "tight" },
          material: "brushed copper and cold glass",
          composition: "bold poster blocks",
          illustrationStyle: "flat editorial, copper pipes",
          motif: "copper pipe bends", avoid: ["purple gradient"] },
        visualStyle: "flat editorial, copper pipes",
        slides: [0,1,2,3,4,5].map((i) => ({
          kind: "bullets", composition: ["bleed","poster","split","stage"][i % 4],
          heading: "שקף " + (i + 1), bullets: ["נקודה"], notes: "הערות",
          illustrationPrompt: "air conditioner cutaway", icon: "gear",
          imageQuery: "air conditioner",
          visualPlan: { type: "layered-build", baseScene: "cutaway",
            steps: [{ title: "שלב", caption: "הסבר", scene: "coil", labels: [] }] }
        })),
        closingHeading: "סיום", closingText: "נקודה אחרונה"
      };
      const oi = args.indexOf("-o");
      if (oi >= 0) fs.writeFileSync(args[oi + 1], JSON.stringify(plan));
      console.log(JSON.stringify(plan));
      return;
    }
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
      if (res.ok) {
        const data = await res.clone().json().catch(() => null);
        if (data && data.codex && data.codex.imageGeneration === true)
          return res;
      }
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
    assert.strictEqual(health.version, 18);
    assert.strictEqual(health.capabilities.plan, true);
    assert.strictEqual(health.capabilities.buildHtml, true);
    assert.strictEqual(health.capabilities.fragmentEdit, true);
    assert.strictEqual(health.capabilities.stagedBuild, true);
    assert.strictEqual(health.capabilities.codexModel, true);
    assert.strictEqual(health.capabilities.illustrate, true);
    assert.strictEqual(health.capabilities.fastIllustrate, true);
    assert.strictEqual(health.codex.planningReady, true);
    console.log("✓ companion health v18 with staged build and fast illustration path");

    /* instant ping + PNA preflight from the public HTTPS studio */
    const ping = await fetch(`http://127.0.0.1:${port}/ping`, {
      headers: { Origin: "https://shaulkatz.github.io" }
    });
    assert.strictEqual(ping.status, 200);
    assert.strictEqual((await ping.json()).service,
      "presentation-studio-companion");
    const preflight = await fetch(`http://127.0.0.1:${port}/build-html`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://shaulkatz.github.io",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
        "Access-Control-Request-Private-Network": "true"
      }
    });
    assert.strictEqual(preflight.status, 204);
    assert.strictEqual(
      preflight.headers.get("access-control-allow-private-network"), "true");
    assert.strictEqual(
      preflight.headers.get("access-control-allow-origin"),
      "https://shaulkatz.github.io");
    assert.ok((preflight.headers.get("access-control-allow-headers") || "")
      .includes("content-type"), "preflight echoes requested headers");
    console.log("✓ companion ping instant, PNA preflight answered");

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
    const illCall = JSON.parse(fs.readFileSync(
      path.join(codexHome, "last-illustrate.json"), "utf8"));
    assert.ok(illCall.args.some((a) => a.includes('model_reasoning_effort="minimal"')),
      "illustration runs at minimal effort, args: " + illCall.args.join(" "));
    assert.ok(!illCall.args.includes("--enable"),
      "no --enable retry path when image_generation already on");
    assert.match(illCall.prompt, /1024x576/);
    assert.match(illCall.prompt, /medium quality/);
    assert.match(illCall.prompt, /exactly once/);
    assert.match(illCall.prompt, /Do not inspect/);
    assert.match(illCall.prompt, /Brief fidelity is absolute/,
      "user request dominates the illustration brief");
    assert.match(illCall.prompt,
      /never substitute a realistic or photographic rendering/);
    console.log("✓ illustration path: minimal effort, one 1024x576 image, no extra turns");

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

    const planned = await fetch(`http://127.0.0.1:${port}/plan`, {
      method: "POST",
      headers: {
        Origin: "https://shaulkatz.github.io",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: "PLAN_TEST תכנן מצגת מזגן בדיוק 8 שקופיות",
        model: "gpt-6.3-astra", effort: "high" })
    });
    assert.strictEqual(planned.status, 200);
    const planPayload = await planned.json();
    assert.strictEqual(planPayload.provider, "codex");
    assert.strictEqual(planPayload.data.slides.length, 6);
    assert.ok(planPayload.data.styleBrief, "free-hand styleBrief returned");
    assert.ok(new Set(planPayload.data.slides.map((x) => x.composition)).size >= 3,
      "varied compositions");
    const planCall = JSON.parse(fs.readFileSync(
      path.join(codexHome, "last-text.json"), "utf8"));
    assert.ok(planCall.args.includes("-m") &&
      planCall.args.includes("gpt-6.3-astra") &&
      planCall.args.some((a) => a.includes('model_reasoning_effort="high"')),
      "plan runs on selected model/effort: " + planCall.args.join(" "));
    console.log("✓ companion /plan returns structured outline from fake Codex");

    const staged = await fetch(`http://127.0.0.1:${port}/stage`, {
      method: "POST",
      headers: {
        Origin: "https://shaulkatz.github.io",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: "STAGE_TEST שלב חשיבה",
        stage: "material", model: "gpt-6.3-astra", effort: "high" })
    });
    assert.strictEqual(staged.status, 200);
    const stagedPayload = await staged.json();
    assert.strictEqual(stagedPayload.provider, "codex");
    assert.ok(stagedPayload.text.includes("שלב חשיבה"));
    const stageCall = JSON.parse(fs.readFileSync(
      path.join(codexHome, "last-text.json"), "utf8"));
    assert.ok(stageCall.args.includes("gpt-6.3-astra") &&
      stageCall.args.some((a) => a.includes('model_reasoning_effort="high"')),
      "stage runs on Astra 6.3 high");
    const badModel = await fetch(`http://127.0.0.1:${port}/stage`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "STAGE_TEST", model: "bad;rm" })
    });
    assert.strictEqual(badModel.status, 400);
    assert.strictEqual((await badModel.json()).code, "CODEX_BAD_MODEL");
    console.log("✓ companion /stage runs one thinking stage on selected model");

    const plannedFields = await fetch(`http://127.0.0.1:${port}/plan`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ request: "how an air conditioner works", slideCount: 8 })
    });
    assert.strictEqual(plannedFields.status, 200);
    assert.strictEqual((await plannedFields.json()).data.slides.length, 6);
    console.log("✓ companion /plan accepts fields-only body");

    const quota = await fetch(`http://127.0.0.1:${port}/plan`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "QUOTA_TEST" })
    });
    assert.strictEqual(quota.status, 429);
    assert.strictEqual((await quota.json()).code, "CODEX_QUOTA");
    console.log("✓ companion /plan surfaces quota as 429 for API fallback");

    const built = await fetch(`http://127.0.0.1:${port}/build-html`, {
      method: "POST",
      headers: {
        Origin: "https://shaulkatz.github.io",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: "BUILD_TEST בנה מצגת מאפס בדיוק 4 שקופיות",
        model: "gpt-6.3-astra", effort: "high" })
    });
    assert.strictEqual(built.status, 200);
    const builtPayload = await built.json();
    assert.strictEqual(builtPayload.provider, "codex");
    assert.ok(builtPayload.html.startsWith("<!DOCTYPE html>"), "standalone html");
    assert.strictEqual((builtPayload.html.match(/section class="slide"/g) || []).length, 4);
    const buildCall = JSON.parse(fs.readFileSync(
      path.join(codexHome, "last-text.json"), "utf8"));
    assert.ok(buildCall.args.includes("gpt-6.3-astra") &&
      buildCall.args.some((a) => a.includes('model_reasoning_effort="high"')),
      "final design runs on Astra 6.3 high");
    console.log("✓ companion /build-html returns standalone HTML from fake Codex");

    const builtQuota = await fetch(`http://127.0.0.1:${port}/build-html`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "QUOTA_TEST" })
    });
    assert.strictEqual(builtQuota.status, 429);
    assert.strictEqual((await builtQuota.json()).code, "CODEX_QUOTA");
    console.log("✓ companion /build-html surfaces quota as 429 for API fallback");

    /* AI edit prompt with embedded illustrations passes 1MB:
       must reach Codex, not die as "server unavailable" */
    const big = await fetch(`http://127.0.0.1:${port}/build-html`, {
      method: "POST",
      headers: {
        Origin: "https://shaulkatz.github.io",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: "BUILD_TEST " + "x".repeat(1500000) })
    });
    assert.strictEqual(big.status, 200,
      "1.5MB build prompt accepted, got " + big.status);
    assert.ok((await big.json()).html.includes("שקופית"));
    console.log("✓ companion accepts >1MB edit prompt with embedded images");

    /* scoped edit: fragment mode returns only the element, never
       a forced full document (the 277-second whole-deck edit) */
    const fragRes = await fetch(`http://127.0.0.1:${port}/build-html`, {
      method: "POST",
      headers: {
        Origin: "https://shaulkatz.github.io",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: "FRAGMENT_TEST החלף את הלב",
        mode: "element", effort: "low" })
    });
    assert.strictEqual(fragRes.status, 200);
    const fragPayload = await fragRes.json();
    assert.ok(fragPayload.html.startsWith("<svg"), "fragment returned");
    assert.ok(!fragPayload.html.includes("<!DOCTYPE"),
      "no forced full document in fragment mode");
    console.log("✓ companion fragment mode returns one element only");

    /* Separate queues: an illustration must not wait behind a
       minutes-long text job (the 150s heart behind a cancelled
       SVG-drawing edit). */
    const slowTextAbort = new AbortController();
    const slowText = fetch(`http://127.0.0.1:${port}/build-html`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "SLOW_TEXT_TEST", mode: "element" }),
      signal: slowTextAbort.signal
    }).catch(() => null);
    await new Promise((r) => setTimeout(r, 300));
    let t0 = Date.now();
    const fastImg = await fetch(`http://127.0.0.1:${port}/illustrate`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "a specific test scene", timeoutMs: 90000 })
    });
    assert.strictEqual(fastImg.status, 200);
    assert.ok(Date.now() - t0 < 2500,
      "illustration did not queue behind slow text job (" +
        (Date.now() - t0) + "ms)");
    console.log("✓ illustration queue is separate from text jobs");
    /* Cancelling the text job kills its Codex child server-side */
    slowTextAbort.abort();
    await slowText;

    /* Cancelling an illustration kills it and frees its queue */
    const slowImgAbort = new AbortController();
    const slowImg = fetch(`http://127.0.0.1:${port}/illustrate`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "SLOW_IMAGE_TEST heart" }),
      signal: slowImgAbort.signal
    }).catch(() => null);
    await new Promise((r) => setTimeout(r, 300));
    slowImgAbort.abort();
    await slowImg;
    t0 = Date.now();
    const afterCancel = await fetch(`http://127.0.0.1:${port}/illustrate`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "a specific test scene" })
    });
    assert.strictEqual(afterCancel.status, 200);
    assert.ok(Date.now() - t0 < 2500,
      "cancelled illustration freed the queue (" + (Date.now() - t0) + "ms)");
    console.log("✓ cancel kills the Codex child and frees the queue");

    /* No-image run retries inside the server with the feature
       forced on and higher effort, before any free fallback */
    const retried = await fetch(`http://127.0.0.1:${port}/illustrate`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "RETRY_IMAGE_TEST specific test scene" })
    });
    assert.strictEqual(retried.status, 200,
      "no-image first attempt retried to success, got " + retried.status);
    assert.strictEqual(
      fs.readFileSync(path.join(codexHome, "retry-count"), "utf8"), "2",
      "exactly two Codex attempts");
    const retryCall = JSON.parse(fs.readFileSync(
      path.join(codexHome, "last-illustrate.json"), "utf8"));
    assert.ok(retryCall.args.includes("--enable"),
      "retry forces --enable image_generation");
    assert.ok(retryCall.args.some((a) => a.includes('model_reasoning_effort="low"')),
      "retry runs at low effort, not minimal");
    console.log("✓ no-image Codex run retries with feature forced on");

    /* Feature flag off in config must not block pre-emptively:
       health still ready, illustration runs with --enable */
    fs.writeFileSync(path.join(codexHome, "features-off"), "1");
    const offHealth = await (await fetch(
      `http://127.0.0.1:${port}/health?force=1`,
      { headers: { Origin: "null" } })).json();
    assert.strictEqual(offHealth.codex.imageGeneration, false);
    assert.strictEqual(offHealth.codex.ready, true,
      "flag off in config does not make Codex unready");
    const flagOffImg = await fetch(`http://127.0.0.1:${port}/illustrate`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "a specific test scene" })
    });
    assert.strictEqual(flagOffImg.status, 200,
      "illustration runs despite flag off, got " + flagOffImg.status);
    const flagOffCall = JSON.parse(fs.readFileSync(
      path.join(codexHome, "last-illustrate.json"), "utf8"));
    assert.ok(flagOffCall.args.includes("--enable"),
      "--enable passed when flag is off in config");
    fs.rmSync(path.join(codexHome, "features-off"), { force: true });
    console.log("✓ flag off in config: Codex tries with --enable, no pre-emptive block");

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
