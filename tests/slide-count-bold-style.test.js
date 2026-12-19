"use strict";
/* Exact slide count + bold free-hand compositions.
   The reported failures: 8 slides requested, 4 came out; and free
   style still looked like the same generic template. */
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
let slideSeq = 0;
function makeSlides(n, tag) {
  const slides = [];
  for (let i = 0; i < n; i++) {
    slideSeq++;
    slides.push({
      kind: "bullets",
      heading: tag + " טענה מספר " + slideSeq,
      bullets: ["נקודה קונקרטית " + slideSeq, "דוגמה מהחיים " + slideSeq],
      notes: "הערות דובר על שקף " + slideSeq + ". עוד משפט מרחיב.",
      illustrationPrompt: "a split air conditioner unit on a wall, copper pipes",
      icon: "gear", imageQuery: "air conditioner",
      visualPlan: { type: "layered-build",
        baseScene: "wall mounted split air conditioner, fixed camera",
        steps: [
          { title: "יחידה פנימית", caption: "האוויר נכנס ומתקרר",
            scene: "indoor unit", labels: [{ text: "מאייד", x: 0.5, y: 0.4, side: "right" }] },
          { title: "מדחס", caption: "הגז נדחס ומתחמם",
            scene: "compressor added", labels: [{ text: "מדחס", x: 0.4, y: 0.6, side: "left" }] },
          { title: "מעבה", caption: "החום נפלט החוצה",
            scene: "condenser added", labels: [] }
        ] }
    });
  }
  return slides;
}
const BRIEF = {
  name: "קרח ונחושת", concept: "מזגן כמכונת קור תעשייתית על קיר לבן",
  palette: { background: "#eef3f2", surface: "#d9e6e2", ink: "#10222b",
             muted: "#47616b", accent: "#b35c1e", accent2: "#16697a" },
  typography: { display: "grotesque", body: "humanist",
                headlineWeight: 900, headlineScale: 1.35, tracking: "tight" },
  material: "frosted aluminium, copper pipe, white plastic",
  composition: "poster blocks and full-bleed technical scenes",
  illustrationStyle: "bold technical poster illustration, ice blue and copper",
  motif: "one copper pipe bend repeated on every slide",
  layoutEnergy: "poster",
  avoid: ["purple gradients", "glass panels"]
};
function payload(slides) {
  return { title: "איך מזגן עובד", subtitle: "מחזור הקירור",
           styleBrief: BRIEF, visualStyle: BRIEF.illustrationStyle,
           closingHeading: "הקור הוא חום שזז", closingText: "המזגן לא מייצר קור, הוא מעביר חום.",
           slides };
}
function promptOf(options) {
  return JSON.parse(options.body).contents[0].parts[0].text;
}
function isReview(prompt) { return prompt.startsWith("אתה עורך ביקורת"); }

(async () => {
  /* Model returns 2 of 6 content slides, then 2, then 2 in
     continuation requests: the deck must end at exactly 8 with no
     local completion and no warning. */
  {
    slideSeq = 0;
    const batches = [2, 2, 2];
    const prompts = [];
    context.fetch = async (url, options) => {
      const prompt = promptOf(options);
      if (isReview(prompt)) return geminiOk({ issues: [], fixes: [] });
      prompts.push(prompt);
      return geminiOk(payload(makeSlides(batches.shift() || 0, "מזגן")));
    };
    const statuses = [];
    const deck = await PS.aiBuildDeck({
      buildMode: "template",
      provider: "gemini", apiKey: "test-key", request: "מצגת על איך מזגן עובד",
      slideCount: 8, model: "gemini-3.8-flash", visualMode: "none",
      retryDelays: [1, 1, 1], onStatus: (t) => statuses.push(t)
    });
    assert.strictEqual(deck.slides.length, 8, "exactly 8 slides");
    assert.strictEqual(deck.requestedSlideCount, 8);
    assert.strictEqual(deck.modelSlideCount, 6, "all content from the model");
    assert.strictEqual(deck.locallyCompletedCount, 0);
    assert.ok(!deck.needsCompletion, "no completion needed");
    assert.ok(deck.fillAttempts >= 2, "continuation requests were made");
    assert.ok(statuses.some((t) => t.includes("משלים עוד")), "fill status shown");
    console.log("✓ מודל החזיר פחות, בקשות המשך השלימו ל־8 מדויק");
  }

  /* Model returns 2 and every continuation comes back empty:
     deck still reaches 8, but the user is told plainly how many
     came from the model, how many were completed locally, and the
     deck is flagged for the completion button. Never silent. */
  {
    slideSeq = 100;
    let first = true;
    context.fetch = async (url, options) => {
      const prompt = promptOf(options);
      if (isReview(prompt)) return geminiOk({ issues: [], fixes: [] });
      if (first) { first = false; return geminiOk(payload(makeSlides(2, "מזגן"))); }
      return geminiOk(payload([]));
    };
    const deck = await PS.aiBuildDeck({
      buildMode: "template",
      provider: "gemini", apiKey: "test-key", request: "מצגת על איך מזגן עובד",
      slideCount: 8, model: "gemini-3.8-flash", visualMode: "none",
      retryDelays: [1, 1, 1], onStatus: () => {}
    });
    assert.strictEqual(deck.slides.length, 8, "still exactly 8");
    assert.strictEqual(deck.modelSlideCount, 2);
    assert.strictEqual(deck.locallyCompletedCount, 4);
    assert.ok(deck.needsCompletion, "flagged for completion button");
    assert.ok(deck.slideCountWarning.includes("ביקשת 8"), "warning names request");
    assert.ok(deck.slideCountWarning.includes("המודל החזיר 2"), "warning names model count");
    assert.ok(deck.slideCountWarning.includes("כפתור ההשלמה"), "warning names the button");
    assert.ok(deck.fillAttempts >= 2, "tried continuations before local completion");
    console.log("✓ המשכים ריקים: 8 שקופיות, אזהרה ברורה ודגל כפתור השלמה");
  }

  /* A later chunk fails outright (503 on chunk 2 of 2): the build
     must not finish short; continuation requests complete it. */
  {
    slideSeq = 200;
    context.fetch = async (url, options) => {
      const prompt = promptOf(options);
      if (isReview(prompt)) return geminiOk({ issues: [], fixes: [] });
      if (prompt.includes("חלק 2 מתוך 2"))
        return { ok: false, status: 503, json: async () => ({}) };
      const m = prompt.match(/בדיוק (\d+) שקפי תוכן/);
      return geminiOk(payload(makeSlides(m ? parseInt(m[1], 10) : 1, "מזגן")));
    };
    const deck = await PS.aiBuildDeck({
      buildMode: "template",
      provider: "gemini", apiKey: "test-key", request: "מצגת ארוכה על מזגן",
      slideCount: 14, model: "gemini-3.8-flash", visualMode: "none",
      retryDelays: [1, 1, 1], onStatus: () => {}
    });
    assert.strictEqual(deck.slides.length, 14, "exactly 14 after chunk failure");
    assert.strictEqual(deck.modelSlideCount, 12);
    assert.ok(!deck.needsCompletion);
    console.log("✓ חלק נכשל בעומס, ההשלמה הביאה למספר המדויק");
  }

  /* Duplicate headings from the model do not count toward the
     total, and an over-long response is capped at the request. */
  {
    slideSeq = 300;
    let first = true;
    context.fetch = async (url, options) => {
      const prompt = promptOf(options);
      if (isReview(prompt)) return geminiOk({ issues: [], fixes: [] });
      if (first) {
        first = false;
        const dup = makeSlides(1, "כפול");
        return geminiOk(payload([dup[0], dup[0], dup[0], dup[0]]));
      }
      return geminiOk(payload(makeSlides(9, "מזגן")));
    };
    const deck = await PS.aiBuildDeck({
      buildMode: "template",
      provider: "gemini", apiKey: "test-key", request: "מצגת על מזגן",
      slideCount: 8, model: "gemini-3.8-flash", visualMode: "none",
      retryDelays: [1, 1, 1], onStatus: () => {}
    });
    assert.strictEqual(deck.slides.length, 8, "capped at exactly 8");
    assert.strictEqual(deck.modelSlideCount, 6, "duplicates did not count");
    console.log("✓ כפילויות לא נספרות, עודף נחתך למספר המבוקש");
  }

  /* Bold free-hand compositions: adjacent content slides compose
     differently, the illustration dominates, headlines are large,
     and the motif mark recurs. */
  {
    slideSeq = 400;
    const data = payload(makeSlides(6, "מזגן"));
    const deck = PS.deckFromStructured(data, 8, "cinematic", "free-ai",
      { styleMode: "free" });
    assert.strictEqual(deck.slides.length, 8);
    const content = deck.slides.slice(1, -1);
    const comps = content.map((s) => s.composition);
    for (let i = 1; i < comps.length; i++)
      assert.notStrictEqual(comps[i], comps[i - 1],
        "adjacent compositions differ: " + comps.join(","));
    assert.ok(new Set(comps).size >= 3,
      "at least 3 compositions in one deck: " + comps.join(","));
    let areaSum = 0;
    content.forEach((slide, i) => {
      const vis = PS.slideVisualElement(slide);
      assert.ok(vis, "visual element on slide " + i);
      const area = vis.w * vis.h;
      areaSum += area;
      assert.ok(area >= 1280 * 720 * 0.27,
        "illustration dominates slide " + i + " (" + compName(slide) + ", " +
        Math.round(area / (1280 * 720) * 100) + "%)");
      const head = slide.elements.find((el) => el.role === "heading");
      assert.ok(head && head.fontSize >= 54,
        "dramatic headline on slide " + i + ": " + (head && head.fontSize));
      assert.ok(slide.elements.some((el) => el.role === "motif"),
        "motif mark on slide " + i);
      const issues = PS.auditSlideLayout(slide);
      assert.strictEqual(issues.length, 0,
        "no layout issues on slide " + i + " (" + compName(slide) + "): " +
        JSON.stringify(issues));
    });
    function compName(s) { return s.composition; }
    assert.ok(areaSum / content.length >= 1280 * 720 * 0.34,
      "average illustration area is bold");
    console.log("✓ קומפוזיציות נועזות מתחלפות, איור גדול, כותרות דרמטיות, מוטיב חוזר: " +
      comps.join(" → "));
  }

  /* Prompts demand the boldness, and illustration prompts demand a
     frame-filling subject. */
  {
    const chunk = PS.outlineChunks(6)[0];
    const prompt = PS.buildChunkPrompt("איך מזגן עובד", 8, chunk,
      { slides: [] }, "free-ai", false, { styleMode: "free" });
    assert.ok(prompt.includes('"composition"') || prompt.includes("composition אחד"),
      "per-slide composition choice in prompt");
    assert.ok(prompt.includes("bleed") && prompt.includes("poster"),
      "composition options named");
    assert.ok(prompt.includes("headlineScale בין 1.1 ל־1.45"),
      "dramatic headline scale demanded");
    assert.ok(prompt.includes("מוטיב ויזואלי אחד שחוזר"), "recurring motif demanded");
    const plan = PS.normalizeVisualPlan(makeSlides(1, "מזגן")[0], 0);
    const th = PS.registerFreeTheme(BRIEF, { title: "מזגן" }).theme;
    const imgPrompt = PS.visualLayerPrompts(plan,
      { styleBrief: BRIEF, visualStyle: BRIEF.illustrationStyle }, th)[0];
    assert.ok(imgPrompt.includes("fills the frame"), "subject fills frame");
    assert.ok(imgPrompt.includes("75-90%"), "subject scale specified");
    console.log("✓ הפרומפטים דורשים נועזות ואיור שממלא את המסגרת");
  }

  /* Self-review catches a repeated composition and a small
     illustration if they ever regress. */
  {
    slideSeq = 500;
    const data = payload(makeSlides(4, "מזגן"));
    const deck = PS.deckFromStructured(data, 6, "cinematic", "free-ai",
      { styleMode: "free" });
    deck.slides[2].composition = deck.slides[1].composition;
    const vis = PS.slideVisualElement(deck.slides[1]);
    vis.w = 320; vis.h = 200;
    const audit = PS.auditDeckDesign(deck, data.slides);
    assert.ok(audit.issues.some((i) => i.kind === "composition-repeat"),
      "review catches composition repeat");
    assert.ok(audit.issues.some((i) => i.kind === "illustration-too-small"),
      "review catches small illustration");
    console.log("✓ הביקורת העצמית תופסת קומפוזיציה חוזרת ואיור קטן");
  }

  console.log("All slide-count + bold-style mock tests passed.");
})().catch((err) => { console.error(err); process.exit(1); });
