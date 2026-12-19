"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const storage = new Map();
const context = {
  console, setTimeout, clearTimeout, Promise,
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
                    "js/free-illustrations.js", "js/media.js", "js/ai.js",
                    "js/sample.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
}
const PS = context.PS;
const th = PS.THEMES.vibrant;

function engineItem() {
  return {
    kind: "bullets",
    heading: "איך מנוע בעירה בנוי",
    bullets: ["בוכנה", "שסתומים", "מצת", "גל ארכובה"],
    icon: "gear", imageQuery: "engine cutaway",
    visualPlan: {
      type: "layered-build",
      baseScene: "side cutaway of a single-cylinder engine, fixed camera",
      steps: [
        { title: "גוף ובוכנה", caption: "הבוכנה דוחסת", scene: "block and piston",
          labels: [{ text: "בוכנה", x: 0.5, y: 0.55, side: "right" }] },
        { title: "שסתומים", caption: "יניקה ופליטה", scene: "valves on the head",
          labels: [{ text: "שסתום יניקה", x: 0.42, y: 0.2, side: "left" }] },
        { title: "מצת", caption: "ניצוץ מצית", scene: "spark plug and spark",
          labels: [{ text: "מצת", x: 0.51, y: 0.16, side: "right" }] },
        { title: "גל ארכובה", caption: "תנועה לסיבוב", scene: "crankshaft below",
          labels: [{ text: "גל ארכובה", x: 0.5, y: 0.86, side: "right" }] }
      ]
    }
  };
}

(async () => {
  /* contrast: every theme clears WCAG on panel and background */
  for (const [key, theme] of Object.entries(PS.THEMES)) {
    const panelInk = PS.contrastInk(theme.panel, [theme.panelInk], 4.5);
    assert(PS.contrastRatio(panelInk, theme.panel) >= 4.5,
      key + " panel ink contrast " + PS.contrastRatio(panelInk, theme.panel));
    assert(PS.contrastRatio(theme.ink, theme.bgBase) >= 4.5, key + " ink");
    assert(PS.contrastRatio(PS.contrastMuted(theme.bgBase, theme.muted), theme.bgBase) >= 4.5,
      key + " muted");
  }
  /* the reported bug: white on a light peach panel is unreadable,
     the guard must pick dark ink instead */
  assert(PS.contrastRatio("#ffffff", "#f2c9a8") < 2);
  assert.strictEqual(PS.contrastInk("#f2c9a8", ["#ffffff"], 4.5), "#171310");
  console.log("✓ ניגודיות בכל הערכות, כולל פאנל בהיר");

  /* normalize: all seven types, clamping, synthesis */
  for (const type of PS.VISUAL_PLAN_TYPES) {
    const item = engineItem();
    item.visualPlan.type = type;
    if (type === "data-story") item.chartData = [{ label: "א", value: 3 }, { label: "ב", value: 7 }];
    const plan = PS.normalizeVisualPlan(item, 0);
    assert.strictEqual(plan.type, type);
    assert(plan.steps.length >= 1);
    plan.steps.forEach((s) => s.labels.forEach((l) => {
      assert(l.x >= 0.02 && l.x <= 0.98 && l.y >= 0.02 && l.y <= 0.98);
    }));
  }
  const synth = PS.normalizeVisualPlan(
    { kind: "bullets", heading: "מבנה הלב", bullets: ["עליות", "חדרים", "מסתמים"] }, 0);
  assert.strictEqual(synth.type, "layered-build");
  assert.strictEqual(PS.normalizeVisualPlan({ kind: "chart", chartData: [{ label: "א", value: 1 }] }, 0).type,
    "data-story");
  assert.strictEqual(PS.normalizeVisualPlan({ kind: "twoCol", right: ["א"], left: ["ב"] }, 0).type,
    "comparison");
  console.log("✓ נרמול תוכניות מכל הסוגים וסינתזה בלי תוכנית מהמודל");

  /* Reveal only when it teaches: a bullet list opens complete,
     and a deliberate one-step plan is never promoted into clicks. */
  const bulletPlan = PS.normalizeVisualPlan(
    { kind: "bullets", heading: "מסקנות לפי תחום",
      bullets: ["תחום א", "תחום ב", "תחום ג"] }, 2);
  assert.strictEqual(bulletPlan.steps.length, 1,
    "bullet/domain slide opens complete in one step");
  const oneStep = PS.normalizeVisualPlan(
    { kind: "bullets", heading: "מבנה", bullets: ["א", "ב"],
      visualPlan: { type: "layered-build", baseScene: "scene",
        steps: [{ title: "שלם", caption: "הכול גלוי", scene: "whole" }] } }, 0);
  assert.strictEqual(oneStep.steps.length, 1,
    "one-step plan stays one step");


  /* image counts per type */
  const counts = {};
  for (const type of PS.VISUAL_PLAN_TYPES) {
    const item = engineItem(); item.visualPlan.type = type;
    if (type === "data-story") item.chartData = [{ label: "א", value: 1 }];
    counts[type] = PS.visualPlanImageCount(PS.normalizeVisualPlan(item, 0));
  }
  assert.deepStrictEqual(counts, {
    "layered-build": 4, "annotated-diagram": 1, "exploded-view": 4,
    "process-flow": 4, "comparison": 2, "data-story": 0, "hero-image": 1
  });
  console.log("✓ מספר שכבות לכל סוג:", JSON.stringify(counts));

  /* layer prompts: shared base, cumulative, one new component */
  const plan = PS.normalizeVisualPlan(engineItem(), 0);
  const prompts = PS.visualLayerPrompts(plan, { visualStyle: "flat editorial" }, th);
  assert.strictEqual(prompts.length, 4);
  prompts.forEach((p) => {
    assert(p.includes("side cutaway of a single-cylinder engine"));
    assert(p.includes("Fixed camera"));
    assert(p.includes("no text of any size"), "no baked-in text rule");
    assert(p.includes("Never a grid"), "single scene rule");
    assert(p.includes("nothing cropped"), "no crop rule");
  });
  assert(prompts[0].includes("block and piston"));
  assert(prompts[1].includes("Already assembled"));
  assert(prompts[1].includes("גוף ובוכנה"));
  assert(prompts[3].includes("crankshaft below"));
  console.log("✓ פרומפטי שכבות עקביים ומצטברים");

  /* slide geometry: frame, labels inside stage, captions in rail */
  const slide = PS.buildVisualSlide(th, engineItem(), plan);
  const visual = PS.slideVisualElement(slide);
  assert(visual && visual.type === "visual");
  assert.strictEqual(PS.slideStepCount(slide), 4);
  const labels = slide.elements.filter((e) => e.role === "visualLabel");
  assert.strictEqual(labels.length, 4);
  labels.forEach((l) => {
    assert.strictEqual(l.type, "text", "label is a real editable text element");
    assert(l.x >= visual.x - 4 && l.x + l.w <= visual.x + visual.w + 4,
      "label chip inside frame horizontally: " + l.text);
    assert(l.y >= visual.y - 4 && l.y + l.h <= visual.y + visual.h + 4,
      "label chip inside frame vertically: " + l.text);
    assert(PS.contrastRatio(l.color, l.fill) >= 4.5, "label chip contrast");
    /* chip sits in a margin band, not over the subject, and the
       type is large Hebrew, anchored by image fractions */
    const halfW = (l.w / 2) / visual.w;
    assert(l.visualRelX <= halfW + 0.06 || l.visualRelX >= 1 - halfW - 0.06,
      "label chip in margin band: " + l.text);
    assert(l.fontSize >= 20, "label type is large: " + l.text);
    assert(l.anchorX >= 0.02 && l.anchorX <= 0.98 &&
           l.anchorY >= 0.02 && l.anchorY <= 0.98, "anchor on the part");
  });
  /* canvas rect: contain, never cropped; step scale is shared */
  assert.strictEqual(JSON.stringify(PS.visualCanvasRect(700, 372, 1024, 1024)),
    JSON.stringify({ x: 164, y: 0, w: 372, h: 372 }));
  assert.strictEqual(JSON.stringify(PS.visualCanvasRect(700, 372, 1600, 900)),
    JSON.stringify({ x: 20, y: 0, w: 661, h: 372 }));
  assert(PS.visualStepScale(plan, 3) > PS.visualStepScale(plan, 0));
  assert.strictEqual(PS.visualStepScale({ type: "data-story" }, 3), 1);
  const captions = slide.elements.filter((e) => e.role === "stepTitle");
  assert.strictEqual(captions.length, 4);
  captions.forEach((c, i) => assert.strictEqual(c.revealStep, i));
  slide.elements.forEach((e) => {
    assert(e.x >= -80 && e.y >= -40 && e.x + e.w <= 1360 && e.y + e.h <= 760,
      "element roughly on stage: " + e.role);
  });
  console.log("✓ גאומטריית שקף: מסגרת, תוויות בפנים, כיתובים לפי שלב");

  /* move step swaps plan, layers and reveal steps */
  PS.applyVisualLayers(slide, ["a", "b", "c", "d"]);
  assert(PS.moveVisualStep(slide, 0, 1));
  assert.strictEqual(visual.plan.steps[0].title, "שסתומים");
  assert.strictEqual(visual.layers.join(','), 'b,a,c,d');
  assert.strictEqual(slide.elements.find((e) => e.text === "בוכנה").revealStep, 1);
  console.log("✓ שינוי סדר שלבים");

  /* chart reveal: later bars are ghosts until their step */
  const chartEl = { chartType: "bar", chartTitle: "", w: 700, h: 380,
    color: "#111", accent: "#c00",
    chartData: [{ label: "א", value: 10 }, { label: "ב", value: 20 }, { label: "ג", value: 30 }] };
  const step1 = PS.chartSvg(chartEl, 1);
  assert(step1.includes('fill-opacity="0.1"'), "unrevealed bar is a ghost");
  const all = PS.chartSvg(chartEl, 3);
  assert(!all.includes('fill-opacity="0.1"'));
  console.log("✓ גרף נבנה בהדרגה");

  /* deckFromStructured builds visual slides */
  const deck = PS.deckFromStructured({
    title: "מנועים", subtitle: "", visualStyle: "flat",
    slides: [engineItem(),
      { kind: "chart", heading: "נתונים", chartType: "bar",
        chartData: [{ label: "א", value: 5 }, { label: "ב", value: 9 }],
        icon: "chart", imageQuery: "chart" }]
  }, 4, "vibrant", "free-ai");
  assert.strictEqual(deck.slides.length, 4);
  assert(PS.slideVisualElement(deck.slides[1]), "engine slide is a visual story");
  assert.strictEqual(PS.slideVisualElement(deck.slides[2]).plan.type, "data-story");
  assert.strictEqual(PS.slideStepCount(deck.slides[2]), 2);
  console.log("✓ בניית מצגת עם שקפי סיפור ויזואלי");

  /* enrich: Codex generates 4 cumulative layers for the engine */
  const promptsSeen = [];
  context.fetch = async (url, options) => {
    url = String(url);
    if (url.endsWith("/health")) return { ok: true, status: 200,
      json: async () => ({ service: "presentation-studio-companion", codex: { ready: true } }) };
    if (url.endsWith("/illustrate")) {
      promptsSeen.push(JSON.parse(options.body).prompt);
      return { ok: true, status: 200,
        json: async () => ({ ok: true, mime: "image/png", image: "A".repeat(2000) }) };
    }
    throw new Error("unexpected " + url);
  };
  const items = [engineItem()];
  const deck2 = PS.deckFromStructured(
    { title: "מנועים", visualStyle: "flat", slides: items }, 3, "vibrant", "free-ai");
  const progress = [];
  await PS.enrichDeckVisuals(deck2, items, "vibrant", {
    visualMode: "free-ai",
    freeIllustration: { cloudflareAccountId: "", cloudflareToken: "",
      cloudflareModel: "", cloudflareWorkerUrl: "" },
    data: { visualStyle: "flat" },
    onProgress: (d, t) => progress.push([d, t]),
    onStatus: () => {}
  });
  assert.strictEqual(promptsSeen.length, 4, "four layer generations");
  assert(promptsSeen[2].includes("spark plug"));
  const vis2 = PS.slideVisualElement(deck2.slides[1]);
  assert.strictEqual(vis2.layers.length, 4);
  assert.strictEqual(progress[progress.length - 1].join(','), '4,4');
  assert.match(deck2.visualSummary, /4 שכבות איור נוצרו ב־Codex/);
  console.log("✓ יצירת שכבות דרך Codex עם התקדמות לפי שכבה");

  /* fallback: one free photo reused across layers, reveal still works */
  PS.findFreeImage = async () => ({ url: "https://example.com/engine.jpg", credit: "Wikimedia" });
  const items3 = [engineItem()];
  const deck3 = PS.deckFromStructured(
    { title: "מנועים", visualStyle: "flat", slides: items3 }, 3, "cinematic", "free");
  await PS.enrichDeckVisuals(deck3, items3, "cinematic", { visualMode: "free" });
  const vis3 = PS.slideVisualElement(deck3.slides[1]);
  assert.strictEqual(vis3.layers.length, 4);
  assert(vis3.layers.every((l) => l === "https://example.com/engine.jpg"));
  console.log("✓ גיבוי תמונה חינמית אחת לכל השכבות");

  /* sample deck contains the engine visual story */
  const sample = PS.sampleDeck();
  const engineSlide = sample.slides.find((s) => PS.slideVisualElement(s));
  assert(engineSlide, "sample has a visual-story slide");
  assert.strictEqual(PS.slideStepCount(engineSlide), 4);
  console.log("✓ מצגת הדוגמה כוללת סיפור ויזואלי של מנוע");

  console.log("All visual-story tests passed.");
})().catch((err) => { console.error(err); process.exit(1); });
