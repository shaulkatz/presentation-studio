"use strict";
/* From-scratch build mode: Codex local writes the whole deck as one
   standalone HTML document (default), Gemini does the same when
   Codex is unavailable, exact slide count, sanitization, self
   review, illustration placeholders, template mode only on explicit
   choice. All model/companion calls are mocks. */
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

function scratchHtml(count, opts) {
  opts = opts || {};
  const slides = [];
  for (let i = 0; i < count; i++) {
    slides.push(
      '<section class="slide" data-slide style="background:#f4ead8;color:#1c2a24">' +
      "<h1>שקופית " + (i + 1) + " על מזגן</h1>" +
      '<p style="font-size:22px">הסבר קונקרטי עם דוגמה מהחיים, שלב ' + (i + 1) + ".</p>" +
      '<div class="step" data-step="1">שכבה ראשונה</div>' +
      '<div class="step" data-step="2">שכבה שנייה עם תווית</div>' +
      '<svg viewBox="0 0 400 200"><defs><linearGradient id="g' + i + '">' +
      '<stop offset="0" stop-color="#7ec8f7"/><stop offset="1" stop-color="#0b3d91"/>' +
      '</linearGradient></defs><rect width="400" height="200" fill="url(#g' + i + ')"/></svg>' +
      (opts.illustration && i === 1
        ? '<img data-illustration="air conditioner copper coil cutaway, no text" alt="סליל נחושת">'
        : "") +
      (opts.tiny && i === 0 ? '<p style="font-size:10px">טקסט זעיר</p>' : "") +
      '<aside class="notes">הערות דובר לשקופית ' + (i + 1) + ", שני משפטים.</aside>" +
      "</section>");
  }
  return "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head><meta charset=\"UTF-8\">" +
    "<title>איך מזגן עובד</title><style>.slide{width:1280px;height:720px}" +
    ".label{font-size:18px}" +
    "@keyframes flow{0%{transform:translateX(0)}50%{transform:translateX(120px)}100%{transform:translateX(240px)}}" +
    ".step.visible .flow{animation:flow 2.4s ease both;transition:transform 1.6s ease}" +
    "</style></head><body>" + slides.join("\n") +
    "<script>var i=0;window.__PS_GOTO__=function(n){i=n;};" +
    "document.addEventListener('keydown',function(){});<\/script></body></html>";
}
function healthV3() {
  return { ok: true, status: 200, json: async () => ({
    ok: true, service: "presentation-studio-companion", version: 10,
    capabilities: { illustrate: true, plan: true, buildHtml: true, fragmentEdit: true, stagedBuild: true, codexModel: true, cloudflareProxy: true },
    codex: { found: true, loggedIn: true, ready: true, planningReady: true,
      message: "Codex מקומי מוכן" }
  }) };
}
function healthV2() {
  return { ok: true, status: 200, json: async () => ({
    ok: true, service: "presentation-studio-companion", version: 2,
    capabilities: { illustrate: true, plan: true, cloudflareProxy: true },
    codex: { found: true, loggedIn: true, ready: true, planningReady: true,
      message: "מוכן לתכנון" }
  }) };
}
function stageResponse(options) {
  let prompt = "";
  try { prompt = JSON.parse(options && options.body || "{}").prompt || ""; }
  catch (e) { prompt = ""; }
  const countMatch = prompt.match(/בדיוק (\d+) שקופיות/) ||
    prompt.match(/שקף N\/(\d+)/);
  const count = countMatch ? parseInt(countMatch[1], 10) : 8;
  const coverage = [...new Set(prompt.match(/\[C\d+\]/g) || [])];
  const map = Array.from({ length: count }, (_, i) =>
    "שקף " + (i + 1) + "/" + count + ": " +
    (i === 0 ? "פתיחה דלילה, כותרת ותת־כותרת ואיור"
      : i === count - 1 ? "סיום מוגדר שסוגר את הטיעון"
      : "רעיון, ראיה, פריסה, איור והנפשה דידקטית") +
    (coverage.length && i === 1 ? " " + coverage.join(" ") : "")
  ).join("\n");
  return { ok: true, status: 200, json: async () => ({
    ok: true, provider: "codex",
    text: "תוצר שלב חשיבה מפורט על החומר, העלילה והעיצוב, עם מנגנון, ראיות, רצף שקפים, עולם חזותי מקורי והנפשות חתימה שמסבירות את הנושא לקהל.\n" +
      map + (coverage.length ? "\nכיסוי: " + coverage.join(" ") : "") }) };
}
function geminiText(text) {
  return { ok: true, status: 200, json: async () => ({
    candidates: [{ content: { parts: [{ text }] } }] }) };
}

(async () => {
  /* prompt: from scratch, anti-template, exact count, contract */
  const prompt = PS.buildScratchPrompt({ request: "איך מזגן עובד",
    slideCount: 8, visualMode: "free-ai", seed: 42 });
  assert.ok(prompt.includes("מאפס"), "from scratch");
  assert.ok(prompt.includes("בדיוק 8 שקופיות"), "exact count");
  assert.ok(prompt.includes("אין תבנית"), "no template");
  assert.ok(prompt.includes("חופש מלא") &&
    prompt.includes("אין כאן רשימת איסורי עיצוב") &&
    prompt.includes("רקע מאחורי מילים") &&
    !prompt.includes("מה אסור") && !prompt.includes("אסור קופסאות"),
    "real creative freedom, quality direction instead of a ban list");
  assert.ok(prompt.includes("רמת הגימור של מצגת הרכב") &&
    prompt.includes("שפה ויזואלית אחת") &&
    prompt.includes("STYLE ANCHOR") &&
    prompt.includes("אותה רמת גימור") &&
    prompt.includes("שפה צילומית יכולה להיות השפה"),
    "one visual language and one style anchor for the whole deck");
  assert.ok(prompt.includes("__PS_GOTO__"), "presenter contract");
  assert.ok(prompt.includes("data-illustration"), "illustration placeholders");
  assert.ok(prompt.includes("גג רכב כחול בהיר") &&
    prompt.includes("שום מילה לא מוסתרת מאחורי איור"),
    "readable text, nothing hidden behind art");
  assert.ok(prompt.includes("כוריאוגרפיה") &&
    prompt.includes("פעולה אחת בכל קלט") &&
    prompt.includes("כל אנימציה שייכת לשלב, לא ללחיצה") &&
    prompt.includes(".step.visible") &&
    prompt.includes("מטפל click נפרד") &&
    prompt.includes("קודם החשיפה") &&
    prompt.includes("transition-delay") &&
    prompt.includes("אותה פונקציית next()") &&
    prompt.includes("חץ ימני הוא תמיד אחורה") &&
    prompt.includes("חץ שמאלי הוא תמיד קדימה") &&
    prompt.includes("אין מעבר מעגלי"),
    "choreography: one step per input, animation bound to the " +
    "step, reveal before scene motion, one navigation path, " +
    "RTL arrow direction and no wrap at either end");
  const editPrompt = PS.buildScratchEditPrompt(
    { title: "מנוע", html: scratchHtml(4) }, "הגדל את התרשים", 0);
  assert.ok(editPrompt.includes("כוריאוגרפיה") &&
    editPrompt.includes("כל אנימציה שייכת לשלב"),
    "AI edit prompt carries the same choreography contract");
  assert.ok(prompt.includes("תווית והחלק או התמונה שהיא מתארת מופיעים יחד") &&
    prompt.includes("באותו data-step ובאותו רגע") &&
    prompt.includes("לעולם לא תווית שמצביעה על ריק") &&
    prompt.includes("רק על חלקים שכבר נראים") &&
    prompt.includes("מונח מקצועי נכתב בצורה המקובלת") &&
    prompt.includes("רשתית (retina)") &&
    prompt.includes("קנים (rods) ומדוכים (cones)") &&
    prompt.includes("לא מדוכים וקנים בלי rods/cones"),
    "label appears together with its part, professional terms " +
    "in their accepted form");
  {
    const chunk = { index: 0, total: 1, start: 0, count: 6 };
    const planPrompt = PS.buildChunkPrompt("איך העין עובדת", 8, chunk,
      { slides: [] }, "free-ai", false, {});
    const compactPrompt = PS.buildChunkPrompt("איך העין עובדת", 8, chunk,
      { slides: [] }, "free-ai", true, {});
    assert.ok(planPrompt.includes("תווית והחלק שהיא מתארת מופיעים יחד") &&
      planPrompt.includes("אין תווית שמצביעה על ריק") &&
      planPrompt.includes("רשתית (retina)") &&
      compactPrompt.includes("רשתית (retina)") &&
      compactPrompt.includes("לא כיתוב שמצביע על חלק שעוד לא הופיע"),
      "template/planner prompt carries the same label-timing " +
      "and terminology rules, compact included");
  }
  assert.ok(prompt.includes("סצנות בשכבות") &&
    prompt.includes("scene-moon") &&
    prompt.includes("לתמונה שטוחה אחת") &&
    prompt.includes("הנושא המרכזי עצמו") &&
    prompt.includes("קודם רעיון סצנה אחד מתואם") &&
    prompt.includes("אותה פלטה, אותו אור") &&
    prompt.includes("אותה פרספקטיבה") &&
    editPrompt.includes("סצנות בשכבות"),
    "layered scenes: every component its own named element, " +
    "generated image can be background or the subject itself");
  assert.ok(prompt.includes("אנימציית מנגנון, לא רק חשיפה") &&
    prompt.includes("פלאק") && prompt.includes("פיברין") &&
    prompt.includes("צנתר") && prompt.includes("בלון מתנפח") &&
    prompt.includes("שלבי ביניים") &&
    prompt.includes("גימור ברמה אחת") &&
    prompt.includes("קומפוזיציה מאוזנת") &&
    prompt.includes("נקודת מוקד אחת") &&
    prompt.includes("מרחב נשימה") &&
    prompt.includes("שום אות לא עולה על אות אחרת") &&
    editPrompt.includes("אנימציית מנגנון") &&
    editPrompt.includes("קומפוזיציה מאוזנת"),
    "mechanism animation + balanced composition contract in " +
    "build and edit prompts");
  assert.ok(prompt.includes("הנפשות מקוריות שעוזרות להבין") &&
    prompt.includes("הנפשות חתימה") &&
    prompt.includes("fade, slide-up") &&
    prompt.includes("מה הקהל מבין מהתנועה") &&
    editPrompt.includes("הנפשות מקוריות שעוזרות להבין"),
    "original explanatory animation, not generic entrances");
  {
    const material = PS.buildStagePrompt("material",
      { request: "איך הלב עובד", slideCount: 8 }, {});
    const narrative = PS.buildStagePrompt("narrative",
      { request: "איך הלב עובד", slideCount: 8 },
      { material: "תיק הבנה לדוגמה" });
    const design = PS.buildStagePrompt("design-thinking",
      { request: "איך הלב עובד", slideCount: 8, seed: 3 },
      { material: "תיק הבנה לדוגמה", narrative: "עלילה לדוגמה" });
    assert.ok(prompt.includes("חופש מוחלט למודל") &&
      prompt.includes("מצגת ברמה גבוהה, מקורית ומושלמת") &&
      prompt.includes("לא מתכון") &&
      material.includes("חופש מוחלט למודל") &&
      narrative.includes("חופש מוחלט למודל") &&
      design.includes("חופש מוחלט למודל"),
      "absolute freedom with a high expectation in every stage");
    assert.ok(material.includes("לא בונים עלילה") &&
      material.includes("מושגים שצריך להסביר") &&
      material.includes("מושגים מובנים מאליהם") &&
      material.includes("Journal Club") &&
      material.includes("גרפים צריך לשחזר במדויק") &&
      narrative.includes("מפת 8 השקפים") &&
      narrative.includes("שקף N/8:") &&
      narrative.includes("הסגנון הוא חלק מהעלילה") &&
      narrative.includes("תיק הבנה לדוגמה") &&
      design.includes("עולם חזותי") &&
      design.includes("עלילה לדוגמה") &&
      design.includes("הנפשות חתימה") &&
      design.includes("כל שקף נפתח קריא ובעיקרו שלם") &&
      design.includes("שקף N/8:") &&
      design.includes("מדריך ה־AI של המשתמש"),
      "stage prompts separate material, narrative and design thinking");
  }
  assert.strictEqual(PS.normalizeBuildMode(undefined), "scratch", "default scratch");
  assert.strictEqual(PS.normalizeBuildMode("template"), "template");
  console.log("✓ פרומפט מאפס: בלי תבנית, מספר מדויק, חוזה טכני");

  /* Creative freedom is real input, not a slogan: the seed selects
     among directions the model invents, recent decks are shown as
     design memory, a clone is caught, glow is stripped, and an
     explicit request for graphs must exist in the deck. */
  {
    const picks = [0, 1, 2, 3].map((seed) =>
      PS.creativeDirectionIndex(seed, 4));
    assert.deepStrictEqual(picks, [1, 2, 3, 4],
      "seed actually selects different directions");
    const promptA = PS.buildScratchPrompt({ request: "הצג מאמר",
      slideCount: 15, seed: 5 });
    const promptB = PS.buildScratchPrompt({ request: "הצג מאמר",
      slideCount: 15, seed: 6 });
    assert.ok(promptA.includes("כיוון מספר 2") &&
      promptB.includes("כיוון מספר 3") &&
      promptA.includes("ארבעה עולמות חזותיים שונים באמת") &&
      promptA.includes("אל תחזור לכיוון הראשון"),
      "same request, different seed, different chosen direction");
    assert.ok(promptA.includes("בלי זוהר") &&
      promptA.includes("בקשה מפורשת של המשתמש היא חובה") &&
      promptA.includes("גרפים"),
      "no glow and explicit requests are binding in the prompt");
    assert.ok(!promptA.includes("closingHeading") &&
      !promptA.includes("imageQuery"),
      "scratch prompt carries no template-only instructions");

    const cloneHtml = "<!DOCTYPE html><html><head><title>פסיכוזה</title>" +
      "<style>:root{--bg:#07303a;--accent:#35d0c5}" +
      ".slide{background:#07303a;color:#e8ffff;font-family:Heebo}" +
      ".ring{border-radius:50%}.big{font-size:150px}.folio{}</style>" +
      "</head><body>" +
      '<section class="slide" data-slide><div class="ring big">20</div>' +
      "<h1>האם הקשר נשמר?</h1>" +
      '<div class="folio">01 / 15</div>' +
      '<img data-illustration="STYLE ANCHOR: dark teal clinical ' +
      'dashboard, glowing cyan | brain" alt="מוח">' +
      '<aside class="notes">הערות.</aside></section></body></html>';
    const fp = PS.designFingerprint(cloneHtml);
    assert.ok(fp.dark && fp.coverSignals.includes("circle-device") &&
      fp.coverSignals.includes("giant-type") &&
      fp.coverSignals.includes("folio-footer"),
      "fingerprint captures palette, cover devices: " +
      JSON.stringify(fp));
    assert.ok(PS.designSimilarity(fp, fp).score > 0.9,
      "identical deck is a clone");
    const different = PS.designFingerprint(
      "<!DOCTYPE html><html><head><title>אחר</title><style>" +
      ".slide{background:#f6efe0;color:#2a1e12;font-family:Georgia}" +
      "</style></head><body>" +
      '<section class="slide" data-slide><h1>כותרת</h1>' +
      '<aside class="notes">הערות.</aside></section></body></html>');
    assert.ok(PS.designSimilarity(fp, different).score < 0.45,
      "a genuinely different world scores low");
    const withMemory = PS.buildScratchPrompt({ request: "הצג מאמר",
      slideCount: 15, seed: 5, previousDesigns: [fp] });
    assert.ok(withMemory.includes("זיכרון עיצובי") &&
      withMemory.includes("#07303a") &&
      withMemory.includes("שינוי גוון בלבד"),
      "previous deck solutions are shown concretely");
    const cloneReview = PS.reviewScratchHtml(cloneHtml, 1,
      { previousDesigns: [fp], request: "הצג מאמר" });
    assert.ok(cloneReview.issues.some(
      (i) => i.code === "too-similar-previous"),
      "clone of a previous deck is caught: " +
      JSON.stringify(cloneReview.issues));

    const glowHtml = cloneHtml.replace(".big{font-size:150px}",
      ".big{font-size:150px;text-shadow:0 0 18px #35d0c5," +
      "0 0 42px rgba(53,208,197,.8)}");
    assert.ok(PS.findScratchGlow(glowHtml).length >= 1,
      "glowing text detected");
    const stripped = PS.stripScratchGlow(glowHtml);
    assert.ok(stripped.stripped >= 1 &&
      stripped.html.includes("text-shadow:none") &&
      !stripped.html.includes("0 0 42px"),
      "glow stripped deterministically");
    assert.ok(PS.reviewScratchHtml(glowHtml, 1).issues.some(
      (i) => i.code === "glow-text"), "glow flagged in review");

    assert.strictEqual(PS.countScratchCharts(cloneHtml), 0,
      "decorative cover is not a chart");
    const chartHtml = cloneHtml.replace("</section>",
      '<svg class="forest-plot" viewBox="0 0 600 300">' +
      '<line x1="80" y1="20" x2="80" y2="260"/>' +
      '<line x1="80" y1="260" x2="560" y2="260"/>' +
      '<rect x="120" y="200" width="60" height="60"/>' +
      '<rect x="240" y="150" width="60" height="110"/>' +
      '<rect x="360" y="100" width="60" height="160"/>' +
      "<text>0</text><text>10</text><text>20</text><text>30%</text>" +
      "</svg></section>");
    assert.ok(PS.countScratchCharts(chartHtml) >= 1,
      "plotted bars with numeric labels count as a chart");
    const noGraphReview = PS.reviewScratchHtml(cloneHtml, 1,
      { request: "הצג את המאמר עם גרפים" });
    assert.ok(noGraphReview.issues.some(
      (i) => i.code === "missing-requested-charts"),
      "asked for graphs, got none: caught");
    assert.ok(!PS.reviewScratchHtml(chartHtml, 1,
      { request: "הצג את המאמר עם גרפים" }).issues.some(
      (i) => i.code === "missing-requested-charts"),
      "a real chart satisfies the explicit request");
    const articleReview = PS.reviewScratchHtml(cloneHtml, 1, {
      request: "הצג מאמר",
      sources: [{ name: "paper.pdf",
        text: "Abstract Methods Results 42% vs 31%, " +
          "confidence interval, Discussion conclusions by domain" }] });
    assert.ok(articleReview.issues.some(
      (i) => i.code === "article-no-chart"),
      "numeric article without an evidence chart is caught");
    console.log("✓ חופש אמיתי: זרע בוחר כיוון, זיכרון עיצובי, " +
      "שיבוט נתפס, זוהר מוסר, גרף שביקשו חייב להופיע");
  }

  /* sanitize: external/dangerous stripped, inline kept, offline fonts */
  {
    const dirty = scratchHtml(4).replace("</head>",
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Heebo">' +
      '<link rel="stylesheet" href="https://evil.example/x.css">' +
      '<script src="https://evil.example/x.js"><\/script></head>')
      .replace("<h1>", '<h1 onclick="alert(1)">')
      .replace("</body>", '<iframe src="https://evil.example"></iframe>' +
        '<a href="javascript:alert(1)">x</a>' +
        '<img src="https://evil.example/a.png"></body>');
    const clean = PS.sanitizeScratchHtml(dirty).html;
    assert.ok(!clean.includes("evil.example"), "external stripped");
    assert.ok(!clean.includes("onclick"), "event attrs stripped");
    assert.ok(!clean.includes("javascript:"), "javascript urls stripped");
    assert.ok(!clean.includes("fonts.googleapis.com"), "offline: external fonts stripped");
    assert.ok(clean.includes("__PS_GOTO__"), "inline js kept");
    assert.strictEqual(PS.countScratchSlides(clean), 4);
    console.log("✓ ניקוי בטיחות: חיצוני ומסוכן בחוץ, ה־HTML של המודל נשאר");
  }

  /* review: tiny text + missing notes flagged; clean deck passes */
  {
    const bad = PS.reviewScratchHtml(scratchHtml(4, { tiny: true }), 8);
    assert.ok(bad.issues.some((i) => i.code === "slide-count"));
    assert.ok(bad.issues.some((i) => i.code === "tiny-text"));
    const good = PS.reviewScratchHtml(scratchHtml(8), 8);
    assert.strictEqual(good.issues.length, 0, JSON.stringify(good.issues));
    console.log("✓ ביקורת עצמית דטרמיניסטית: ספירה, קריאות, הערות");
    /* composition + mechanism + overlap review: letters stacked
       on letters, crowded slide, reveal-only deck and flat
       shapes are all flagged for the repair pass */
    const messy = "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head>" +
      "<title>אוטם</title><style>.slide{width:1280px;height:720px}" +
      ".label{position:absolute;font-size:20px}</style></head><body>" +
      Array.from({ length: 4 }, (_, i) =>
        '<section class="slide" data-slide><h1>שקופית ' + (i + 1) + "</h1>" +
        '<p class="label" style="top:200px;left:300px">פלאק נשבר בדופן</p>' +
        '<p class="label" style="top:205px;left:310px">פיברין מגיע לקריש</p>' +
        "<svg>" + "<rect width=\"40\" height=\"40\"/>".repeat(16) + "</svg>" +
        '<aside class="notes">הערות דובר.</aside></section>').join("") +
      "</body></html>";
    const messyReview = PS.reviewScratchHtml(messy, 4);
    assert.ok(messyReview.issues.some((i) => i.code === "text-overlap"),
      "stacked labels flagged: " + JSON.stringify(messyReview.issues));
    assert.ok(PS.findScratchTextOverlaps(messy).length >= 4,
      "overlap finder reports per slide");
    assert.ok(messyReview.issues.some(
      (i) => i.code === "no-mechanism-animation"),
      "reveal-only deck flagged for missing mechanism animation");
    assert.ok(messyReview.issues.some((i) => i.code === "flat-shapes"),
      "flat MS-Paint shapes flagged");
    const genericMotion = "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head>" +
      "<title>גנרי</title><style>.slide{width:1280px;height:720px}" +
      "@keyframes fade{from{opacity:0}to{opacity:1}}" +
      ".step{animation:fade .5s ease both;transition:opacity .5s ease}" +
      "</style></head><body>" +
      Array.from({ length: 8 }, (_, i) =>
        '<section class="slide" data-slide><h1>שקופית ' + (i + 1) + "</h1>" +
        '<p style="font-size:22px">תוכן מלא וברור לקהל על הנושא.</p>' +
        '<div class="step" data-step="1">נקודה</div>' +
        '<aside class="notes">הערות דובר.</aside></section>').join("") +
      "</body></html>";
    assert.ok(PS.reviewScratchHtml(genericMotion, 8).issues.some(
      (i) => i.code === "generic-animation" ||
        i.code === "no-mechanism-animation"),
      "generic fade-only motion flagged");
    const crowded = scratchHtml(4).replace("</section>",
      "<div>".repeat(100) + "</div>".repeat(100) + "</section>");
    assert.ok(PS.reviewScratchHtml(crowded, 4).issues.some(
      (i) => i.code === "crowded-composition"),
      "crowded slide composition flagged");
    console.log("✓ ביקורת: חפיפת אותיות, קומפוזיציה צפופה, " +
      "אנימציית מנגנון חסרה, צורות שטוחות");
  }

  /* text over an image: white explanation line over a light-blue
     car roof is flagged and fixed with a backdrop; protected
     text, poster headings and normal-flow text are left alone */
  {
    const html = "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head>" +
      "<title>מנוע</title><style>.slide{width:1280px;height:720px}" +
      ".caption{position:absolute;top:520px;color:#ffffff;font-size:20px}" +
      ".shadowed{position:absolute;top:560px;color:#fff;font-size:20px;" +
      "text-shadow:0 2px 6px rgba(0,0,0,.9),0 0 18px rgba(0,0,0,.8)}</style>" +
      "</head><body>" +
      '<section class="slide" data-slide style="background:#0b3d91;color:#fff">' +
      '<svg class="scene" style="position:absolute;inset:0;width:100%;height:100%">' +
      '<rect width="1280" height="720" fill="#7ec8f7"/></svg>' +
      '<h1 style="position:absolute;top:60px;color:#fff;font-size:64px">איך דלק מסובב גלגלים?</h1>' +
      '<p style="position:absolute;top:390px;color:#ffffff;font-size:22px">' +
      "נפתח מכסה מנוע ונעקוב אחרי מה שקורה בפנים</p>" +
      '<p style="position:absolute;top:450px;color:#10233f;font-size:20px">' +
      "טקסט כהה על האיור בלי רקע</p>" +
      '<p style="position:absolute;top:500px;color:#fff;font-size:20px;' +
      'background:rgba(0,0,0,.6);padding:8px 14px">טקסט מוגן עם רקע</p>' +
      '<aside class="notes">הערות דובר לשקופית.</aside></section>' +
      '<section class="slide" data-slide style="background:#123;color:#fff">' +
      "<h1>שקופית שנייה</h1>" +
      '<img data-illustration="blue car side view, no text" alt="רכב כחול">' +
      '<p class="caption">כיתוב לבן על התמונה בלי רקע</p>' +
      '<p class="shadowed">טקסט עם צל חזק, קריא</p>' +
      "<p>טקסט רגיל בזרימה, לא על תמונה</p>" +
      '<aside class="notes">הערות דובר לשקופית.</aside></section>' +
      "</body></html>";
    const review = PS.reviewScratchHtml(html, 2);
    assert.ok(review.issues.some((i) => i.code === "text-on-image"),
      "bare text on image flagged: " + JSON.stringify(review.issues));
    const fixed = PS.fixScratchTextOnImageContrast(html);
    assert.strictEqual(fixed.fixed, 3,
      "white line, dark line and class caption fixed, protected left alone");
    assert.ok(fixed.html.includes("background:rgba(10,14,18,.78)"),
      "clean near-opaque reading plate behind light text");
    assert.ok(fixed.html.includes("background:rgba(255,255,255,.92)"),
      "clean light plate behind dark text");
    assert.ok(fixed.html.includes("text-shadow:none") &&
      !fixed.html.includes("0 0 14px"),
      "no glow halo: the user rejected glowing blurred text");
    assert.strictEqual(
      (fixed.html.match(/data-ps-text-bg/g) || []).length, 3);
    assert.ok(!PS.reviewScratchHtml(fixed.html, 2).issues
      .some((i) => i.code === "text-on-image"),
      "no text-on-image issue after the fix");
    assert.strictEqual(
      PS.fixScratchTextOnImageContrast(fixed.html).fixed, 0,
      "fix is idempotent");
    console.log("✓ טקסט על תמונה: נתפס בביקורת ומקבל משטח קריאות נקי, בלי זוהר");
    const under = "<!DOCTYPE html><html><head><style>" +
      ".cap{position:absolute;top:300px;left:100px;width:300px;font-size:20px}" +
      ".legs{position:absolute;top:100px;left:80px;width:340px;height:420px}" +
      ".box{background:rgba(120,125,130,.55)}" +
      ".box2{background:rgba(90,95,100,.6)}</style></head><body>" +
      '<section class="slide" data-slide><h1>פריחה</h1>' +
      '<p class="cap">מילים מאחורי הרגליים</p>' +
      '<img class="legs" alt="רגליים">' +
      '<p class="box">מקרה</p><p class="box2">מקור</p>' +
      '<aside class="notes">הערות.</aside></section></body></html>';
    const underReview = PS.reviewScratchHtml(under, 1);
    assert.ok(underReview.issues.some((i) => i.code === "text-under-image"),
      "text behind illustration flagged: " + JSON.stringify(underReview.issues));
    assert.ok(!underReview.issues.some((i) => i.code === "grey-text-boxes"),
      "a background behind words is a design choice, never flagged");
    console.log("✓ טקסט מאחורי איור נתפס בביקורת, רקע מאחורי מילים לא");
    /* illustration unity: placeholders without one identical
       STYLE ANCHOR are flagged; a unified anchor passes, and
       the fill pass normalizes drift to the deck anchor */
    const mixed = "<!DOCTYPE html><html><body>" +
      '<section class="slide" data-slide><h1>א</h1>' +
      '<img data-illustration="a schematic heart diagram" alt="לב">' +
      '<aside class="notes">הערות.</aside></section>' +
      '<section class="slide" data-slide><h1>ב</h1>' +
      '<img data-illustration="STYLE ANCHOR: clinical photograph, soft daylight | legs with rash" alt="רגליים">' +
      '<aside class="notes">הערות.</aside></section></body></html>';
    assert.ok(PS.reviewScratchHtml(mixed, 2).issues
      .some((i) => i.code === "illustration-style-anchor"),
      "mixed-media placeholders without one anchor flagged");
    const unified = mixed.replace("a schematic heart diagram",
      "STYLE ANCHOR: clinical photograph, soft daylight | heart examination");
    assert.ok(!PS.reviewScratchHtml(unified, 2).issues
      .some((i) => i.code === "illustration-style-anchor"),
      "one identical anchor passes");
    assert.strictEqual(PS.deckIllustrationAnchor(
      PS.illustrationPlaceholderPrompts(unified)),
      "clinical photograph, soft daylight", "deck anchor extracted");
    assert.strictEqual(PS.withDeckIllustrationAnchor(
      "a schematic heart diagram", "plasticine clay, warm light"),
      "STYLE ANCHOR: plasticine clay, warm light | a schematic heart diagram",
      "drift normalized to the deck anchor, scene kept");
    console.log("✓ אחידות איורים: עוגן סגנון אחד לכל המצגת");
  }

  /* 1. Default mode + Codex available: Codex builds HTML from
        scratch, no API key, exact count, html deck saved/valid. */
  {
    const statuses = [];
    let buildCalls = 0;
    const stageBodies = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) {
        stageBodies.push(JSON.parse(options.body));
        return stageResponse(options);
      }
      if (u.endsWith("/build-html")) {
        buildCalls++;
        const body = JSON.parse(options.body);
        const p = body.prompt;
        assert.ok(p.includes("מאפס"), "scratch prompt to codex");
        assert.ok(p.includes("שלב 4 מתוך 4") &&
          p.includes("=== שלב 1: הבנת החומר והנושא ===") &&
          p.includes("=== שלב 2: עלילה, רצף וזרימה ===") &&
          p.includes("=== שלב 3: חשיבה על העיצוב ==="),
          "final design receives the three thinking stages");
        assert.strictEqual(body.model, "gpt-6.3-astra",
          "whole-deck building defaults to Astra 6.3");
        assert.strictEqual(body.effort, "high",
          "whole-deck building runs at high effort");
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex", html: scratchHtml(8) }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "",
      request: "איך מזגן עובד", slideCount: 8, visualMode: "none",
      retryDelays: [1, 1, 1], seed: 7,
      onStatus: (t) => statuses.push(t)
    });
    assert.strictEqual(deck.kind, "html", "html deck by default");
    assert.strictEqual(deck.buildMode, "scratch");
    assert.strictEqual(deck.slides.length, 8, "exact slide count");
    assert.strictEqual(deck.planner, "Codex מקומי");
    assert.ok(deck.html.includes("data-ps-bridge"), "presenter bridge injected");
    assert.ok(deck.slides[0].notes.includes("הערות דובר"), "notes extracted");
    assert.ok(deck.slides[0].heading.includes("שקופית 1"), "heading extracted");
    assert.ok(PS.isValidDeck(deck), "valid for save/load");
    assert.strictEqual(buildCalls, 1, "one final design call, clean review");
    assert.deepStrictEqual(stageBodies.map((b) => b.stage),
      ["material", "narrative", "design-thinking"],
      "three separate thinking stages before design");
    assert.ok(stageBodies.every((b) =>
      b.model === "gpt-6.3-astra" && b.effort === "high"),
      "every stage runs on Astra 6.3 high by default");
    assert.ok(stageBodies[0].prompt.includes("ללמוד ולהבין את החומר") &&
      stageBodies[1].prompt.includes("עלילה, רצף וזרימה") &&
      stageBodies[1].prompt.includes("תיק ההבנה משלב 1") &&
      stageBodies[2].prompt.includes("לחשוב על העיצוב") &&
      stageBodies[2].prompt.includes("תוכנית העלילה משלב 2") &&
      stageBodies[2].prompt.includes("הנפשות חתימה"),
      "each stage feeds the next");
    assert.strictEqual(deck.codexModel, "gpt-6.3-astra");
    assert.strictEqual(deck.codexEffort, "high");
    assert.strictEqual(deck.buildStages.join(","),
      "material,narrative,design-thinking,design");
    assert.ok(statuses.some((t) => t.includes("שלב 1 מתוך 4")) &&
      statuses.some((t) => t.includes("שלב 4 מתוך 4")), "stage status");
    console.log("✓ ברירת מחדל מאפס: Astra 6.3 high, ארבעה שלבים, HTML שלם בלי מפתח API");
  }

  /* 1b. Stage-4 timeout (the ~28-minute phone build: stages
        1-3 done, document writing killed at the cap) continues
        from the completed stages instead of losing them, and a
        checkpointed retry skips finished stages/HTML entirely. */
  {
    let buildCalls = 0;
    const stageIds = [];
    const checkpoints = [];
    let secondPrompt = "";
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) {
        stageIds.push(JSON.parse(options.body).stage);
        return stageResponse(options);
      }
      if (u.endsWith("/build-html")) {
        buildCalls++;
        if (buildCalls === 1)
          return { ok: false, status: 504, json: async () => ({
            ok: false, code: "CODEX_TIMEOUT",
            error: "בניית המצגת מאפס ב־Codex לקחה יותר מדי זמן ועצרה." }) };
        secondPrompt = JSON.parse(options.body).prompt;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex", html: scratchHtml(12) }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "",
      request: "מצגת ארוכה", slideCount: 12, visualMode: "none",
      selfReview: false, retryDelays: [1, 1, 1], seed: 11,
      onStatus: () => {},
      onCheckpoint: (cp) => checkpoints.push(cp)
    });
    assert.strictEqual(deck.slides.length, 12);
    assert.strictEqual(buildCalls, 2,
      "stage 4 continued after timeout, not restarted");
    assert.deepStrictEqual(stageIds,
      ["material", "narrative", "design-thinking"],
      "completed stages ran exactly once");
    assert.ok(secondPrompt.includes("המשך אחרי חריגת זמן") &&
      secondPrompt.includes("=== שלב 3: חשיבה על העיצוב ==="),
      "continuation carries the finished planning");
    assert.ok(checkpoints.some((cp) => cp.phase === "stage-material") &&
      checkpoints.some((cp) => cp.phase === "stage-design-thinking") &&
      checkpoints.some((cp) => cp.phase === "generated") &&
      checkpoints.some((cp) => cp.phase === "reviewed"),
      "checkpoint after every completed stage and the HTML");
    const lastCp = checkpoints[checkpoints.length - 1];
    assert.strictEqual(lastCp.request, "מצגת ארוכה");
    assert.strictEqual(lastCp.slideCount, 12);

    /* Retry with the saved stages: no stage calls at all. */
    let stageCalls2 = 0, buildCalls2 = 0;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) { stageCalls2++; return stageResponse(options); }
      if (u.endsWith("/build-html")) {
        buildCalls2++;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex", html: scratchHtml(12) }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const resumed = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "",
      request: "מצגת ארוכה", slideCount: 12, visualMode: "none",
      selfReview: false, retryDelays: [1, 1, 1],
      resumeCheckpoint: Object.assign({}, lastCp, { html: "",
        phase: "stage-design-thinking" }),
      onStatus: () => {}
    });
    assert.strictEqual(resumed.slides.length, 12);
    assert.strictEqual(stageCalls2, 0,
      "saved stages are not re-run on retry");
    assert.strictEqual(buildCalls2, 1, "only stage 4 runs");

    /* Retry with reviewed HTML: no model calls at all. */
    let modelCalls3 = 0;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      modelCalls3++;
      throw new Error("unexpected model fetch " + u);
    };
    const fromHtml = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "",
      request: "מצגת ארוכה", slideCount: 12, visualMode: "none",
      selfReview: false, retryDelays: [1, 1, 1],
      resumeCheckpoint: lastCp,
      onStatus: () => {}
    });
    assert.strictEqual(fromHtml.slides.length, 12);
    assert.strictEqual(modelCalls3, 0,
      "reviewed HTML checkpoint resumes without model calls");
    console.log("✓ חריגת זמן בשלב 4 ממשיכה מהשלבים שהושלמו, " +
      "ונקודת המשך מדלגת על עבודה שנשמרה");
  }

  /* 2. Wrong slide count -> repair request -> exact. */
  {
    let calls = 0;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html")) {
        calls++;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: scratchHtml(calls === 1 ? 6 : 8) }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "",
      request: "איך מזגן עובד", slideCount: 8, visualMode: "none",
      selfReview: false, retryDelays: [1, 1, 1], onStatus: () => {}
    });
    assert.strictEqual(deck.slides.length, 8);
    assert.strictEqual(calls, 2, "repair call made");
    console.log("✓ מספר שקופיות לא מדויק מתוקן בבקשת תיקון");
  }

  /* 3. No Codex (companion off): Gemini builds HTML from scratch,
        raw text (no JSON mime), illustration placeholder filled
        through the chain fallback. */
  {
    const statuses = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.includes("127.0.0.1")) throw new TypeError("fetch failed");
      if (u.includes("generativelanguage")) {
        const body = JSON.parse(options.body);
        assert.ok(!body.generationConfig.responseMimeType,
          "raw HTML, not JSON mode");
        return geminiText(scratchHtml(8, { illustration: true }));
      }
      if (u.includes("commons.wikimedia.org"))
        return { ok: true, status: 200, json: async () => ({ query: { pages: {} } }) };
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "test-key",
      model: "gemini-3.8-flash", request: "איך מזגן עובד", slideCount: 8,
      visualMode: "free", selfReview: false, retryDelays: [1, 1, 1],
      onStatus: (t) => statuses.push(t)
    });
    assert.strictEqual(deck.kind, "html");
    assert.strictEqual(deck.slides.length, 8);
    assert.ok(deck.planner.includes("Gemini"), "gemini built: " + deck.planner);
    assert.ok(!deck.html.includes("data-illustration"),
      "placeholder filled or removed, never broken");
    assert.ok(statuses.some((t) => t.includes("הסיבה שלא Codex מקומי") && t.includes("לא ענה לבדיקת הבריאות")),
      "companion-off explained");
    console.log("✓ אין Codex: Gemini בונה HTML מאפס באותה צורה");
  }

  /* 4. Old companion v2 (no buildHtml): update hint + Gemini. */
  {
    const statuses = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV2();
      if (u.includes("generativelanguage")) return geminiText(scratchHtml(8));
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "test-key",
      model: "gemini-3.8-flash", request: "איך מזגן עובד", slideCount: 8,
      visualMode: "none", selfReview: false, retryDelays: [1, 1, 1],
      onStatus: (t) => statuses.push(t)
    });
    assert.strictEqual(deck.kind, "html");
    assert.ok(statuses.some((t) => t.includes("companion") && t.includes("מאפס")),
      "scratch update hint");
    console.log("✓ companion ישן: הסבר עדכון ונפילה ל־Gemini מאפס");
  }

  /* 5. Self-review with issues: model fix accepted when count holds. */
  {
    let calls = 0;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html")) {
        calls++;
        const p = JSON.parse(options.body).prompt;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: p.includes("עורך ביקורת עצמית") ? scratchHtml(8)
            : scratchHtml(8, { tiny: true }) }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "",
      request: "איך מזגן עובד", slideCount: 8, visualMode: "none",
      retryDelays: [1, 1, 1], onStatus: () => {}
    });
    assert.strictEqual(calls, 2, "review fix call");
    assert.ok(!deck.html.includes("font-size:10px"), "tiny text fixed");
    assert.ok(deck.reviewSummary.includes("ביקורת עצמית"), "review reported");
    console.log("✓ ביקורת עצמית על ה־HTML מתקנת ומדווחת");
  }

  /* 6. Companion server helpers: extract + fields prompt. */
  {
    const companion = require(path.join(root, "companion", "server.js"));
    assert.strictEqual(
      companion.extractHtmlDocument("הנה:\n```html\n" + scratchHtml(4) + "\n```")
        .startsWith("<!DOCTYPE html>"), true);
    const fields = companion.buildHtmlPromptFromFields(
      { request: "איך מזגן עובד", slideCount: 8 });
    assert.ok(fields.includes("Exactly 8 slides"));
    assert.ok(fields.includes("no template"));
    assert.ok(fields.includes("absolute creative freedom") &&
      fields.includes("as-perfect-as-possible") &&
      fields.includes("Original explanatory animation") &&
      fields.includes("every slide opens complete"),
      "companion fields prompt carries freedom, quality and animation");
    assert.ok(fields.includes("__PS_GOTO__"));
    assert.ok(fields.includes("appear together, in exactly the same reveal step") &&
      fields.includes("Never a label pointing at empty space") &&
      fields.includes("רשתית (retina)") &&
      fields.includes("rods/cones"),
      "companion fields prompt mirrors label timing + terminology");
    const planFields = companion.buildPlanPromptFromFields(
      { request: "איך העין עובדת", slideCount: 8 });
    assert.ok(planFields.includes("appear together in the same step") &&
      planFields.includes("never in an earlier step pointing at empty space") &&
      planFields.includes("רשתית (retina)"),
      "companion plan prompt mirrors label timing + terminology");
    console.log("✓ companion: חילוץ HTML ופרומפט מאפס משדות");
  }

  /* 7. Model returns 4 when 8 requested: fragment completion
        adds exactly the missing slides. */
  {
    let calls = 0, fragmentCalls = 0;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) {
        const p = JSON.parse(options.body).prompt;
        if (p.includes("שקופיות תוכן נוספות")) {
          fragmentCalls++;
          const fragment = [4, 5, 6, 7].map((n) =>
            '<section class="slide" data-slide><h1>שקופית משלימה ' + n +
            '</h1><p style="font-size:22px">המשך הסיפור, שלב ' + n + ".</p>" +
            '<aside class="notes">הערות לשקופית ' + n + ".</aside></section>"
          ).join("\n");
          return { ok: true, status: 200, json: async () => ({
            ok: true, provider: "codex", text: fragment }) };
        }
        return stageResponse(options);
      }
      if (u.endsWith("/build-html")) {
        calls++;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex", html: scratchHtml(4) }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const deck = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "",
      request: "איך מזגן עובד", slideCount: 8, visualMode: "none",
      selfReview: false, retryDelays: [1, 1, 1], onStatus: () => {}
    });
    assert.strictEqual(deck.slides.length, 8, "4 completed to exactly 8");
    assert.strictEqual(PS.countScratchSlides(deck.html), 8);
    assert.strictEqual(calls, 1, "one document build");
    assert.strictEqual(fragmentCalls, 1, "one fragment completion via stage channel");
    console.log("✓ מודל החזיר 4 מתוך 8: הושלם בדיוק ל־8");
  }

  /* 8. Model stubbornly returns 4: clear failure with completion
        flag, never a silent 4-slide deck. */
  {
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) {
        const p = JSON.parse(options.body).prompt;
        if (p.includes("שקופיות תוכן נוספות"))
          return { ok: true, status: 200, json: async () => ({
            ok: true, provider: "codex",
            text: "אין לי עוד שקופיות להוסיף למצגת הזו בכלל." }) };
        return stageResponse(options);
      }
      if (u.endsWith("/build-html"))
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex", html: scratchHtml(4) }) };
      throw new Error("unexpected fetch " + u);
    };
    let failure = null;
    try {
      await PS.aiBuildDeck({
        planner: "codex", provider: "gemini", apiKey: "",
        request: "איך מזגן עובד", slideCount: 8, visualMode: "none",
        selfReview: false, retryDelays: [1, 1, 1], onStatus: () => {}
      });
    } catch (err) { failure = err; }
    assert.ok(failure, "build must fail, not resolve with 4");
    assert.strictEqual(failure.needsCompletion, true, "completion flag");
    assert.strictEqual(failure.requestedSlideCount, 8);
    assert.ok(failure.message.includes("לא נבנתה עם פחות"), "clear message");
    console.log("✓ מודל עקשן על 4: כשלון ברור עם דגל השלמה");
  }

  /* 9. Counting ignores script/style/comment mentions of slides. */
  {
    const tricky = scratchHtml(4).replace("</body>",
      "<script>var t='<section class=\"slide\">x</section>" +
      "<section class=\"slide\">y</section>" +
      "<section class=\"slide\">z</section>" +
      "<section class=\"slide\">w</section>';<\/script>" +
      "<!-- <section class=\"slide\"> --></body>");
    assert.strictEqual(PS.countScratchSlides(tricky), 4,
      "only real sections counted");
    assert.strictEqual(PS.scratchSlideInfo(tricky).length, 4);
    console.log("✓ ספירה אמינה: אזכורים בקוד לא נספרים כשקופיות");
  }

  /* 10. Editor: real slide display, real thumbnails, direct text
        editing through an injected bridge, sandbox untouched. */
  {
    const deck = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(scratchHtml(8)), { slideCount: 8 });
    const editHtml = PS.scratchDisplayHtml(deck, 2, { editable: true });
    assert.ok(editHtml.includes("data-ps-edit-bridge"), "edit bridge injected");
    assert.ok(editHtml.includes("ps-text-edit"), "edit posts to parent");
    assert.ok(editHtml.includes("contentEditable"), "click edits in place");
    assert.ok(editHtml.includes("__PS_START__=2"), "starts at current slide");
    const plain = PS.scratchDisplayHtml(deck, 2);
    assert.ok(!plain.includes("data-ps-edit-bridge"),
      "presenter/thumbnail html has no edit bridge");

    /* apply by child-index path: h1 is child 0 of slide 3 */
    const edited = PS.applyScratchTextEdit(deck.html, {
      slideIndex: 2, path: [0], tag: "H1", occurrence: 0,
      oldText: "שקופית 3 על מזגן", newText: "כותרת חדשה לגמרי" });
    assert.ok(edited && edited.includes("כותרת חדשה לגמרי"), "text replaced");
    assert.ok(!edited.includes("שקופית 3 על מזגן"), "old text gone");
    assert.ok(edited.includes("שקופית 4 על מזגן"), "other slides untouched");
    assert.strictEqual(PS.countScratchSlides(edited), 8, "count preserved");
    assert.ok(edited.includes("background:#f4ead8"), "design preserved");

    /* path drift (deck JS moved nodes): occurrence fallback */
    const drifted = PS.applyScratchTextEdit(deck.html, {
      slideIndex: 0, path: [9, 9], tag: "P", occurrence: 0,
      oldText: "הסבר קונקרטי עם דוגמה מהחיים, שלב 1.",
      newText: "הסבר מעודכן\nשורה שנייה" });
    assert.ok(drifted && drifted.includes("הסבר מעודכן<br>שורה שנייה"),
      "fallback finds the text, newline becomes br");
    assert.strictEqual(PS.applyScratchTextEdit(deck.html, {
      slideIndex: 0, path: [0], tag: "H1", occurrence: 0,
      oldText: "טקסט שלא קיים", newText: "x" }), null,
      "unknown old text is refused, never guessed");

    /* editor wiring: scaled real previews + anchored iframe +
       message handler, sandbox stays allow-scripts only */
    const editorSrc = fs.readFileSync(path.join(root, "js/editor.js"), "utf8");
    assert.ok(editorSrc.includes("thumb-scratch-frame"),
      "thumbnails are real slide previews");
    assert.ok(editorSrc.includes("editable: true"),
      "stage uses the editable display html");
    assert.ok(editorSrc.includes("ps-text-edit") &&
      editorSrc.includes("applyScratchTextEdit"),
      "parent applies edits and saves");
    assert.ok(!editorSrc.includes("allow-same-origin"),
      "sandbox is never relaxed for editing");
    const css = fs.readFileSync(path.join(root, "css/app.css"), "utf8");
    assert.ok(/\.scratch-frame\{position:absolute;left:0;top:0/.test(css),
      "iframe anchored left:0 in RTL (black canvas fix)");
    console.log("✓ עורך מאפס: שקף אמיתי, מיניאטורות אמיתיות, עריכת טקסט בלחיצה");
  }


  /* 11. AI edit: Codex applies change to existing HTML, count and
        untouched design preserved; cancel and count-change guard. */
  {
    const deck = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(scratchHtml(8)), { slideCount: 8 });
    let promptSeen = "", bodySeen = null;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html")) {
        bodySeen = JSON.parse(options.body);
        promptSeen = bodySeen.prompt;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: "<h1>כותרת שהוחלפה בעריכת AI</h1>" }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const edited = await PS.aiEditScratchDeck({
      deck, instruction: "החלף את כותרת השקף הראשון", slideIndex: 0,
      planner: "codex", provider: "gemini", apiKey: "",
      visualMode: "none", onStatus: () => {} });
    assert.ok(promptSeen.includes("עורך אלמנט אחד בלבד"), "edit prompt");
    assert.ok(promptSeen.includes("החלף את כותרת"), "instruction in prompt");
    assert.ok(promptSeen.includes("שקופית 1 על מזגן"), "element sent");
    assert.ok(!promptSeen.includes("שקופית 2 על מזגן"),
      "other slides are not sent");
    assert.strictEqual(bodySeen.mode, "element", "fragment mode to companion");
    assert.strictEqual(bodySeen.effort, "minimal", "small edit, minimal effort");
    assert.strictEqual(
      edited.html.replace("כותרת שהוחלפה בעריכת AI", "שקופית 1 על מזגן"),
      deck.html, "rest of deck byte-for-byte identical");
    assert.strictEqual(edited.slides.length, 8, "count preserved");
    assert.strictEqual(edited.id, deck.id, "same deck identity");
    assert.ok(edited.html.includes("כותרת שהוחלפה בעריכת AI"), "change applied");
    assert.ok(edited.html.includes("background:#f4ead8"), "design preserved");

    let failure = null;
    try {
      await PS.aiEditScratchDeck({
        deck, instruction: "שנה משהו", planner: "codex",
        provider: "gemini", apiKey: "", visualMode: "none",
        isCancelled: () => true, onStatus: () => {} });
    } catch (err) { failure = err; }
    assert.ok(failure && failure.cancelled, "cancelled edit rejects");

    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html"))
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex", html: scratchHtml(6) }) };
      throw new Error("unexpected fetch " + u);
    };
    failure = null;
    try {
      await PS.aiEditScratchDeck({
        deck, instruction: "בנה מחדש את כל המצגת בעיצוב אחר",
        planner: "codex",
        provider: "gemini", apiKey: "", visualMode: "none",
        onStatus: () => {} });
    } catch (err) { failure = err; }
    assert.ok(failure && failure.message.includes("לא התקבלה"),
      "count-changing deck edit rejected, original kept");
    console.log("✓ עריכת AI: שינוי על HTML קיים, מספר ועיצוב נשמרים, ביטול עובד");
  }

  /* 11a. Edit verification: a percent-fill line must actually
        fill in proportion to the percent, or the edit retries
        once with the failure named and then fails openly. */
  {
    const pfHtml = "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head>" +
      "<style>.slide{background:#f4ead8}</style></head><body>" +
      '<section class="slide" data-slide><h1>70% מהחולים משתפרים</h1>' +
      '<aside class="notes">הערות.</aside></section>' +
      '<section class="slide" data-slide><h1>שקופית שנייה</h1>' +
      '<aside class="notes">הערות.</aside></section></body></html>';
    const pfDeck = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(pfHtml), { slideCount: 2 });
    const instruction =
      "הקו מתחת למילים מלא ככמות האחוזים בצורה ויזואלית בשקף הזה";
    assert.strictEqual(PS.classifyScratchEdit(instruction).size, "large",
      "percent fill is a visual mechanism, not a small text edit");
    assert.strictEqual(PS.scratchEditRoute(instruction,
      { kind: "slide" }).kind, "codex-first",
      "percent fill never routes to the fast text model");
    let calls = 0, effortSeen = "", promptSeen = "";
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html")) {
        calls++;
        const body = JSON.parse(options.body);
        effortSeen = body.effort; promptSeen = body.prompt;
        const html = calls === 1
          ? '<section class="slide" data-slide>' +
            '<h1 style="text-decoration:underline">70% מהחולים משתפרים</h1>' +
            '<aside class="notes">הערות.</aside></section>'
          : '<section class="slide" data-slide><h1>70% מהחולים משתפרים' +
            '<span class="percent-line"><span class="percent-fill" ' +
            'style="width:70%"></span></span></h1>' +
            '<aside class="notes">הערות.</aside></section>';
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex", html }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const editedPf = await PS.aiEditScratchDeck({
      deck: pfDeck, instruction, slideIndex: 0,
      planner: "codex", provider: "gemini", apiKey: "",
      visualMode: "none", onStatus: () => {} });
    assert.strictEqual(calls, 2,
      "plain underline rejected, repair attempt made");
    assert.strictEqual(effortSeen, "medium", "mechanism edit effort");
    assert.ok(promptSeen.includes("width:70%") &&
      promptSeen.includes("לא יישם את הבקשה"),
      "repair prompt names the failure and the concrete fill");
    assert.ok(editedPf.html.includes("percent-fill") &&
      editedPf.html.includes("width:70%"),
      "line fills exactly 70 percent");
    assert.ok(editedPf.html.includes("שקופית שנייה"),
      "other slide untouched");
    /* unchanged output twice: open failure, deck untouched */
    calls = 0;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html")) {
        calls++;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: '<section class="slide" data-slide>' +
            '<h1>70% מהחולים משתפרים</h1>' +
            '<aside class="notes">הערות.</aside></section>' }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    let pfFailure = null;
    try {
      await PS.aiEditScratchDeck({
        deck: pfDeck, instruction, slideIndex: 0,
        planner: "codex", provider: "gemini", apiKey: "",
        visualMode: "none", onStatus: () => {} });
    } catch (err) { pfFailure = err; }
    assert.strictEqual(calls, 2, "one repair attempt, no loop");
    assert.ok(pfFailure && pfFailure.message.includes("לא יושמה") &&
      pfFailure.message.includes("לא שונתה"),
      "unapplied edit fails openly: " +
        (pfFailure && pfFailure.message));
    console.log("✓ עריכת AI: מיישמת בפועל או נכשלת בגלוי, קו מתמלא ככמות האחוזים");
  }

  /* 11a2. Chart edit: raise the bars, keep proportions. The
        model replaced them with marble columns unrelated to the
        numbers. Element edit now carries slide + data context,
        a chart never routes to illustrations, and verification
        rejects material/image substitution, lost values, changed
        bar count or proportions, and bars that did not grow. */
  {
    const chartSlide =
      '<section class="slide" data-slide><h1>חמש הערכות מעקב לאורך 20 שנה</h1>' +
      '<div class="chart" style="height:300px;display:flex;align-items:flex-end">' +
      '<div class="bar" data-value="171" style="height:171px"></div>' +
      '<div class="bar" data-value="136" style="height:136px"></div>' +
      '<div class="bar" data-value="116" style="height:116px"></div>' +
      '<div class="bar" data-value="80" style="height:80px"></div></div>' +
      '<p>171 משתתפים בבסיס, 80 בביקור האחרון</p>' +
      '<aside class="notes">הערות: 171, 136, 116, 80 משתתפים בחמש הערכות.</aside></section>';
    const chartHtml = "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head>" +
      "<style>.slide{background:#eef6f3}.bar{background:#0f766e;width:60px}</style></head><body>" +
      chartSlide +
      '<section class="slide" data-slide><h1>שקופית שנייה</h1>' +
      '<aside class="notes">הערות.</aside></section></body></html>';
    const chartDeck = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(chartHtml), { slideCount: 2 });
    const instruction =
      "שהעמודות מראש יהיו גבוהות יותר וכך ההבדל יהיה יותר ניכר, " +
      "שישמור על הפרופורציות לאחוזים";
    /* context: slide text, notes and every number */
    const ctx = PS.scratchSlideEditContext(chartDeck.html, 0);
    assert.ok(ctx.slideText.includes("חמש הערכות") &&
      ctx.notesText.includes("171") &&
      [171, 136, 116, 80, 20].every((v) => ctx.numbers.includes(v)),
      "element edit context carries slide text, notes and data: " +
        JSON.stringify(ctx));
    /* scope finds the chart element from the word עמודות */
    const scope = PS.resolveScratchEditScope(chartDeck, instruction,
      { slideIndex: 0 });
    assert.strictEqual(scope.kind, "element",
      "bars request scopes to the chart element: " + JSON.stringify(scope));
    /* a chart is never an illustration, even in marble */
    assert.strictEqual(PS.illustrationReplacementEdit(
      "החלף את עמודות הגרף בעמודות שיש",
      { tag: "DIV", className: "chart" }), null,
      "chart bars never route to the illustration chain");
    assert.strictEqual(PS.percentFillEdit(instruction, chartSlide), null,
      "bar proportions are not a percent-fill line");
    assert.strictEqual(PS.illustrationReplacementEdit(
      "הגדל את הלב מראש, שישמור על הצורה",
      { tag: "DIV", className: "scene-heart" }), null,
      "שישמור is not marble and מראש is not made-of");
    /* verification against the original fragment */
    const frag = chartSlide.match(/<div class="chart"[\s\S]*?<\/div><p>/)[0]
      .replace(/<p>$/, "");
    const marble = '<div class="chart"><img data-illustration="marble columns" alt="עמודות שיש"></div>';
    assert.strictEqual(
      PS.verifyScratchEditApplied(instruction, frag, marble).code,
      "chart-image-substituted", "marble image columns rejected");
    const marbleCoded = frag.replace(/class="bar"/g, 'class="bar marble"')
      .replace(/height:171px/, "height:260px");
    assert.strictEqual(
      PS.verifyScratchEditApplied(instruction, frag, marbleCoded).code,
      "chart-material-substituted", "unrequested marble material rejected");
    const taller = frag.replace("height:300px", "height:460px")
      .replace("height:171px", "height:257px")
      .replace("height:136px", "height:204px")
      .replace("height:116px", "height:174px")
      .replace("height:80px", "height:120px");
    assert.ok(PS.verifyScratchEditApplied(instruction, frag, taller).ok,
      "uniformly taller bars, same values and ratios, accepted");
    const skewed = taller.replace("height:120px", "height:40px");
    assert.strictEqual(
      PS.verifyScratchEditApplied(instruction, frag, skewed).code,
      "chart-proportions-changed", "skewed proportions rejected");
    const lost = taller.replace('data-value="80"', 'data-value="55"');
    assert.strictEqual(
      PS.verifyScratchEditApplied(instruction, frag, lost).code,
      "chart-data-changed", "changed value rejected");
    assert.strictEqual(
      PS.verifyScratchEditApplied(instruction, frag,
        frag.replace("height:300px", "height:310px")).code,
      "chart-not-taller", "bars that did not grow rejected");
    /* end to end: marble first, repair with context, then faithful */
    let calls = 0, promptSeen = "";
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html")) {
        calls++;
        promptSeen = JSON.parse(options.body).prompt;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: calls === 1 ? marble : taller }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const editedChart = await PS.aiEditScratchDeck({
      deck: chartDeck, instruction, slideIndex: 0,
      planner: "codex", provider: "gemini", apiKey: "",
      visualMode: "none", onStatus: () => {} });
    assert.strictEqual(calls, 2, "marble columns rejected, repair attempt");
    assert.ok(promptSeen.includes("הקשר השקף") &&
      promptSeen.includes("171") && promptSeen.includes("לא שיש") &&
      promptSeen.includes("לא יישם את הבקשה"),
      "repair prompt carries slide/data context and chart contract");
    assert.ok(editedChart.html.includes('data-value="171"') &&
      editedChart.html.includes("height:257px") &&
      !/marble|שיש/.test(editedChart.html),
      "faithful taller chart accepted, no marble");
    assert.ok(editedChart.html.includes("שקופית שנייה"),
      "other slide untouched");
    console.log("✓ עריכת גרף: הקשר שקף ונתונים, רק מה שביקשו, נאמן למספרים");
  }

  /* 11a3. Editor/presenter alignment: animation preview loads
        the exact presenter display HTML in the stage (it used to
        do nothing on from-scratch decks), goto is not re-sent on
        every render, and the presenter HUD fades instead of
        covering the slide footer. */
  {
    const editorSrcP = fs.readFileSync(
      path.join(root, "js/editor.js"), "utf8");
    const presenterSrcP = fs.readFileSync(
      path.join(root, "js/presenter.js"), "utf8");
    const cssP = fs.readFileSync(path.join(root, "css/app.css"), "utf8");
    assert.ok(editorSrcP.includes('stagePreview ? "presenter" : "editable"') &&
      editorSrcP.includes("{ presenter: true, startStep: 0 }") &&
      editorSrcP.includes("כמו בהצגה"),
      "stage preview is presenter-identical");
    assert.ok(editorSrcP.includes(
      "PS.state.slideIndex !== stageFrameIndex"),
      "goto only on a real slide change, steps not reset");
    assert.ok(presenterSrcP.includes("hud-hidden") &&
      cssP.includes("#presenterHud.hud-hidden"),
      "presenter HUD fades out, footer matches the editor");
    const dispDeck = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(scratchHtml(2)), { slideCount: 2 });
    const dispEditor = PS.scratchDisplayHtml(dispDeck, 0, { editable: true });
    const dispPresenter = PS.scratchDisplayHtml(dispDeck, 0,
      { presenter: true, startStep: 0 });
    assert.ok(dispEditor.includes("data-ps-editor-final") &&
      !dispPresenter.includes("data-ps-editor-final") &&
      dispPresenter.includes("__PS_PRESENTER__"),
      "editor final state vs presenter opening are distinct modes");
    console.log("✓ עורך מול הצגה: תצוגה זהה למציג, HUD נעלם");
  }

  /* 11b. AI edit state survives slide changes: renderProps
        rebuilds the panel on navigation, so instruction, status,
        elapsed clock and cancel must be restored from job state,
        and the result lands on the origin slide while the user
        stays on the slide they moved to. */
  {
    class FakeEl {
      constructor(id) {
        this.id = id; this.value = ""; this.textContent = "";
        this.disabled = false; this._listeners = {};
        const classes = new Set(
          (id === "aiEditCancel" || id === "aiEditStatus" ||
           id === "scratchCodeWrap") ? ["hidden"] : []);
        this.classList = {
          add: (c) => classes.add(c),
          remove: (c) => classes.delete(c),
          contains: (c) => classes.has(c),
          toggle: (c, force) => {
            if (force === undefined) force = !classes.has(c);
            if (force) classes.add(c); else classes.delete(c);
          }
        };
      }
      addEventListener(type, fn) {
        (this._listeners[type] = this._listeners[type] || []).push(fn);
      }
      dispatch(type) {
        (this._listeners[type] || []).forEach((fn) => fn({ target: this }));
      }
      focus() {}
    }
    const els = {};
    const propsBody = new FakeEl("propsBody");
    Object.defineProperty(propsBody, "innerHTML", {
      get() { return this._html || ""; },
      set(html) {
        this._html = html;
        /* a panel rebuild creates brand-new DOM nodes */
        ["aiEditScope", "aiEditRequest", "aiEditBtn", "aiEditCancel",
         "aiEditStatus", "scratchCodeBtn", "scratchCodeWrap",
         "scratchCode", "scratchCodeSave"].forEach((id) => {
          els[id] = new FakeEl(id);
        });
      }
    });
    els.propsBody = propsBody;
    let resolveEdit = null, editOpts = null;
    const deck = { id: "deck-1", html: "<html>origin</html>",
      slides: [{}, {}, {}, {}] };
    const editedDeck = { id: "deck-1", html: "<html>edited</html>",
      slides: [{}, {}, {}, {}] };
    const editorContext = {
      console, setTimeout, clearTimeout, setInterval, clearInterval,
      Promise, JSON, Date, Math, Object, Array, String, Number,
      document: {
        activeElement: null,
        getElementById: (id) => els[id] || null,
        querySelectorAll: () => []
      },
      PS: {
        state: { deck, slideIndex: 0, selectedId: null },
        isHtmlDeck: () => true,
        toast: () => {},
        pushHistory: () => {},
        flushAutosave: async () => {},
        aiLoadKey: () => "", aiLoadModel: () => "",
        aiEditScratchDeck: (opts) => {
          editOpts = opts;
          return new Promise((resolve) => { resolveEdit = resolve; });
        }
      }
    };
    editorContext.window = editorContext;
    editorContext.globalThis = editorContext;
    vm.createContext(editorContext);
    vm.runInContext(
      fs.readFileSync(path.join(root, "js/editor.js"), "utf8"),
      editorContext, { filename: "js/editor.js" });
    const EPS = editorContext.PS;
    EPS.renderAll = () => EPS.renderProps();
    EPS.renderProps();
    els.aiEditRequest.value = "החלף את הלב בשקף הפתיחה";
    els.aiEditRequest.dispatch("input");
    els.aiEditBtn.dispatch("click");
    assert.strictEqual(editOpts.slideIndex, 0, "edit scoped to origin slide");
    editOpts.onStatus("Codex מקומי מיישם את השינוי");
    assert.ok(els.aiEditStatus.textContent.includes("Codex מקומי"),
      "status shown while running");
    /* user moves to slide 3 while the model works, then back */
    EPS.state.slideIndex = 2;
    EPS.renderProps();
    assert.strictEqual(els.aiEditRequest.value, "החלף את הלב בשקף הפתיחה",
      "instruction restored after slide change");
    assert.strictEqual(els.aiEditBtn.disabled, true,
      "button stays disabled after slide change");
    assert.strictEqual(els.aiEditRequest.disabled, true,
      "request stays locked while running");
    assert.ok(!els.aiEditCancel.classList.contains("hidden"),
      "cancel still available after slide change");
    assert.ok(!els.aiEditStatus.classList.contains("hidden") &&
      els.aiEditStatus.textContent.includes("Codex מקומי") &&
      /שניות/.test(els.aiEditStatus.textContent),
      "live status and clock restored after slide change");
    EPS.state.slideIndex = 0;
    EPS.renderProps();
    assert.ok(els.aiEditStatus.textContent.includes("Codex מקומי"),
      "status still there back on the origin slide");
    /* finish while looking at slide 3: result applies to the
       origin slide's deck, view does not jump */
    EPS.state.slideIndex = 2;
    EPS.renderProps();
    resolveEdit(editedDeck);
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(EPS.state.deck, editedDeck, "edited deck applied");
    assert.strictEqual(EPS.state.slideIndex, 2,
      "user stays on the slide they moved to");
    assert.ok(els.aiEditStatus.textContent.includes("שקופית 1"),
      "success status names the origin slide");
    assert.strictEqual(els.aiEditBtn.disabled, false,
      "button re-enabled after finish");
    assert.ok(els.aiEditCancel.classList.contains("hidden"),
      "cancel hidden after finish");
    console.log("✓ עריכת AI: מצב נשמר בין מעברי שקפים, תוצאה על השקף הנכון");
  }

  /* 12. Persistence: newest deck wins, recent library, legacy
        migration. (Node has no IndexedDB: localStorage fallback
        path is exercised; browser uses IndexedDB primary.) */
  {
    storage.clear();
    const older = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(scratchHtml(4)), { slideCount: 4 });
    older.title = "מצגת ישנה";
    await PS.saveDeckNow(older);
    await new Promise((r) => setTimeout(r, 5));
    const newer = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(scratchHtml(8)), { slideCount: 8 });
    newer.title = "המצגת הטובה האחרונה";
    await PS.saveDeckNow(newer);
    const list = await PS.listRecentDecks();
    assert.strictEqual(list[0].title, "המצגת הטובה האחרונה", "newest first");
    assert.strictEqual(list[0].slideCount, 8);
    assert.ok(list[0].updatedAt >= list[1].updatedAt, "dates recorded");
    const latest = await PS.loadLatestDeck();
    assert.strictEqual(latest.title, "המצגת הטובה האחרונה",
      "latest deck loads, not the old one");
    assert.strictEqual(latest.slides.length, 8);
    const reopened = await PS.loadDeckById(older.id);
    assert.strictEqual(reopened.title, "מצגת ישנה", "library reopens older");
    /* legacy single-key deck migrates into the library */
    storage.clear();
    const legacy = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(scratchHtml(4)), { slideCount: 4 });
    legacy.title = "מצגת מהשמירה הישנה";
    storage.set("presentation-studio-deck-v1", JSON.stringify(legacy));
    const migrated = await PS.loadLatestDeck();
    assert.strictEqual(migrated.title, "מצגת מהשמירה הישנה");
    const after = await PS.listRecentDecks();
    assert.ok(after.some((d) => d.title === "מצגת מהשמירה הישנה"),
      "legacy migrated to library");
    console.log("✓ שמירה: האחרונה נטענת, ספריית אחרונות, מיגרציה מהשמירה הישנה");
  }

  /* 13. Drag/resize non-text elements: bridge + HTML merge. */
  {
    const withImg = scratchHtml(4).replace("</section>",
      '<img src="data:image/png;base64,AAAA" alt="מזגן" ' +
      'style="width:400px;transform:rotate(2deg)"></section>');
    const deck = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(withImg), { slideCount: 4 });
    const editHtml = PS.scratchDisplayHtml(deck, 0, { editable: true });
    assert.ok(editHtml.includes("data-ps-drag-bridge"), "drag bridge injected");
    assert.ok(editHtml.indexOf("data-ps-drag-bridge") <
      editHtml.indexOf("data-ps-edit-bridge"), "drag wins pointerdown");
    assert.ok(editHtml.includes("ps-drag-handle"), "resize handles");
    assert.ok(editHtml.includes("ps-element-transform"), "geometry posted");
    assert.ok(!PS.scratchDisplayHtml(deck, 0).includes("data-ps-drag-bridge"),
      "no drag bridge in presenter");
    /* img is child index 5 of slide 1 (h1,p,step,step,notes? order:
       h1=0,p=1,step=2,step=3,aside=4,img appended before </section>=5) */
    const moved = PS.applyScratchElementTransform(deck.html, {
      slideIndex: 0, path: [5], tag: "IMG", occurrence: 0,
      dx: 120, dy: -40, width: "560px", height: "320px" });
    assert.ok(moved, "transform applied");
    assert.ok(moved.includes("translate(120px,-40px)"), "moved");
    assert.ok(moved.includes("rotate(2deg)"), "existing transform kept");
    assert.ok(moved.includes("width:560px"), "resized width");
    assert.ok(moved.includes("height:320px"), "resized height");
    assert.ok(moved.includes("max-width:none"), "size not capped");
    assert.strictEqual(PS.countScratchSlides(moved), 4, "count preserved");
    assert.ok(moved.includes("שקופית 2 על מזגן"), "other slides untouched");
    /* path drift fallback by occurrence */
    const drifted = PS.applyScratchElementTransform(deck.html, {
      slideIndex: 0, path: [99], tag: "IMG", occurrence: 0,
      dx: 10, dy: 10, width: "", height: "" });
    assert.ok(drifted && drifted.includes("translate(10px,10px)"),
      "occurrence fallback");
    assert.strictEqual(PS.applyScratchElementTransform(deck.html, {
      slideIndex: 0, path: [99], tag: "VIDEO", occurrence: 0,
      dx: 1, dy: 1 }), null, "unknown element refused");
    /* sanitize strips drag artifacts if they ever leak */
    const clean = PS.sanitizeScratchHtml(editHtml).html;
    assert.ok(!clean.includes("data-ps-drag-bridge"), "drag bridge stripped");
    assert.ok(!clean.includes("data-ps-edit-bridge"), "edit bridge stripped");
    const editorSrc2 = fs.readFileSync(path.join(root, "js/editor.js"), "utf8");
    assert.ok(editorSrc2.includes("ps-element-transform") &&
      editorSrc2.includes("applyScratchElementTransform"),
      "editor saves drag geometry with undo");
    assert.ok(editorSrc2.includes("aiEditRequest") &&
      editorSrc2.includes("aiEditScratchDeck"),
      "AI edit box wired in editor");
    console.log("✓ גרירה ושינוי גודל: בחירה, ידיות, שמירה ל־HTML, ביטול");
  }


  /* 13b. Drag bridge in a mock DOM: animation/transition freeze
        (no floating), exact pointer tracking, smart-guide snap
        to slide center, Alt disables snap, arrow-key nudge. */
  {
    class DEl {
      constructor(tag, cls, attrs, text, rect) {
        this.tagName = tag.toUpperCase();
        this.nodeType = 1;
        this.className = cls || "";
        this.attrs = attrs || {};
        this.textContent = text || "";
        this.childNodes = text ? [{ nodeType: 3, textContent: text, nodeValue: text }] : [];
        this.children = [];
        this.parentElement = null;
        this.style = {};
        this.dataset = {};
        this._rect = rect || { left: 0, top: 0, width: 0, height: 0 };
        const self = this;
        this.classList = {
          add(c) { if (!self.classList.contains(c)) self.className += " " + c; },
          remove(c) {
            self.className = self.className.split(/\s+/)
              .filter((x) => x && x !== c).join(" ");
          },
          contains(c) { return self.className.split(/\s+/).includes(c); }
        };
      }
      appendChild(el) { el.parentElement = this; this.children.push(el);
        this.childNodes.push(el); return el; }
      insertBefore(el, ref) {
        if (el.parentElement) el.remove();
        const i = ref ? this.children.indexOf(ref) : -1;
        if (i < 0) { this.children.push(el); this.childNodes.push(el); }
        else {
          this.children.splice(i, 0, el);
          const ni = this.childNodes.indexOf(ref);
          this.childNodes.splice(ni < 0 ? this.childNodes.length : ni, 0, el);
        }
        el.parentElement = this; return el;
      }
      get nextSibling() {
        if (!this.parentElement) return null;
        const i = this.parentElement.children.indexOf(this);
        return this.parentElement.children[i + 1] || null;
      }
      replaceChild(next, old) {
        const ci = this.children.indexOf(old);
        if (ci >= 0) this.children[ci] = next;
        const ni = this.childNodes.indexOf(old);
        if (ni >= 0) this.childNodes[ni] = next;
        next.parentElement = this; old.parentElement = null; return old;
      }
      get attributes() {
        const list = Object.entries(this.attrs).map(([name, value]) => ({ name, value }));
        if (this.className) list.push({ name: "class", value: this.className });
        if (this.style.cssText) list.push({ name: "style", value: this.style.cssText });
        return list;
      }
      getAttribute(name) {
        if (name === "class") return this.className || null;
        if (name === "style") return this.style.cssText || this.attrs.style || null;
        return name in this.attrs ? this.attrs[name] : null;
      }
      setAttribute(name, value) {
        if (name === "class") { this.className = value; return; }
        if (name === "style") { this.style.cssText = value; return; }
        this.attrs[name] = value;
      }
      removeAttribute(name) { delete this.attrs[name]; }
      hasAttribute(name) { return name in this.attrs; }
      get innerHTML() { return this._innerHTML || ""; }
      set innerHTML(v) { this._innerHTML = v; this.children = []; this.childNodes = []; }
      remove() {
        if (this.parentElement)
          this.parentElement.children =
            this.parentElement.children.filter((c) => c !== this);
          this.parentElement.childNodes =
            this.parentElement.childNodes.filter((c) => c !== this);
        this.parentElement = null;
      }
      descendants() {
        const out = [];
        for (const c of this.children) { out.push(c); out.push(...c.descendants()); }
        return out;
      }
      contains(el) { let n = el; while (n) { if (n === this) return true; n = n.parentElement; } return false; }
      matchesOne(sel) {
        sel = sel.trim();
        if (sel === "*") return true;
        const m = sel.match(/^([a-z]+)?((?:\.[a-z-]+|\[[a-z-]+\])*)$/i);
        if (!m) return false;
        if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
        for (const part of (m[2] || "").match(/\.[a-z-]+|\[[a-z-]+\]/gi) || []) {
          if (part[0] === ".") { if (!this.classList.contains(part.slice(1))) return false; }
          else if (!(part.slice(1, -1) in this.attrs)) return false;
        }
        return true;
      }
      matchesAny(sel) { return sel.split(",").some((s) => this.matchesOne(s)); }
      querySelectorAll(sel) {
        return this.descendants().filter((el) => el.matchesAny(sel));
      }
      closest(sel) {
        let n = this;
        while (n) { if (n.matchesAny && n.matchesAny(sel)) return n; n = n.parentElement; }
        return null;
      }
      getBoundingClientRect() {
        const m = String(this.style.transform || "")
          .match(/translate\((-?[\d.]+)px,(-?[\d.]+)px\)/);
        const dx = m ? +m[1] : 0, dy = m ? +m[2] : 0;
        const w = parseFloat(this.style.width) || this._rect.width;
        const h = parseFloat(this.style.height) || this._rect.height;
        const left = this._rect.left + dx, top = this._rect.top + dy;
        return { left, top, width: w, height: h, right: left + w, bottom: top + h };
      }
      setPointerCapture() {}
    }
    const body = new DEl("body", "", {}, "", { left: 0, top: 0, width: 1280, height: 720 });
    const slide = body.appendChild(new DEl("section", "slide", { "data-slide": "" }, "",
      { left: 0, top: 0, width: 1280, height: 720 }));
    const card = slide.appendChild(new DEl("div", "card", {}, "כרטיס טקסט",
      { left: 100, top: 200, width: 200, height: 100 }));
    const img = slide.appendChild(new DEl("img", "", {}, "",
      { left: 500, top: 200, width: 400, height: 300 }));
    img._anim = "float"; /* running keyframe animation, the floater */
    const deckD = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(scratchHtml(4)), { slideCount: 4 });
    const editHtmlD = PS.scratchDisplayHtml(deckD, 0, { editable: true });
    const bridgeMatch = editHtmlD.match(
      /<script data-ps-drag-bridge>([\s\S]*?)<\/script>/);
    assert.ok(bridgeMatch, "drag bridge present");
    assert.ok(editHtmlD.includes(".ps-dragging{transition:none!important;animation:none!important"),
      "drag freeze style kills transition lag and animation float");
    assert.ok(editHtmlD.includes("ps-drag-guide"), "smart guide style");
    const postedD = [];
    const handlersD = {};
    const docD = {
      body, activeElement: body,
      querySelectorAll: (sel) => body.querySelectorAll(sel),
      addEventListener: (t, fn) => { (handlersD[t] = handlersD[t] || []).push(fn); },
      createElement: (tag) => new DEl(tag),
      importNode: (node) => node
    };
    let fakeNowD = 100000;
    const rafQueueD = new Map();
    let rafSeqD = 0;
    const intervalsD = new Map();
    let intervalSeqD = 0;
    const ctxD = {
      console, setTimeout, clearTimeout,
      Date: { now: () => fakeNowD },
      performance: { now: () => fakeNowD },
      setInterval: (fn, ms) => { const id = ++intervalSeqD;
        intervalsD.set(id, { fn, ms }); return id; },
      clearInterval: (id) => intervalsD.delete(id),
      parent: { postMessage: (d) => postedD.push(d) },
      document: docD,
      getComputedStyle: (el) => ({
        animationName: el._anim || "none", display: "block", visibility: "visible",
        transform: el._computedTransform || el.style.transform || "none" }),
      requestAnimationFrame: (fn) => { const id = ++rafSeqD;
        rafQueueD.set(id, fn); return id; },
      cancelAnimationFrame: (id) => rafQueueD.delete(id)
    };
    ctxD.window = ctxD;
    ctxD.addEventListener = (t, fn) => { (handlersD[t] = handlersD[t] || []).push(fn); };
    vm.createContext(ctxD);
    vm.runInContext(bridgeMatch[1], ctxD, { filename: "drag-bridge.js" });
    const fireD = (type, ev) => {
      (handlersD[type] || []).forEach((fn) =>
        fn(Object.assign({ preventDefault() {}, stopPropagation() {} }, ev)));
      /* drag applies once per animation frame: run the frame */
      if (type === "pointermove") {
        const frame = [...rafQueueD.values()];
        rafQueueD.clear();
        frame.forEach((fn) => fn(fakeNowD));
      }
    };
    /* grab the animated background image and drag toward center:
       center would land at 645, snaps to slide center 640 */
    fireD("pointerdown", { target: img, clientX: 600, clientY: 300, pointerId: 1 });
    assert.ok(img.classList.contains("ps-dragging"),
      "animation/transition frozen while dragging");
    fireD("pointermove", { target: img, clientX: 545, clientY: 275 });
    assert.ok(img.style.transform.includes("translate(-60px,-25px)"),
      "snapped to slide center, got " + img.style.transform);
    const guides = body.descendants().filter((el) => el.classList.contains("ps-drag-guide"));
    assert.ok(guides[0].style.display === "block" &&
      guides[0].style.transform === "translate3d(638.5px,0,0)" &&
      guides[0].style.opacity === "1" && guides[0].style.width === "5px",
      "vertical center-on-center guide emphasized at slide center");
    /* center-on-center on both axes: image center catches the
       slide center vertically too, ring marker at exact center */
    fireD("pointermove", { target: img, clientX: 545, clientY: 305 });
    assert.ok(img.style.transform.includes("translate(-60px,10px)"),
      "snapped center-on-center both axes, got " + img.style.transform);
    assert.ok(guides[1].style.display === "block" &&
      guides[1].style.transform === "translate3d(0,358.5px,0)" &&
      guides[1].style.height === "5px",
      "horizontal center-on-center guide emphasized");
    assert.ok(guides[2].classList.contains("ps-drag-center-marker") &&
      guides[2].style.display === "block" &&
      guides[2].style.transform === "translate3d(627px,347px,0)",
      "ring marker at exact slide center when centers coincide");
    /* Magnet: captured alignment holds past the capture point
       (felt stick), then releases gradually with no jump and
       no trap; approaching attracts before exact alignment. */
    fireD("pointermove", { target: img, clientX: 545, clientY: 275 });
    assert.ok(img.style.transform.includes("translate(-60px,-25px)"),
      "magnet captured at slide center, got " + img.style.transform);
    /* raw center 652, 12px from guide: still held exact */
    fireD("pointermove", { target: img, clientX: 557, clientY: 275 });
    assert.ok(img.style.transform.includes("translate(-60px,-25px)"),
      "magnet holds past capture point, got " + img.style.transform);
    /* raw center 660, 20px out: partial pull, guide off, the
       element lags toward the guide instead of jumping free */
    fireD("pointermove", { target: img, clientX: 565, clientY: 275 });
    const pullM = img.style.transform.match(/translate\((-?[\d.]+)px,-25px\)/);
    assert.ok(pullM && +pullM[1] < -35 && +pullM[1] > -60,
      "magnet releases gradually, got " + img.style.transform);
    assert.ok(guides[0].style.display === "none",
      "no guide line while only partially pulled");
    /* far out: fully released, exact pointer tracking, no trap */
    fireD("pointermove", { target: img, clientX: 600, clientY: 275 });
    assert.ok(img.style.transform.includes("translate(0px,-25px)"),
      "magnet fully released far from guide, got " + img.style.transform);
    /* approaching: raw center 658 is attracted toward 640
       before exact alignment, without showing the guide yet */
    fireD("pointermove", { target: img, clientX: 558, clientY: 275 });
    const appM = img.style.transform.match(/translate\((-?[\d.]+)px,-25px\)/);
    assert.ok(appM && +appM[1] < -42 && +appM[1] > -60,
      "magnet attracts on approach, got " + img.style.transform);
    assert.ok(guides[0].style.display === "none",
      "no guide line until exact alignment");
    fireD("pointermove", { target: img, clientX: 545, clientY: 275 });
    assert.ok(img.style.transform.includes("translate(-60px,-25px)"),
      "magnet recaptures at center, got " + img.style.transform);
    /* Alt disables snapping: exact 1:1 tracking */
    fireD("pointermove", { target: img, clientX: 563, clientY: 337, altKey: true });
    assert.ok(img.style.transform.includes("translate(-37px,37px)"),
      "exact pointer tracking with Alt, got " + img.style.transform);
    assert.ok(guides[0].style.display === "none" &&
      guides[1].style.display === "none" &&
      guides[2].style.display === "none",
      "no guide lines at all when nothing is aligned (Alt, off-center)");
    /* one axis only: centered lengthwise, not widthwise, shows
       exactly the vertical line and no horizontal line/marker */
    fireD("pointermove", { target: img, clientX: 545, clientY: 275 });
    assert.ok(guides[0].style.display === "block" &&
      guides[1].style.display === "none" &&
      guides[2].style.display === "none",
      "centered on X only: one vertical line, no horizontal, no ring");
    /* and the mirror: centered widthwise only */
    fireD("pointermove", { target: img, clientX: 600, clientY: 305 });
    assert.ok(guides[0].style.display === "none" &&
      guides[1].style.display === "block" &&
      guides[2].style.display === "none",
      "centered on Y only: one horizontal line, no vertical, no ring");
    fireD("pointermove", { target: img, clientX: 545, clientY: 275 });
    fireD("pointermove", { target: img, clientX: 545, clientY: 275 });
    fireD("pointerup", { target: img, clientX: 545, clientY: 275 });
    const dragPost = postedD.filter((d) => d.type === "ps-element-transform").pop();
    assert.deepStrictEqual([dragPost.dx, dragPost.dy], [-60, -25], "geometry posted");
    assert.strictEqual(dragPost.freeze.length, 1,
      "animated element reported for animation freeze in saved HTML");
    assert.strictEqual(img.style.animation, "none",
      "animation stays off after release so position sticks");
    assert.ok(!img.classList.contains("ps-dragging"), "freeze class removed");
    /* arrow keys: 5px, Shift+arrow 50px, saved once on keyup.
       A tap is exactly one step: no glide before the delay. */
    fireD("keydown", { target: body, key: "ArrowRight" });
    assert.ok(img.style.transform.includes("translate(-55px,-25px)"),
      "arrow nudges 5px, got " + img.style.transform);
    fireD("keyup", { target: body, key: "ArrowRight" });
    fireD("keydown", { target: body, key: "ArrowDown", shiftKey: true });
    assert.ok(img.style.transform.includes("translate(-55px,25px)"),
      "Shift+arrow nudges 50px, got " + img.style.transform);
    fireD("keyup", { target: body, key: "ArrowDown" });
    const nudgePost = postedD.filter((d) => d.type === "ps-element-transform").pop();
    assert.ok(nudgePost.nudge && nudgePost.dx === -55 && nudgePost.dy === 25,
      "nudge burst saved once");
    /* Three quick presses: exactly three steps, no glide
       accumulation, no floating. Each press is held ~120ms
       (a normal tap), well under the 320ms glide threshold. */
    for (let tap = 0; tap < 3; tap++) {
      fireD("keydown", { target: body, key: "ArrowRight" });
      // advance fake clock without running glide frames past tap
      fakeNowD += 120;
      fireD("keyup", { target: body, key: "ArrowRight" });
    }
    assert.ok(img.style.transform.includes("translate(-40px,25px)"),
      "three taps move exactly 15px, got " + img.style.transform);
    for (let tap = 0; tap < 3; tap++) {
      fireD("keydown", { target: body, key: "ArrowLeft" });
      fakeNowD += 120;
      fireD("keyup", { target: body, key: "ArrowLeft" });
    }
    assert.ok(img.style.transform.includes("translate(-55px,25px)"),
      "three taps back return exactly, got " + img.style.transform);
    /* Long press: glide only after a real 320ms continuous
       hold; before that the initial step is all that moves.
       Key-repeat adds nothing, one save on release, holding
       the opposite arrow for the same time returns it. */
    const tickNudge = (ms) => {
      const end = fakeNowD + ms;
      while (fakeNowD < end) {
        fakeNowD = Math.min(end, fakeNowD + 16);
        const frame = [...rafQueueD.values()];
        rafQueueD.clear();
        frame.forEach((fn) => fn(fakeNowD));
      }
    };
    const postsBeforeHold = postedD
      .filter((d) => d.type === "ps-element-transform").length;
    fireD("keydown", { target: body, key: "ArrowLeft" });
    assert.ok(img.style.transform.includes("translate(-60px,25px)"),
      "initial step lands instantly on keydown, got " + img.style.transform);
    assert.ok(postedD.some((d) => d.type === "ps-nudge-active" && d.active),
      "hold start posted so parent renders nothing during the hold");
    tickNudge(160);
    assert.ok(img.style.transform.includes("translate(-60px,25px)"),
      "no glide before 320ms hold, tap stays one step, got " +
      img.style.transform);
    tickNudge(320);
    const earlyM = img.style.transform.match(/translate\((-?[\d.]+)px,25px\)/);
    assert.ok(earlyM && +earlyM[1] < -70,
      "glide moving after real hold, got " + img.style.transform);
    let prevX = +earlyM[1], maxFrameStep = 0;
    for (let t = 0; t < 52; t++) {
      fireD("keydown", { target: body, key: "ArrowLeft", repeat: true });
      tickNudge(16);
      const m = img.style.transform.match(/translate\((-?[\d.]+)px,25px\)/);
      maxFrameStep = Math.max(maxFrameStep, Math.abs(+m[1] - prevX));
      prevX = +m[1];
    }
    assert.ok(prevX < -180, "held arrow glides far, got x=" + prevX);
    assert.ok(maxFrameStep <= 6,
      "glide is smooth, max frame step " + maxFrameStep + "px");
    assert.strictEqual(postedD
      .filter((d) => d.type === "ps-element-transform").length,
      postsBeforeHold, "no save (and no panel render) during the hold");
    fireD("keyup", { target: body, key: "ArrowLeft" });
    const holdPost = postedD.filter((d) => d.type === "ps-element-transform").pop();
    assert.ok(holdPost.nudge && Math.abs(holdPost.dx - prevX) < 0.01,
      "whole hold saved once on release");
    fireD("keydown", { target: body, key: "ArrowRight" });
    tickNudge(160 + 320 + 52 * 16);
    assert.ok(postedD.some((d) => d.type === "ps-nudge-active" && !d.active),
      "hold end posted after the single save");
    fireD("keyup", { target: body, key: "ArrowRight" });
    assert.ok(img.style.transform.includes("translate(-55px,25px)"),
      "opposite hold returns element, got " + img.style.transform);
    /* release stops dead: no inertia frames, and a queued
       key-repeat arriving after keyup does not restart glide */
    tickNudge(500);
    assert.ok(img.style.transform.includes("translate(-55px,25px)"),
      "no sliding after release, got " + img.style.transform);
    fireD("keydown", { target: body, key: "ArrowRight", repeat: true });
    tickNudge(500);
    assert.ok(img.style.transform.includes("translate(-55px,25px)"),
      "late repeat does not restart glide, got " + img.style.transform);
    /* Single axis, latest arrow wins: holding Right then Down
       moves only down (no diagonal drift); releasing Down
       resumes Right while it is still held. */
    fireD("keydown", { target: body, key: "ArrowRight" });
    fireD("keydown", { target: body, key: "ArrowDown" });
    tickNudge(800);
    const diagM = img.style.transform
      .match(/translate\((-?[\d.]+)px,(-?[\d.]+)px\)/);
    assert.ok(Math.abs(+diagM[1] - (-50)) < 0.01 && +diagM[2] > 40,
      "latest arrow only, no diagonal, got " + img.style.transform);
    fireD("keyup", { target: body, key: "ArrowDown" });
    const resumeY = +diagM[2];
    tickNudge(800);
    const resumeM = img.style.transform
      .match(/translate\((-?[\d.]+)px,(-?[\d.]+)px\)/);
    assert.ok(+resumeM[1] > -30 && Math.abs(+resumeM[2] - resumeY) < 0.01,
      "releasing latest resumes still-held arrow on its axis only, got " +
      img.style.transform);
    fireD("keyup", { target: body, key: "ArrowRight" });
    /* Screen-space direction under a flipped ancestor: ArrowRight
       must move right on screen, so the local translate decreases
       when an ancestor mirrors X. */
    const beforeFlip = img.style.transform
      .match(/translate\((-?[\d.]+)px,(-?[\d.]+)px\)/);
    slide._computedTransform = "matrix(-1, 0, 0, 1, 1280, 0)";
    fireD("keydown", { target: body, key: "ArrowRight" });
    fireD("keyup", { target: body, key: "ArrowRight" });
    const flipM = img.style.transform
      .match(/translate\((-?[\d.]+)px,(-?[\d.]+)px\)/);
    assert.ok(Math.abs(+flipM[1] - (+beforeFlip[1] - 5)) < 0.01 &&
      Math.abs(+flipM[2] - +beforeFlip[2]) < 0.01,
      "ArrowRight is screen-right under flipped ancestor, got " +
      img.style.transform);
    slide._computedTransform = null;
    fireD("keydown", { target: body, key: "ArrowRight" });
    fireD("keyup", { target: body, key: "ArrowRight" });
    assert.ok(img.style.transform.includes(
      "translate(" + beforeFlip[1] + "px," + beforeFlip[2] + "px)"),
      "unflipped ArrowRight returns local translate, got " +
      img.style.transform);
    /* Editor nav bridge must not change slide while an element
       is selected or text is being edited: that double-handling
       made arrow movement look unrelated to the key. */
    assert.ok(editHtmlD.includes("__PS_EDIT_SELECTED__") &&
      editHtmlD.includes("__PS_TEXT_EDITING__") &&
      editHtmlD.includes("editingKeys"),
      "nav bridge yields arrows to editor selection/text editing");
    /* arrows never steal the caret while editing text */
    docD.activeElement = { isContentEditable: true, closest: () => null };
    const beforeCaret = img.style.transform;
    fireD("keydown", { target: body, key: "ArrowRight" });
    assert.strictEqual(img.style.transform, beforeCaret,
      "no nudge while editing text");
    docD.activeElement = body;
    /* Esc mid-drag reverts */
    fireD("pointerdown", { target: img, clientX: 600, clientY: 300, pointerId: 2 });
    fireD("pointermove", { target: img, clientX: 650, clientY: 350, altKey: true });
    fireD("keydown", { target: body, key: "Escape" });
    assert.strictEqual(img.style.transform, beforeCaret,
      "Esc reverts drag, got " + img.style.transform);
    /* visible labeled undo/redo buttons + edit-bridge history
       forwarding + empty-history feedback */
    const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
    assert.ok(indexHtml.includes("↶ ביטול") && indexHtml.includes("↷ שחזור"),
      "labeled undo/redo buttons visible");
    assert.ok((indexHtml.match(/undo-btn/g) || []).length >= 2 &&
      (indexHtml.match(/redo-btn/g) || []).length >= 2,
      "undo/redo in top bar and editor toolbar");
    assert.ok(editHtmlD.includes("ps-history"),
      "bridges forward history keys to parent");
    const savedHistory = PS.state.history, savedFuture = PS.state.future;
    PS.state.history = []; PS.state.future = [];
    assert.strictEqual(PS.undo(), false, "empty undo reports, does not throw");
    assert.strictEqual(PS.redo(), false, "empty redo reports");
    PS.state.history = savedHistory; PS.state.future = savedFuture;
    /* freeze merge into saved HTML */
    const withAnim = scratchHtml(4).replace("</section>",
      '<img src="data:image/png;base64,AAAA" alt="רקע" ' +
      'style="width:400px;animation:float 3s infinite"></section>');
    const deckA = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(withAnim), { slideCount: 4 });
    const frozen = PS.applyScratchElementTransform(deckA.html, {
      slideIndex: 0, path: [5], tag: "IMG", occurrence: 0,
      dx: -60, dy: 0, width: "", height: "",
      freeze: [{ path: [5], tag: "IMG", occurrence: 0 }] });
    assert.ok(frozen.includes("translate(-60px,0px)") &&
      frozen.includes("animation:none") &&
      !frozen.includes("animation:float"),
      "moved animated element saved with animation off");
    /* selection + history forwarding to parent editor */
    assert.ok(postedD.some((d) => d.type === "ps-selection" && d.selected),
      "selection state posted to parent so arrows nudge, not change slide");
    fireD("keydown", { target: body, key: "z", ctrlKey: true });
    assert.ok(postedD.some((d) => d.type === "ps-history" && !d.redo),
      "Ctrl+Z inside iframe forwarded to parent undo");
    fireD("keydown", { target: body, key: "Z", ctrlKey: true, shiftKey: true });
    assert.ok(postedD.some((d) => d.type === "ps-history" && d.redo),
      "Ctrl+Shift+Z forwarded as redo");
    fireD("keydown", { target: body, key: "y", ctrlKey: true });
    assert.ok(postedD.filter((d) => d.type === "ps-history" && d.redo).length >= 2,
      "Ctrl+Y forwarded as redo");
    /* Hebrew keyboard layout: Ctrl+Z reports e.key "ז" (code
       KeyZ), Ctrl+Y reports "ט" (code KeyY). Matching e.key
       alone made undo silently dead for the user. */
    const histBefore = postedD.filter((d) => d.type === "ps-history").length;
    fireD("keydown", { target: body, key: "ז", code: "KeyZ", ctrlKey: true });
    fireD("keydown", { target: body, key: "ט", code: "KeyY", ctrlKey: true });
    const histNew = postedD.filter((d) => d.type === "ps-history").slice(histBefore);
    assert.deepStrictEqual(histNew.map((d) => !!d.redo), [false, true],
      "Hebrew-layout Ctrl+Z/Ctrl+Y forwarded by physical key code");
    /* End to end: drag transform -> history -> undo restores the
       original HTML -> redo reapplies the moved HTML, and the
       stage is invalidated so the iframe actually reloads. */
    {
      const deckU = PS.scratchDeckFromHtml(
        PS.finalizeScratchHtml(withAnim), { slideCount: 4 });
      const origHtml = deckU.html;
      let invalidated = 0;
      const savedRenderAll = PS.renderAll, savedAutosave = PS.autosave;
      PS.renderAll = () => {};
      PS.autosave = () => {};
      PS.invalidateScratchStage = () => { invalidated++; };
      PS.state.deck = deckU;
      PS.state.slideIndex = 0;
      PS.state.history = []; PS.state.future = [];
      /* parent handler order: pushHistory BEFORE applying */
      PS.pushHistory();
      deckU.html = PS.applyScratchElementTransform(origHtml, {
        slideIndex: 0, path: [5], tag: "IMG", occurrence: 0,
        dx: 120, dy: 40, width: "", height: "", freeze: [] });
      assert.ok(deckU.html.includes("translate(120px,40px)"),
        "drag persisted into deck HTML");
      PS.undo();
      assert.strictEqual(PS.state.deck.html, origHtml,
        "Ctrl+Z restores pre-drag HTML (element back at origin)");
      PS.redo();
      assert.ok(PS.state.deck.html.includes("translate(120px,40px)"),
        "Ctrl+Y reapplies dragged HTML");
      assert.strictEqual(invalidated, 2,
        "undo and redo both force stage iframe reload");
      PS.renderAll = savedRenderAll; PS.autosave = savedAutosave;
      delete PS.invalidateScratchStage;
      const editorSrcU = fs.readFileSync(path.join(root, "js/editor.js"), "utf8");
      const modelSrcU = fs.readFileSync(path.join(root, "js/model.js"), "utf8");
      assert.ok(editorSrcU.includes('e.code === "KeyZ"') &&
        editorSrcU.includes("PS.invalidateScratchStage"),
        "parent editor matches physical key and can force stage reload");
      assert.ok(modelSrcU.includes("PS.invalidateScratchStage()"),
        "undo/redo path invalidates scratch stage before render");
      assert.ok(editorSrcU.includes("pendingStageFrame") &&
        editorSrcU.includes('newFrame.style.visibility = "hidden"') &&
        editorSrcU.includes("requestAnimationFrame(swap)"),
        "undo reload is double-buffered behind the old view, no blank stage");
      assert.ok(editorSrcU.includes("refreshThumbSeamless(i,"),
        "thumbnails refresh behind old previews on undo, rail never blanks");
      assert.ok(editorSrcU.includes("thumbRebuildGen") &&
        editorSrcU.includes("requestIdleCallback") &&
        editorSrcU.indexOf("PS.renderStage();") <
          editorSrcU.indexOf("PS.renderThumbs();", editorSrcU.indexOf("PS.renderStage();")),
        "undo swaps stage first, thumbnails deferred/staggered behind it");
    }
    /* parent-forwarded nudge (focus in parent, element selected) */
    const beforeNudge = img.style.transform;
    (handlersD.message || []).forEach((fn) =>
      fn({ data: { type: "ps-nudge", key: "ArrowRight", shift: false } }));
    assert.notStrictEqual(img.style.transform, beforeNudge,
      "ps-nudge from parent moves selected element");
    (handlersD.message || []).forEach((fn) =>
      fn({ data: { type: "ps-nudge-end", key: "ArrowRight" } }));
    /* side panel never re-renders per press and the thumbnail
       iframe is never reloaded for a transform save: the preview
       element moves in place via postMessage, the save is one
       debounced autosave, and a pending full-thumb refresh is
       cancelled the moment a hold starts. */
    const editorSrcN = fs.readFileSync(path.join(root, "js/editor.js"), "utf8");
    const transformHandler = editorSrcN.slice(
      editorSrcN.indexOf('"ps-element-transform"'),
      editorSrcN.indexOf('"ps-text-edit"'));
    assert.ok(transformHandler.includes("patchThumbTransform") &&
      !transformHandler.includes("scheduleThumbRefresh") &&
      !transformHandler.includes("PS.renderThumbs()") &&
      !transformHandler.includes("PS.flushAutosave()"),
      "nudge/drag save patches thumb in place, no rail rebuild, " +
      "no immediate full-deck write");
    assert.ok(editorSrcN.includes("ps-thumb-transform") &&
      editorSrcN.includes("ps-thumb-transform-done") &&
      editorSrcN.includes("ps-nudge-active") &&
      editorSrcN.includes("cancelThumbRefresh") &&
      editorSrcN.includes("invalidateScratchThumbs") &&
      !editorSrcN.includes("ps-patch-html") &&
      !editorSrcN.includes("patchScratchStageInPlace"),
      "thumb patch with ack, hold-cancelled refresh, undo reloads " +
      "stage and rebuilds thumbs (no in-place DOM patch)");
    assert.ok(!editorSrcN.includes("htmlKey"),
      "no hashing MBs of deck HTML on the save path");
    /* thumbnail display html carries only the tiny patch bridge;
       it is stripped again by sanitize, never saved/exported */
    const thumbHtml = PS.scratchDisplayHtml(deckD, 0, { thumb: true });
    assert.ok(thumbHtml.includes("data-ps-thumb-bridge") &&
      thumbHtml.includes("ps-thumb-transform") &&
      !thumbHtml.includes("data-ps-drag-bridge"),
      "thumbnail gets transform-patch bridge only");
    assert.ok(!PS.sanitizeScratchHtml(thumbHtml).html
      .includes("data-ps-thumb-bridge"),
      "thumb bridge stripped from saved HTML");
    /* history snapshot for html decks keeps the html reference:
       no JSON serialization of embedded illustrations per save */
    {
      const deckH = PS.scratchDeckFromHtml(
        PS.finalizeScratchHtml(scratchHtml(2)), { slideCount: 2 });
      const svDeck = PS.state.deck, svHist = PS.state.history,
        svFut = PS.state.future;
      const svRender = PS.renderAll, svSave = PS.autosave;
      PS.renderAll = () => {}; PS.autosave = () => {};
      PS.state.deck = deckH; PS.state.history = []; PS.state.future = [];
      PS.pushHistory();
      assert.ok(PS.state.history[0].__psSnap &&
        PS.state.history[0].deck.html === deckH.html,
        "html history snapshot by reference, not serialized");
      deckH.html = deckH.html + "<!--moved-->";
      PS.undo();
      assert.ok(!PS.state.deck.html.includes("<!--moved-->"),
        "undo restores snapshot html");
      PS.redo();
      assert.ok(PS.state.deck.html.includes("<!--moved-->"),
        "redo reapplies snapshot html");
      PS.state.deck = svDeck; PS.state.history = svHist;
      PS.state.future = svFut;
      PS.renderAll = svRender; PS.autosave = svSave;
    }
    /* full-slide scene wrapper is not grabbed on plain click */
    const scene = slide.appendChild(new DEl("div", "scene", {}, "",
      { left: 0, top: 0, width: 1280, height: 720 }));
    scene.appendChild(new DEl("div", "", {}, "א", { left: 0, top: 0, width: 100, height: 50 }));
    scene.appendChild(new DEl("div", "", {}, "ב", { left: 0, top: 60, width: 100, height: 50 }));
    scene.appendChild(new DEl("div", "", {}, "ג", { left: 0, top: 120, width: 100, height: 50 }));
    fireD("pointerdown", { target: scene, clientX: 640, clientY: 360, pointerId: 3 });
    assert.ok(!scene.classList.contains("ps-drag-selected"),
      "full-slide background wrapper not selected/dragged on plain click");
    /* class transform (centering) preserved under drag delta */
    const hero = slide.appendChild(new DEl("img", "hero", {}, "",
      { left: 140, top: 60, width: 1000, height: 600 }));
    hero._computedTransform = "matrix(1.05, 0, 0, 1.05, -500, -300)";
    fireD("pointerdown", { target: hero, clientX: 640, clientY: 360, pointerId: 4 });
    fireD("pointermove", { target: hero, clientX: 660, clientY: 370, altKey: true });
    assert.ok(hero.style.transform.includes("matrix(1.05, 0, 0, 1.05, -500, -300)"),
      "computed class transform preserved, got " + hero.style.transform);
    fireD("pointerup", { target: hero, clientX: 660, clientY: 370 });
    const heroPost = postedD.filter((d) => d.type === "ps-element-transform").pop();
    assert.ok(heroPost.transform.includes("matrix(1.05, 0, 0, 1.05, -500, -300)"),
      "full transform posted for saved HTML");
    /* Every element is selectable in the editor, with frame and
       handles: an image under a transparent full-slide overlay,
       a small diagram part, an SVG (clicked on its path), a text
       element, and with Alt the exact SVG part. Regression: only
       media or >=160x100 divs used to be clickable, and overlays
       swallowed the click for everything beneath them. */
    {
      const overlay = slide.appendChild(new DEl("div", "vignette", {}, "",
        { left: 0, top: 0, width: 1280, height: 720 }));
      docD.elementsFromPoint = () => [overlay, img, slide, body];
      fireD("pointerdown", { target: overlay, clientX: 600, clientY: 300, pointerId: 5 });
      assert.ok(img.classList.contains("ps-drag-selected"),
        "image under a transparent overlay is selected");
      assert.strictEqual(
        body.descendants().filter((el) => el.classList.contains("ps-drag-handle")).length,
        8, "selection shows 8 resize handles");
      const selPost = postedD.filter((d) => d.type === "ps-selection").pop();
      assert.ok(selPost.selected && selPost.address && selPost.address.tag === "IMG",
        "selection posted for AI edit scoping");
      fireD("pointerup", { target: overlay, clientX: 600, clientY: 300 });

      const small = slide.appendChild(new DEl("div", "dot", {}, "",
        { left: 60, top: 60, width: 40, height: 30 }));
      docD.elementsFromPoint = () => [small, slide, body];
      fireD("pointerdown", { target: small, clientX: 80, clientY: 75, pointerId: 6 });
      assert.ok(small.classList.contains("ps-drag-selected"),
        "small diagram part is selectable");
      fireD("pointerup", { target: small, clientX: 80, clientY: 75 });

      const svgEl = slide.appendChild(new DEl("svg", "diagram", {}, "",
        { left: 700, top: 80, width: 300, height: 200 }));
      const pathEl = svgEl.appendChild(new DEl("path", "", {}, "",
        { left: 720, top: 100, width: 120, height: 80 }));
      docD.elementsFromPoint = () => [pathEl, svgEl, slide, body];
      fireD("pointerdown", { target: pathEl, clientX: 760, clientY: 140, pointerId: 7 });
      assert.ok(svgEl.classList.contains("ps-drag-selected"),
        "clicking an SVG path selects the SVG");
      fireD("pointerup", { target: pathEl, clientX: 760, clientY: 140 });
      fireD("pointerdown", { target: pathEl, clientX: 760, clientY: 140,
        pointerId: 8, altKey: true });
      assert.ok(pathEl.classList.contains("ps-drag-selected"),
        "Alt+click selects the exact SVG part");
      fireD("pointerup", { target: pathEl, clientX: 760, clientY: 140 });

      const label = slide.appendChild(new DEl("p", "label", {}, "רשתית (retina)",
        { left: 120, top: 520, width: 220, height: 36 }));
      docD.elementsFromPoint = () => [label, slide, body];
      fireD("pointerdown", { target: label, clientX: 200, clientY: 535, pointerId: 9 });
      assert.ok(label.classList.contains("ps-drag-selected"),
        "text element is selectable with frame and handles");
      fireD("pointermove", { target: label, clientX: 230, clientY: 535, altKey: true });
      fireD("pointerup", { target: label, clientX: 230, clientY: 535 });
      const labelPost = postedD.filter((d) => d.type === "ps-element-transform").pop();
      assert.ok(labelPost.tag === "P" && labelPost.dx === 30,
        "text element drags and posts its transform, got " +
        JSON.stringify(labelPost));

      /* Regression, eye deck: only the eye could be selected.
         Generated decks switch pointer-events off on labels and
         text layers (only media was re-enabled, so the eye img
         was the one clickable thing), and the big transparent
         eye illustration sits on top of the labels in the hit
         stack, swallowing every click. Editor CSS re-enables
         pointer events on every slide element, and a specific
         element beneath a big transparent blocker wins. */
      assert.ok(editHtmlD.includes(
        ".slide *,[data-slide] *{pointer-events:auto!important}"),
        "editor re-enables pointer events on every slide element");
      const eyeImg = slide.appendChild(new DEl("img", "eye", {}, "",
        { left: 100, top: 60, width: 900, height: 600 }));
      const eyeLabel = slide.appendChild(new DEl("p", "label", {},
        "קנים (rods)", { left: 300, top: 300, width: 220, height: 36 }));
      docD.elementsFromPoint = () => [eyeImg, eyeLabel, slide, body];
      fireD("pointerdown", { target: eyeImg, clientX: 350, clientY: 315,
        pointerId: 10 });
      assert.ok(eyeLabel.classList.contains("ps-drag-selected") &&
        !eyeImg.classList.contains("ps-drag-selected"),
        "label under the transparent eye illustration is selected");
      fireD("pointerup", { target: eyeImg, clientX: 350, clientY: 315 });
      docD.elementsFromPoint = () => [eyeImg, slide, body];
      fireD("pointerdown", { target: eyeImg, clientX: 800, clientY: 500,
        pointerId: 11 });
      assert.ok(eyeImg.classList.contains("ps-drag-selected"),
        "eye itself still selectable where nothing specific is beneath");
      fireD("pointerup", { target: eyeImg, clientX: 800, clientY: 500 });

      /* A label/badge inside a figure is its own element, not
         the whole figure. */
      const fig = slide.appendChild(new DEl("figure", "fig", {}, "",
        { left: 60, top: 420, width: 400, height: 260 }));
      const figLabel = fig.appendChild(new DEl("p", "label", {},
        "רשתית (retina)", { left: 80, top: 620, width: 200, height: 32 }));
      docD.elementsFromPoint = () => [figLabel, fig, slide, body];
      fireD("pointerdown", { target: figLabel, clientX: 150, clientY: 635,
        pointerId: 12 });
      assert.ok(figLabel.classList.contains("ps-drag-selected") &&
        !fig.classList.contains("ps-drag-selected"),
        "label inside a figure is selected, not the figure");
      fireD("pointerup", { target: figLabel, clientX: 150, clientY: 635 });
      const badge = fig.appendChild(new DEl("div", "badge", {}, "",
        { left: 80, top: 440, width: 60, height: 30 }));
      docD.elementsFromPoint = () => [badge, fig, slide, body];
      fireD("pointerdown", { target: badge, clientX: 100, clientY: 455,
        pointerId: 13 });
      assert.ok(badge.classList.contains("ps-drag-selected"),
        "small badge inside a figure is selected, not the figure");
      fireD("pointerup", { target: badge, clientX: 100, clientY: 455 });

      /* Regression, eye deck labels layer: a full-slide layer
         of span labels was itself treated as one text leaf and
         selected with a frame over the whole slide, so only
         "the label" could be selected, never the exact label
         text and never the eye beneath. Selection is the exact
         element at the click point, frame at its own size. */
      const labelLayer = slide.appendChild(new DEl("div", "labels", {},
        "קשתית אישון רשתית (retina)",
        { left: 0, top: 0, width: 1280, height: 720 }));
      const irisLabel = labelLayer.appendChild(new DEl("span", "label", {},
        "קשתית", { left: 300, top: 300, width: 180, height: 36 }));
      const pupilLabel = labelLayer.appendChild(new DEl("span", "label", {},
        "אישון", { left: 620, top: 180, width: 160, height: 36 }));
      docD.elementsFromPoint = () => [irisLabel, labelLayer, eyeImg, slide, body];
      fireD("pointerdown", { target: irisLabel, clientX: 350, clientY: 315,
        pointerId: 14 });
      assert.ok(irisLabel.classList.contains("ps-drag-selected") &&
        !labelLayer.classList.contains("ps-drag-selected") &&
        !eyeImg.classList.contains("ps-drag-selected"),
        "exact label selected, not the full-slide labels layer");
      const irisHandles = body.descendants()
        .filter((el) => el.classList.contains("ps-drag-handle"));
      assert.strictEqual(irisHandles.length, 8,
        "exact label selection shows 8 handles");
      assert.strictEqual(irisHandles[0].style.transform,
        "translate3d(284px,284px,0)",
        "frame starts at the label itself, not the slide corner");
      assert.strictEqual(irisHandles[4].style.transform,
        "translate3d(464px,320px,0)",
        "frame ends at the label itself, not the slide edge");
      const irisPost = postedD.filter((d) => d.type === "ps-selection").pop();
      assert.ok(irisPost.selected && irisPost.address.tag === "SPAN" &&
        irisPost.descriptor.text === "קשתית",
        "AI edit selection is the exact label text");
      fireD("pointerup", { target: irisLabel, clientX: 350, clientY: 315 });
      /* Clicking the layer itself over a label still lands on
         that label, and clicking its empty area over the eye
         selects the eye beneath. */
      docD.elementsFromPoint = () => [labelLayer, pupilLabel, eyeImg, slide, body];
      fireD("pointerdown", { target: labelLayer, clientX: 680, clientY: 195,
        pointerId: 15 });
      assert.ok(pupilLabel.classList.contains("ps-drag-selected") &&
        !labelLayer.classList.contains("ps-drag-selected"),
        "label under the labels layer surface is selected exactly");
      fireD("pointerup", { target: labelLayer, clientX: 680, clientY: 195 });
      docD.elementsFromPoint = () => [labelLayer, eyeImg, slide, body];
      fireD("pointerdown", { target: labelLayer, clientX: 800, clientY: 500,
        pointerId: 16 });
      assert.ok(eyeImg.classList.contains("ps-drag-selected") &&
        !labelLayer.classList.contains("ps-drag-selected"),
        "eye beneath the full-slide labels layer is selectable");
      fireD("pointerup", { target: labelLayer, clientX: 800, clientY: 500 });

      /* Regression, eye scene SVG: clicking the light rays
         selected the retina layer with a frame over the whole
         slide, and the rays could not be selected at all. A
         large scene SVG is layers: the exact part/group at the
         point selects, frame around that element only, on any
         slide, not just this one. */
      const sceneSvg = slide.appendChild(new DEl("svg", "scene", {}, "",
        { left: 0, top: 0, width: 1280, height: 720 }));
      const raysGroup = sceneSvg.appendChild(new DEl("g", "rays", {}, "",
        { left: 80, top: 180, width: 520, height: 360 }));
      const rayLine = raysGroup.appendChild(new DEl("line", "", {}, "",
        { left: 80, top: 290, width: 520, height: 4 }));
      raysGroup.appendChild(new DEl("line", "", {}, "",
        { left: 80, top: 360, width: 520, height: 4 }));
      const retinaGroup = sceneSvg.appendChild(new DEl("g", "retina", {}, "",
        { left: 760, top: 80, width: 420, height: 560 }));
      const retinaPath = retinaGroup.appendChild(new DEl("path", "", {}, "",
        { left: 760, top: 80, width: 420, height: 560 }));
      docD.elementsFromPoint = () =>
        [rayLine, raysGroup, sceneSvg, slide, body];
      fireD("pointerdown", { target: rayLine, clientX: 300, clientY: 292,
        pointerId: 17 });
      assert.ok(raysGroup.classList.contains("ps-drag-selected") &&
        !sceneSvg.classList.contains("ps-drag-selected") &&
        !retinaGroup.classList.contains("ps-drag-selected"),
        "clicking a light ray selects the rays layer exactly");
      const rayHandles = body.descendants()
        .filter((el) => el.classList.contains("ps-drag-handle"));
      assert.strictEqual(rayHandles[0].style.transform,
        "translate3d(64px,164px,0)",
        "frame starts at the rays, not the slide corner");
      assert.strictEqual(rayHandles[4].style.transform,
        "translate3d(584px,524px,0)",
        "frame ends at the rays, not the slide edge");
      const rayPost = postedD.filter((d) => d.type === "ps-selection").pop();
      assert.ok(rayPost.descriptor.name === "rays" &&
        rayPost.address.tag === "G",
        "AI edit selection is the rays layer");
      fireD("pointerup", { target: rayLine, clientX: 300, clientY: 292 });
      /* A slide-sized retina SVG layer on top of the rays: its
         empty box over the click point must not win. */
      const retinaSvg = slide.appendChild(new DEl("svg", "retina-layer",
        {}, "", { left: 0, top: 0, width: 1280, height: 720 }));
      retinaSvg.appendChild(new DEl("path", "", {}, "",
        { left: 760, top: 80, width: 420, height: 560 }));
      docD.elementsFromPoint = () =>
        [retinaSvg, rayLine, raysGroup, sceneSvg, slide, body];
      fireD("pointerdown", { target: retinaSvg, clientX: 300, clientY: 292,
        pointerId: 18 });
      assert.ok(raysGroup.classList.contains("ps-drag-selected") &&
        !retinaSvg.classList.contains("ps-drag-selected"),
        "rays beneath a slide-sized retina layer are selectable");
      fireD("pointerup", { target: retinaSvg, clientX: 300, clientY: 292 });
      /* And the retina itself selects exactly, frame around it. */
      docD.elementsFromPoint = () =>
        [retinaPath, retinaGroup, sceneSvg, slide, body];
      fireD("pointerdown", { target: retinaPath, clientX: 950, clientY: 300,
        pointerId: 19 });
      assert.ok(retinaGroup.classList.contains("ps-drag-selected") &&
        !sceneSvg.classList.contains("ps-drag-selected"),
        "clicking the retina selects the retina layer exactly");
      const retinaHandles = body.descendants()
        .filter((el) => el.classList.contains("ps-drag-handle"));
      assert.strictEqual(retinaHandles[0].style.transform,
        "translate3d(744px,64px,0)",
        "retina frame is around the retina only");
      fireD("pointerup", { target: retinaPath, clientX: 950, clientY: 300 });
      /* Generic: an image inside a slide-sized figure frames
         the image only, never the whole slide. */
      const fullFig = slide.appendChild(new DEl("figure", "fig", {}, "",
        { left: 0, top: 0, width: 1280, height: 720 }));
      const figImg = fullFig.appendChild(new DEl("img", "", {}, "",
        { left: 200, top: 150, width: 400, height: 300 }));
      docD.elementsFromPoint = () => [figImg, fullFig, slide, body];
      fireD("pointerdown", { target: figImg, clientX: 400, clientY: 300,
        pointerId: 20 });
      assert.ok(figImg.classList.contains("ps-drag-selected") &&
        !fullFig.classList.contains("ps-drag-selected"),
        "image in a slide-sized figure selects exactly");
      fireD("pointerup", { target: figImg, clientX: 400, clientY: 300 });

      /* Layers panel: bridge enumerates the slide layers, the
         rays and retina as separate layers; clicking a row
         (ps-select-layer) selects that exact element and shows
         what is selected; hover highlights without selecting. */
      fireD("message", { data: { type: "ps-layers-request",
        slideIndex: 0 } });
      const layersPost = postedD.filter((d) => d.type === "ps-layers").pop();
      assert.ok(layersPost && layersPost.slideIndex === 0 &&
        Array.isArray(layersPost.layers) && layersPost.layers.length,
        "bridge posts the slide layers");
      const raysLayer = layersPost.layers.find(
        (l) => l.descriptor && l.descriptor.name === "rays");
      const retinaLayer = layersPost.layers.find(
        (l) => l.descriptor && l.descriptor.name === "retina");
      assert.ok(raysLayer && retinaLayer &&
        raysLayer.kind === "חלק תרשים" &&
        raysLayer.width === 520 && raysLayer.height === 360,
        "rays and retina listed as separate layers with sizes");
      fireD("message", { data: { type: "ps-highlight-layer",
        address: retinaLayer.address } });
      assert.ok(retinaGroup.classList.contains("ps-drag-hover") &&
        !retinaGroup.classList.contains("ps-drag-selected"),
        "hovering a layer row highlights it without selecting");
      fireD("message", { data: { type: "ps-highlight-layer",
        address: null } });
      assert.ok(!retinaGroup.classList.contains("ps-drag-hover"),
        "layer highlight clears");
      fireD("message", { data: { type: "ps-select-layer",
        address: raysLayer.address } });
      assert.ok(raysGroup.classList.contains("ps-drag-selected") &&
        !figImg.classList.contains("ps-drag-selected"),
        "clicking a layer row selects that exact element");
      const layerSelPost = postedD
        .filter((d) => d.type === "ps-selection").pop();
      assert.ok(layerSelPost.selected &&
        layerSelPost.descriptor.name === "rays",
        "layer selection shows what is selected and scopes AI edit");
      const editorSrcL = fs.readFileSync(
        path.join(root, "js/editor.js"), "utf8");
      const cssSrcL = fs.readFileSync(
        path.join(root, "css/app.css"), "utf8");
      assert.ok(editorSrcL.includes("שכבות השקף") &&
        editorSrcL.includes("scratchLayers") &&
        editorSrcL.includes("ps-select-layer") &&
        editorSrcL.includes("ps-layers-request") &&
        editorSrcL.includes("layer-selected"),
        "editor layers panel lists layers and selects on click");
      assert.ok(cssSrcL.includes(".layers-panel") &&
        cssSrcL.includes(".layer-row.layer-selected"),
        "layers panel styled with a selected-row highlight");

      /* Manual reorder, Canva/Photoshop style: dragging a row
         (or the arrange buttons) sends ps-reorder-layer with a
         placement relative to the target row. Siblings move in
         the DOM: rays in front of the retina group. */
      fireD("message", { data: { type: "ps-reorder-layer",
        from: raysLayer.address, to: retinaLayer.address,
        placement: "front" } });
      assert.ok(sceneSvg.children.indexOf(raysGroup) >
        sceneSvg.children.indexOf(retinaGroup),
        "dragging rays above retina moves it in front in the DOM");
      const domReorderPost = postedD
        .filter((d) => d.type === "ps-layer-reordered").pop();
      assert.ok(domReorderPost && domReorderPost.mode === "dom" &&
        domReorderPost.placement === "front",
        "sibling reorder posts a DOM instruction to persist");
      const raysSelAfter = postedD
        .filter((d) => d.type === "ps-selection").pop();
      assert.ok(raysSelAfter.selected &&
        raysSelAfter.descriptor.name === "rays",
        "reordered layer stays selected with its new address");
      fireD("message", { data: { type: "ps-layers-request",
        slideIndex: 0 } });
      const layersAfterDom = postedD.filter((d) => d.type === "ps-layers").pop();
      const raysIdx = layersAfterDom.layers.findIndex(
        (l) => l.descriptor && l.descriptor.name === "rays");
      const retinaIdx = layersAfterDom.layers.findIndex(
        (l) => l.descriptor && l.descriptor.name === "retina");
      assert.ok(raysIdx >= 0 && retinaIdx >= 0 && raysIdx < retinaIdx,
        "panel lists rays in front of retina after the drag");

      /* Layers from different parents (a label inside the labels
         layer, dragged behind the eye image) cannot swap DOM
         places without breaking layout, so the stack gets
         explicit z-index in the new order. */
      /* Real decks position labels absolutely inside the labels
         layer; without that the layer itself reads as one text
         leaf and its labels never list separately. */
      irisLabel.style.position = "absolute";
      pupilLabel.style.position = "absolute";
      fireD("message", { data: { type: "ps-layers-request",
        slideIndex: 0 } });
      const layersForZ = postedD.filter((d) => d.type === "ps-layers").pop();
      const irisLayer = layersForZ.layers.find(
        (l) => l.descriptor && l.descriptor.text === "קשתית");
      const eyeLayer = layersForZ.layers.find(
        (l) => l.descriptor && l.descriptor.name === "eye");
      assert.ok(irisLayer && eyeLayer,
        "label and eye listed for cross-parent reorder");
      fireD("message", { data: { type: "ps-reorder-layer",
        from: irisLayer.address, to: eyeLayer.address,
        placement: "behind" } });
      const zReorderPost = postedD
        .filter((d) => d.type === "ps-layer-reordered").pop();
      assert.ok(zReorderPost && zReorderPost.mode === "z" &&
        Array.isArray(zReorderPost.assignments) &&
        zReorderPost.assignments.length > 2,
        "cross-parent reorder posts explicit z-index assignments");
      assert.ok(parseInt(irisLabel.style.zIndex, 10) <
        parseInt(eyeImg.style.zIndex, 10),
        "label z-index lands behind the eye");
      fireD("message", { data: { type: "ps-layers-request",
        slideIndex: 0 } });
      const layersAfterZ = postedD.filter((d) => d.type === "ps-layers").pop();
      const irisIdx = layersAfterZ.layers.findIndex(
        (l) => l.descriptor && l.descriptor.text === "קשתית");
      const eyeIdx = layersAfterZ.layers.findIndex(
        (l) => l.descriptor && l.descriptor.name === "eye");
      assert.ok(irisIdx > eyeIdx,
        "panel order follows z-index, label behind eye, no snap-back");

      /* Regression, reported stuck layer: after that cross-parent
         reorder every listed layer carries explicit z-index, so a
         later sibling reorder (rays behind retina) that only
         moved the DOM node changed neither paint nor panel order
         (collectLayers sorts by z first) and the layer could not
         be moved further back, however often it was dragged.
         Sibling reorders now re-assign z for the whole stack in
         the intended order as well, all the way to either end. */
      const requestLayersNow = () => {
        fireD("message", { data: { type: "ps-layers-request",
          slideIndex: 0 } });
        return postedD.filter((d) => d.type === "ps-layers").pop().layers;
      };
      const layerByName = (layers, name) => layers.find(
        (l) => l.descriptor && l.descriptor.name === name);
      let stackNow = requestLayersNow();
      fireD("message", { data: { type: "ps-reorder-layer",
        from: layerByName(stackNow, "rays").address,
        to: layerByName(stackNow, "retina").address,
        placement: "behind" } });
      const domZPost = postedD
        .filter((d) => d.type === "ps-layer-reordered").pop();
      assert.ok(domZPost && domZPost.mode === "dom" &&
        Array.isArray(domZPost.assignments) &&
        domZPost.assignments.length > 2,
        "sibling reorder after explicit z posts DOM plus z assignments");
      assert.ok(parseInt(raysGroup.style.zIndex, 10) <
        parseInt(retinaGroup.style.zIndex, 10),
        "rays z-index re-assigned behind retina, not left at old z");
      stackNow = requestLayersNow();
      assert.ok(stackNow.findIndex(
          (l) => l.descriptor && l.descriptor.name === "rays") >
        stackNow.findIndex(
          (l) => l.descriptor && l.descriptor.name === "retina"),
        "panel lists rays behind retina after sibling reorder, not stuck");
      /* All the way back, then all the way front, then back
         again: repeated reorders keep working in both
         directions to the very ends of the stack. */
      fireD("message", { data: { type: "ps-reorder-layer",
        from: layerByName(stackNow, "rays").address,
        to: stackNow[stackNow.length - 1].address,
        placement: "behind" } });
      stackNow = requestLayersNow();
      assert.strictEqual(
        stackNow[stackNow.length - 1].descriptor.name, "rays",
        "layer sends all the way to the back of the stack");
      fireD("message", { data: { type: "ps-reorder-layer",
        from: layerByName(stackNow, "rays").address,
        to: stackNow[0].address, placement: "front" } });
      stackNow = requestLayersNow();
      assert.strictEqual(stackNow[0].descriptor.name, "rays",
        "layer brings all the way to the front of the stack");
      fireD("message", { data: { type: "ps-reorder-layer",
        from: layerByName(stackNow, "rays").address,
        to: stackNow[stackNow.length - 1].address,
        placement: "behind" } });
      stackNow = requestLayersNow();
      assert.strictEqual(
        stackNow[stackNow.length - 1].descriptor.name, "rays",
        "layer sends to the back again after being at the front");

      /* Persisting the reorder into the saved HTML: DOM mode
         cuts and inserts the exact element; z mode writes only
         z-index/position into opening tags. */
      const reorderHtml = "<!DOCTYPE html><html><body>" +
        '<section class="slide"><div class="a">א</div>' +
        '<div class="b">ב</div>' +
        '<div class="labels"><span class="label">קשתית</span></div>' +
        '<img class="eye" alt="עין"></section></body></html>';
      const addrOf = (path, tag, occurrence) =>
        ({ slideIndex: 0, path, tag, occurrence: occurrence || 0 });
      const domMoved = PS.applyScratchLayerReorder(reorderHtml, {
        mode: "dom", from: addrOf([1], "DIV", 1),
        to: addrOf([0], "DIV", 0), placement: "behind" });
      assert.ok(domMoved &&
        domMoved.indexOf('class="b"') < domMoved.indexOf('class="a"'),
        "DOM reorder persists: b behind a in saved HTML");
      const domFront = PS.applyScratchLayerReorder(reorderHtml, {
        mode: "dom", from: addrOf([0], "DIV", 0),
        to: addrOf([1], "DIV", 1), placement: "front" });
      assert.ok(domFront &&
        domFront.indexOf('class="a"') > domFront.indexOf('class="b"'),
        "DOM reorder persists: a in front of b in saved HTML");
      const zMoved = PS.applyScratchLayerReorder(reorderHtml, {
        mode: "z", assignments: [
          { address: addrOf([2, 0], "SPAN"), zIndex: 10,
            position: "relative" },
          { address: addrOf([3], "IMG"), zIndex: 20, position: "" }] });
      assert.ok(zMoved &&
        /<span class="label" style="[^"]*z-index:10;[^"]*position:relative/.test(zMoved) &&
        /<img class="eye" alt="עין" style="z-index:20;">/.test(zMoved),
        "z reorder persists z-index and position, got " + zMoved);
      assert.strictEqual(PS.applyScratchLayerReorder(reorderHtml, {
        mode: "dom", from: addrOf([2, 0], "SPAN"),
        to: addrOf([3], "IMG"), placement: "front" }), null,
        "DOM reorder across parents is refused, never guessed");
      /* Sibling reorder carrying z assignments (explicit z
         already in the stack): z is written first at the
         pre-move addresses, then the DOM cut, so the saved
         HTML has both the new document order and the new z. */
      const domZMoved = PS.applyScratchLayerReorder(reorderHtml, {
        mode: "dom", from: addrOf([1], "DIV", 1),
        to: addrOf([0], "DIV", 0), placement: "behind",
        assignments: [
          { address: addrOf([1], "DIV", 1), zIndex: 10,
            position: "relative" },
          { address: addrOf([0], "DIV", 0), zIndex: 20,
            position: "" }] });
      assert.ok(domZMoved &&
        domZMoved.indexOf('class="b"') < domZMoved.indexOf('class="a"') &&
        /<div class="b" style="[^"]*z-index:10;/.test(domZMoved) &&
        /<div class="a" style="z-index:20;">/.test(domZMoved),
        "DOM+z reorder persists both halves, got " + domZMoved);

      /* Panel UI: drag handle, drop indicator, front/back
         markers, selected badge and arrange buttons. */
      assert.ok(editorSrcL.includes("layer-handle") &&
        editorSrcL.includes("layer-drop-before") &&
        editorSrcL.includes("ps-reorder-layer") &&
        editorSrcL.includes("קדמת השקף") &&
        editorSrcL.includes("רקע השקף") &&
        editorSrcL.includes("לקדמה") &&
        editorSrcL.includes("לאחורה") &&
        editorSrcL.includes("if (i === index) continue;") &&
        editorSrcL.includes("scrollTimer"),
        "layers panel drag excludes the dragged row from the " +
        "insertion scan and auto-scrolls at the list edges, " +
        "so a row drags all the way to either end");
      assert.ok(cssSrcL.includes(".layer-handle") &&
        cssSrcL.includes(".layer-drop-before") &&
        cssSrcL.includes(".layer-actions") &&
        cssSrcL.includes(".layer-badge-selected"),
        "layers panel drag and arrange styling present");
      delete docD.elementsFromPoint;
    }
    /* Undo/redo end to end, the reported bug: move an element on
       slide 3, undo must stay on slide 3, restore the exact prior
       HTML, reload the stage and rebuild thumbnails from the
       restored HTML. No in-place DOM patch anywhere. */
    {
      const deckP = PS.scratchDeckFromHtml(
        PS.finalizeScratchHtml(scratchHtml(4)), { slideCount: 4 });
      const origHtml = deckP.html;
      const movedHtml = PS.applyScratchElementTransform(origHtml, {
        slideIndex: 2, path: [0], tag: "H1", occurrence: 0,
        dx: 90, dy: -30, width: "", height: "", freeze: [] });
      assert.ok(movedHtml && movedHtml !== origHtml &&
        movedHtml.includes("translate(90px,-30px)"),
        "move on slide 3 persisted before undo");
      let renderAllCalls = 0, stageInvalidated = 0, thumbsInvalidated = 0;
      const savedRA = PS.renderAll, savedAS = PS.autosave;
      const savedInv = PS.invalidateScratchStage;
      const savedInvT = PS.invalidateScratchThumbs;
      PS.renderAll = () => { renderAllCalls++; };
      PS.autosave = () => {};
      PS.invalidateScratchStage = () => { stageInvalidated++; };
      PS.invalidateScratchThumbs = () => { thumbsInvalidated++; };
      PS.state.deck = deckP; PS.state.slideIndex = 2;
      PS.state.history = []; PS.state.future = [];
      PS.pushHistory();
      deckP.html = movedHtml;
      PS.undo();
      assert.strictEqual(PS.state.deck.html, origHtml,
        "undo restores exact pre-move HTML");
      assert.strictEqual(PS.state.slideIndex, 2,
        "undo stays on the same slide, no jump");
      PS.redo();
      assert.strictEqual(PS.state.deck.html, movedHtml,
        "redo reapplies exact moved HTML");
      assert.strictEqual(PS.state.slideIndex, 2,
        "redo stays on the same slide");
      assert.strictEqual(renderAllCalls, 2,
        "undo and redo both full-render from restored HTML");
      assert.strictEqual(stageInvalidated, 2,
        "undo and redo both force stage iframe reload");
      assert.strictEqual(thumbsInvalidated, 2,
        "undo and redo both rebuild thumbnails from restored HTML");
      PS.renderAll = savedRA; PS.autosave = savedAS;
      if (savedInv) PS.invalidateScratchStage = savedInv;
      else delete PS.invalidateScratchStage;
      if (savedInvT) PS.invalidateScratchThumbs = savedInvT;
      else delete PS.invalidateScratchThumbs;
      /* bridge carries no DOM-patch path at all */
      const bridgeHtml = PS.scratchEditBridgeHtml();
      assert.ok(!bridgeHtml.includes("ps-patch-html") &&
        !bridgeHtml.includes("patchDeckHtml"),
        "drag bridge has no in-place undo patch");
      /* thumbnail bridge acks success and failure */
      const thumbBridge = PS.scratchThumbBridgeHtml();
      assert.ok(thumbBridge.includes("ps-thumb-transform-done") &&
        thumbBridge.includes("ok:false") &&
        thumbBridge.includes("ok:true"),
        "thumb bridge acks transform patch, parent can fall back");
      /* editor start-slide lock in the nav bridge */
      const disp = PS.scratchDisplayHtml(deckP, 2, { editable: true });
      assert.ok(disp.includes("window.__PS_START__=2") &&
        disp.includes("startLocked"),
        "reload starts on editor slide and locks it briefly");
    }
    /* A data chart is ONE element in selection: clicking a
       bar selects the whole chart, not the column. Alt+click
       still reaches the exact bar. */
    {
      const chart = slide.appendChild(new DEl("div", "chart", {},
        "80 136 113 136 116 171",
        { left: 100, top: 420, width: 700, height: 260 }));
      const bars = [80, 136, 113].map((v, k) =>
        chart.appendChild(new DEl("div", "bar", {}, "",
          { left: 140 + k * 120, top: 520 - v, width: 70, height: v })));
      fireD("pointerdown", { target: bars[1], clientX: 290, clientY: 450, pointerId: 2 });
      assert.ok(chart.classList.contains("ps-drag-selected"),
        "clicking a bar selects the whole chart");
      assert.ok(!bars[1].classList.contains("ps-drag-selected"),
        "the single column is not the selection");
      const selPost = postedD.filter((d) => d.type === "ps-selection").pop();
      assert.ok(selPost && selPost.descriptor &&
        /chart/.test(selPost.descriptor.className),
        "AI-edit scope is the chart element");
      fireD("pointerup", { target: bars[1], clientX: 290, clientY: 450 });
      fireD("pointerdown", { target: bars[1], clientX: 290, clientY: 450,
        pointerId: 3, altKey: true });
      assert.ok(bars[1].classList.contains("ps-drag-selected"),
        "Alt+click still selects the exact bar");
      fireD("pointerup", { target: bars[1], clientX: 290, clientY: 450 });
      console.log("✓ בחירה: הגרף עצמו אלמנט אחד, לא עמודה אחת");
    }
    /* prompt: no hidden duplicate layers */
    const promptBg = PS.buildScratchPrompt
      ? PS.buildScratchPrompt({request:"מנוע",slideCount:8}) : "";
    if (promptBg) assert.ok(promptBg.includes("שכבה מוסתרת מתחת לאחרת"),
      "build prompt: no hidden duplicate layers");
    console.log("✓ גרירה: בלי ציפה, מעקב מדויק, קווי עזר והצמדה, חצים לכוונון");
  }

  /* 13c. AI edit routing: Codex first even when the stored
        planner says API; small edit falls to Gemini Flash, large
        to the strong model; fallback reason is shown. */
  {
    assert.strictEqual(PS.classifyScratchEdit("שנה את צבע הרכב לכחול").size,
      "small", "color change is small");
    assert.strictEqual(
      PS.classifyScratchEdit("אני רוצה שהמכונית לאורך כל המצגת תהיה אדומה").size,
      "small", "scope phrase does not promote a color change to Hydrogen");
    assert.strictEqual(
      PS.classifyScratchEdit("שנה את כל המצגת").size,
      "large", "whole-deck change with no focused attribute is large");
    assert.strictEqual(PS.classifyScratchEdit("הגדל את התרשים בשקף הזה").size,
      "small", "resize is small");
    assert.strictEqual(PS.classifyScratchEdit("בנה מחדש את כל המצגת בעיצוב אחר").size,
      "large", "rebuild is large");
    assert.strictEqual(PS.classifyScratchEdit("הוסף שקופית על אבחון").size,
      "large", "new slide is large");
    assert.strictEqual(PS.classifyScratchEdit("שנה ".repeat(80)).size,
      "large", "long request is large");
    const deckR = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(scratchHtml(8)), { slideCount: 8 });
    /* stored planner says api, Codex is up: Codex must win */
    let codexCalls = 0, geminiUrls = [];
    const statuses = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html")) {
        codexCalls++;
        /* scoped edit: only the named element comes back */
        const mode = JSON.parse(options.body).mode;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: mode === "element"
            ? '<svg viewBox="0 0 400 200" aria-label="רכב כחול">' +
              '<rect width="400" height="200" fill="blue"/></svg>'
            : scratchHtml(8).replace("שקופית 1 על מזגן", "רכב כחול") }) };
      }
      geminiUrls.push(u);
      throw new Error("Gemini must not be called " + u);
    };
    const editedR = await PS.aiEditScratchDeck({
      deck: deckR, instruction: "שנה את צבע הרכב לכחול", slideIndex: 0,
      planner: "api", provider: "gemini", apiKey: "key",
      model: "gemini-4-hydrogen", visualMode: "none",
      onStatus: (s) => statuses.push(s) });
    assert.strictEqual(codexCalls, 1, "Codex tried first despite stored api planner");
    assert.strictEqual(geminiUrls.length, 0, "Gemini untouched");
    assert.ok(editedR.html.includes("רכב כחול"), "small edit applied by Codex");
    assert.ok(statuses.some((s) => s.includes("Codex מקומי זמין")),
      "status names the working model");
    /* Codex down, small edit: Gemini Flash, not Hydrogen */
    geminiUrls = [];
    const statuses2 = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) throw new Error("connection refused");
      if (u.includes("generativelanguage")) {
        geminiUrls.push(u);
        return { ok: true, status: 200, json: async () => ({
          candidates: [{ content: { parts: [{ text:
            scratchHtml(8).replace("שקופית 1 על מזגן", "רכב כחול בפלאש") }] } }] }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const editedF = await PS.aiEditScratchDeck({
      deck: deckR,
      instruction: "אני רוצה שהמכונית לאורך כל המצגת תהיה אדומה",
      slideIndex: 0,
      planner: "api", provider: "gemini", apiKey: "key",
      model: "gemini-4-hydrogen", visualMode: "none",
      onStatus: (s) => statuses2.push(s) });
    assert.ok(geminiUrls[0].includes("gemini-3.8-flash"),
      "small edit routed to Flash, got " + geminiUrls[0]);
    assert.ok(editedF.html.includes("רכב כחול בפלאש"), "flash edit applied");
    assert.ok(statuses2.some((s) => s.includes("הסיבה שלא Codex מקומי") &&
      s.includes("gemini-3.8-flash")),
      "status shows model and fallback reason");
    /* Codex down, large edit: the strong selected model */
    geminiUrls = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) throw new Error("connection refused");
      if (u.includes("generativelanguage")) {
        geminiUrls.push(u);
        return { ok: true, status: 200, json: async () => ({
          candidates: [{ content: { parts: [{ text: scratchHtml(8) }] } }] }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    await PS.aiEditScratchDeck({
      deck: deckR, instruction: "בנה מחדש את כל המצגת בעיצוב אחר לגמרי",
      slideIndex: 0, planner: "codex", provider: "gemini", apiKey: "key",
      model: "gemini-4-hydrogen", visualMode: "none", onStatus: () => {} });
    assert.ok(geminiUrls[0].includes("gemini-4-hydrogen"),
      "large edit routed to strong model, got " + geminiUrls[0]);
    /* Codex fails, then Gemini 429: both reasons surface */
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html"))
        return { ok: false, status: 429, json: async () => ({
          ok: false, error: "נגמרו טוקני Codex להיום", code: "CODEX_QUOTA" }) };
      if (u.includes("generativelanguage"))
        return { ok: false, status: 429, json: async () => ({}) };
      throw new Error("unexpected fetch " + u);
    };
    let failureR = null;
    try {
      await PS.aiEditScratchDeck({
        deck: deckR, instruction: "שנה את צבע הרכב לכחול", slideIndex: 0,
        planner: "codex", provider: "gemini", apiKey: "key",
        model: "gemini-4-hydrogen", visualMode: "none",
        retryDelays: [1, 1], onStatus: () => {} });
    } catch (err) { failureR = err; }
    assert.ok(failureR && failureR.message.includes("נגמרו טוקני Codex") &&
      failureR.message.includes("429"),
      "both Codex and Gemini failures shown, got " +
        (failureR && failureR.message));
    /* blocker reasons are specific */
    assert.ok(PS.companionScratchBlocker(null).includes("לא ענה"));
    assert.ok(PS.companionScratchBlocker(
      { capabilities: {}, codex: { found: true, loggedIn: true } })
      .includes("גרסה ישנה"));
    assert.ok(PS.companionScratchBlocker(
      { capabilities: { buildHtml: true }, codex: { found: false } })
      .includes("לא נמצא"));
    assert.strictEqual(PS.companionScratchBlocker(
      { capabilities: { buildHtml: true },
        codex: { found: true, loggedIn: true } }), null);
    /* Embedded illustrations must not inflate the edit request:
       long data URIs become short placeholders before sending to
       Codex/Gemini and are restored byte-for-byte after. */
    {
      const bigUri = "data:image/png;base64," + "QUJDREVGRw==".repeat(4000);
      const deckBig = PS.scratchDeckFromHtml(PS.finalizeScratchHtml(
        scratchHtml(4).replace("</section>",
          '<img src="' + bigUri + '" alt="ירח" data-ps-filled="codex">' +
          '<div style="background-image:url(' + bigUri + ')"></div></section>')),
        { slideCount: 4 });
      const compact = PS.compactScratchAssets(deckBig.html);
      assert.strictEqual(compact.assets.length, 1,
        "duplicate data URI compacted once");
      assert.ok(!compact.html.includes("QUJDREVGRw") &&
        compact.html.includes("data:image/svg+xml,ps-asset-0"),
        "placeholder replaces embedded illustration");
      assert.strictEqual(
        PS.restoreScratchAssets(compact.html, compact.assets), deckBig.html,
        "restore is byte-for-byte");
      let editPromptSeen = "";
      context.fetch = async (url, options) => {
        const u = String(url);
        if (u.endsWith("/health")) return healthV3();
        if (u.endsWith("/stage")) return stageResponse(options);
        if (u.endsWith("/build-html")) {
          editPromptSeen = JSON.parse(options.body).prompt;
          return { ok: true, status: 200, json: async () => ({
            ok: true, provider: "codex",
            html: '<img src="data:image/svg+xml,ps-asset-0" alt="ירח אדום" ' +
              'data-ps-filled="codex" style="border:6px solid red">' }) };
        }
        throw new Error("unexpected fetch " + u);
      };
      const editedBig = await PS.aiEditScratchDeck({
        deck: deckBig, instruction: "שנה את צבע הירח לאדום", slideIndex: 0,
        planner: "codex", provider: "gemini", apiKey: "",
        visualMode: "none", onStatus: () => {} });
      assert.ok(!editPromptSeen.includes("QUJDREVGRw"),
        "no base64 illustration in the Codex edit request");
      assert.ok(editPromptSeen.includes("ps-asset-0") &&
        editPromptSeen.length < deckBig.html.length / 2,
        "edit request is small, prompt " + editPromptSeen.length +
        " vs deck " + deckBig.html.length);
      assert.ok(editedBig.html.includes(bigUri) &&
        !editedBig.html.includes("ps-asset-0") &&
        editedBig.html.includes("ירח אדום"),
        "illustration restored after edit, change applied");
    }
    console.log("✓ ניתוב עריכת AI: Codex קודם, קטן לפלאש, גדול לחזק, סיבת נפילה גלויה");
  }

  /* 13d. Scoped AI edit: selected/mentioned element only, else
        one slide, whole deck only when explicitly deck-wide.
        Outside the scope the deck is byte-for-byte identical. */
  {
    const heartHtml = scratchHtml(8).replace("</h1>",
      '</h1><svg class="heart" aria-label="heart" style="width:300px">' +
      '<path d="M0 0"/></svg>');
    const deckS = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(heartHtml), { slideCount: 8 });
    /* the exact 277-second case: replace the heart on slide 1 */
    const scopeHeart = PS.resolveScratchEditScope(deckS,
      "תחליף את הלב בשקף פתיחה ללב אנטומי ריאליסטי", { slideIndex: 3 });
    assert.strictEqual(scopeHeart.kind, "element", "heart = element scope");
    assert.strictEqual(scopeHeart.slideIndex, 0, "opening slide");
    assert.strictEqual(scopeHeart.descriptor.className, "heart");
    let bodyS = null, illustratePrompt = null;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/illustrate")) {
        illustratePrompt = JSON.parse(options.body).prompt;
        return { ok: true, status: 200, json: async () => ({
          ok: true, mime: "image/png",
          image: "QUJD".repeat(400) }) };
      }
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html"))
        throw new Error("realistic edit must not call a text model");
      throw new Error("unexpected fetch " + u);
    };
    const editedS = await PS.aiEditScratchDeck({
      deck: deckS,
      instruction: "תחליף את הלב בשקף פתיחה ללב אנטומי ריאליסטי",
      slideIndex: 3, planner: "codex", provider: "gemini", apiKey: "",
      visualMode: "free-ai", onStatus: () => {} });
    assert.ok(illustratePrompt &&
      illustratePrompt.includes("anatomical human heart"),
      "illustration chain got a realistic heart brief");
    assert.ok(!editedS.html.includes("data-illustration"),
      "placeholder filled, not left empty");
    assert.ok(editedS.html.includes('alt="לב אנטומי ריאליסטי"'),
      "heart replaced by a realistic illustration");
    assert.ok(editedS.html.includes('class="heart"'),
      "original class preserved by merge");
    assert.ok(editedS.html.includes("width:300px"),
      "original size preserved by merge");
    const originalHeart = PS.scratchElementHtml(deckS.html, scopeHeart.address);
    const mergedHeart = (editedS.html.match(
      /<img[^>]*class="heart"[^>]*>/) || [""])[0];
    assert.ok(mergedHeart.includes("data:image/png"),
      "filled image embedded in the deck");
    assert.strictEqual(
      editedS.html.replace(mergedHeart, originalHeart), deckS.html,
      "outside the element: byte-for-byte identical");
    /* selected element wins over wording */
    const scopeSel = PS.resolveScratchEditScope(deckS, "עשה את זה אדום",
      { slideIndex: 0, elementAddress: scopeHeart.address });
    assert.strictEqual(scopeSel.kind, "element");
    assert.strictEqual(scopeSel.selected, true);
    /* named element, no selection: still element scope */
    assert.strictEqual(PS.resolveScratchEditScope(deckS,
      "שנה את צבע הרכב לכחול", { slideIndex: 2 }).kind, "element",
      "explicit element request is scoped without selection");
    /* no named element: one slide only */
    const scopeSlide = PS.resolveScratchEditScope(deckS,
      "הוסף דוגמה מהחיים לשקופית הזו", { slideIndex: 2 });
    assert.strictEqual(scopeSlide.kind, "slide");
    assert.strictEqual(scopeSlide.slideIndex, 2);
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html")) {
        bodyS = JSON.parse(options.body);
        const slide = PS.scratchSlideHtml(deckS.html, 2)
          .replace("שקופית 3 על מזגן", "רכב כחול");
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex", html: slide }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const editedSlide = await PS.aiEditScratchDeck({
      deck: deckS, instruction: "הוסף דוגמה מהחיים לשקופית הזו", slideIndex: 2,
      planner: "codex", provider: "gemini", apiKey: "",
      visualMode: "none", onStatus: () => {} });
    assert.strictEqual(bodyS.mode, "slide");
    assert.ok(!bodyS.prompt.includes("שקופית 4 על מזגן"),
      "slide prompt has no neighbour slides");
    assert.strictEqual(
      editedSlide.html.replace(
        PS.scratchSlideHtml(editedSlide.html, 2),
        PS.scratchSlideHtml(deckS.html, 2)),
      deckS.html, "outside the slide: byte-for-byte identical");
    /* explicit deck-wide stays deck scope */
    assert.strictEqual(PS.resolveScratchEditScope(deckS,
      "שנה את צבע הרכב בכל המצגת", { slideIndex: 0 }).kind, "deck");
    assert.strictEqual(PS.resolveScratchEditScope(deckS,
      "הוסף שקופית על אבחון", { slideIndex: 0 }).kind, "deck");
    /* invalid scoped output: rejected, deck unchanged */
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html"))
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: "הנה ההסבר שלי בלי קוד בכלל" }) };
      throw new Error("unexpected fetch " + u);
    };
    let failureS = null;
    try {
      await PS.aiEditScratchDeck({
        deck: deckS, instruction: "שנה את צבע הלב בשקף פתיחה לאדום",
        slideIndex: 0, planner: "codex", provider: "gemini", apiKey: "",
        visualMode: "none", onStatus: () => {} });
    } catch (err) { failureS = err; }
    assert.ok(failureS && failureS.message.includes("לא שונתה"),
      "invalid fragment rejected, original kept");
    console.log("✓ עריכה ממוקדת: אלמנט/שקף בלבד, השאר זהה בייט־לבית");
  }

  /* 13e. The 162-second heart edit, again: detection variants,
        scope+size status first, old companion instance routing,
        and cancel stopping the clock immediately. */
  {
    const instr = "בשקף פתיחה תחליף את הלב בלב אנטומי ריאליסטי";
    function deckWith(slide1) {
      const rest = Array.from({ length: 7 }, (_, i) =>
        '<section class="slide" data-slide><h1>שקופית ' + (i + 2) +
        "</h1><p>טקסט</p></section>").join("");
      return PS.scratchDeckFromHtml(
        "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head><title>אוטם</title>" +
        "<style>.slide{width:1280px;height:720px}</style></head><body>" +
        '<section class="slide" data-slide>' + slide1 + "</section>" +
        rest + "</body></html>", { slideCount: 8 });
    }
    const variants = {
      "label must not beat the heart svg":
        '<h1>אוטם</h1><div class="diagram">' +
        '<svg class="heart" viewBox="0 0 100 100"><path d="M0 0"/></svg>' +
        '<span class="label">הלב</span></div>',
      "heading mentioning heart, unnamed svg":
        '<h1>אוטם שריר הלב</h1><div class="scene">' +
        '<svg viewBox="0 0 100 100"><path d="M0 0"/></svg>' +
        '<span class="label">לב</span></div>',
      "scene-heart class":
        '<h1>אוטם</h1><svg class="scene-heart" viewBox="0 0 100 100">' +
        '<path d="M0 0"/></svg>'
    };
    for (const [name, s1] of Object.entries(variants)) {
      const sc = PS.resolveScratchEditScope(deckWith(s1), instr,
        { slideIndex: 0 });
      assert.strictEqual(sc.kind, "element", name + " -> element");
      assert.strictEqual(sc.descriptor.tag, "SVG",
        name + " -> the svg itself, not heading/label");
    }
    /* status shows scope + size before the provider check */
    const deckH = deckWith(variants["scene-heart class"]);
    const statuses = [];
    let illustrateBody = null;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/illustrate")) {
        illustrateBody = JSON.parse(options.body);
        return { ok: true, status: 200, json: async () => ({
          ok: true, mime: "image/png", image: "QUJD".repeat(400) }) };
      }
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html"))
        throw new Error("realistic edit must not call a text model");
      throw new Error("unexpected fetch " + u);
    };
    await PS.aiEditScratchDeck({
      deck: deckH, instruction: instr, slideIndex: 0,
      planner: "codex", provider: "gemini", apiKey: "",
      visualMode: "free-ai", onStatus: (t) => statuses.push(t) });
    assert.ok(statuses[0].includes("עריכה ממוקדת באלמנט אחד בלבד") &&
      statuses[0].includes("KB"),
      "first status proves element scope + size: " + statuses[0]);
    assert.ok(statuses.some((t) =>
      t.includes("בלי מודל טקסט ובלי ציור SVG")),
      "status proves realistic edit skips the text model");
    assert.ok(statuses.some((t) =>
      t.includes("Codex מקומי יוצר") && t.includes("image gen")),
      "status names Codex as image creator: " + statuses.join(" | "));
    assert.strictEqual(illustrateBody.timeoutMs, 90000,
      "illustration request carries the 90s fast-path ceiling");
    /* old companion instance (no fragmentEdit) + API key:
       Codex local is still first when it answers; Gemini is
       reached only if the Codex attempt itself fails, with the
       failure as the stated reason. Silently diverting to
       Gemini while the local server sits open was the bug. */
    let apiPrompt = null, codexBuildCalled = false;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health"))
        return { ok: true, status: 200, json: async () => ({
          ok: true, service: "presentation-studio-companion", version: 3,
          capabilities: { illustrate: true, plan: true, buildHtml: true,
            cloudflareProxy: true },
          codex: { found: true, loggedIn: true, ready: true,
            planningReady: true, message: "מוכן" } }) };
      if (u.endsWith("/stage")) return stageResponse(options);
      if (u.endsWith("/build-html")) {
        codexBuildCalled = true;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: '<svg class="scene-heart" aria-label="red heart">' +
            '<path d="M9 9" fill="red"/></svg>' }) };
      }
      if (u.includes("generativelanguage")) {
        apiPrompt = JSON.parse(options.body)
          .contents[0].parts[0].text;
        return { ok: true, status: 200, json: async () => ({
          candidates: [{ content: { parts: [{ text:
            '<svg class="scene-heart" aria-label="anatomical">' +
            '<path d="M9 9"/></svg>' }] } }] }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const statusesOld = [];
    const editedOld = await PS.aiEditScratchDeck({
      deck: deckH, instruction: "בשקף פתיחה שנה את צבע הלב לאדום",
      slideIndex: 0,
      planner: "codex", provider: "gemini", apiKey: "key",
      visualMode: "none", onStatus: (t) => statusesOld.push(t) });
    assert.strictEqual(codexBuildCalled, true,
      "Codex local first even when the companion is old");
    assert.strictEqual(apiPrompt, null,
      "Gemini text is not touched while Codex answers");
    assert.ok(editedOld.html.includes("red heart"),
      "edit applied via Codex route");
    assert.ok(statusesOld.some((t) =>
      t.includes("מופע שרת ישן") && t.includes("start-companion.bat")),
      "status names the stale companion instance and the fix: " +
      statusesOld.join(" | "));
    /* cancel: clock stops immediately, final state is clear */
    const editorSrc = fs.readFileSync(
      path.join(root, "js/editor.js"), "utf8");
    assert.ok(editorSrc.includes("job.running = false;") &&
      editorSrc.includes("העריכה בוטלה. המצגת לא שונתה.") &&
      editorSrc.includes("clearInterval(job.heartbeat)"),
      "cancel stops the clock and shows a final state at once");
    /* cache-busting on studio assets */
    const indexSrc = fs.readFileSync(
      path.join(root, "index.html"), "utf8");
    assert.ok(!/<script src="js\/[^"?]+"><\/script>/.test(indexSrc) &&
      !/<link rel="stylesheet" href="css\/[^"?]+">/.test(indexSrc),
      "every studio css/js carries a ?v= cache-buster");
    console.log("✓ לב בשקף פתיחה: אלמנט תמיד, היקף וגודל בסטטוס, Codex קודם גם בשרת ישן, ביטול עוצר שעון");
  }

  /* 13f. Routing by element type: an image element replaced by
        an image in ANY material/style (plasticine heart, not
        only realistic) goes to the Codex illustration chain,
        never to Gemini text; a text element / font change goes
        to a fast model and does not need Codex at all. */
  {
    const restP = Array.from({ length: 7 }, (_, i) =>
      '<section class="slide" data-slide><h1>שקופית ' + (i + 2) +
      "</h1><p>טקסט</p></section>").join("");
    const deckP = PS.scratchDeckFromHtml(
      "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head><title>אוטם</title>" +
      "<style>.slide{width:1280px;height:720px}</style></head><body>" +
      '<section class="slide" data-slide><h1>אוטם</h1>' +
      '<svg class="scene-heart" viewBox="0 0 100 100">' +
      '<path d="M0 0"/></svg></section>' + restP + "</body></html>",
      { slideCount: 8 });
    /* detector: every material/style, not only realistic */
    for (const [instr, needle] of [
      ["תחליף את הלב ללב מפלסטלינה", "plasticine"],
      ["הפוך את הלב ללב בצבעי מים", "watercolor"],
      ["שנה את סגנון הלב ללגו", "Lego"],
      ["תחליף את הלב באיור חדש", "illustration"],
      ["תחליף את הלב בלב אחר", "anatomical human heart"]
    ]) {
      const ill = PS.illustrationReplacementEdit(instr,
        { tag: "SVG", className: "scene-heart" });
      assert.ok(ill && ill.prompt.includes(needle),
        instr + " -> illustration chain: " + (ill && ill.prompt));
    }
    assert.strictEqual(PS.illustrationReplacementEdit(
      "שנה את צבע הלב לזהב", { tag: "SVG", className: "scene-heart" }),
      null, "colour-only change stays a code edit");
    assert.strictEqual(PS.illustrationReplacementEdit(
      "שנה את הפונט של הכותרת", { tag: "H1" }), null,
      "font change is not an illustration edit");
    assert.strictEqual(PS.scratchEditRoute(
      "שנה את הפונט של הכותרת לפונט עגול",
      { kind: "element", descriptor: { tag: "H1" } }).kind,
      "text-fast", "text element routes to a fast model");
    assert.strictEqual(PS.scratchEditRoute(
      "תחליף את הלב ללב מפלסטלינה",
      { kind: "element",
        descriptor: { tag: "SVG", className: "scene-heart" } }).kind,
      "illustration", "image element routes to the illustration chain");

    /* plasticine heart end to end: /illustrate only */
    let plasticinePrompt = null;
    const statusesP = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/illustrate")) {
        plasticinePrompt = JSON.parse(options.body).prompt;
        return { ok: true, status: 200, json: async () => ({
          ok: true, mime: "image/png", image: "QUJD".repeat(400) }) };
      }
      if (u.endsWith("/build-html") || u.includes("generativelanguage"))
        throw new Error("plasticine edit must not call a text model");
      throw new Error("unexpected fetch " + u);
    };
    const editedP = await PS.aiEditScratchDeck({
      deck: deckP,
      instruction: "תחליף את הלב בשקף פתיחה ללב מפלסטלינה",
      slideIndex: 0, planner: "codex", provider: "gemini",
      apiKey: "key", visualMode: "free-ai",
      onStatus: (t) => statusesP.push(t) });
    assert.ok(plasticinePrompt &&
      plasticinePrompt.includes("plasticine") &&
      plasticinePrompt.includes("anatomical human heart"),
      "Codex image gen got the plasticine heart brief: " +
      plasticinePrompt);
    /* brief fidelity: the user's full request travels verbatim
       and dominates; material is not a clause the anatomical
       subject can override (plasticine came back realistic) */
    assert.ok(plasticinePrompt.startsWith("USER REQUEST (verbatim") &&
      plasticinePrompt.includes(
        "תחליף את הלב בשקף פתיחה ללב מפלסטלינה") &&
      plasticinePrompt.includes("dominates the WHOLE image") &&
      plasticinePrompt.includes("NOT realistic, NOT photorealistic") &&
      plasticinePrompt.indexOf("plasticine") <
        plasticinePrompt.indexOf("anatomical human heart"),
      "user request verbatim dominates the brief: " +
      plasticinePrompt);
    const detailed = PS.illustrationReplacementEdit(
      "תחליף את הלב ללב מפלסטלינה ורודה עם חיוך, בלי כלי דם כחולים",
      { tag: "IMG", alt: "לב אנטומי ריאליסטי" });
    assert.ok(detailed.prompt.includes("ורודה עם חיוך") &&
      detailed.prompt.includes("בלי כלי דם כחולים"),
      "every user detail reaches Codex, not just the material: " +
      detailed.prompt);
    assert.ok(editedP.html.includes('alt="לב אנטומי מפלסטלינה"'),
      "heart replaced by a plasticine illustration");
    assert.ok(statusesP.some((t) =>
      t.includes("פלסטלינה") && t.includes("בלי מודל טקסט")),
      "status proves illustration routing: " + statusesP.join(" | "));

    /* font change on a heading: fast model, Codex untouched */
    let geminiUrl = null, codexTouched = false;
    const statusesT = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health") || u.endsWith("/build-html") ||
          u.endsWith("/illustrate")) {
        codexTouched = true;
        throw new Error("text edit must not need Codex");
      }
      if (u.includes("generativelanguage")) {
        geminiUrl = u;
        return { ok: true, status: 200, json: async () => ({
          candidates: [{ content: { parts: [{ text:
            '<h1 style="font-family:Assistant,sans-serif">אוטם</h1>' }] } }] }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const editedT = await PS.aiEditScratchDeck({
      deck: deckP,
      instruction: "שנה את הפונט של הכותרת לפונט עגול יותר",
      slideIndex: 0, planner: "codex", provider: "gemini",
      apiKey: "key", visualMode: "none",
      onStatus: (t) => statusesT.push(t) });
    assert.strictEqual(codexTouched, false,
      "font change never probes or calls Codex");
    assert.ok(geminiUrl && geminiUrl.includes("gemini-3.8-flash"),
      "font change went to the fast model: " + geminiUrl);
    assert.ok(editedT.html.includes("font-family:Assistant"),
      "font change applied");
    assert.ok(statusesT.some((t) =>
      t.includes("לא צריך Codex") && t.includes("מודל מהיר")),
      "status explains text routing: " + statusesT.join(" | "));
    console.log("✓ ניתוב לפי סוג אלמנט: פלסטלינה לשרשרת האיורים של Codex, פונט למודל מהיר בלי Codex");
  }

  /* 14. Presenter anchoring: fixed 1280x720 iframe scaled inside a
     centered holder, never a 100vw/100vh absolute iframe anchored
     at the collapsed stage center (deck small in bottom-right). */
  {
    const presenterSrc = fs.readFileSync(
      path.join(root, "js/presenter.js"), "utf8");
    assert.ok(presenterSrc.includes("window.innerWidth / PS.W") &&
      presenterSrc.includes("window.innerHeight / PS.H"),
      "presenter scales to screen");
    assert.ok(presenterSrc.includes('htmlFrame.style.width = PS.W + "px"') &&
      presenterSrc.includes('htmlFrame.style.transform = "scale("'),
      "presenter iframe fixed-size and scaled");
    const css = fs.readFileSync(path.join(root, "css/app.css"), "utf8");
    assert.ok(!/\.presenter-frame\{[^}]*100vw/.test(css),
      "presenter frame is not 100vw/100vh");
    console.log("✓ מציג: עיגון וסקיילינג ממלאים את המסך ממורכז");
  }


  /* 15. Staged reveal in the presenter: forward reveals every step
     inside the current slide before moving on, backward mirrors
     it. Runs the real injected bridge against a mock deck DOM. */
  {
    class El {
      constructor(tag, cls, attrs, text) {
        this.tagName = tag.toUpperCase();
        this.className = cls || "";
        this.attrs = attrs || {};
        this.textContent = text || "";
        this.children = [];
        this.parentElement = null;
        this.style = {};
        const self = this;
        this.classList = {
          add(c) { if (!self.hasClass(c)) self.className += " " + c; },
          remove(c) {
            self.className = self.className.split(/\s+/)
              .filter((x) => x && x !== c).join(" ");
          }
        };
      }
      hasClass(c) { return this.className.split(/\s+/).includes(c); }
      getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
      append(el) { el.parentElement = this; this.children.push(el); return el; }
      descendants() {
        const out = [];
        for (const c of this.children) { out.push(c); out.push(...c.descendants()); }
        return out;
      }
      matchesOne(sel) {
        sel = sel.trim();
        if (sel === "*") return true;
        const m = sel.match(/^([a-z]+)?((?:\.[a-z-]+|\[[a-z-]+\])*)$/i);
        if (!m) return false;
        if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
        for (const part of (m[2] || "").match(/\.[a-z-]+|\[[a-z-]+\]/gi) || []) {
          if (part[0] === ".") { if (!this.hasClass(part.slice(1))) return false; }
          else if (!(part.slice(1, -1) in this.attrs)) return false;
        }
        return true;
      }
      querySelectorAll(sel) {
        const sels = sel.split(",");
        return this.descendants().filter((el) =>
          sels.some((s) => el.matchesOne(s)));
      }
      closest(sel) {
        let n = this;
        while (n) { if (n.matchesOne && n.matchesOne(sel)) return n; n = n.parentElement; }
        return null;
      }
    }
    function mockDeck() {
      const slides = [];
      for (let i = 0; i < 3; i++) {
        const s = new El("section", "slide", { "data-slide": "" });
        s.append(new El("h1", "", {}, "כותרת " + (i + 1)));
        if (i === 0) {
          s.append(new El("div", "step", { "data-step": "1" }, "שכבה א"));
          s.append(new El("div", "step", { "data-step": "2" }, "שכבה ב"));
          s.append(new El("div", "step", { "data-step": "2" }, "תווית ב"));
          s.append(new El("div", "reveal", {}, "שכבה ג"));
        } else if (i === 1) {
          /* no marked steps: hidden content is inferred */
          const h = new El("p", "", {}, "מוסתר אחד");
          h.style.opacity = "0";
          s.append(h);
          const h2 = new El("p", "", {}, "מוסתר שני");
          h2.style.opacity = "0";
          s.append(h2);
        }
        s.append(new El("aside", "notes", {}, "הערות"));
        slides.push(s);
      }
      return slides;
    }
    function runBridge(slides, editor, thumb) {
      const finalized = PS.finalizeScratchHtml(scratchHtml(3));
      const m = finalized.match(
        /<script data-ps-bridge>([\s\S]*?)<\/script>/);
      assert.ok(m, "bridge present in finalized html");
      const posted = [];
      const handlers = { message: [], keydown: [], click: [] };
      const body = new El("body");
      slides.forEach((s) => body.append(s));
      const ctx = {
        console, setTimeout: (fn) => { fn(); return 0; },
        clearTimeout: () => {},
        setInterval: () => 0,
        parent: { postMessage: (d) => posted.push(d) },
        document: {
          body,
          querySelectorAll: (sel) => body.querySelectorAll(sel),
          addEventListener: (t, fn) => { (handlers[t] = handlers[t] || []).push(fn); }
        },
        getComputedStyle: (el) => ({
          display: el.style.display || "block",
          visibility: el.style.visibility || "visible",
          opacity: el.style.opacity == null ? "1" : String(el.style.opacity)
        })
      };
      ctx.window = ctx;
      ctx.innerWidth = 1280;
      if (editor) ctx.__PS_EDITOR__ = true;
      if (thumb) ctx.__PS_THUMB__ = true;
      if (!editor) ctx.__PS_PRESENTER__ = true;
      ctx.__PS_START__ = 0;
      ctx.addEventListener = (t, fn) => { (handlers[t] = handlers[t] || []).push(fn); };
      vm.createContext(ctx);
      vm.runInContext(m[1], ctx, { filename: "bridge.js" });
      const send = (d) => handlers.message.forEach((fn) => fn({ data: d }));
      const state = () => posted.filter((d) => d.type === "ps-state").pop();
      return { posted, handlers, send, state };
    }
    const slides = mockDeck();
    const b = runBridge(slides);
    const steps0 = slides[0].querySelectorAll(".step,.reveal");
    /* opening slide opens complete, never empty but for a footer */
    assert.deepStrictEqual(
      [b.state().index, b.state().step, b.state().steps, b.state().remaining],
      [0, 3, 3, 0], "opening slide opens complete");
    assert.ok(steps0.every((el) => el.style.opacity === "1"),
      "cover steps all visible at open");
    b.send({ type: "ps-prev" });
    assert.deepStrictEqual([b.state().index, b.state().step], [0, 3],
      "back at the complete cover is a no-op");
    b.send({ type: "ps-next" });
    /* text slide: complete but for one small final reveal */
    const hiddenPs = slides[1].children.filter((el) => el.tagName === "P");
    assert.deepStrictEqual(
      [b.state().index, b.state().step, b.state().steps], [1, 1, 2],
      "text slide opens substantially complete, one small reveal left");
    assert.strictEqual(hiddenPs[0].style.opacity, "1");
    assert.strictEqual(hiddenPs[1].style.opacity, "0",
      "only the final small reveal waits");
    b.send({ type: "ps-next" });
    assert.deepStrictEqual([b.state().index, b.state().step], [1, 2],
      "forward reveals the final sentence, no slide jump");
    assert.strictEqual(hiddenPs[1].style.opacity, "1");
    b.send({ type: "ps-next" });
    assert.deepStrictEqual([b.state().index, b.state().step], [2, 0],
      "only now moves to slide 3");
    b.send({ type: "ps-prev" });
    assert.deepStrictEqual([b.state().index, b.state().step], [1, 2],
      "backward lands on previous slide fully built");
    b.send({ type: "ps-prev" });
    assert.deepStrictEqual([b.state().index, b.state().step], [1, 1],
      "backward hides only the small final reveal");
    assert.strictEqual(hiddenPs[1].style.opacity, "0");
    /* click inside the iframe is captured by the bridge */
    let prevented = false;
    b.handlers.click.forEach((fn) => fn({
      clientX: 900, preventDefault: () => { prevented = true; },
      stopPropagation: () => {} }));
    assert.ok(prevented && b.state().step === 2,
      "click reveals the final step instead of skipping the slide");
    /* presenter wiring + old decks gain the new bridge */
    const presenterSrc = fs.readFileSync(
      path.join(root, "js/presenter.js"), "utf8");
    assert.ok(presenterSrc.includes('"ps-next"') &&
      presenterSrc.includes('"ps-prev"') &&
      presenterSrc.includes("presenter: true"),
      "presenter asks for steps, never jumps slides itself");
    const oldDeck = scratchHtml(2).replace("</body>",
      "<script data-ps-bridge>/* old bridge */<\/script></body>");
    const upgraded = PS.finalizeScratchHtml(oldDeck);
    assert.ok(!upgraded.includes("old bridge") &&
      upgraded.includes("ps-state"),
      "old saved deck gets the step-aware bridge on display");
    assert.strictEqual(
      (upgraded.match(/data-ps-bridge/g) || []).length, 1,
      "exactly one bridge after upgrade");
    console.log("✓ חשיפה הדרגתית במציג: שלבים בתוך השקף לפני מעבר, גם במצגות ישנות");
    /* editor: whole slide finished and selectable, every step
       and hidden element visible from the start, on every slide */
    const edSlides = mockDeck();
    runBridge(edSlides, true);
    const edSteps = edSlides[0].querySelectorAll(".step,.reveal");
    assert.ok(edSteps.every((el) => el.style.opacity === "1"),
      "editor shows every reveal step in its final state");
    assert.ok(edSlides[1].children
      .filter((el) => el.tagName === "P")
      .every((el) => el.style.opacity === "1"),
      "editor shows unmarked hidden content too");
    const edDeck = PS.scratchDeckFromHtml(scratchHtml(3), {});
    assert.ok(PS.scratchDisplayHtml(edDeck, 0, { editable: true })
      .includes("window.__PS_EDITOR__=true"), "editor display flag");
    assert.ok(PS.scratchDisplayHtml(edDeck, 0, { thumb: true })
      .includes("window.__PS_EDITOR__=true"), "thumbnail shows the finished slide");
    assert.ok(!PS.scratchDisplayHtml(edDeck, 0, { presenter: true })
      .includes("window.__PS_EDITOR__=true"), "presenter still starts unrevealed");
    const edFinal = PS.scratchDisplayHtml(edDeck, 0, { editable: true });
    assert.ok(edFinal.includes("data-ps-editor-final") &&
      edFinal.includes("animation-fill-mode:both!important") &&
      edFinal.includes("*::after"),
      "editor CSS finishes every animation at its final keyframe");
    assert.ok(PS.scratchDisplayHtml(edDeck, 0, { thumb: true })
      .includes("data-ps-editor-final"), "thumbnail final state too");
    assert.ok(!PS.scratchDisplayHtml(edDeck, 0, { presenter: true })
      .includes("data-ps-editor-final"), "presenter keeps animations");
    assert.ok(!PS.finalizeScratchHtml(edFinal)
      .includes("data-ps-editor-final"),
      "editor-final style never leaks into saved html");
    assert.ok(edSlides[0].hasClass("active"),
      "editor slide carries .active so class-gated content shows");
    console.log("✓ עורך: השקופית כולה גלויה במצב הסופי וניתנת לבחירה");
    /* Regression: no slide visible on the editor stage at all,
       dark empty stage and empty thumbnail, even clicking other
       thumbnails. The bridge trusted the deck's own __PS_GOTO__;
       a deck whose goto never lands (class/transform gate, throw)
       left every slide off-screen. Editor must force the chosen
       slide on screen, and a thumbnail must load only its slide. */
    {
      const broken = mockDeck();
      broken.forEach((sl) => {
        sl.style.display = "none";
        sl.getBoundingClientRect = () => ({ width: 1280, height: 720,
          left: 3000, right: 4280, top: 0, bottom: 720 });
      });
      const bb = runBridge(broken, true);
      assert.notStrictEqual(broken[0].style.display, "none",
        "editor forces first slide on screen when deck goto fails");
      assert.strictEqual(broken[0].style.position, "fixed");
      assert.strictEqual(broken[0].style.width, "1280px");
      bb.send({ type: "ps-goto", index: 2 });
      assert.notStrictEqual(broken[2].style.display, "none",
        "clicking another thumbnail forces that slide on screen");
      assert.strictEqual(broken[0].style.display, "none");
      const thumbHtml = PS.scratchDisplayHtml(edDeck, 1, { thumb: true });
      /* Regression: gap between stage and side thumbnails. The
         preview used to keep only its slide and strip deck
         scripts, so script-positioned/scaled/counted content
         and sibling CSS rendered differently in the rail. The
         thumbnail is now the same deck, same scripts, opened
         at the same slide as the stage. */
      assert.strictEqual(PS.countScratchSlides(thumbHtml), 3,
        "thumbnail renders the same deck as the stage");
      assert.ok(thumbHtml.includes("window.__PS_GOTO__"),
        "thumbnail keeps the deck script, like the stage");
      assert.ok(thumbHtml.includes("window.__PS_START__=1"),
        "thumbnail opens at its slide");
      {
        const mediaDeck = PS.scratchDeckFromHtml(
          scratchHtml(3).replace("שקופית 1",
            'שקופית 1 <img src="data:image/png;base64,AAAA">')
            .replace("שקופית 2",
              'שקופית 2 <img src="data:image/png;base64,BBBB">'), {});
        const t2 = PS.scratchDisplayHtml(mediaDeck, 1, { thumb: true });
        assert.ok(t2.includes("base64,BBBB"),
          "shown slide media kept byte-for-byte");
        assert.ok(!t2.includes("base64,AAAA"),
          "heavy media stripped only from slides not shown");
      }
      assert(thumbHtml.includes("data-ps-bridge"),
        "thumbnail keeps the bridge");
      assert(thumbHtml.includes("window.__PS_EDITOR__=true"));
      const editorSrc = fs.readFileSync(
        path.join(root, "js/editor.js"), "utf8");
      assert(editorSrc.includes("scheduleThumbLoads") &&
        editorSrc.includes("thumbLoadQueue"),
        "thumbnails load one at a time after the stage");
      /* Regression: stage fine, thumbnails showed only a small
         bottom-right corner of the slide. Thumbnail HTML strips
         the deck scripts, so the deck's own fit/position script
         never runs and the slide sits at its CSS default; the
         old on-screen check passed a partially visible corner.
         A thumbnail slide must fill its frame. */
      const corner = () => {
        const sl = mockDeck();
        sl.forEach((x) => {
          x.getBoundingClientRect = () => ({ width: 614, height: 302,
            left: 666, right: 1280, top: 418, bottom: 720 });
        });
        return sl;
      };
      /* Regression: the small thumbnail looked right and the
         big stage did not. Only the thumbnail had to fill its
         frame exactly and was re-checked every second; the
         stage only had to be visible somewhere, and the
         presenter was never checked, so it cropped the slide
         at the edge. One exact geometry in every view now. */
      const stageCorner = corner();
      runBridge(stageCorner, true);
      assert.strictEqual(stageCorner[0].style.position, "fixed",
        "stage forces a corner slide to fill the frame, like the thumbnail");
      assert.strictEqual(stageCorner[0].style.width, "1280px");
      assert.strictEqual(stageCorner[0].style.height, "720px");
      const presCrop = mockDeck();
      presCrop.forEach((x) => {
        x.getBoundingClientRect = () => ({ width: 1420, height: 720,
          left: 0, right: 1420, top: 0, bottom: 720 });
      });
      runBridge(presCrop, false);
      assert.strictEqual(presCrop[0].style.position, "fixed",
        "presenter pins an oversized slide cropped at the right edge");
      assert.strictEqual(presCrop[0].style.width, "1280px");
      assert.strictEqual(presCrop[0].style.boxSizing, "border-box");
      const presFull = mockDeck();
      presFull.forEach((x) => {
        x.getBoundingClientRect = () => ({ width: 1280, height: 720,
          left: 0, right: 1280, top: 0, bottom: 720 });
      });
      runBridge(presFull, false);
      assert.notStrictEqual(presFull[0].style.position, "fixed",
        "presenter slide already filling exactly is left alone");
      const stageFull = mockDeck();
      stageFull.forEach((x) => {
        x.getBoundingClientRect = () => ({ width: 1280, height: 720,
          left: 0, right: 1280, top: 0, bottom: 720 });
      });
      runBridge(stageFull, true);
      assert.notStrictEqual(stageFull[0].style.position, "fixed",
        "stage slide already filling exactly is left alone");
      /* Regression: stage content top-packed with an empty
         bottom half while the thumbnail looked right. Pinning
         the slide to the frame forced display:block, flattening
         the deck's flex/grid slide layout that distributes
         content over the full height. The thumbnail loads fresh
         at its slide, fills exactly and is never pinned, so it
         kept the layout. Pinning must preserve display. */
      const flexDeck = corner();
      flexDeck.forEach((x) => { x.style.display = "flex"; });
      runBridge(flexDeck, true);
      assert.strictEqual(flexDeck[0].style.position, "fixed",
        "flex slide is still pinned to fill the frame");
      assert.strictEqual(flexDeck[0].style.display, "flex",
        "pinning preserves the slide flex layout, not block");
      const gridDeck = corner();
      gridDeck.forEach((x) => { x.style.display = "grid"; });
      const gb = runBridge(gridDeck, true);
      gb.send({ type: "ps-goto", index: 1 });
      assert.ok(gridDeck[1].style.display !== "block" &&
        gridDeck[1].style.display !== "none",
        "goto lets deck CSS restore grid layout, never forces block");
      const thumbCorner = corner();
      runBridge(thumbCorner, true, true);
      assert.strictEqual(thumbCorner[0].style.position, "fixed",
        "thumbnail forces a corner slide to fill the frame");
      assert.strictEqual(thumbCorner[0].style.left, "0");
      assert.strictEqual(thumbCorner[0].style.top, "0");
      assert.strictEqual(thumbCorner[0].style.width, "1280px");
      assert.strictEqual(thumbCorner[0].style.height, "720px");
      assert.strictEqual(thumbCorner[0].style.transform, "none");
      const thumbFull = mockDeck();
      thumbFull.forEach((x) => {
        x.getBoundingClientRect = () => ({ width: 1280, height: 720,
          left: 0, right: 1280, top: 0, bottom: 720 });
      });
      runBridge(thumbFull, true, true);
      assert.notStrictEqual(thumbFull[0].style.position, "fixed",
        "thumbnail slide already filling the frame is left alone");
      assert(thumbHtml.includes("window.__PS_THUMB__=true"),
        "thumbnail display html carries the thumb flag");
      assert(!PS.scratchDisplayHtml(edDeck, 0, { editable: true })
        .includes("window.__PS_THUMB__=true"),
        "editor stage is not a thumbnail");
      assert(editorSrc.includes("scaleThumbFrame") &&
        editorSrc.includes("item.frame"),
        "thumbnail scale computed from the real frame, re-applied on load");
      console.log("✓ ממוזערות: השקף ממלא את המסגרת, לא פינה קטנה");
      /* add / duplicate / delete a slide in a from-scratch deck:
         real section.slide in the HTML, count follows, the
         rest of the deck untouched, last slide cannot go */
      {
        const base = scratchHtml(3);
        const added = PS.addScratchSlide(base, 0);
        assert.strictEqual(PS.countScratchSlides(added), 4,
          "add inserts a real slide");
        assert.ok(added.indexOf("כותרת חדשה") <
          added.indexOf("שקופית 2"),
          "new slide lands after the current one");
        assert.ok(added.indexOf("כותרת חדשה") <
          added.indexOf("window.__PS_GOTO__"),
          "new slide is before the deck script, so navigation sees it");
        const dup = PS.duplicateScratchSlide(base, 1);
        assert.strictEqual(PS.countScratchSlides(dup), 4,
          "duplicate adds one slide");
        assert.strictEqual(
          (dup.match(/שקופית 2 על מזגן/g) || []).length, 2,
          "duplicated slide content copied exactly");
        const del = PS.deleteScratchSlide(base, 1);
        assert.strictEqual(PS.countScratchSlides(del), 2,
          "delete removes one slide");
        assert.ok(!del.includes("שקופית 2 על מזגן") &&
          del.includes("שקופית 3 על מזגן"),
          "only the deleted slide is gone");
        assert.strictEqual(PS.deleteScratchSlide(scratchHtml(1), 0), null,
          "the last slide cannot be deleted");
        /* Position sync after add: the new slide carries
           data-slide (deck scripts navigating by [data-slide]
           otherwise count one fewer and every goto/counter
           after the insertion point is off by one), printed
           folios follow the new order, and a "</section>" in a
           script string inside a slide does not end it early. */
        const folioDeck = "<html><body>" +
          [1, 2, 3].map((n) =>
            '<section class="slide" data-slide><h1>שקף ' + n +
            '</h1><div class="folio">0' + n + " — 03</div>" +
            (n === 2
              ? "<script>var s='</section><section class=\"slide\">';" +
                "<\/script>"
              : "") +
            '<aside class="notes">הערות</aside></section>').join("") +
          "</body></html>";
        const folioAdded = PS.addScratchSlide(folioDeck, 1);
        assert.strictEqual(PS.countScratchSlides(folioAdded), 4,
          "script section strings do not swallow the new slide");
        assert.ok(/<section class="slide ps-added-slide" data-slide/
          .test(folioAdded),
          "added slide carries data-slide like every other slide");
        assert.ok(folioAdded.indexOf("כותרת חדשה") >
            folioAdded.indexOf("שקף 2") &&
          folioAdded.indexOf("כותרת חדשה") <
            folioAdded.indexOf("שקף 3"),
          "new slide lands after slide 2, not nested or at the end");
        assert.ok(folioAdded.includes(">01 — 04<") &&
          folioAdded.includes(">02 — 04<") &&
          folioAdded.includes(">04 — 04<") &&
          !folioAdded.includes("— 03<"),
          "folios renumber to the new order and total");
        const folioDup = PS.duplicateScratchSlide(folioDeck, 0);
        assert.ok(folioDup.includes(">01 — 04<") &&
          folioDup.includes(">02 — 04<") &&
          folioDup.includes(">03 — 04<") &&
          folioDup.includes(">04 — 04<"),
          "duplicate renumbers folios, copy takes the next number");
        const folioDel = PS.deleteScratchSlide(folioDeck, 0);
        assert.ok(folioDel.includes(">01 — 02<") &&
          folioDel.includes(">02 — 02<"),
          "delete renumbers folios down");
        const editorSrc2 = fs.readFileSync(
          path.join(root, "js/editor.js"), "utf8");
        assert.ok(editorSrc2.includes("PS.addScratchSlide") &&
          editorSrc2.includes("scratchSlideAction") &&
          !editorSrc2.includes("לא בהוספת שקפים מהתבנית"),
          "editor add/duplicate/delete wired for scratch decks");
        assert.ok(/gen !== thumbLoadGen\) \{\s*thumbLoading = false; scheduleThumbLoads\(\);/
            .test(editorSrc2),
          "stale thumbnail queue restarts for the rebuilt rail");
        assert.ok(editorSrc2.includes("scrollActiveThumb();"),
          "active thumbnail scrolled into view after add/goto");
        console.log("✓ שקופיות מאפס: הוספה, שכפול ומחיקה");
      }
      /* every slide opens complete; staged only for mechanism */
      const revealPrompt = PS.buildScratchPrompt({
        request: "מצגת על מאמר", slideCount: 8 });
      assert(/כל שקף נפתח קריא ובעיקרו שלם/.test(revealPrompt) &&
        /שקף פתיחה מוגדר/.test(revealPrompt) &&
        /data-reveal-kind="mechanism"/.test(revealPrompt) &&
        /חשיפה קטנה אחת בסוף/.test(revealPrompt) &&
        /לא אפס ולא פירור/.test(revealPrompt),
        "build prompt: balanced didactic motion, defined opening");
      const emptyCover = "<html><body>" +
        '<section class="slide" data-slide><footer>שורת תחתית</footer>' +
        '<div class="step" data-step="1"><h1>כותרת ראשית ארוכה</h1>' +
        '<p style="font-size:24px">כל תוכן הפתיחה מחכה ללחיצה במקום ' +
        'להיות גלוי מיד לקהל בפתיחת המצגת כולה.</p></div>' +
        '<aside class="notes">הערות</aside></section>' +
        Array.from({ length: 4 }, (_, i) =>
          '<section class="slide" data-slide><h1>שקף ' + (i + 2) +
          '</h1><p style="font-size:22px">תוכן שלם וגלוי מהפתיחה ' +
          'עם הסבר ברור לקהל.</p><aside class="notes">הערות' +
          "</aside></section>").join("") + "</body></html>";
      assert(PS.reviewScratchHtml(emptyCover, 5, {}).issues.some(
        (i) => i.code === "excessive-reveal"),
        "cover opening empty but for a footer is flagged");
    }

  }


  /* 15b. Background blending: replacement inherits the element's
        background nature (had one -> matching, had none -> none),
        generation asks for the exact slide colour, and a uniform
        background is keyed to transparency so no white rectangle
        is pasted over a coloured slide. */
  {
    const green = "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head><style>" +
      "body{background:#0d3b2e}.slide{background:#14532d}" +
      ".card{background:#f5f0e6}</style></head><body>" +
      '<section class="slide"><h1>אוטם שריר הלב</h1>' +
      '<svg class="heart" aria-label="heart"><path d="M0 0"/></svg>' +
      '<div class="card heart-card" aria-label="heart card"></div>' +
      "</section>" +
      '<section class="slide" style="background:#10231c"><h1>2</h1></section>' +
      "</body></html>";
    assert.strictEqual(PS.scratchSlideBackground(green, 0), "#14532d",
      "slide background from .slide rule");
    assert.strictEqual(PS.scratchSlideBackground(green, 1), "#10231c",
      "slide background from inline style wins");
    const bare = PS.scratchElementBackground(green,
      '<svg class="heart" aria-label="heart"><path d="M0 0"/></svg>');
    assert.deepStrictEqual([bare.hasBackground, bare.mode], [false, "none"],
      "bare SVG had no background -> replacement has none");
    const card = PS.scratchElementBackground(green,
      '<div class="card" style="width:300px"></div>');
    assert.deepStrictEqual([card.hasBackground, card.color, card.mode],
      [true, "#f5f0e6", "match"],
      "card had a background -> matching background");
    const svgBg = PS.scratchElementBackground(green,
      '<svg class="heart"><rect width="100%" height="100%" fill="#223344"/></svg>');
    assert.deepStrictEqual([svgBg.hasBackground, svgBg.color],
      [true, "#223344"], "full-canvas SVG rect is a background");
    assert.ok(PS.illustrationBackgroundLine("#14532d", "none")
      .includes("NO background rectangle") &&
      PS.illustrationBackgroundLine("#14532d", "none").includes("#14532d"),
      "no-background brief names the exact slide colour as fallback");
    assert.ok(PS.illustrationBackgroundLine("#f5f0e6", "match")
      .includes("exactly #f5f0e6"),
      "matching-background brief names the exact colour");
    /* keying: white rectangle around a red subject -> transparent */
    const W = 40, H = 30, data = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = (i / W) | 0;
      const subject = x > 12 && x < 28 && y > 8 && y < 22;
      data[i * 4] = subject ? 180 : 250;
      data[i * 4 + 1] = subject ? 40 : 250;
      data[i * 4 + 2] = subject ? 40 : 248;
      data[i * 4 + 3] = 255;
    }
    const keyed = PS.keyOutUniformBackground(data, W, H);
    assert.ok(keyed.changed && keyed.fraction > 0.5,
      "uniform white background keyed out");
    assert.strictEqual(data[3], 0, "corner is transparent, no rectangle");
    assert.strictEqual(data[(15 * W + 20) * 4 + 3], 255,
      "subject stays opaque");
    /* a real scene (varied border) is untouched */
    const scene = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      scene[i * 4] = (i * 37) % 256; scene[i * 4 + 1] = (i * 91) % 256;
      scene[i * 4 + 2] = (i * 53) % 256; scene[i * 4 + 3] = 255;
    }
    assert.strictEqual(PS.keyOutUniformBackground(scene, W, H).changed,
      false, "non-uniform scene border is never keyed");
    /* match mode: a generated background in the element's own
       colour is kept, a foreign white one from a free fallback
       is keyed out instead of pasted over the slide */
    function heartOn(bg) {
      const d = new Uint8ClampedArray(W * H * 4);
      for (let i = 0; i < W * H; i++) {
        const x = i % W, y = (i / W) | 0;
        const subject = x > 12 && x < 28 && y > 8 && y < 22;
        d[i * 4] = subject ? 180 : bg[0];
        d[i * 4 + 1] = subject ? 40 : bg[1];
        d[i * 4 + 2] = subject ? 40 : bg[2];
        d[i * 4 + 3] = 255;
      }
      return d;
    }
    const greenKeep = PS.parseCssColor("#14532d");
    assert.strictEqual(greenKeep.join(","), "20,83,45");
    assert.strictEqual(
      PS.keyOutUniformBackground(heartOn([22, 85, 47]), W, H,
        { keepRgb: greenKeep }).changed,
      false, "matching generated background is kept");
    const foreign = heartOn([250, 250, 248]);
    assert.ok(PS.keyOutUniformBackground(foreign, W, H,
      { keepRgb: greenKeep }).changed,
      "foreign white background keyed even in match mode");
    assert.strictEqual(foreign[3], 0, "no white rectangle survives");
    /* end to end: bare heart on green slide -> no-background brief */
    const deckG = PS.scratchDeckFromHtml(
      PS.finalizeScratchHtml(green), { slideCount: 2 });
    let promptG = null;
    context.fetch = async (url, options) => {
      if (String(url).endsWith("/illustrate")) {
        promptG = JSON.parse(options.body).prompt;
        return { ok: true, status: 200, json: async () => ({
          ok: true, mime: "image/png", image: "QUJD".repeat(400) }) };
      }
      throw new Error("unexpected fetch " + url);
    };
    const statusesG = [];
    await PS.aiEditScratchDeck({ deck: deckG,
      instruction: "תחליף את הלב בשקף פתיחה ללב אנטומי ריאליסטי",
      slideIndex: 0, planner: "codex", provider: "gemini", apiKey: "",
      visualMode: "free-ai", onStatus: (t) => statusesG.push(t) });
    assert.ok(promptG.includes("NO background rectangle") &&
      promptG.includes("#14532d"),
      "bare element: isolated subject, exact slide colour fallback");
    assert.ok(statusesG.some((t) => t.includes("לא היה רקע")),
      "status says the replacement has no background");
    console.log("✓ רקע איור: יורש את אופי האלמנט, בלי מלבן זר על השקף");
  }

  /* 16. Filled illustrations are saved in the deck and never
        regenerated: fill touches only empty placeholders, sanitize
        preserves filled/Wikimedia srcs, failures leave a labelled
        box instead of a blank hole, AI-edit empties are restored. */
  {
    const filledSrc = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
    const html = scratchHtml(4).replace("</section>",
      '<img data-illustration="red car at night" src="' + filledSrc +
      '" alt="רכב אדום">' +
      '<img data-illustration="engine piston cutaway" alt="בוכנה">' +
      '<img src="https://upload.wikimedia.org/wikipedia/commons/a/ab/Car.jpg" alt="מכונית">' +
      "</section>");
    let genCalls = 0;
    const origGen = PS.generateCodexIllustration;
    PS.generateCodexIllustration = async () => {
      genCalls++;
      return "data:image/png;base64,NEWILLUSTRATION";
    };
    const once = await PS.fillScratchIllustrations(html,
      { visualMode: "free-ai", companionAvailable: true }, () => {});
    assert.strictEqual(genCalls, 1, "only the empty placeholder is generated");
    assert.ok(once.html.includes(filledSrc), "filled illustration kept byte-for-byte");
    assert.ok(once.html.includes("upload.wikimedia.org"),
      "wikimedia fill kept");
    assert.ok(!once.html.includes("data-illustration"),
      "no placeholder attribute survives filling");
    assert.ok(once.html.includes('data-ps-filled="kept"') &&
      once.html.includes('data-ps-filled="codex"') &&
      once.html.includes('data-ps-filled="wikimedia"'),
      "filled illustrations are marked");
    const twice = await PS.fillScratchIllustrations(once.html,
      { visualMode: "free-ai", companionAvailable: true }, () => {});
    assert.strictEqual(genCalls, 1, "second fill (refresh) regenerates nothing");
    assert.strictEqual(twice.html, once.html, "refill is a no-op");
    const clean = PS.sanitizeScratchHtml(once.html).html;
    assert.ok(clean.includes(filledSrc) &&
      clean.includes("upload.wikimedia.org"),
      "sanitize preserves filled illustrations");
    PS.generateCodexIllustration = origGen;

    /* src-less / external img becomes a labelled box, not a hole */
    const boxed = PS.sanitizeScratchHtml(scratchHtml(4).replace(
      "</section>",
      '<img src="https://evil.example/x.png" alt="תרשים מנוע">' +
      '<img alt="חתך בוכנה"></section>')).html;
    assert.ok(!boxed.includes("evil.example"), "external src stripped");
    assert.ok(boxed.includes("ps-illustration-missing") &&
      boxed.includes("תרשים מנוע") && boxed.includes("חתך בוכנה"),
      "labelled placeholder boxes carry the missing information");

    /* failed fill leaves a labelled box */
    const origFind = PS.findFreeImage;
    PS.findFreeImage = async () => null;
    const failed = await PS.fillScratchIllustrations(
      scratchHtml(4, { illustration: true }),
      { visualMode: "free" }, () => {});
    assert.ok(failed.html.includes("ps-illustration-missing") &&
      failed.html.includes("סליל נחושת"),
      "failed illustration fill leaves a labelled box");
    assert.ok(!failed.html.includes("data-illustration"));

    /* wikimedia fill is embedded into the deck as a data URI */
    PS.findFreeImage = async () => ({
      url: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Car.jpg",
      title: "Car" });
    const origFetch = context.fetch;
    context.fetch = async () => ({
      ok: true,
      headers: { get: () => "image/jpeg" },
      arrayBuffer: async () => new Uint8Array([255, 216, 255, 224]).buffer
    });
    const embedded = await PS.fillScratchIllustrations(
      scratchHtml(4, { illustration: true }),
      { visualMode: "free" }, () => {});
    assert.ok(embedded.html.includes("data:image/jpeg;base64,"),
      "wikimedia image embedded in the deck");
    assert.ok(embedded.html.includes('data-ps-filled="wikimedia"'));
    context.fetch = origFetch;
    PS.findFreeImage = origFind;

    /* AI edit that emptied a filled illustration gets it restored,
       not regenerated */
    const original = scratchHtml(4).replace("</section>",
      '<img data-ps-filled="codex" src="' + filledSrc +
      '" alt="רכב אדום"></section>');
    const emptied = scratchHtml(4).replace("</section>",
      '<img data-illustration="red car at night" alt="רכב אדום"></section>');
    const restored = PS.restoreFilledIllustrations(original, emptied);
    assert.ok(restored.includes(filledSrc) &&
      !restored.includes("data-illustration"),
      "emptied filled illustration restored from the original deck");
    console.log("✓ איורים מלאים נשמרים במצגת ולא נוצרים מחדש ברענון או בעריכה");
  }

  /* 17+18. Empty-looking slides + every navigation route:
        unmarked hidden content reveals as steps, a slide with
        only step content opens non-blank, the end state is full
        however content was hidden, and click / space / arrows /
        wheel / touch all advance one step at a time. */
  {
    class El2 {
      constructor(tag, cls, attrs, text) {
        this.tagName = tag.toUpperCase();
        this.className = cls || "";
        this.attrs = attrs || {};
        this.textContent = text || "";
        this.children = [];
        this.parentElement = null;
        this.style = {};
        const self = this;
        this.classList = {
          add(c) { if (!self.hasClass(c)) self.className += " " + c; },
          remove(c) {
            self.className = self.className.split(/\s+/)
              .filter((x) => x && x !== c).join(" ");
          },
          contains(c) { return self.hasClass(c); }
        };
      }
      hasClass(c) { return this.className.split(/\s+/).includes(c); }
      getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
      hasAttribute(n) { return n in this.attrs; }
      setAttribute(n, v) { this.attrs[n] = v; }
      removeAttribute(n) { delete this.attrs[n]; }
      append(el) { el.parentElement = this; this.children.push(el); return el; }
      dispatchEvent(ev) {
        /* bubble to the document handlers, like a real click */
        const hs = (this._docHandlers && this._docHandlers[ev.type]) || [];
        hs.slice().forEach((fn) => fn(ev));
        return true;
      }
      descendants() {
        const out = [];
        for (const c of this.children) { out.push(c); out.push(...c.descendants()); }
        return out;
      }
      matchesOne(sel) {
        sel = sel.trim();
        if (sel === "*") return true;
        const m = sel.match(/^([a-z]+)?((?:\.[a-z-]+|\[[a-z-]+\])*)$/i);
        if (!m) return false;
        if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
        for (const part of (m[2] || "").match(/\.[a-z-]+|\[[a-z-]+\]/gi) || []) {
          if (part[0] === ".") { if (!this.hasClass(part.slice(1))) return false; }
          else if (!(part.slice(1, -1) in this.attrs)) return false;
        }
        return true;
      }
      querySelectorAll(sel) {
        const sels = sel.split(",");
        return this.descendants().filter((el) =>
          sels.some((s) => el.matchesOne(s)));
      }
      closest(sel) {
        let n = this;
        while (n) { if (n.matchesOne && n.matchesOne(sel)) return n; n = n.parentElement; }
        return null;
      }
    }
    function runBridge2(slides, opts) {
      opts = opts || {};
      const finalized = PS.finalizeScratchHtml(scratchHtml(3));
      const m = finalized.match(/<script data-ps-bridge>([\s\S]*?)<\/script>/);
      const posted = [];
      const handlers = {};
      const timers = [];
      const body = new El2("body");
      slides.forEach((s) => body.append(s));
      /* the deck's own click handler, registered before the
         bridge like a real deck script: this is what animates
         the car on the closing slide */
      const deckClicks = [];
      handlers.click = [(e) => {
        deckClicks.push(e);
        if (opts.onDeckClick) opts.onDeckClick(e);
      }];
      [body, ...body.descendants()].forEach((el) => {
        el._docHandlers = handlers;
      });
      class MockMouseEvent {
        constructor(type, opts) {
          this.type = type;
          Object.assign(this, opts || {});
        }
        preventDefault() {}
        stopPropagation() {}
      }
      const ctx = {
        console,
        setTimeout: opts.manualTimers
          ? (fn, ms) => {
              const t = { fn, ms: ms || 0, id: timers.length + 1 };
              timers.push(t); return t.id;
            }
          : (fn) => { fn(); return 0; },
        clearTimeout: (id) => {
          const i = timers.findIndex((t) => t.id === id);
          if (i >= 0) timers.splice(i, 1);
        },
        setInterval: () => 0, Date, MouseEvent: MockMouseEvent,
        parent: { postMessage: (d) => posted.push(d) },
        document: {
          body,
          documentElement: opts.rtl
            ? { getAttribute: (n) =>
                n === "dir" ? "rtl" : n === "lang" ? "he" : null }
            : undefined,
          querySelectorAll: (sel) => body.querySelectorAll(sel),
          addEventListener: (t, fn) => { (handlers[t] = handlers[t] || []).push(fn); }
        },
        getComputedStyle: (el) => ({
          display: el.style.display || "block",
          visibility: el.style.visibility || "visible",
          opacity: el.style.opacity == null ? "1" : String(el.style.opacity),
          clipPath: el.style.clipPath || "none",
          transform: el.style.transform || "none",
          color: el.style.color || "rgb(0,0,0)",
          maxHeight: el.style.maxHeight || "none",
          fontSize: el.style.fontSize || "20px",
          contentVisibility: el.style.contentVisibility || "visible",
          overflow: el.style.overflow || "visible",
          transitionDuration: el.style.transitionDuration || "0s",
          transitionDelay: el.style.transitionDelay || "0s"
        })
      };
      ctx.window = ctx;
      ctx.innerWidth = 1280;
      ctx.innerHeight = 720;
      ctx.__PS_PRESENTER__ = true;
      ctx.__PS_START__ = opts.start || 0;
      ctx.addEventListener = (t, fn) => { (handlers[t] = handlers[t] || []).push(fn); };
      vm.createContext(ctx);
      vm.runInContext(m[1], ctx, { filename: "bridge2.js" });
      const fire = (type, ev) => (handlers[type] || []).forEach(
        (fn) => fn(Object.assign(
          { preventDefault() {}, stopPropagation() {} }, ev)));
      const state = () => posted.filter((d) => d.type === "ps-state").pop();
      const runTimers = () => {
        const q = timers.splice(0);
        q.forEach((t) => t.fn());
      };
      return { posted, handlers, fire, state, deckClicks, timers, runTimers };
    }
    /* cover opens complete; mechanism slide: marked step +
       unmarked hidden panel/card/hidden-attr on a diagram;
       then only-step content; then clip/scale hidden */
    const s0 = new El2("section", "slide", { "data-slide": "" });
    s0.append(new El2("h1", "", {}, "פתיחה"));
    s0.append(new El2("div", "step", { "data-step": "1" }, "כותרת משנה"));
    const s1 = new El2("section", "slide",
      { "data-slide": "", "data-reveal-kind": "mechanism" });
    s1.append(new El2("h1", "", {}, "איך דלק מסובב גלגלים"));
    s1.append(new El2("svg", "", {}, ""));
    const marked = s1.append(new El2("div", "step",
      { "data-step": "1" }, "שלב מסומן"));
    const panel = s1.append(new El2("div", "panel", {}, "מידע בפאנל מוסתר"));
    panel.style.display = "none";
    const card = s1.append(new El2("div", "card", {}, "כרטיס שקוף"));
    card.style.opacity = "0";
    const hattr = s1.append(new El2("div", "", { hidden: "" }, "מוסתר במאפיין"));
    s1.append(new El2("aside", "notes", {}, "הערות"));
    const s2 = new El2("section", "slide", { "data-slide": "" });
    const only1 = s2.append(new El2("div", "step",
      { "data-step": "1" }, "תוכן ראשון"));
    const only2 = s2.append(new El2("div", "step",
      { "data-step": "2" }, "תוכן שני"));
    const s3 = new El2("section", "slide", { "data-slide": "" });
    s3.append(new El2("h1", "", {}, "שקף אחרון"));
    const clipped = s3.append(new El2("div", "diagram", {}, "תרשים חתוך"));
    clipped.style.clipPath = "inset(100% 0 0 0)";
    const scaled = s3.append(new El2("div", "diagram", {}, "תרשים מכווץ"));
    scaled.style.transform = "scale(0)";

    const coverCheck = runBridge2([s0, s1, s2, s3]);
    assert.deepStrictEqual(
      [coverCheck.state().index, coverCheck.state().remaining], [0, 0],
      "presenter cover opens complete, no click needed");
    const b = runBridge2([s0, s1, s2, s3], { start: 1 });
    assert.strictEqual(b.state().steps, 4,
      "marked step + 3 unmarked hidden contents are all steps");
    assert.strictEqual(b.state().step, 0);
    /* wheel advances one step, throttled, never skips the slide */
    b.fire("wheel", { deltaY: 120 });
    assert.deepStrictEqual([b.state().index, b.state().step], [1, 1],
      "wheel reveals one step");
    assert.strictEqual(marked.style.opacity, "1");
    assert.strictEqual(b.deckClicks.length, 1,
      "wheel also fires the deck's click animation");
    assert.ok(b.deckClicks[0].__psSynthetic &&
      b.deckClicks[0].clientX > 640,
      "synthetic forward click on the right side");
    b.fire("wheel", { deltaY: 120 });
    assert.strictEqual(b.state().step, 1,
      "second wheel tick in the same gesture is throttled");
    assert.strictEqual(b.deckClicks.length, 1,
      "throttled wheel does not re-fire the click animation");
    /* space advances one step */
    b.fire("keydown", { key: " " });
    assert.deepStrictEqual([b.state().index, b.state().step], [1, 2],
      "space reveals one step, no slide skip");
    assert.strictEqual(b.deckClicks.length, 2,
      "space also fires the deck's click animation");
    assert.notStrictEqual(panel.style.display, "none",
      "display:none panel is shown at its step");
    /* arrow advances; hidden-attr content appears by the end */
    b.fire("keydown", { key: "ArrowLeft" });
    b.fire("keydown", { key: "Enter" });
    assert.deepStrictEqual([b.state().index, b.state().step,
      b.state().remaining], [1, 4, 0], "all steps revealed on mechanism slide");
    [marked, panel, card, hattr].forEach((el) => {
      assert.strictEqual(el.style.opacity, "1", "end state visible");
      assert.strictEqual(el.style.visibility, "visible");
      assert.notStrictEqual(el.style.display, "none");
    });
    assert.ok(!hattr.hasAttribute("hidden"), "hidden attribute removed");
    assert.strictEqual(b.deckClicks.length, 4,
      "arrow and Enter each fired the deck's click animation");
    /* next click moves to slide 2, which opens non-blank; the
       deck already saw the physical click, so no synthetic twin */
    b.fire("click", { clientX: 900 });
    assert.strictEqual(b.state().index, 2);
    assert.strictEqual(b.deckClicks.length, 5,
      "physical click reaches the deck exactly once, never doubled");
    assert.ok(b.state().step >= 1, "step-only slide opens with content");
    assert.strictEqual(only1.style.opacity, "1",
      "first group shown on entry, slide is not empty");
    /* touch swipe up advances one step */
    b.fire("touchstart", { touches: [{ clientX: 600, clientY: 600 }] });
    b.fire("touchend", { changedTouches: [{ clientX: 600, clientY: 420 }] });
    assert.deepStrictEqual([b.state().index, b.state().step], [2, 2],
      "swipe reveals the next step");
    assert.strictEqual(only2.style.opacity, "1");
    assert.strictEqual(b.deckClicks.length, 6,
      "swipe also fires the deck's click animation");
    /* slide 3: clip/scale-hidden content is full at the end */
    b.fire("keydown", { key: "PageDown" });
    assert.strictEqual(b.state().index, 3);
    let guard = 0;
    while (b.state().remaining > 0 && guard++ < 10)
      b.fire("keydown", { key: " " });
    assert.strictEqual(clipped.style.clipPath, "none",
      "clipped diagram unclipped at end state");
    assert.strictEqual(scaled.style.transform, "none",
      "scale(0) diagram restored at end state");
    /* presenter message (parent arrows/space/wheel) at the very
       end still fires the click animation, like a physical click */
    const clicksBeforeMsg = b.deckClicks.length;
    (b.handlers.message || []).forEach((fn) =>
      fn({ data: { type: "ps-next" } }));
    assert.strictEqual(b.deckClicks.length, clicksBeforeMsg + 1,
      "ps-next fires the deck's click animation");
    /* backward arrow fires a left-edge synthetic click, so a
       deck click animation can run in reverse too */
    const clicksBeforeBack = b.deckClicks.length;
    b.fire("keydown", { key: "ArrowRight" });
    assert.strictEqual(b.deckClicks.length, clicksBeforeBack + 1,
      "backward arrow fires the deck's click handler");
    assert.ok(b.deckClicks[b.deckClicks.length - 1].__psSynthetic &&
      b.deckClicks[b.deckClicks.length - 1].clientX < 200,
      "synthetic backward click on the left edge");
    /* choreography timing: the step reveal plays first, the
       deck's click animation follows after the reveal transition,
       never in the same frame (the merged-transition bug) */
    {
      const tcov = new El2("section", "slide", { "data-slide": "" });
      tcov.append(new El2("h1", "", {}, "פתיחה"));
      const ts1 = new El2("section", "slide",
        { "data-slide": "", "data-reveal-kind": "mechanism" });
      ts1.append(new El2("h1", "", {}, "סיום"));
      ts1.append(new El2("svg", "", {}, ""));
      const tstep = ts1.append(new El2("div", "step",
        { "data-step": "1" }, "הרכב יוצא לדרך"));
      tstep.style.transitionDuration = "0.6s";
      const ts2 = new El2("section", "slide", { "data-slide": "" });
      ts2.append(new El2("h1", "", {}, "שקף הבא"));
      const tb = runBridge2([tcov, ts1, ts2], { manualTimers: true, start: 1 });
      tb.fire("keydown", { key: "ArrowLeft" });
      assert.strictEqual(tstep.style.opacity, "1",
        "reveal starts immediately on the press");
      assert.strictEqual(tb.deckClicks.length, 0,
        "deck animation does not fire in the same frame");
      assert.ok(tb.timers.some((t) => t.ms === 600),
        "synthetic click waits for the 0.6s reveal transition");
      tb.runTimers();
      assert.strictEqual(tb.deckClicks.length, 1,
        "deck animation fires after the reveal");
      assert.ok(tb.deckClicks[0].__psSynthetic);
      /* rapid advance to the next slide flushes a pending click
         in order, so none lands late on the new slide */
      const rcov = new El2("section", "slide", { "data-slide": "" });
      rcov.append(new El2("h1", "", {}, "פתיחה"));
      const rs1 = new El2("section", "slide",
        { "data-slide": "", "data-reveal-kind": "mechanism" });
      rs1.append(new El2("h1", "", {}, "מנגנון"));
      rs1.append(new El2("svg", "", {}, ""));
      rs1.append(new El2("div", "step", { "data-step": "1" }, "שלב"));
      const rs2 = new El2("section", "slide", { "data-slide": "" });
      rs2.append(new El2("h1", "", {}, "המשך"));
      const rb = runBridge2([rcov, rs1, rs2],
        { manualTimers: true, start: 1 });
      rb.fire("keydown", { key: " " });
      assert.strictEqual(rb.deckClicks.length, 0);
      assert.ok(rb.timers.some((t) => t.ms === 450),
        "no readable transition: short default beat before animation");
      rb.fire("keydown", { key: " " });
      assert.strictEqual(rb.state().index, 2, "moved to next slide");
      assert.strictEqual(rb.deckClicks.length, 2,
        "pending click flushed in order before the slide change");
      rb.runTimers();
      assert.strictEqual(rb.deckClicks.length, 2,
        "no late synthetic click on the new slide");
      /* a direct goto cancels a pending animation click */
      const gcov = new El2("section", "slide", { "data-slide": "" });
      gcov.append(new El2("h1", "", {}, "פתיחה"));
      const gs1 = new El2("section", "slide",
        { "data-slide": "", "data-reveal-kind": "mechanism" });
      gs1.append(new El2("h1", "", {}, "מנגנון"));
      gs1.append(new El2("svg", "", {}, ""));
      gs1.append(new El2("div", "step", { "data-step": "1" }, "שלב"));
      const gb = runBridge2([gcov, gs1],
        { manualTimers: true, start: 1 });
      gb.fire("keydown", { key: "Enter" });
      (gb.handlers.message || []).forEach((fn) =>
        fn({ data: { type: "ps-goto", index: 1 } }));
      gb.runTimers();
      assert.strictEqual(gb.deckClicks.length, 0,
        "direct goto cancels the pending click, deck resyncs clean");
      console.log("✓ כוריאוגרפיה במציג: חשיפה קודם, אנימציה אחריה, " +
        "בלי קליק מאוחר על שקף חדש");
    }
    /* direction and boundaries: ArrowRight at the absolute
       start is a complete no-op. It used to fire a synthetic
       click, which the deck's own handler reads as forward,
       so going back to the beginning suddenly advanced the
       deck on every further ArrowRight. No wrap either way. */
    {
      const d1 = new El2("section", "slide", { "data-slide": "" });
      d1.append(new El2("h1", "", {}, "פתיחה"));
      const d2 = new El2("section", "slide", { "data-slide": "" });
      d2.append(new El2("h1", "", {}, "סיום"));
      const db = runBridge2([d1, d2]);
      db.fire("keydown", { key: "ArrowRight" });
      db.fire("keydown", { key: "ArrowRight" });
      db.fire("keydown", { key: "ArrowRight" });
      assert.strictEqual(db.state().index, 0,
        "ArrowRight at the start stays on the first slide");
      assert.strictEqual(db.deckClicks.length, 0,
        "no synthetic click at the start for the deck to " +
        "misread as forward");
      (db.handlers.message || []).forEach((fn) =>
        fn({ data: { type: "ps-prev" } }));
      assert.strictEqual(db.deckClicks.length, 0,
        "ps-prev at the start is also a no-op");
      db.fire("keydown", { key: "ArrowLeft" });
      assert.strictEqual(db.state().index, 1,
        "ArrowLeft goes forward to the last slide");
      const clicksAtEnd = db.deckClicks.length;
      db.fire("keydown", { key: "ArrowLeft" });
      assert.strictEqual(db.state().index, 1,
        "forward at the end stays, never wraps to the first");
      assert.strictEqual(db.deckClicks.length, clicksAtEnd + 1,
        "closing animation click still fires at the end");
      db.fire("keydown", { key: "ArrowRight" });
      assert.strictEqual(db.state().index, 0,
        "ArrowRight goes back to the first slide");
      const clicksBackAtStart = db.deckClicks.length;
      db.fire("keydown", { key: "ArrowRight" });
      assert.strictEqual(db.state().index, 0);
      assert.strictEqual(db.deckClicks.length, clicksBackAtStart,
        "back at the beginning again: still no deck click, " +
        "the deck cannot flip forward");
      /* a deck whose own handler wraps last -> first is
         restored to the last slide by the bridge */
      const w1 = new El2("section", "slide", { "data-slide": "" });
      w1.append(new El2("h1", "", {}, "ראשון"));
      const w2 = new El2("section", "slide", { "data-slide": "" });
      w2.append(new El2("h1", "", {}, "אחרון"));
      const wb = runBridge2([w1, w2], {
        onDeckClick: () => {
          w1.style.display = ""; w2.style.display = "none";
        }
      });
      wb.fire("keydown", { key: "ArrowLeft" });
      assert.strictEqual(wb.state().index, 1);
      wb.fire("keydown", { key: "ArrowLeft" });
      assert.strictEqual(wb.state().index, 1,
        "wrapping deck handler cannot leave the last slide");
      assert.notStrictEqual(w2.style.display, "none",
        "last slide restored after the deck tried to wrap");
      assert.strictEqual(w1.style.display, "none");
      /* RTL zones: synthetic forward click on the left, back
         on the right edge; physical right-edge click is back */
      const r1 = new El2("section", "slide", { "data-slide": "" });
      r1.append(new El2("h1", "", {}, "פתיחה"));
      r1.append(new El2("div", "step", { "data-step": "1" }, "שלב"));
      const r2 = new El2("section", "slide", { "data-slide": "" });
      r2.append(new El2("h1", "", {}, "המשך"));
      const rb2 = runBridge2([r1, r2], { rtl: true });
      rb2.fire("keydown", { key: "ArrowLeft" });
      assert.ok(rb2.deckClicks[rb2.deckClicks.length - 1]
        .clientX < 640,
        "RTL synthetic forward click lands on the left");
      rb2.fire("keydown", { key: "ArrowRight" });
      assert.ok(rb2.deckClicks[rb2.deckClicks.length - 1]
        .clientX > 1000,
        "RTL synthetic back click lands on the right edge");
      rb2.fire("keydown", { key: "ArrowLeft" });
      rb2.fire("keydown", { key: "ArrowLeft" });
      assert.strictEqual(rb2.state().index, 1);
      rb2.fire("click", { clientX: 1200 });
      assert.strictEqual(rb2.state().index, 0,
        "physical click on the right edge goes back in RTL");
      rb2.fire("click", { clientX: 640 });
      assert.strictEqual(rb2.state().index, 1,
        "physical click elsewhere goes forward in RTL");
      console.log("✓ כיוון וגבולות: חץ ימני אחורה בלי היפוך " +
        "בהתחלה, בלי מעבר מעגלי, אזורי לחיצה RTL");
    }
    /* 18. Deterministic reveal, identical on every run: a card's
       picture and its caption are one step, groups are frozen
       at load before deck timers can reveal content, the deck
       cannot auto-advance on the synthetic animation click,
       and one press always advances exactly one visible step. */
    {
      function fourStrokes(captionMarked) {
        const slide = new El2("section", "slide", { "data-slide": "" });
        slide.append(new El2("h1", "", {}, "ארבע פעימות"));
        const grid = slide.append(new El2("div", "grid", {}, ""));
        const units = [];
        for (let i = 1; i <= 4; i++) {
          const card = grid.append(new El2("div", "card", {}, ""));
          const fig = card.append(new El2("figure",
            captionMarked ? "fig" : "fig step",
            captionMarked ? {} : { "data-step": String(i) },
            "בוכנה " + i));
          if (captionMarked) fig.style.opacity = "0";
          const cap = card.append(new El2("p",
            captionMarked ? "cap step" : "cap",
            captionMarked ? { "data-step": String(i) } : {},
            "פעימה " + i));
          if (!captionMarked) cap.style.opacity = "0";
          units.push({ fig, cap });
        }
        const next = new El2("section", "slide", { "data-slide": "" });
        next.append(new El2("h1", "", {}, "סיום"));
        const cov = new El2("section", "slide", { "data-slide": "" });
        cov.append(new El2("h1", "", {}, "פתיחה"));
        return { slides: [cov, slide, next], units };
      }
      for (const captionMarked of [false, true]) {
        const sequences = [];
        for (let run = 0; run < 2; run++) {
          const deck = fourStrokes(captionMarked);
          const bb = runBridge2(deck.slides, { manualTimers: true, start: 1 });
          assert.strictEqual(bb.state().steps, 4,
            "four cards are four steps, picture+caption together");
          const seq = [deck.units.map((u) =>
            (u.fig.style.opacity === "1" ? "F" : "-") +
            (u.cap.style.opacity === "1" ? "C" : "-")).join(" ")];
          for (let press = 0; press < 3; press++) {
            bb.fire("keydown", { key: "ArrowLeft" });
            bb.runTimers();
            seq.push(deck.units.map((u) =>
              (u.fig.style.opacity === "1" ? "F" : "-") +
              (u.cap.style.opacity === "1" ? "C" : "-")).join(" "));
            assert.strictEqual(bb.state().index, 1,
              "no auto-advance to the next slide without a press");
          }
          sequences.push(seq);
          /* one more press, only now the next slide */
          bb.fire("keydown", { key: "ArrowLeft" });
          assert.strictEqual(bb.state().index, 2);
        }
        assert.deepStrictEqual(sequences[0], sequences[1],
          "same slide, same reveal order on every run");
        assert.deepStrictEqual(sequences[0], [
          "FC -- -- --", "FC FC -- --", "FC FC FC --", "FC FC FC FC"
        ], "picture and its text rise together, never empty " +
           "pictures first and all text afterwards");
      }
      /* groups frozen at load: deck timer reveals slide-2 content
         after load, before arrival; order must not change */
      {
        const f1 = new El2("section", "slide", { "data-slide": "" });
        f1.append(new El2("h1", "", {}, "פתיחה"));
        const f2 = new El2("section", "slide", { "data-slide": "" });
        f2.append(new El2("h1", "", {}, "שני"));
        const early = f2.append(new El2("p", "cap", {}, "תוכן פתיחה"));
        early.style.opacity = "0";
        const late = f2.append(new El2("p", "cap", {}, "משפט אחרון"));
        late.style.opacity = "0";
        const fb = runBridge2([f1, f2], { manualTimers: true });
        early.style.opacity = "1"; late.style.opacity = "1";
        /* deck timer / observer fired before arrival */
        fb.fire("keydown", { key: "ArrowLeft" });
        assert.deepStrictEqual(
          [fb.state().index, fb.state().steps], [1, 2],
          "step groups frozen at load, not recomputed on arrival");
        assert.strictEqual(early.style.opacity, "1",
          "slide opens substantially complete");
        assert.strictEqual(late.style.opacity, "0",
          "frozen final reveal starts hidden however deck animated");
        fb.fire("keydown", { key: "ArrowLeft" });
        assert.strictEqual(late.style.opacity, "1",
          "one press reveals it");
      }
      /* deck handler reads the synthetic animation click as
         navigation and jumps a slide: bridge restores position */
      {
        const acov = new El2("section", "slide", { "data-slide": "" });
        acov.append(new El2("h1", "", {}, "פתיחה"));
        const a1 = new El2("section", "slide",
          { "data-slide": "", "data-reveal-kind": "mechanism" });
        a1.append(new El2("h1", "", {}, "מנגנון"));
        a1.append(new El2("svg", "", {}, ""));
        a1.append(new El2("div", "step", { "data-step": "1" }, "תווית"));
        a1.append(new El2("div", "step", { "data-step": "2" }, "עוד"));
        const a2 = new El2("section", "slide", { "data-slide": "" });
        a2.append(new El2("h1", "", {}, "הבא"));
        const ab = runBridge2([acov, a1, a2], {
          manualTimers: true, start: 1,
          onDeckClick: () => { a1.style.display = "none"; a2.style.display = ""; }
        });
        ab.fire("keydown", { key: "ArrowLeft" });
        assert.deepStrictEqual([ab.state().index, ab.state().step], [1, 1],
          "label revealed, still on slide 1");
        ab.runTimers(); /* delayed synthetic animation click fires */
        assert.strictEqual(ab.state().index, 1,
          "deck cannot auto-advance on the animation click");
        assert.notStrictEqual(a1.style.display, "none",
          "current slide restored after deck tried to jump");
        assert.strictEqual(a2.style.display, "none");
        ab.runTimers(); /* delayed restore checks: still stable */
        assert.strictEqual(ab.state().index, 1);
      }
      /* one press = one visible step: narrow back zone, so an
         ordinary right-side click in RTL advances forward */
      {
        const ccov = new El2("section", "slide", { "data-slide": "" });
        ccov.append(new El2("h1", "", {}, "פתיחה"));
        const c1 = new El2("section", "slide",
          { "data-slide": "", "data-reveal-kind": "mechanism" });
        c1.append(new El2("h1", "", {}, "מנגנון"));
        c1.append(new El2("svg", "", {}, ""));
        c1.append(new El2("div", "step", { "data-step": "1" }, "שלב"));
        const c2 = new El2("section", "slide", { "data-slide": "" });
        c2.append(new El2("h1", "", {}, "המשך"));
        const cb = runBridge2([ccov, c1, c2], { rtl: true, start: 1 });
        cb.fire("click", { clientX: 1024 }); /* 80% across */
        assert.deepStrictEqual([cb.state().index, cb.state().step], [1, 1],
          "right-side click advances, no empty first click");
        cb.fire("click", { clientX: 1024 });
        assert.strictEqual(cb.state().index, 2,
          "second click moves to the next slide");
      }
      /* no white flash: deck background on frame + document,
         presenter resize rescales instead of rebuilding */
      {
        const dark = "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\">" +
          "<head><title>כהה</title><style>:root{--bg:#0b1020}" +
          "body{background:var(--bg)}.slide{background:#101828}" +
          "</style></head><body>" +
          "<section class=\"slide\" data-slide><h1>א</h1></section>" +
          "</body></html>";
        assert.strictEqual(PS.scratchDeckBackground(dark), "#0b1020",
          "deck background extracted through CSS variable");
        const fin = PS.finalizeScratchHtml(dark);
        assert.ok(fin.includes("html,body{background:#0b1020}"),
          "guard paints document in deck colour, no white flash");
        const oldGuard = dark.replace("</head>",
          "<style data-ps-guard>.slide{overflow:hidden}</style></head>");
        assert.ok(PS.finalizeScratchHtml(oldGuard)
          .includes("html,body{background:#0b1020}"),
          "old deck guard upgraded on display");
        const css = fs.readFileSync(path.join(root, "css/app.css"), "utf8");
        assert.ok(!/\.scratch-frame\{[^}]*background:#fff/.test(css),
          "scratch frame is not white");
        const presenterSrc2 = fs.readFileSync(
          path.join(root, "js/presenter.js"), "utf8");
        assert.ok(presenterSrc2.includes("htmlDeckRef === deck") &&
          presenterSrc2.includes("only rescale"),
          "presenter resize/fullscreen rescales, never rebuilds deck");
        assert.ok(presenterSrc2.includes("enteredFullscreen") &&
          presenterSrc2.includes("One Escape goes straight back"),
          "one Escape from fullscreen returns to the editor");
        const editorSrc = fs.readFileSync(
          path.join(root, "js/editor.js"), "utf8");
        assert.ok(editorSrc.includes("scratchDeckBackground"),
          "editor stage frame uses deck background");
        const prompt = PS.buildScratchPrompt(
          { request: "מנוע", slideCount: 8 });
        assert.ok(prompt.includes("יחידה אחת, שלב אחד") &&
          prompt.includes("מעבר אוטומטי בלי קלט"),
          "prompt: picture+caption one step, no auto-advance");
      }
      console.log("✓ חשיפה דטרמיניסטית: תמונה וטקסט יחד, אותו סדר " +
        "בכל הרצה, בלי מעבר אוטומטי ובלי לחיצות ריקות");
    }
    /* presenter parent also routes wheel/space/arrows via go() */
    const presenterSrc = fs.readFileSync(
      path.join(root, "js/presenter.js"), "utf8");
    assert.ok(presenterSrc.includes('addEventListener("wheel"') &&
      presenterSrc.includes('"ps-next"'),
      "presenter wheel routes through the step mechanism");
    console.log("✓ שקף מלא בסוף החשיפה, לא ריק בפתיחה, וכל הניווט עובר בשלבים");
  }

  console.log("All scratch mock tests passed.");
})().catch((err) => { console.error(err); process.exit(1); });
