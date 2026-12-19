"use strict";
/* General model routing: one fallback chain for every AI call.
   A busy strong model (429/503/500) walks to the next
   alternatives with retries and a second round, status naming
   the working model and why it moved. Large requests must not
   die on momentary overload. All calls are mocks. */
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
                    "js/self-review.js", "js/free-illustrations.js", "js/scratch.js",
                    "js/media.js", "js/ai.js", "js/sample.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context,
    { filename: file });
}
const PS = context.PS;
const FAST = { retryDelays: [1, 1], chainRetryDelayMs: 1 };

function geminiModel(url) {
  const m = String(url).match(/models\/([^:]+):generateContent/);
  return m ? decodeURIComponent(m[1]) : "";
}
function geminiOk(text) {
  return { ok: true, status: 200, json: async () => ({
    candidates: [{ content: { parts: [{ text }] } }] }) };
}
function scratchHtml(count, marker) {
  const slides = [];
  for (let i = 0; i < count; i++) {
    slides.push('<section class="slide" data-slide style="background:#f4ead8">' +
      "<h1>" + (marker || "שקופית") + " " + (i + 1) + "</h1>" +
      '<p style="font-size:22px">הסבר קונקרטי, שלב ' + (i + 1) + ".</p>" +
      '<div class="step" data-step="1">שכבה</div>' +
      '<aside class="notes">הערות דובר.</aside></section>');
  }
  return "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head><title>בדיקה</title>" +
    "<style>.slide{width:1280px;height:720px}</style></head><body>" +
    slides.join("\n") +
    "<script>window.__PS_GOTO__=function(){};<\/script></body></html>";
}

(async () => {
  /* chain shape: strong first, every alternative, wrap for
     Gemini, never escalate cost for OpenAI, custom first */
  assert.strictEqual(
    PS.modelFallbackChain("gemini", "gemini-4-hydrogen").join(","),
    ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash",
     "gemini-3.5-flash-lite"].join(","));
  assert.strictEqual(
    PS.modelFallbackChain("gemini", "gemini-3.8-flash").join(","),
    ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite",
     "gemini-4-hydrogen"].join(","));
  assert.strictEqual(
    PS.modelFallbackChain("openai", "gpt-6.2-sol").join(","),
    ["gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna", "gpt-4o-mini"].join(","));
  assert.strictEqual(
    PS.modelFallbackChain("openai", "gpt-4o-mini").join(","), "gpt-4o-mini",
    "no silent cost escalation from mini");
  assert.strictEqual(
    PS.modelFallbackChain("gemini", "my-custom")[0], "my-custom");
  console.log("✓ שרשרת מודלים: כל החלופות, בלי הסלמת עלות");

  /* 429 at every stage until a later model succeeds */
  {
    const calls = [], statuses = [];
    context.fetch = async (url) => {
      const m = geminiModel(url);
      calls.push(m);
      if (m === "gemini-4-hydrogen")
        return { ok: false, status: 429, json: async () => ({}) };
      if (m === "gemini-3.8-flash")
        return { ok: false, status: 503, json: async () => ({}) };
      if (m === "gemini-3.6-flash")
        return { ok: false, status: 500, json: async () => ({}) };
      return geminiOk("תוצאה מהמודל האחרון");
    };
    const out = await PS.callAiText("gemini", "key", "gemini-4-hydrogen",
      "בקשה גדולה", (s) => statuses.push(s), FAST);
    assert.strictEqual(out, "תוצאה מהמודל האחרון");
    for (const m of PS.modelFallbackChain("gemini", "gemini-4-hydrogen"))
      assert.ok(calls.includes(m), "tried " + m);
    assert.ok(statuses.some((s) => s.includes("המודל שעובד עכשיו: gemini-4-hydrogen")),
      "status names first model");
    assert.ok(statuses.some((s) => s.includes("עוברים אוטומטית למודל הבא") &&
      s.includes("429")), "status says why it moved");
    assert.ok(statuses.some((s) => s.includes("gemini-3.5-flash-lite") &&
      s.includes("הצליח")), "status names succeeding model");
    console.log("✓ 429/503/500 בכל שלב, המודל האחרון מצליח, סטטוס מלא");
  }

  /* momentary overload: whole chain 429 in round 1, the strong
     model answers in round 2 after the pause */
  {
    /* 4 models x 3 attempts (2 retry delays) = 12 busy calls
       in round 1; call 13 is round 2 and the load has passed */
    let calls = 0;
    const statuses = [];
    context.fetch = async (url) => {
      const m = geminiModel(url);
      calls++;
      if (calls <= 12)
        return { ok: false, status: 429, json: async () => ({}) };
      return geminiOk("סבב שני הצליח ב־" + m);
    };
    const out = await PS.callAiText("gemini", "key", "gemini-4-hydrogen",
      "בקשה גדולה", (s) => statuses.push(s), FAST);
    assert.ok(out.includes("סבב שני"), "second round succeeds: " + out);
    assert.ok(statuses.some((s) => s.includes("סבב נוסף")),
      "status announces second round");
    console.log("✓ עומס רגעי: סבב שני אחרי השהיה מצליח");
  }

  /* everything busy both rounds: clear exhausted error listing
     every model tried, not a bare 429 */
  {
    context.fetch = async () =>
      ({ ok: false, status: 429, json: async () => ({}) });
    let err = null;
    try {
      await PS.callAiText("gemini", "key", "gemini-4-hydrogen",
        "בקשה גדולה", () => {}, FAST);
    } catch (e) { err = e; }
    assert.ok(err && err.chainExhausted, "chain exhausted flag");
    assert.strictEqual(err.triedModels.join(","),
      PS.modelFallbackChain("gemini", "gemini-4-hydrogen").join(","));
    assert.ok(err.message.includes("כל המודלים בשרשרת עמוסים") &&
      err.message.includes("gemini-3.5-flash-lite"),
      "error lists tried models: " + err.message);
    console.log("✓ הכול עמוס: שגיאה ברורה עם כל המודלים שנוסו");
  }

  /* bad key stops at once; invalid output walks the chain */
  {
    let calls = 0;
    context.fetch = async () => {
      calls++;
      return { ok: false, status: 400, json: async () => ({}) };
    };
    await assert.rejects(
      PS.callAiText("gemini", "bad", "gemini-4-hydrogen", "x", () => {}, FAST),
      /המפתח לא התקבל/);
    assert.strictEqual(calls, 1, "bad key does not walk the chain");

    const seen = [];
    context.fetch = async (url) => {
      const m = geminiModel(url);
      seen.push(m);
      return geminiOk(m === "gemini-4-hydrogen" ? "לא HTML" : "<html>תקין</html>");
    };
    const out = await PS.callAiText("gemini", "key", "gemini-4-hydrogen",
      "x", () => {}, Object.assign({}, FAST, {
        validate: (t) => t.includes("<html>") }));
    assert.ok(out.includes("תקין") && seen.includes("gemini-3.8-flash"),
      "invalid output moves to next model");
    console.log("✓ מפתח שגוי עוצר מיד, פלט לא תקין עובר מודל");
  }

  /* OpenAI: busy strong model walks down, never up in cost */
  {
    const models = [];
    context.fetch = async (url, options) => {
      const m = JSON.parse(options.body).model;
      models.push(m);
      if (m === "gpt-6.2-sol")
        return { ok: false, status: 429, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({
        choices: [{ message: { content: "terra הצליח" } }] }) };
    };
    const out = await PS.callAiText("openai", "key", "gpt-6.2-sol",
      "בקשה גדולה", () => {}, FAST);
    assert.strictEqual(out, "terra הצליח");
    assert.ok(models.includes("gpt-6.1-terra"), "walked to terra");
    console.log("✓ OpenAI: מודל חזק עמוס עובר לחלופה זולה יותר");
  }

  /* Large AI edit end to end: Codex down, Hydrogen 429, Flash
     429, 3.6 Flash applies the large change */
  {
    const deck = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(scratchHtml(8)), { slideCount: 8 });
    const calls = [], statuses = [];
    context.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/health")) throw new Error("connection refused");
      const m = geminiModel(u);
      calls.push(m);
      if (m === "gemini-4-hydrogen" || m === "gemini-3.8-flash")
        return { ok: false, status: 429, json: async () => ({}) };
      return geminiOk(scratchHtml(8, "עיצוב חדש"));
    };
    const edited = await PS.aiEditScratchDeck({
      deck, instruction: "בנה מחדש את כל המצגת בעיצוב אחר לגמרי",
      slideIndex: 0, provider: "gemini", apiKey: "key",
      model: "gemini-4-hydrogen", visualMode: "none",
      retryDelays: [1, 1], chainRetryDelayMs: 1,
      onStatus: (s) => statuses.push(s) });
    assert.ok(edited.html.includes("עיצוב חדש"), "large edit applied");
    assert.ok(calls.includes("gemini-3.6-flash"), "walked past busy models");
    assert.ok(statuses.some((s) => s.includes("המודל שעובד עכשיו")),
      "edit status names working model");
    console.log("✓ עריכה גדולה: 429 בחזק ובפלאש, החלופה מיישמת");
  }

  /* Large scratch build end to end: API chain busy at the top,
     a later model builds the whole deck */
  {
    const calls = [], statuses = [];
    context.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/health")) throw new Error("connection refused");
      const m = geminiModel(u);
      calls.push(m);
      if (m === "gemini-4-hydrogen")
        return { ok: false, status: 429, json: async () => ({}) };
      return geminiOk(scratchHtml(8, "נבנה בפלאש"));
    };
    const deck = await PS.buildScratchDeck({
      request: "איך מזגן עובד", slideCount: 8, planner: "codex",
      provider: "gemini", apiKey: "key", model: "gemini-4-hydrogen",
      visualMode: "none", selfReview: false,
      retryDelays: [1, 1], chainRetryDelayMs: 1,
      onStatus: (s) => statuses.push(s) });
    assert.strictEqual(deck.slides.length, 8);
    assert.ok(deck.html.includes("נבנה בפלאש"), "fallback model built deck");
    assert.ok(statuses.some((s) => s.includes("עוברים אוטומטית")),
      "build status explains the move");
    console.log("✓ בנייה גדולה: החזק עמוס, חלופה בונה את כל המצגת");
  }

  console.log("All model-chain mock tests passed.");
})().catch((err) => { console.error(err); process.exit(1); });
