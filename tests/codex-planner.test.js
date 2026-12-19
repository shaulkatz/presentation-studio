"use strict";
/* Codex-first planning: local Codex plans the whole deck through the
   companion /plan endpoint, the studio only mediates. Gemini is the
   fallback when the companion is off, old, or Codex is out of quota.
   Free-hand style stands alone and is never mapped to a fixed theme. */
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

function planData(contentCount, tag) {
  const comps = ["bleed", "poster", "split", "stage"];
  const slides = [];
  for (let i = 0; i < contentCount; i++) {
    slides.push({
      kind: "bullets", composition: comps[i % comps.length],
      heading: (tag || "מזגן") + " שקף " + (i + 1),
      bullets: ["נקודה אחת עם דוגמה", "נקודה שנייה"],
      notes: "הערות דובר.",
      illustrationPrompt: "air conditioner cutaway, copper coil",
      icon: "gear", imageQuery: "air conditioner",
      visualPlan: { type: "layered-build",
        baseScene: "side cutaway of an air conditioner, fixed camera",
        steps: [
          { title: "מדחס", caption: "דוחס את הגז", scene: "compressor",
            labels: [{ text: "מדחס", x: 0.3, y: 0.6, side: "right" }] },
          { title: "סליל", caption: "משחרר חום", scene: "coil added", labels: [] }
        ] }
    });
  }
  return {
    title: "איך מזגן עובד", subtitle: "מחזור הקירור",
    styleBrief: {
      name: "נחושת קרה", concept: "צינורות נחושת על רקע לילה כחול",
      palette: { background: "#0e1a24", surface: "#18303f", ink: "#eef6f8",
        muted: "#a8c2cc", accent: "#e08a4c", accent2: "#57b8c9" },
      typography: { display: "grotesque", body: "humanist",
        headlineWeight: 900, headlineScale: 1.25, tracking: "tight" },
      material: "brushed copper and cold glass",
      composition: "bold poster blocks, one dominant shape per slide",
      illustrationStyle: "flat editorial, copper pipes, cold blue ground",
      motif: "copper pipe bends", avoid: ["purple gradient", "stock navy gold"]
    },
    visualStyle: "flat editorial, copper pipes, cold blue ground",
    slides,
    closingHeading: "הקור הוא חום שעבר דירה",
    closingText: "המזגן לא מייצר קור, הוא מזיז חום."
  };
}
function healthV2() {
  return { ok: true, status: 200, json: async () => ({
    ok: true, service: "presentation-studio-companion", version: 2,
    capabilities: { illustrate: true, plan: true, cloudflareProxy: true },
    codex: { found: true, loggedIn: true, ready: true, planningReady: true,
      message: "Codex מקומי מוכן" }
  }) };
}
function healthV1() {
  return { ok: true, status: 200, json: async () => ({
    ok: true, service: "presentation-studio-companion", version: 1,
    codex: { found: true, loggedIn: true, ready: true, message: "מוכן לאיורים" }
  }) };
}
function geminiOk(payload) {
  return { ok: true, status: 200, json: async () => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }]
  }) };
}
function geminiSlides(options) {
  const prompt = JSON.parse(options.body).contents[0].parts[0].text;
  const m = prompt.match(/בדיוק (\d+) שקפי תוכן/);
  return planData(m ? parseInt(m[1], 10) : 1, "גיבוי");
}

(async () => {
  /* full-deck prompt: story, compositions, exact count, styleBrief */
  const full = PS.buildFullOutlinePrompt("איך מזגן עובד", 8, "free-ai",
    { styleMode: "free", audience: "" });
  assert.ok(full.includes("המתכנן של כל המצגת"), "codex is the planner");
  assert.ok(full.includes("בדיוק 6 שקפי תוכן"), "exact content count");
  assert.ok(full.includes("bleed") && full.includes("poster"), "compositions");
  assert.ok(full.includes("styleBrief"), "free-hand brief");
  console.log("✓ פרומפט תכנון מלא ל־Codex");

  /* 1. Codex plans, no API key at all, exact count, varied layouts,
        free-hand style stands alone (not a fixed theme key). */
  {
    const statuses = [];
    let planCalls = 0;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV2();
      if (u.endsWith("/plan")) {
        planCalls++;
        const prompt = JSON.parse(options.body).prompt;
        if (prompt.includes("עורך ביקורת עצמית"))
          return { ok: true, status: 200,
            json: async () => ({ ok: true, provider: "codex",
              data: { fixes: [], summary: "תקין" } }) };
        return { ok: true, status: 200,
          json: async () => ({ ok: true, provider: "codex", data: planData(6) }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      buildMode: "template",
      planner: "codex", provider: "gemini", apiKey: "",
      request: "איך מזגן עובד", slideCount: 8, themeKey: "cinematic",
      styleMode: "free", visualMode: "free", retryDelays: [1, 1, 1],
      onStatus: (t) => statuses.push(t)
    });
    assert.strictEqual(deck.slides.length, 8, "exact slide count");
    assert.strictEqual(deck.planner, "Codex מקומי");
    assert.strictEqual(deck.styleMode, "free");
    assert.ok(deck.styleBrief && deck.styleBrief.name, "styleBrief kept");
    assert.ok(PS.isFreeThemeKey(deck.theme), "free theme registered standalone");
    assert.ok(!["cinematic", "editorial", "vibrant", "clinical"].includes(deck.theme),
      "not mapped onto a fixed theme");
    const comps = deck.slides.map((s) => s.composition).filter(Boolean);
    assert.ok(new Set(comps).size >= 3, "varied compositions: " + comps.join(","));
    for (let i = 1; i < comps.length; i++)
      assert.notStrictEqual(comps[i], comps[i - 1], "no adjacent composition repeat");
    assert.ok(planCalls >= 1, "plan endpoint used");
    assert.ok(statuses.some((t) => t.includes("Codex מקומי מתכנן")), "planning status");
    console.log("✓ Codex מתכנן בלי מפתח API, 8 שקופיות, פריסות מגוונות, סגנון חופשי עצמאי");
  }

  /* 2. Codex quota exhausted -> automatic Gemini fallback. */
  {
    const statuses = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV2();
      if (u.endsWith("/plan"))
        return { ok: false, status: 429, json: async () => ({
          ok: false, code: "CODEX_QUOTA",
          error: "מכסת Codex במנוי נגמרה או הוגבלה זמנית." }) };
      if (u.includes("generativelanguage")) return geminiOk(geminiSlides(options));
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      buildMode: "template",
      planner: "codex", provider: "gemini", apiKey: "test-key",
      request: "איך מזגן עובד", slideCount: 8, model: "gemini-3.8-flash",
      themeKey: "cinematic", styleMode: "free", visualMode: "none",
      selfReview: false, retryDelays: [1, 1, 1],
      onStatus: (t) => statuses.push(t)
    });
    assert.strictEqual(deck.slides.length, 8);
    assert.ok(deck.planner.includes("Gemini"), "gemini planned: " + deck.planner);
    assert.ok(statuses.some((t) => t.includes("מכסת Codex")), "quota explained");
    console.log("✓ נגמרו טוקנים ב־Codex, נפילה אוטומטית ל־Gemini");
  }

  /* 3. Old companion (v1, no /plan) -> Gemini + update instruction. */
  {
    const statuses = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV1();
      if (u.includes("generativelanguage")) return geminiOk(geminiSlides(options));
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      buildMode: "template",
      planner: "codex", provider: "gemini", apiKey: "test-key",
      request: "איך מזגן עובד", slideCount: 8, model: "gemini-3.8-flash",
      themeKey: "cinematic", styleMode: "free", visualMode: "none",
      selfReview: false, retryDelays: [1, 1, 1],
      onStatus: (t) => statuses.push(t)
    });
    assert.strictEqual(deck.slides.length, 8);
    assert.ok(statuses.some((t) => t.includes("companion") && t.includes("ישנה")),
      "old companion update hint shown");
    console.log("✓ companion ישן: הסבר עדכון ונפילה ל־Gemini");
  }

  /* 4. Companion off and no API key: clear Hebrew error, no hang. */
  {
    context.fetch = async () => { throw new TypeError("fetch failed"); };
    await assert.rejects(
      PS.aiBuildDeck({
        buildMode: "template",
        planner: "codex", provider: "gemini", apiKey: "",
        request: "איך מזגן עובד", slideCount: 8, visualMode: "none",
        retryDelays: [1, 1, 1], onStatus: () => {}
      }),
      (err) => /מפתח API/.test(err.message) && /companion|Codex/.test(err.message));
    console.log("✓ אין companion ואין מפתח: שגיאה ברורה בעברית");
  }

  /* 5. Fixed style also varies composition (palette != one layout). */
  {
    const th = PS.THEMES.cinematic;
    const plan = { type: "layered-build", steps: [] };
    const got = [0, 1, 2, 3].map((i) =>
      PS.visualCompositionFor(th, {}, plan, i, ""));
    assert.ok(new Set(got).size >= 3, "fixed theme compositions vary: " + got);
    console.log("✓ גם סגנון קבוע מגוון קומפוזיציות");
  }

  console.log("All codex-planner mock tests passed.");
})().catch((err) => { console.error(err); process.exit(1); });
