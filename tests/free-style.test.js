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
                    "js/style-guide.js", "js/visual-story.js",
                    "js/free-style.js", "js/self-review.js",
                    "js/free-illustrations.js", "js/scratch.js", "js/media.js", "js/ai.js",
                    "js/sample.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context,
    { filename: file });
}
const PS = context.PS;

const BRIEF = {
  name: "סדנת פלדה חמה",
  concept: "חומריות של סדנת מנועים: פלדה כהה, שמן חם ונייר שרטוט",
  palette: { background: "#17130f", surface: "#241c15", ink: "#f6ead6",
             muted: "#c9b896", accent: "#e08a2e", accent2: "#7d9b76" },
  typography: { display: "grotesque", body: "humanist",
                headlineWeight: 900, headlineScale: 1.1, tracking: "tight" },
  material: "brushed steel, warm oil sheen, blueprint paper grain",
  composition: "asymmetric technical grid, one dominant cutaway per slide",
  illustrationStyle: "technical cutaway illustration with warm workshop light",
  motif: "a single piston ring used as a recurring frame",
  avoid: ["purple gradients", "glass panels"]
};

function engineItem() {
  return {
    kind: "bullets",
    heading: "ארבע פעימות חוזרות אלפי פעמים בכל דקה",
    bullets: ["ארבע פעימות חוזרות אלפי פעמים בכל דקה", "יניקה ודחיסה מכינות את התערובת"],
    icon: "gear", imageQuery: "engine cutaway",
    visualPlan: {
      type: "layered-build",
      baseScene: "single side cutaway of one cylinder, whole engine inside frame",
      steps: [
        { title: "ארבע פעימות חוזרות אלפי פעמים בכל דקה",
          caption: "ארבע פעימות חוזרות אלפי פעמים בכל דקה",
          scene: "piston moving down, intake valve open",
          labels: [{ text: "גל הזיזים העליון", x: 0.5, y: 0.18, side: "right" }] },
        { title: "דחיסה", caption: "הבוכנה עולה ודוחסת",
          scene: "piston rising, valves closed",
          labels: [{ text: "בוכנה", x: 0.5, y: 0.55, side: "left" }] }
      ]
    }
  };
}

(async () => {
  /* brief normalization: invalid values fall back, contrast enforced */
  const bad = PS.normalizeStyleBrief({
    name: "בדיקה", palette: { background: "not-a-color", ink: "#17130f",
      accent: "#123" },
    typography: { display: "comic-sans", headlineScale: 4, headlineWeight: 100 }
  }, {});
  assert.notStrictEqual(bad.palette.background, "#141a20",
    "fallback is not the cinematic clone");
  const badTheme = PS.themeFromStyleBrief(bad, {});
  assert(PS.freeStyleDistinctness(
    { background: badTheme.bgBase, accent: badTheme.accent }).distinct,
    "fallback theme distinct from fixed themes");
  assert.strictEqual(bad.palette.accent, "#112233");
  assert(PS.FREE_STYLE_FONT_CHOICES.includes(bad.typography.display),
    "invalid font replaced by a loaded family");
  assert.strictEqual(bad.typography.headlineScale, 1.5);
  assert.strictEqual(bad.typography.headlineWeight, 700);
  const unreadable = PS.themeFromStyleBrief({
    name: "כהה על כהה",
    palette: { background: "#17130f", surface: "#241c15", ink: "#241c15",
               accent: "#2a2118", accent2: "#33291d" },
    typography: { display: "serif", body: "humanist" }
  }, {});
  assert(PS.contrastRatio(unreadable.ink, unreadable.bgBase) >= 4.5,
    "ink corrected to readable");
  assert(PS.contrastRatio(unreadable.accent, unreadable.bgBase) >= 3,
    "accent corrected");
  assert(PS.contrastRatio(unreadable.panelInk, unreadable.panel) >= 4.5);
  console.log("✓ נרמול styleBrief ואכיפת ניגודיות");

  /* registration is deterministic and carries css vars */
  const reg1 = PS.registerFreeTheme(BRIEF, {});
  const reg2 = PS.registerFreeTheme(BRIEF, {});
  assert.strictEqual(reg1.key, reg2.key);
  assert(reg1.key.startsWith("free-"));
  assert.strictEqual(reg1.theme.name, "סדנת פלדה חמה");
  assert.strictEqual(reg1.theme.accent, "#e08a2e");
  assert(reg1.theme.displayFont.includes("Rubik"));
  assert.strictEqual(reg1.theme.art.decoStyle, "grid");
  const vars = PS.freeThemeCssVars(reg1.theme);
  assert(vars["--bg"].includes("#17130f"));
  assert.strictEqual(vars["--accent"], "#e08a2e");
  console.log("✓ רישום ערכת יד חופשית ומשתני CSS");

  /* prompts: free invents a brief for topic+audience, fixed does not */
  const chunk = PS.outlineChunks(4)[0];
  const freePrompt = PS.buildChunkPrompt("מנוע בעירה", 6, chunk,
    { slides: [] }, "free-ai", false,
    { styleMode: "free", audience: "סטודנטים להנדסה" });
  assert(freePrompt.includes("יד חופשית בסגנון"));
  assert(freePrompt.includes("סטודנטים להנדסה"));
  assert(freePrompt.includes('"styleBrief"'));
  assert(freePrompt.includes("לא גריד של כמה איורים"));
  assert(freePrompt.includes("תווית אנגלית זעירה"));
  assert(freePrompt.includes("כותרת השקף לא חוזרת בגוף"));
  const fixedPrompt = PS.buildChunkPrompt("מנוע בעירה", 6, chunk,
    { slides: [] }, "free-ai", false, { styleMode: "fixed" });
  assert(!fixedPrompt.includes('"styleBrief"'), "fixed mode asks for no brief");
  const compactFree = PS.buildChunkPrompt("מנוע בעירה", 6, chunk,
    { slides: [] }, "free-ai", true, { styleMode: "free" });
  assert(compactFree.includes("styleBrief"), "compact recovery still asks for brief");
  assert(compactFree.length < freePrompt.length);
  console.log("✓ פרומפט יד חופשית מול סגנון קבוע");

  /* deck build: brief drives theme, fonts, labels; heading echo removed */
  const item = engineItem();
  const deck = PS.deckFromStructured(
    { title: "מנוע בעירה", subtitle: "", styleBrief: BRIEF, slides: [item] },
    3, "cinematic", "free-ai", { styleMode: "free" });
  assert.strictEqual(deck.styleMode, "free");
  assert.strictEqual(deck.styleBrief.name, "סדנת פלדה חמה");
  assert(deck.theme.startsWith("free-"));
  const slide = deck.slides[1];
  const heading = slide.elements.find((e) => e.role === "heading");
  assert.strictEqual(heading.color, "#f6ead6");
  assert(heading.fontFamily.includes("Rubik"), "brief typography on heading");
  const stepTitles = slide.elements.filter((e) => e.role === "stepTitle");
  assert(stepTitles.every((e) => e.text !== heading.text),
    "step title does not echo heading");
  const captions = slide.elements.filter((e) => e.role === "stepCaption");
  assert(captions.every((e) => e.text !== heading.text),
    "caption does not echo heading");
  const labels = slide.elements.filter((e) => e.role === "visualLabel");
  assert.strictEqual(labels.length, 2);
  const visual = PS.slideVisualElement(slide);
  labels.forEach((l) => {
    const halfW = (l.w / 2) / visual.w;
    assert(l.visualRelX <= halfW + 0.06 || l.visualRelX >= 1 - halfW - 0.06,
      "chip in margin band: " + l.text);
    assert(l.fontSize >= 20, "large Hebrew label");
  });
  assert.strictEqual(PS.auditSlideLayout(slide).length, 0,
    "visual slide passes layout audit: " +
    JSON.stringify(PS.auditSlideLayout(slide)));
  console.log("✓ בניית מצגת ביד חופשית, בלי כפילות כותרת, תוויות בשוליים");

  /* fixed mode keeps the chosen theme and no brief */
  const fixedDeck = PS.deckFromStructured(
    { title: "מנוע", styleBrief: BRIEF, slides: [engineItem()] },
    3, "editorial", "free-ai", { styleMode: "fixed" });
  assert.strictEqual(fixedDeck.theme, "editorial");
  assert.strictEqual(fixedDeck.styleBrief, undefined);
  console.log("✓ סגנון קבוע נשאר קבוע");

  /* illustration prompts carry the brief and the hard rules */
  const plan = PS.normalizeVisualPlan(engineItem(), 0);
  const prompts = PS.visualLayerPrompts(plan,
    { styleBrief: PS.normalizeStyleBrief(BRIEF, {}) }, reg1.theme);
  prompts.forEach((p) => {
    assert(p.includes("brushed steel"), "material in Codex prompt");
    assert(p.includes("piston ring"), "motif in Codex prompt");
    assert(p.includes("#e08a2e"), "palette in Codex prompt");
    assert(p.includes("creative freedom"), "Codex gets a free hand");
    assert(p.includes("Never a grid"));
    assert(p.includes("nothing cropped"));
    assert(p.includes("fills the frame"), "subject fills the frame");
    assert(p.includes("no text of any size"));
    assert(p.includes("large Hebrew text"));
  });
  const single = PS.illustrationPromptFor(engineItem(),
    { styleBrief: PS.normalizeStyleBrief(BRIEF, {}) }, reg1.theme);
  assert(single.includes("Never a grid") && single.includes("brushed steel"));
  console.log("✓ פרומפטי Codex עם brief, סצנה אחת, בלי חיתוך ובלי טקסט באיור");

  /* layout fit: long heading + long bullets stay on stage */
  const longDeck = PS.deckFromStructured({
    title: "כותרת ארוכה מאוד של מצגת עם הרבה מילים שצריכות להיכנס לשקף אחד בלי לגלוש",
    slides: [{
      kind: "bullets",
      heading: "כותרת שקף ארוכה במיוחד שמסבירה מנגנון מורכב עם כמה חלקים ויחסים ביניהם",
      bullets: [
        "נקודה ארוכה מאוד שמסבירה שלב ראשון במנגנון עם דוגמה מהחיים ועם הסבר נוסף על מה שקורה כשמשנים את התנאים",
        "נקודה שנייה ארוכה גם היא שמתארת את הקשר בין החלקים ואת מה שצריך לשים לב אליו בזמן הבדיקה",
        "נקודה שלישית עם מספרים ויחסים ועם אזהרה על טעות נפוצה שסטודנטים עושים בבחינה",
        "נקודה רביעית שמסכמת את ההבדל בין שני מצבים דומים ומציעה דרך לזכור אותו",
        "נקודה חמישית אחרונה עם צעד מעשי אחד שאפשר לעשות מיד אחרי ההרצאה"
      ],
      notes: "הערות", icon: "gear", imageQuery: "engine"
    }]
  }, 3, "cinematic", "none", { styleMode: "fixed" });
  longDeck.slides.forEach((s, i) => {
    const issues = PS.auditSlideLayout(s);
    assert.strictEqual(issues.length, 0,
      "slide " + (i + 1) + " layout clean: " + JSON.stringify(issues));
  });
  /* repair fixes a deliberately broken slide */
  const broken = PS.newSlide("bullets");
  broken.elements.push(PS.newElement("text", {
    text: "טקסט ארוך מאוד שלא נכנס בתיבה הקטנה הזו בכלל ויגלוש החוצה מהשקף",
    role: "rowText", x: 900, y: 640, w: 420, h: 30, fontSize: 34, lineHeight: 1.4
  }));
  assert(PS.auditSlideLayout(broken).length > 0);
  PS.repairSlideLayout(broken);
  assert.strictEqual(PS.auditSlideLayout(broken).length, 0,
    "repair cleans overflow/off-stage");
  console.log("✓ התאמת טקסט אוטומטית וביקורת פריסה");

  /* self-review: deterministic fixes + model content fix + report */
  const reviewItem = engineItem();
  const reviewDeck = PS.deckFromStructured(
    { title: "מנוע בעירה", styleBrief: BRIEF, slides: [reviewItem] },
    3, "cinematic", "free-ai", { styleMode: "free" });
  /* break a label on purpose: chip over the subject, tiny type */
  const chip = reviewDeck.slides[1].elements.find((e) => e.role === "visualLabel");
  chip.visualRelX = 0.5; chip.fontSize = 12;
  let reviewPrompt = "";
  const reviewed = await PS.selfReviewDeck(reviewDeck, [reviewItem],
    { styleBrief: BRIEF }, {
      onStatus: () => {},
      callModel: async (prompt) => {
        reviewPrompt = prompt;
        return {
          issues: [{ slide: 0, kind: "clarity", detail: "כותרת שלב לא ברורה" }],
          fixes: [{ slide: 0, stepTitles: ["יניקה", "דחיסה"] }]
        };
      }
    });
  assert(reviewPrompt.includes("ביקורת עצמית"));
  assert(reviewPrompt.includes("דיוק עובדתי"));
  assert(reviewed.review.contentReviewed);
  assert.strictEqual(reviewed.review.contentIssues.length, 1);
  assert(reviewed.review.fixes.some((f) => f.includes("שולי התמונה")),
    "label moved to margin by review");
  assert(reviewed.review.fixes.some((f) => f.includes("הוגדלה תווית")),
    "tiny label enlarged by review");
  assert(reviewed.reviewSummary.includes("ביקורת עצמית"));
  assert(chip.fontSize >= 17);
  const halfW = (chip.w / 2) / PS.slideVisualElement(reviewDeck.slides[1]).w;
  assert(chip.visualRelX <= halfW + 0.06 || chip.visualRelX >= 1 - halfW - 0.06);
  console.log("✓ ביקורת עצמית: תוכן, תוויות, תיקון ודיווח");

  /* review model failure is graceful */
  const graceful = await PS.selfReviewDeck(reviewDeck, [reviewItem], {}, {
    onStatus: () => {},
    callModel: async () => { throw new Error("503"); }
  });
  assert.strictEqual(graceful.review.contentReviewed, false);
  assert(graceful.reviewSummary.includes("לא הושלמה"));
  console.log("✓ כשלון ביקורת לא מפיל את הבנייה");

  /* full build with mocks: free style + review on, then review off */
  function geminiOk(payload) {
    return { ok: true, status: 200, json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }]
    }) };
  }
  const calls = [];
  context.fetch = async (url, options) => {
    const prompt = JSON.parse(options.body).contents[0].parts[0].text;
    calls.push(prompt);
    if (prompt.includes("עורך ביקורת עצמית למצגת"))
      return geminiOk({ issues: [], fixes: [] });
    return geminiOk({
      title: "מנוע בעירה", subtitle: "איך זה עובד", styleBrief: BRIEF,
      visualStyle: BRIEF.illustrationStyle,
      slides: [engineItem(), engineItem(), engineItem(), engineItem()]
    });
  };
  const statuses = [];
  const built = await PS.aiBuildDeck({
    buildMode: "template",
    provider: "gemini", apiKey: "test-key", request: "איך מנוע בעירה עובד",
    audience: "סטודנטים להנדסה", slideCount: 6, model: "gemini-3.8-flash",
    themeKey: "cinematic", styleMode: "free", visualMode: "none",
    retryDelays: [1], onStatus: (t) => statuses.push(t)
  });
  assert.strictEqual(built.slides.length, 6);
  assert.strictEqual(built.styleBrief.name, "סדנת פלדה חמה");
  assert(statuses.some((t) => t.includes("ביקורת עצמית")),
    "review is a visible progress step");
  assert(built.reviewSummary.includes("ביקורת עצמית"));
  assert(calls.some((p) => p.includes("סטודנטים להנדסה")), "audience in prompt");
  const callsBefore = calls.length;
  const builtNoReview = await PS.aiBuildDeck({
    buildMode: "template",
    provider: "gemini", apiKey: "test-key", request: "איך מנוע בעירה עובד",
    slideCount: 6, model: "gemini-3.8-flash", themeKey: "cinematic",
    styleMode: "free", visualMode: "none", selfReview: false,
    retryDelays: [1], onStatus: () => {}
  });
  assert.strictEqual(builtNoReview.reviewSummary, "ביקורת עצמית כבויה.");
  assert(!calls.slice(callsBefore).some((p) => p.includes("עורך ביקורת עצמית למצגת")),
    "review off means no review call");
  console.log("✓ בנייה מלאה עם mocks: יד חופשית וביקורת דלוקה/כבויה");

  /* UI wiring is present and defaults are right */
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert(index.includes('id="styleFreeBtn" class="mode-btn on"'),
    "free hand is the default in the UI");
  assert(index.includes('id="styleFixedBtn"'));
  assert(index.includes('id="aiSelfReview" type="checkbox" checked'),
    "self-review on by default");
  assert(index.includes('id="aiAudience"'));
  assert(index.indexOf("js/free-style.js") > index.indexOf("js/visual-story.js"));
  assert(index.indexOf("js/self-review.js") < index.indexOf("js/ai.js"));
  const render = fs.readFileSync(path.join(root, "js/render.js"), "utf8");
  assert(render.includes("visual-canvas"), "labels render inside image canvas");
  const deckCss = fs.readFileSync(path.join(root, "css/deck.css"), "utf8");
  assert(deckCss.includes("object-fit: contain"), "illustrations never cropped");
  assert(!deckCss.includes("stroke-dasharray"), "leader lines are clean, not dashed");
  console.log("✓ ממשק: ברירות מחדל, קנבס תמונה, בלי חיתוך ובלי קו מקווקו");

  /* DOM structure: chips and leaders inside the image canvas,
     moving under the same transform at every reveal step */
  class FakeEl {
    constructor(tag) {
      this.tagName = tag; this.children = []; this.dataset = {};
      this.style = { setProperty: (k, v) => { this.style[k] = v; } };
      this.className = ""; this.attributes = {};
      const self = this;
      this.classList = {
        add: (...cs) => { self.className += " " + cs.join(" "); },
        toggle: (c, on) => {
          const set = new Set(self.className.split(/\s+/).filter(Boolean));
          if (on) set.add(c); else set.delete(c);
          self.className = [...set].join(" ");
        },
        contains: (c) => self.className.split(/\s+/).includes(c)
      };
    }
    appendChild(child) {
      if (child && child.isFragment) this.children.push(...child.children);
      else if (child) this.children.push(child);
      return child;
    }
    setAttribute(k, v) { this.attributes[k] = String(v); if (k === "class") this.className = String(v); }
    addEventListener() {}
    walk(out) {
      out = out || [];
      this.children.forEach((c) => { out.push(c); if (c.walk) c.walk(out); });
      return out;
    }
    querySelectorAll(sel) {
      const all = this.walk([]);
      const m = sel.match(/\[data-label-id="([^"]+)"\]/);
      if (m) return all.filter((n) => n.dataset && n.dataset.labelId === m[1]);
      if (sel === "[data-reveal-step]")
        return all.filter((n) => n.dataset && n.dataset.revealStep != null);
      if (sel.startsWith("."))
        return all.filter((n) => (n.className || "").split(/\s+/).includes(sel.slice(1)));
      return [];
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  context.document = {
    createElement: (tag) => new FakeEl(tag),
    createElementNS: (ns, tag) => new FakeEl(tag),
    createDocumentFragment: () => {
      const f = new FakeEl("fragment"); f.isFragment = true; return f;
    },
    getElementById: () => null, querySelectorAll: () => []
  };
  vm.runInContext(fs.readFileSync(path.join(root, "js/render.js"), "utf8"),
    context, { filename: "js/render.js" });
  const visualSlide = deck.slides[1];
  PS.applyVisualLayers(visualSlide, ["data:image/png;base64,AAAA",
                                     "data:image/png;base64,BBBB"]);
  const node = PS.renderSlide(visualSlide, deck, { revealStep: 0 });
  const canvas = node.querySelector(".visual-canvas");
  assert(canvas, "image canvas rendered");
  const chipsInCanvas = canvas.querySelectorAll(".visual-label-chip");
  assert.strictEqual(chipsInCanvas.length, 2, "chips inside canvas");
  assert.strictEqual(canvas.querySelectorAll(".visual-leaders").length, 1,
    "leaders inside canvas");
  assert.strictEqual(canvas.querySelectorAll(".visual-layer").length, 2);
  const directChips = node.children.filter((c) =>
    (c.className || "").includes("visual-label-chip"));
  assert.strictEqual(directChips.length, 0, "no slide-level chips");
  const scale0 = canvas.style.transform;
  PS.applyRevealStep(node, 1, visualSlide);
  assert.notStrictEqual(canvas.style.transform, scale0,
    "canvas transform advances with the step, carrying labels");
  assert(chipsInCanvas[1].className.includes("reveal-active"));
  assert(node.style["--accent"] === "#e08a2e", "free theme vars on slide root");
  console.log("✓ מבנה DOM: תוויות וקווים בתוך קנבס התמונה, אותו טרנספורם");


  /* clone brief (the exact palette the old prompt example carried,
     which models copied) is mechanically made distinct */
  const clone = PS.themeFromStyleBrief({
    name: "מזגן", concept: "קרח ונחושת",
    palette: { background: "#141a20", surface: "#1e2831", ink: "#f4efe4",
               muted: "#b9c0c4", accent: "#d9a94f", accent2: "#7fa6a3" },
    typography: { display: "serif", body: "humanist" },
    material: "ice and copper", composition: "band composition",
    illustrationStyle: "technical illustration", motif: "fan blade"
  }, { title: "איך מזגן עובד" });
  assert(PS.freeStyleDistinctness(
    { background: clone.bgBase, accent: clone.accent }).distinct,
    "cloned palette rotated to a distinct identity: " + clone.bgBase);
  assert(clone.styleBrief.distinctnessFix, "distinctness fix recorded");
  assert.strictEqual(clone.art.decoStyle, "band");
  assert(PS.contrastRatio(clone.ink, clone.bgBase) >= 4.5);
  const noBrief = PS.registerFreeTheme(null, { title: "איך מזגן עובד" });
  assert(PS.freeStyleDistinctness(
    { background: noBrief.theme.bgBase, accent: noBrief.theme.accent }).distinct,
    "missing brief still distinct");
  assert(!freePrompt.includes("#141a20") && !freePrompt.includes("#d9a94f"),
    "prompt carries no copyable example palette");
  console.log("✓ פלטה מועתקת מובחנת מכנית, בלי דוגמה להעתקה בפרומפט");

  /* label chips: strongest pairing, contrast far above body text */
  const darkChip = PS.labelChipColors(PS.THEMES.cinematic);
  assert(PS.contrastRatio(darkChip.ink, darkChip.fill) >= 10,
    "dark-deck label contrast " + PS.contrastRatio(darkChip.ink, darkChip.fill));
  const lightChip = PS.labelChipColors(PS.THEMES.editorial);
  assert(PS.contrastRatio(lightChip.ink, lightChip.fill) >= 10);
  labels.forEach((l) => assert(
    PS.contrastRatio(l.color, l.fill) >= 7, "built label readable: " + l.text));
  console.log("✓ תוויות בניגודיות גבוהה");

  /* illustration relevance: literal subject, unrelated photo gate */
  assert(PS.freeImageRelevant("air conditioner unit", "Air conditioner outdoor unit"));
  assert(!PS.freeImageRelevant("air conditioner temperature", "Circuit board macro"));
  assert(!PS.freeImageRelevant("heat pump coil", "City skyline at night"));
  const relLines = PS.illustrationRelevanceLines(
    { heading: "המדחס דוחס את הגז", imageQuery: "air conditioner compressor" }).join("\n");
  assert(relLines.includes("air conditioner compressor"));
  assert(relLines.includes("generic metaphor"));
  const acPlan = PS.normalizeVisualPlan({
    heading: "המדחס דוחס את הגז", imageQuery: "air conditioner compressor",
    visualPlan: { type: "annotated-diagram", baseScene: "split air conditioner cutaway",
      steps: [{ title: "מדחס", caption: "דוחס", scene: "compressor", labels: [] }] }
  }, 0);
  const acPrompts = PS.visualLayerPrompts(acPlan, {}, reg1.theme);
  assert(acPrompts[0].includes("air conditioner compressor"),
    "layer prompt names the literal subject");
  assert(acPrompts[0].includes("never an unrelated object"));
  console.log("✓ איור מילולי קשור, תמונה לא קשורה נדחית");

  /* self-review catches: style unchanged, unreadable label,
     unrelated fallback photo */
  const cloneDeck = PS.deckFromStructured(
    { title: "מזגן", slides: [engineItem()] }, 3, "cinematic", "free-ai",
    { styleMode: "fixed" });
  cloneDeck.styleMode = "free"; /* free in name, fixed palette in fact */
  const visEl = PS.slideVisualElement(cloneDeck.slides[1]);
  visEl.layers = ["data:image/png;base64,AAAA"];
  visEl.imageSource = "wikimedia";
  visEl.imageTitle = "Circuit board macro";
  visEl.imageQueryUsed = "air conditioner temperature";
  const badChip = cloneDeck.slides[1].elements.find((e) => e.role === "visualLabel");
  badChip.fill = "#2a2f3a"; badChip.color = "#3a4152";
  const audited = await PS.selfReviewDeck(cloneDeck, [engineItem()], {},
    { onStatus: () => {} });
  const kinds = audited.review.designIssues.map((i) => i.kind);
  assert(kinds.includes("style-unchanged"), "review catches unchanged style: " + kinds);
  assert(kinds.includes("unrelated-illustration"), "review catches unrelated photo");
  assert(kinds.includes("contrast"), "review catches unreadable label");
  assert(cloneDeck.theme.startsWith("free-"), "deck recoloured to free theme");
  assert.strictEqual(visEl.layers.length, 0, "unrelated photo removed");
  assert(PS.contrastRatio(badChip.color, badChip.fill) >= 7,
    "label fixed to readable pairing");
  console.log("✓ ביקורת עצמית תופסת סגנון זהה, תווית כהה ותמונה לא קשורה");

  console.log("All free-style tests passed.");
})().catch((err) => { console.error(err); process.exit(1); });
