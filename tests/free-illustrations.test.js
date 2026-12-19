"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const storage = new Map();
const context = {
  console,
  setTimeout,
  clearTimeout,
  Promise,
  localStorage: {
    getItem: (k) => storage.has(k) ? storage.get(k) : null,
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k)
  },
  document: { getElementById: () => null, querySelectorAll: () => [] },
  fetch: async () => { throw new Error("fetch mock not installed"); }
};
context.window = context;
context.globalThis = context;
vm.createContext(context);

for (const file of ["js/themes.js", "js/model.js", "js/style-guide.js",
                    "js/visual-story.js", "js/free-style.js",
                    "js/self-review.js", "js/free-illustrations.js", "js/media.js", "js/ai.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
}
const PS = context.PS;
const tinyImage = "data:image/png;base64," + "A".repeat(2000);

function makeDeck() {
  const slide = () => ({
    id: Math.random().toString(36),
    layout: "bullets",
    variant: 0,
    notes: "",
    elements: [{
      id: Math.random().toString(36), type: "text", role: "heading",
      text: "כותרת", x: 96, y: 96, w: 900, h: 80, z: 1,
      fontSize: 54, fontFamily: "", color: "#fff"
    }]
  });
  return { title: "בדיקה", theme: "cinematic", slides: [slide(), slide(), slide(), slide()] };
}
const items = [1, 2].map((n) => ({
  kind: "bullets",
  heading: "שקף " + n,
  bullets: ["נקודה"],
  illustrationPrompt: "a specific scene " + n,
  icon: "bulb",
  imageQuery: "electricity"
}));
const cfSettings = {
  cloudflareAccountId: "a".repeat(32),
  cloudflareToken: "test-token",
  cloudflareModel: "@cf/black-forest-labs/flux-1-schnell",
  cloudflareWorkerUrl: ""
};

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  };
}

async function scenario(name, fetchMock, settings) {
  const calls = [];
  context.fetch = async (url, options) => {
    calls.push({ url: String(url), options: options || {} });
    return fetchMock(String(url), options || {}, calls);
  };
  PS.findFreeImage = async () => null;
  const deck = makeDeck();
  const statuses = [];
  await PS.enrichDeckVisuals(deck, items, "cinematic", {
    visualMode: "free-ai",
    freeIllustration: settings,
    data: { visualStyle: "flat editorial illustration" },
    onStatus: (s) => statuses.push(s),
    onProgress: () => {}
  });
  const images = deck.slides.slice(1, 3).map((slide) =>
    slide.elements.filter((el) => el.type === "image").length);
  const icons = deck.slides.slice(1, 3).map((slide) =>
    slide.elements.filter((el) => el.type === "icon").length);
  console.log("✓", name, "-", deck.visualSummary);
  return { deck, calls, images, icons, statuses };
}

(async () => {
  // 1. Codex companion available and ready.
  let r = await scenario("Codex זמין", async (url) => {
    if (url.endsWith("/health")) return jsonResponse(200, {
      service: "presentation-studio-companion",
      codex: { ready: true, found: true, loggedIn: true, imageGeneration: true, message: "מוכן" }
    });
    if (url.endsWith("/illustrate")) return jsonResponse(200, {
      ok: true, provider: "codex", mime: "image/png", image: "A".repeat(2000)
    });
    throw new Error("unexpected " + url);
  }, cfSettings);
  assert.deepStrictEqual(r.images, [1, 1]);
  assert.match(r.deck.visualSummary, /2 שכבות איור נוצרו ב־Codex/);
  assert.strictEqual(r.calls.filter((c) => c.url.endsWith("/illustrate")).length, 2);
  const illBody = JSON.parse(
    r.calls.find((c) => c.url.endsWith("/illustrate")).options.body);
  assert.strictEqual(illBody.timeoutMs, 90000,
    "Codex illustration ceiling is 90s, not the old 5 minutes");
  assert.ok(r.statuses.some((s) => /Codex מקומי יוצר את האיורים/.test(s)),
    "status names Codex as the image creator");

  // 2. Companion down: direct Cloudflare fallback.
  r = await scenario("Codex לא זמין, Cloudflare ישיר", async (url, options) => {
    if (url.endsWith("/health")) throw new TypeError("Failed to fetch");
    assert.match(url, /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/a{32}\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
    assert.strictEqual(options.headers.Authorization, "Bearer test-token");
    const body = JSON.parse(options.body);
    assert.strictEqual(body.steps, 8, "schnell at max steps, not pale 4");
    assert.match(body.prompt, /vivid saturated/, "fallback gets the same quality bar");
    assert.match(body.prompt, /specific scene/);
    return jsonResponse(200, { result: { image: "B".repeat(2000) } });
  }, cfSettings);
  assert.deepStrictEqual(r.images, [1, 1]);
  assert.match(r.deck.visualSummary, /2 שכבות איור נוצרו ב־Cloudflare/);
  assert.match(r.deck.visualSummary, /השרת המקומי לא פועל/);

  // 3. Codex generation fails once, companion proxies Cloudflare.
  let codexAttempts = 0;
  r = await scenario("Codex נכשל, Cloudflare דרך השרת המקומי", async (url, options) => {
    if (url.endsWith("/health")) return jsonResponse(200, {
      service: "presentation-studio-companion",
      codex: { ready: true, found: true, loggedIn: true, imageGeneration: true, message: "מוכן" }
    });
    if (url.endsWith("/illustrate")) {
      codexAttempts++;
      return jsonResponse(429, {
        ok: false, code: "CODEX_QUOTA", error: "מכסת Codex נגמרה."
      });
    }
    if (url.endsWith("/cloudflare")) {
      const body = JSON.parse(options.body);
      assert.strictEqual(body.accountId, cfSettings.cloudflareAccountId);
      assert.strictEqual(body.token, cfSettings.cloudflareToken);
      return jsonResponse(200, {
        ok: true, provider: "cloudflare", mime: "image/jpeg", image: "C".repeat(2000)
      });
    }
    throw new Error("unexpected " + url);
  }, cfSettings);
  assert.strictEqual(codexAttempts, 1, "Codex should be marked broken after quota failure");
  assert.deepStrictEqual(r.images, [1, 1]);
  assert.match(r.deck.visualSummary, /Cloudflare/);
  assert.match(r.deck.visualSummary, /מכסת Codex/);

  // 4. Both unavailable/unconfigured: icon fallback, clear summary.
  r = await scenario("שניהם לא זמינים, גיבוי אייקון", async (url) => {
    if (url.endsWith("/health")) throw new TypeError("Failed to fetch");
    throw new Error("Cloudflare must not be called when unconfigured: " + url);
  }, { cloudflareAccountId: "", cloudflareToken: "", cloudflareModel: "", cloudflareWorkerUrl: "" });
  assert.deepStrictEqual(r.images, [0, 0]);
  assert.deepStrictEqual(r.icons, [1, 1]);
  assert.match(r.deck.visualSummary, /2 שקפים קיבלו תמונה חינמית או אייקון/);
  assert.match(r.deck.visualSummary, /Cloudflare לא מוגדר/);

  // 5. Cloudflare auth failure also falls back, without retrying auth per slide.
  let cfAttempts = 0;
  r = await scenario("Cloudflare נכשל באימות, גיבוי", async (url) => {
    if (url.endsWith("/health")) throw new TypeError("Failed to fetch");
    cfAttempts++;
    return jsonResponse(403, { errors: [{ message: "bad token" }] });
  }, cfSettings);
  assert.strictEqual(cfAttempts, 1);
  assert.deepStrictEqual(r.icons, [1, 1]);
  assert.match(r.deck.visualSummary, /טוקן Cloudflare לא התקבל/);

  // 6. Transient Codex no-image failure: Codex retries before
  //    any free fallback, and succeeds on the second attempt.
  let transientAttempts = 0;
  r = await scenario("Codex נכשל זמנית, מנסה שוב ומצליח", async (url) => {
    if (url.endsWith("/health")) return jsonResponse(200, {
      service: "presentation-studio-companion",
      codex: { ready: true, found: true, loggedIn: true, imageGeneration: true, message: "מוכן" }
    });
    if (url.endsWith("/illustrate")) {
      transientAttempts++;
      if (transientAttempts === 1) return jsonResponse(502, {
        ok: false, code: "CODEX_NO_IMAGE", error: "Codex סיים בלי להחזיר קובץ תמונה."
      });
      return jsonResponse(200, {
        ok: true, provider: "codex", mime: "image/png", image: "D".repeat(2000)
      });
    }
    throw new Error("fallback must not be reached after Codex retry: " + url);
  }, cfSettings);
  assert.strictEqual(transientAttempts, 3,
    "first layer retried once, second layer once");
  assert.deepStrictEqual(r.images, [1, 1]);
  assert.match(r.deck.visualSummary, /2 שכבות איור נוצרו ב־Codex/);
  assert.ok(r.statuses.some((t) => /מנסה שוב ב־Codex לפני גיבוי/.test(t)),
    "status shows the Codex retry before fallback");

  // 7. image_generation flag off in config is NOT a pre-emptive
  //    block: Codex still tries first (--enable per run).
  let flagOffAttempts = 0;
  r = await scenario("דגל image_generation כבוי, Codex עדיין מנסה", async (url) => {
    if (url.endsWith("/health")) return jsonResponse(200, {
      service: "presentation-studio-companion",
      codex: { ready: true, found: true, loggedIn: true, imageGeneration: false, message: "מוכן" }
    });
    if (url.endsWith("/illustrate")) {
      flagOffAttempts++;
      return jsonResponse(200, {
        ok: true, provider: "codex", mime: "image/png", image: "E".repeat(2000)
      });
    }
    throw new Error("fallback must not pre-empt Codex: " + url);
  }, cfSettings);
  assert.strictEqual(flagOffAttempts, 2);
  assert.match(r.deck.visualSummary, /2 שכבות איור נוצרו ב־Codex/);

  console.log("All free illustration mock tests passed.");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
