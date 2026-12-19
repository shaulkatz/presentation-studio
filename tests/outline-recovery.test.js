"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const storage = new Map();
const context = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, Promise,
  AbortController,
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
for (const file of ["js/themes.js", "js/model.js", "js/generator.js",
                    "js/style-guide.js", "js/visual-story.js", "js/free-style.js",
                    "js/self-review.js",
                    "js/free-illustrations.js", "js/scratch.js", "js/media.js", "js/ai.js",
                    "js/sample.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context,
    { filename: file });
}
const PS = context.PS;

function geminiOk(payload) {
  return {
    ok: true, status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }]
    })
  };
}
function slidesPayload(prompt, tag) {
  const m = prompt.match(/בדיוק (\d+) שקפי תוכן/);
  const count = m ? parseInt(m[1], 10) : 1;
  const slides = [];
  for (let i = 0; i < count; i++) {
    slides.push({
      kind: i % 2 ? "stat" : "bullets",
      heading: tag + " שקף " + (i + 1) + " " + Math.random().toString(36).slice(2, 7),
      bullets: ["נקודה אחת", "נקודה שנייה עם דוגמה"],
      big: "42%", caption: "הסבר",
      notes: "הערות דובר קצרות.",
      illustrationPrompt: "a concrete scene", icon: "gear",
      imageQuery: "engine cutaway",
      visualPlan: { type: "hero-image", baseScene: "scene",
        steps: [{ title: "שלב", caption: "הסבר", scene: "scene", labels: [] }] }
    });
  }
  return { title: "מצגת בדיקה", subtitle: "תת כותרת",
           visualStyle: "flat editorial", slides };
}
function hangUntilAbort(options) {
  return new Promise((resolve, reject) => {
    const signal = options && options.signal;
    if (!signal) return; /* hang forever */
    signal.addEventListener("abort", () => {
      const err = new Error("aborted"); err.name = "AbortError";
      reject(err);
    });
  });
}
function modelOf(url) {
  const m = String(url).match(/models\/([^:]+):generateContent/);
  return m ? decodeURIComponent(m[1]) : "";
}
function promptOf(options) {
  return JSON.parse(options.body).contents[0].parts[0].text;
}

(async () => {
  /* chunking: never more than 6 content slides per request */
  for (const n of [2, 10, 18, 38]) {
    const chunks = PS.outlineChunks(n);
    assert.strictEqual(chunks.reduce((a, c) => a + c.count, 0), n);
    assert.ok(chunks.every((c) => c.count <= 6), "chunk cap for " + n);
  }
  assert.strictEqual(PS.OUTLINE_TIMEOUT_MS, 120000);

  /* compact recovery prompt is materially lighter than the full one */
  const chunk = PS.outlineChunks(10)[0];
  const full = PS.buildChunkPrompt("מנוע בעירה", 12, chunk, { slides: [] }, "free-ai", false);
  const compact = PS.buildChunkPrompt("מנוע בעירה", 12, chunk, { slides: [] }, "free-ai", true);
  assert.ok(compact.length < full.length * 0.75,
    "compact prompt lighter: " + compact.length + " vs " + full.length);
  console.log("✓ פיצול למקטעים ופרומפט קל לניסיון חוזר");

  /* The reported failure: Hydrogen 503s, Flash must take over with
     its own retries and finish both chunks. */
  {
    const calls = [];
    const statuses = [];
    context.fetch = async (url, options) => {
      const model = modelOf(url);
      calls.push(model);
      if (model === "gemini-4-hydrogen")
        return { ok: false, status: 503, json: async () => ({}) };
      return geminiOk(slidesPayload(promptOf(options), model));
    };
    const deck = await PS.aiBuildDeck({
      buildMode: "template",
      provider: "gemini", apiKey: "test-key", request: "איך מנוע בעירה עובד",
      slideCount: 12, model: "gemini-4-hydrogen", themeKey: "vibrant",
      visualMode: "none", retryDelays: [1, 1, 1],
      onStatus: (t) => statuses.push(t)
    });
    assert.strictEqual(deck.slides.length, 12);
    assert.ok(calls.includes("gemini-3.8-flash"), "flash fallback used");
    assert.ok(statuses.some((t) => t.includes("חלק 1 מתוך 2")), "chunk 1 status");
    assert.ok(statuses.some((t) => t.includes("חלק 2 מתוך 2")), "chunk 2 status");
    assert.ok(statuses.some((t) => t.includes("gemini-3.8-flash")), "fallback status");
    console.log("✓ 503 ב־Hydrogen, מעבר ל־Flash והשלמת שני החלקים");
  }

  /* Flash timeout: one retry with the compact prompt, then success.
     Heartbeat status must appear while waiting. */
  {
    const prompts = [];
    const statuses = [];
    let first = true;
    context.fetch = async (url, options) => {
      prompts.push(promptOf(options));
      if (first) { first = false; return hangUntilAbort(options); }
      await new Promise((r) => setTimeout(r, 60));
      return geminiOk(slidesPayload(promptOf(options), "flash"));
    };
    const deck = await PS.aiBuildDeck({
      buildMode: "template",
      provider: "gemini", apiKey: "test-key", request: "בסיס החשמל",
      slideCount: 6, model: "gemini-3.8-flash", themeKey: "vibrant",
      visualMode: "none", retryDelays: [1, 1, 1],
      requestTimeoutMs: 40, heartbeatMs: 10,
      onStatus: (t) => statuses.push(t)
    });
    assert.strictEqual(deck.slides.length, 6);
    assert.ok(prompts.length >= 2, "retried after timeout");
    assert.ok(prompts[1].length < prompts[0].length, "retry prompt is lighter");
    assert.ok(statuses.some((t) => t.includes("בקשה קלה יותר")), "compact retry status");
    assert.ok(statuses.some((t) => t.includes("עדיין עובד")), "heartbeat status");
    console.log("✓ timeout ב־Flash, ניסיון קל והצלחה, עם heartbeat");
  }

  /* Everything times out: clear retry path in the error, no hang. */
  {
    context.fetch = async (url, options) => hangUntilAbort(options);
    await assert.rejects(
      PS.aiBuildDeck({
        buildMode: "template",
        provider: "gemini", apiKey: "test-key", request: "בסיס החשמל",
        slideCount: 6, model: "gemini-3.8-flash", themeKey: "vibrant",
        visualMode: "none", retryDelays: [1, 1, 1],
        requestTimeoutMs: 25, heartbeatMs: 1000,
        onStatus: () => {}
      }),
      (err) => /כל המודלים בשרשרת עמוסים/.test(err.message) && /flash/.test(err.message) && /נסו שוב/.test(err.message));
    console.log("✓ timeout מלא מסתיים בהודעת ניסיון חוזר ברורה");
  }

  console.log("All outline-recovery mock tests passed.");
})().catch((err) => { console.error(err); process.exit(1); });
