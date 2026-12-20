"use strict";
/* New-deck screen, settings, sources, style library, side editor
   tools and offline export. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
const context = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, Promise,
  AbortController, Blob, TextDecoder, TextEncoder, DecompressionStream,
  Response, FileReader: class {},
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  document: { getElementById: () => null, querySelectorAll: () => [],
    createElement: () => ({}) },
  fetch: async () => { throw new Error("offline"); }
};
context.window = context; context.globalThis = context;
vm.createContext(context);
for (const file of ["js/themes.js", "js/model.js", "js/generator.js",
  "js/style-guide.js", "js/visual-story.js", "js/free-style.js",
  "js/self-review.js", "js/free-illustrations.js", "js/sources.js",
  "js/style-library.js", "js/scratch.js", "js/media.js", "js/ai.js",
  "js/exporter.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context,
    { filename: file });
}
const PS = context.PS;
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");

(async () => {
  /* technical settings out of the new-deck screen */
  const gen = index.slice(index.indexOf('id="generatorModal"'),
    index.indexOf('id="settingsModal"'));
  for (const tech of ["aiApiKey", "cloudflareToken", "aiPlanner",
                      "aiProvider", "aiVisualMode", "buildScratchBtn",
                      "codexModelSelect", "codexEffortSelect"])
    assert(!gen.includes('id="' + tech + '"'), tech + " leaked into new deck");
  const settings = index.slice(index.indexOf('id="settingsModal"'),
    index.indexOf('id="iconModal"'));
  for (const tech of ["aiApiKey", "cloudflareToken", "aiPlanner", "aiProvider",
                      "codexModelSelect", "codexModelCustom",
                      "codexEffortSelect"])
    assert(settings.includes('id="' + tech + '"'), tech + " missing in settings");
  assert(index.includes('id="settingsBtn"'));
  /* audience, sources, style choice on the new-deck screen */
  for (const id of ["audienceChips", "sourceDrop", "sourcePickBtn",
                    "sourceFiles", "sourceOnlyBtn",
                    "sourceBeyondBtn", "styleFreeBtn", "styleLibraryBtn",
                    "styleGuidance", "styleLibraryGrid"])
    assert(gen.includes('id="' + id + '"'), id + " missing");
  /* Regression: the upload button did nothing for the user twice.
     First it had no listeners; then the fixed JS apparently never
     reached his browser (stale cache / Pages deploy lag). Opening
     the picker is therefore native label activation, independent
     of JS, the input is not display:none, and a watchdog reloads
     once with a cache-busting URL if app.js is stale. */
  const uploadJs = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
  assert(/<label id="sourceDrop"[^>]*for="sourceFiles"/.test(index),
    "drop area is a native label for the file input");
  assert(!/<input type="file" id="sourceFiles"[^>]*class="hidden"/.test(index) &&
    /id="sourceFiles"[^>]*class="visually-hidden-file"/.test(index),
    "file input is visually hidden, not display:none");
  assert(/__psSourceUploadWired/.test(uploadJs) &&
    /__psSourceUploadWired/.test(index) &&
    /ps-fresh-reload/.test(index),
    "stale-JS watchdog compares the wired flag");
  assert(/input\.addEventListener\("change"/.test(uploadJs) &&
    /addSourceFiles\(input\.files\)/.test(uploadJs) &&
    /input\.value = ""/.test(uploadJs),
    "picked files are queued and the input resets");
  assert(/drop\.addEventListener\("drop"/.test(uploadJs) &&
    /addSourceFiles\(files\)/.test(uploadJs) &&
    /drop\.addEventListener\("dragover"|"dragenter", "dragover"/.test(uploadJs),
    "drop area accepts dragged files");
  assert(/drop\.addEventListener\("keydown"/.test(uploadJs),
    "drop area is keyboard reachable");
  /* side tool rail with AI image, video, audio, layers */
  for (const id of ["toolRail", "railAiImageBtn", "railVideoBtn",
                    "railAudioBtn", "railLayersBtn", "railAiEditBtn"])
    assert(index.includes('id="' + id + '"'), id + " missing");

  /* style bank: classics and specials, direction not template */
  const ids = PS.STYLE_LIBRARY.map((s) => s.id);
  for (const id of ["classic", "toy-figures", "watercolor", "origami",
                    "whiteboard", "plasticine", "bricks", "paper",
                    "realistic", "cinematic", "editorial", "lab"])
    assert(ids.includes(id), "style missing: " + id);
  const wb = PS.styleDirectionLines({ libraryStyleId: "whiteboard" }).join("\n");
  assert(/לוח מחיק חי/.test(wb) && /לא תבנית/.test(wb) &&
    /stroke by stroke/.test(wb));
  /* style from the start, as part of the plot: palette, material,
     illustration-to-words ratio and the general instruction */
  for (const style of PS.STYLE_LIBRARY)
    assert(style.palette && style.material && style.illustrationRatio &&
      style.general, "style fields missing: " + style.id);
  assert(/פלטת צבעים/.test(wb) && /חומר ומדיום/.test(wb) &&
    /כמות איורים מול מילים/.test(wb) && /הכול לוח/.test(wb) &&
    /חלק מהעלילה/.test(wb), "whiteboard: everything is board, from the start");
  const wbStage1 = PS.buildStagePrompt("material",
    { request: "הצג מאמר", slideCount: 15, libraryStyleId: "whiteboard" }, {});
  assert(/הכול לוח/.test(wbStage1),
    "style library enters the brief from stage 1");
  /* AI guide distilled, injected by part, visual half included */
  const guideFull = PS.styleGuidePrompt();
  assert(/כרטיסים עם אייקון/.test(guideFull) &&
    /pill/.test(guideFull) && /גרדיאנט סגול/.test(guideFull) &&
    /האם בחרתי בזה, או שזה הגיע עם התבנית/.test(guideFull),
    "distilled AI guide carries presentation tells");
  assert(guideFull.length < 4200,
    "guide stays compact, no slowdown: " + guideFull.length);
  assert(/ניסוח/.test(PS.styleGuidePrompt({ part: "wording" })) &&
    !/כרטיסים עם אייקון/.test(PS.styleGuidePrompt({ part: "wording" })),
    "wording half only where wording is decided");
  assert(/כרטיסים עם אייקון/.test(PS.styleGuidePrompt({ part: "visual" })),
    "visual half for design thinking");
  /* stage controls: slide map + coverage ledger */
  const map9 = Array.from({ length: 9 }, (_, i) =>
    "שקף " + (i + 1) + "/15: רעיון").join("\n");
  assert.strictEqual(PS.stageSlideMap(map9, 15).complete, false);
  assert.strictEqual(JSON.stringify(PS.stageSlideMap(map9, 15).missing),
    "[10,11,12,13,14,15]", "9-row plan for 15 is caught between stages");
  const ledgerSrc = [{ name: "paper.pdf", text:
    "Abstract\nBackground text here.\nMethods\nCohort text.\n" +
    "Results\nEffect text.\nDiscussion\nInterpretation.\n" +
    "Limitations\nBias text.\nConclusions by domain\nDomain text." }];
  const ledger = PS.sourceCoverageItems(ledgerSrc);
  assert(ledger.length >= 5 && ledger[0].id === "C1",
    "coverage ledger from source headings: " + JSON.stringify(ledger));
  assert.strictEqual(
    PS.missingCoverageIds("רק [C1] כאן", ledgerSrc).length,
    ledger.length - 1, "unaccounted coverage items are named");
  /* opening/closing/motion/AI-tells review */
  const flatDeck = "<html><head><style>" +
    ".slide{font-family:Inter}.pill{border-radius:999px}" +
    ".card{border-left:4px solid #6366f1;background:linear-gradient(90deg,#6366f1,#8b5cf6)}" +
    "</style></head><body>" + Array.from({ length: 8 }, (_, i) =>
    '<section class="slide" data-slide><span class="pill">תגית</span>' +
    "<h1>" + (i === 7 ? "תודה" : "כותרת " + (i + 1)) + "</h1>" +
    (i === 0 ? "<p>" + "מלל פתיחה ארוך מאוד ".repeat(20) + "</p>" : "") +
    '<p style="font-size:22px">תוכן גלוי וברור לקהל על הנושא.</p>' +
    '<aside class="notes">הערות</aside></section>').join("") +
    "</body></html>";
  const flatCodes = PS.reviewScratchHtml(flatDeck, 8, {})
    .issues.map((i) => i.code);
  for (const code of ["opening-prose", "closing-generic", "no-motion", "ai-tells"])
    assert(flatCodes.includes(code),
      "review catches " + code + ": " + flatCodes.join(","));
  /* no technical build report over the editor deck */
  const appSrc = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
  assert(!/PS\.toast\("המצגת נבנתה/.test(appSrc) &&
    /deck\.buildReport/.test(appSrc),
    "build report never toasts over the slides");
  assert(index.includes('id="completeSlidesBtn"') &&
    index.indexOf('id="completeSlidesBtn"') < index.indexOf('id="stageWrap"'),
    "completion button lives in the toolbar, not over the slide");
  const guidance = PS.styleDirectionLines({ styleGuidance: "ריאליסטי" }).join("\n");
  assert(/ריאליסטי/.test(guidance) && /שולטת/.test(guidance));
  const none = PS.styleDirectionLines({}).join("\n");
  assert(/בחר בעצמך/.test(none));

  /* sources: text file, scope rules, media placeholder */
  const txt = { name: "מאמר.txt", type: "text/plain",
    text: async () => "הלב מזרים דם. ".repeat(30) };
  const src = await PS.extractSourceText(txt);
  assert(src.text.includes("הלב מזרים"));
  const only = PS.sourcesPromptLines([src], "only").join("\n");
  assert(/רק מתוך המקורות/.test(only) && /מאמר\.txt/.test(only));
  const beyond = PS.sourcesPromptLines([src], "beyond").join("\n");
  assert(/להרחיב מעבר/.test(beyond));
  global.FileReader = class {
    readAsDataURL() { this.result = "data:video/mp4;base64,AAAA"; this.onload(); }
  };
  context.FileReader = global.FileReader;
  const vid = await PS.extractSourceText(
    { name: "clip.mp4", type: "video/mp4", size: 1000 });
  assert(vid.kind === "video" && vid.mediaDataUri.startsWith("data:video"));
  assert(/data-source-media="clip\.mp4"/.test(vid.text));

  /* prompt carries audience, style and sources */
  const prompt = PS.buildScratchPrompt({
    request: "איך הלב עובד", slideCount: 8,
    audience: "סטודנטים לרפואה", libraryStyleId: "whiteboard",
    sources: [src], sourceScope: "only" });
  assert(/סטודנטים לרפואה/.test(prompt));
  assert(/לוח מחיק חי/.test(prompt));
  assert(/רק מתוך המקורות/.test(prompt));
  assert(!/Google Fonts/.test(prompt), "offline: no external fonts");

  /* Regression, article deck: user asked for 15, got 4. Root
     causes: the exact gate enforced the numeric field even when
     the request itself said 15, the counter counted nested and
     template slides the presenter never reaches, the count and
     article structure sat after the whole source text, and
     completion asked for all missing slides in one fragment
     with no article roles and no source text. */
  assert.strictEqual(PS.resolveSlideCount("מצגת של 15 שקופיות על המאמר", 4), 15,
    "explicit request count beats a stale field");
  assert.strictEqual(PS.resolveSlideCount("חמש עשרה שקופיות על המאמר", 4), 15);
  assert.strictEqual(PS.resolveSlideCount("מצגת על המאמר", 15), 15);
  assert.strictEqual(PS.resolveSlideCount("מאמר בן 15 עמודים", 8), 8,
    "pages are not slides");
  const article = { name: "dup-article.pdf", chars: 9000,
    text: "Abstract. Background and objective. Methods: cohort of 171 " +
      "patients, duration of untreated psychosis. Results: shorter DUP " +
      "associated with better outcome at 20 years. Discussion and " +
      "limitations. doi: 10.1000/dup. Journal of Psychiatry." };
  const articlePrompt = PS.buildScratchPrompt({
    request: "מצגת של 15 שקופיות על המאמר", slideCount: 4,
    sources: [article], sourceScope: "only" });
  assert(articlePrompt.includes("בדיוק 15 שקופיות"),
    "prompt enforces the requested 15, not the stale field");
  assert(articlePrompt.indexOf("בדיוק 15 שקופיות") <
    articlePrompt.indexOf("dup-article.pdf"),
    "exact count comes before the source text");
  for (const role of ["שאלת המחקר", "עיצוב המחקר", "תוצאה ראשונית",
                      "מגבלות והטיות", "משמעות מעשית"])
    assert(articlePrompt.includes(role), "article role missing: " + role);
  assert.strictEqual(PS.articleSlideRoles(15).length, 15);
  /* nested/template slides are not reachable slides */
  const nested = "<html><body>" +
    Array.from({ length: 4 }, (_, i) =>
      '<section class="slide" data-slide><h1>פרק ' + (i + 1) + "</h1>" +
      '<section class="slide" data-slide><h2>מקונן</h2></section>' +
      '<section class="slide" data-slide><h2>מקונן</h2></section>' +
      "</section>").join("") +
    "<template>" +
    '<section class="slide" data-slide><h1>תבנית</h1></section>'.repeat(3) +
    "</template></body></html>";
  assert.strictEqual(PS.countScratchSlides(nested), 4,
    "only top-level slides count");
  assert.strictEqual(PS.scratchSlideInfo(nested).length, 4);
  /* full build: model returns the nested 4, completion chunks
     4+4+3 with article roles and source digest, deck lands on 15 */
  {
    const prompts = [];
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return { ok: true, status: 200,
        json: async () => ({ ok: true, version: 10,
          service: "presentation-studio-companion",
          capabilities: { illustrate: true, plan: true, buildHtml: true,
            fragmentEdit: true, stagedBuild: true, codexModel: true,
            cloudflareProxy: true },
          codex: { found: true, loggedIn: true, ready: true,
            planningReady: true, message: "מוכן" } }) };
      if (u.endsWith("/stage")) {
        const stageBody = JSON.parse(options.body);
        assert.strictEqual(stageBody.model, "gpt-6.3-astra");
        assert.strictEqual(stageBody.effort, "high");
        const p = stageBody.prompt;
        const m = p.match(/כתוב עכשיו בדיוק (\d+) שקופיות תוכן נוספות/);
        if (m) {
          prompts.push(p);
          const n = parseInt(m[1], 10);
          const frag = Array.from({ length: n }, (_, i) =>
            '<section class="slide" data-slide><h1>השלמה ' + prompts.length +
            "-" + (i + 1) + '</h1><p style="font-size:22px">תוכן מהמאמר.</p>' +
            '<aside class="notes">הערות. <cite class="source-cite" ' +
            'data-source-ref="S1">מקור: [S1]</cite></aside></section>').join("\n");
          return { ok: true, status: 200, json: async () => ({
            ok: true, provider: "codex", text: frag }) };
        }
        const coverage = [...new Set(p.match(/\[C\d+\]/g) || [])];
        const map = Array.from({ length: 15 }, (_, i) =>
          "שקף " + (i + 1) + "/15: " +
          (i === 0 ? "פתיחה דלילה" : i === 14 ? "סיום מוגדר"
            : "טיעון, ראיה והנפשה דידקטית") +
          (i === 1 && coverage.length ? " " + coverage.join(" ") : "")
        ).join("\n");
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          text: "תוצר שלב חשיבה מפורט על המאמר, המסקנות לפי תחום, העלילה והעיצוב, עם ראיות, מספרים, רצף שקפים והנפשות שמסבירות את התוצאות.\n" +
            map + (coverage.length ? "\nכיסוי: " + coverage.join(" ") : "") }) };
      }
      if (u.endsWith("/build-html")) {
        const p = JSON.parse(options.body).prompt;
        prompts.push(p);
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex", html:
            "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head><title>מאמר</title>" +
            "<style>.slide{width:1280px;height:720px}</style></head><body>" +
            nested.slice(nested.indexOf("<section"), nested.indexOf("</template>") + 11) +
            "<script>window.__PS_GOTO__=function(){};</script></body></html>" }) };
      }
      throw new Error("unexpected fetch " + u);
    };
    const built = await PS.aiBuildDeck({
      planner: "codex", provider: "gemini", apiKey: "",
      request: "מצגת של 15 שקופיות על המאמר", slideCount: 4,
      sources: [article], sourceScope: "only",
      visualMode: "none", selfReview: false,
      retryDelays: [1, 1, 1], onStatus: () => {} });
    assert.strictEqual(built.slides.length, 15,
      "asked 15, got 15 top-level slides");
    assert.strictEqual(PS.countScratchSlides(built.html), 15);
    assert.strictEqual(built.requestedSlideCount, 15);
    assert.strictEqual(prompts.length, 4,
      "one final design + three completion chunks, got " + prompts.length);
    assert.ok(prompts[0].includes("שלב 4 מתוך 4") &&
      prompts[0].includes("מסקנות לפי תחום"),
      "article design stage receives staged thinking");
    assert(/שקופיות 4 עד 7 מתוך 15/.test(prompts[1]) &&
      /תקציר המקור/.test(prompts[1]) && /171/.test(prompts[1]),
      "completion chunk carries position, roles and source text");
    context.fetch = async () => { throw new Error("offline"); };
  }
  /* article review: missing argument parts and top-heavy layout */
  const thinArticle = "<html><body>" + Array.from({ length: 6 }, (_, i) =>
    '<section class="slide" data-slide><h1>שקופית ' + (i + 1) + "</h1>" +
    '<div style="position:absolute;top:60px">טקסט</div>' +
    '<div style="position:absolute;top:140px">עוד טקסט ארוך למדי כאן עם הסבר מלא על התוצאה</div>' +
    '<div style="position:absolute;top:220px">ועוד שורה של תוכן שמסבירה את המשמעות לקהל</div>' +
    '<aside class="notes">הערות</aside></section>').join("") +
    "</body></html>";
  const thinReview = PS.reviewScratchHtml(thinArticle, 6,
    { request: "מצגת על המאמר", sources: [article], sourceScope: "only" });
  assert(thinReview.issues.some((i) => i.code === "article-structure"),
    "missing methods/results/limitations flagged");
  assert(thinReview.issues.some((i) => i.code === "top-heavy-composition"),
    "top-heavy empty-bottom composition flagged");

  /* Regression: article deck missed the point of the paper, its
     conclusions divided by domain, and revealed everything in
     clicks so slides opened nearly empty. Root causes: a generic
     IMRaD role map with no domain block, head-only source
     truncation that amputated the discussion/conclusions, and a
     blanket staged-reveal instruction. */
  {
    const longArticleText =
      "Abstract. Objective and methods. " + "Background detail. ".repeat(2600) +
      "\nDiscussion\n" + "Interpretation detail. ".repeat(500) +
      "\nConclusions by domain\n" +
      "Domain A conclusion: alpha improves outcome. " +
      "Domain B conclusion: beta has no benefit. " +
      "Domain C conclusion: gamma needs caution. " +
      "Recommendations by domain follow.";
    const excerpt = PS.sourceCoreExcerpt(longArticleText, 30000);
    assert(excerpt.length <= 30000);
    assert(excerpt.includes("Conclusions by domain") &&
      excerpt.includes("Domain B conclusion"),
      "core excerpt keeps domain conclusions from the end");
    assert(excerpt.includes("[לב המקור"), "core excerpt is marked");
    const domainArticle = { name: "domains.pdf", chars: 30000,
      text: excerpt };
    const domainPrompt = PS.buildScratchPrompt({
      request: "מצגת של 15 שקופיות על המאמר", slideCount: 15,
      sources: [domainArticle], sourceScope: "only" });
    for (const phrase of ["לב המאמר קודם למפה",
                          "מפת המסקנות לפי תחום",
                          "מסקנות לפי תחום א",
                          "סינתזה בין התחומים",
                          "המלצות לפי תחום",
                          "כל שקף נפתח קריא ובעיקרו שלם",
                          "שקף פתיחה מוגדר",
                          "לא חושפים בלחיצות"])
      assert(domainPrompt.includes(phrase), "prompt missing: " + phrase);
    assert.strictEqual(PS.articleSlideRoles(15).filter((r) =>
      /תחום/.test(r)).length >= 7, true,
      "domain conclusions are the central block");
    /* deck with IMRaD headings but no domain conclusions */
    const genericDeck = "<html><body>" + [
      "שאלת המחקר והאם הטיפול עובד", "שיטה ואוכלוסייה ומשתתפים",
      "תוצאות ותוצאה ראשונית ומרווח סמך", "דיון ופרשנות וסיבתיות",
      "מגבלות והטיות", "משמעות ומסר אחד", "סיכום כללי", "שאלות"
    ].map((h, i) =>
      '<section class="slide" data-slide><h1>' + h + "</h1>" +
      '<p style="font-size:22px">תוכן מלא וגלוי מהפתיחה על ' + h +
      ' עם הסבר ברור לקהל.</p><aside class="notes">הערות ' +
      '<cite data-source-ref="S1">מקור</cite></aside></section>').join("") +
      "</body></html>";
    const genericReview = PS.reviewScratchHtml(genericDeck, 8,
      { request: "מצגת על המאמר", sources: [domainArticle],
        sourceScope: "only" });
    assert(genericReview.issues.some((i) =>
      i.code === "article-domain-conclusions"),
      "missing domain conclusions flagged: " +
      JSON.stringify(genericReview.issues));
    /* excessive reveal: title only at open, content in clicks */
    const clickyDeck = "<html><body>" + Array.from({ length: 6 }, (_, i) =>
      '<section class="slide" data-slide><h1>כותרת ' + (i + 1) + "</h1>" +
      Array.from({ length: 4 }, (_, j) =>
        '<div class="step" data-step="' + (j + 1) +
        '"><p style="font-size:22px">נקודה ארוכה מספר ' + (j + 1) +
        ' עם הרבה תוכן שמחכה ללחיצה במקום להיות גלוי מהפתיחה לקהל.</p></div>'
      ).join("") +
      '<aside class="notes">הערות</aside></section>').join("") +
      "</body></html>";
    const clickyReview = PS.reviewScratchHtml(clickyDeck, 6, {});
    assert(clickyReview.issues.some((i) =>
      i.code === "excessive-reveal" ||
      i.code === "excessive-reveal-deck"),
      "empty-opening clicky deck flagged: " +
      JSON.stringify(clickyReview.issues));
    const openDeck = "<html><body>" + Array.from({ length: 6 }, (_, i) =>
      '<section class="slide" data-slide><h1>כותרת ' + (i + 1) + "</h1>" +
      '<p style="font-size:22px">כל התוכן המרכזי גלוי מהפתיחה, ' +
      'הקהל רואה את השלם ומשווה בין החלקים בלי לחיצות מיותרות.</p>' +
      '<aside class="notes">הערות</aside></section>').join("") +
      "</body></html>";
    assert(!PS.reviewScratchHtml(openDeck, 6, {}).issues.some((i) =>
      /excessive-reveal/.test(i.code)),
      "complete-opening deck is not flagged for reveal");
  }

  /* insert element/media into a from-scratch slide */
  const deck = "<html><head></head><body>" +
    '<section class="slide" data-slide><h1>א</h1><aside class="notes">n</aside></section>' +
    '<section class="slide" data-slide><h1>ב</h1></section></body></html>';
  const inserted = PS.insertIntoScratchSlide(deck, 0,
    '<video controls src="data:video/mp4;base64,AAAA"></video>');
  assert(inserted.indexOf("<video") < inserted.indexOf("aside"));
  assert(PS.countScratchSlides(inserted) === 2);

  /* offline export: no external references survive */
  const dirty = '<html><head><link href="https://fonts.googleapis.com/css2?family=Heebo">' +
    "<style>@import url(https://x.example/a.css);.a{background:url(https://x.example/b.png);font-family:Heebo}</style></head>" +
    '<body><section class="slide"><img src="https://upload.wikimedia.org/x.jpg" alt="לב">' +
    '<img src="data:image/png;base64,AAAA" alt="מקומי"></section></body></html>';
  const offline = await PS.makeOfflineHtml(dirty);
  assert(!/https?:\/\//.test(offline), "external URL survived: " + offline);
  assert(!/<link/.test(offline));
  assert(/data:image\/png/.test(offline), "embedded image kept");
  assert(/לב/.test(offline), "unreachable image became labelled placeholder");
  assert(/Segoe UI/.test(offline), "system font fallback added");

  /* source reliability: assessment, citation rules, anchor audit */
  const journal = { name: "glaucoma-guideline.pdf", chars: 5000,
    text: "Abstract. Methods and results. ESC guideline 2024, " +
      "doi: 10.1000/xyz, PMID 12345, et al. References." };
  const blog = { name: "my-blog.txt", chars: 800,
    text: "בלוג אישי, לדעתי זה עובד, ראיתי בפייסבוק, קנו עכשיו." };
  assert.strictEqual(PS.assessSourceReliability(journal).level, "high");
  assert.strictEqual(PS.assessSourceReliability(blog).level, "low");
  const relLines = PS.sourcesPromptLines([journal, blog], "only").join("\n");
  assert(/\[S1\]/.test(relLines) && /\[S2\]/.test(relLines));
  assert(/מקור חזק/.test(relLines) && /מקור חלש/.test(relLines));
  assert(/data-source-ref/.test(relLines) && /ללא עוגן מקור/.test(relLines));
  assert(/אל תמציא/.test(relLines) && /רק ממקורות אמינים/.test(relLines));
  assert(/המצגת עצמה נקייה/.test(relLines) &&
    /רק בהערות הדובר/.test(relLines) &&
    !/ציטוט מקור גלוי/.test(relLines),
    "citations live in speaker notes only");
  const noSrc = PS.reliabilityPromptLines([], "beyond").join("\n");
  assert(/לא הועלו מקורות/.test(noSrc) && /אל תמציא ציטוט/.test(noSrc));
  assert(/בהערות הדובר בלבד/.test(noSrc));

  /* slide 1: anchor correctly in notes. Slide 2: bare claim.
     Slide 3: invented citation in notes. Slide 4: a real citation
     wrongly visible on the slide, which must not count as an
     anchor and must be moved into the notes. */
  const deckHtml = "<html><body>" +
    '<section class="slide" data-slide><h1>אנטומיה של העין</h1>' +
    "<p>הקרנית בעובי 0.5 מ״מ במרכז.</p>" +
    '<aside class="notes">הסבר. <cite class="source-cite" ' +
    'data-source-ref="S1">מקור: [S1] guideline, עובי הקרנית</cite></aside></section>' +
    '<section class="slide" data-slide><h1>מספרים</h1>' +
    "<p>70% מהחולים משתפרים תוך 3 ימים. מחקרים מראים שזה עובד.</p>" +
    '<aside class="notes">n</aside></section>' +
    '<section class="slide" data-slide><h1>ציטוט מומצא</h1>' +
    "<p>המינון 10 מ״ג ליום.</p>" +
    '<aside class="notes"><cite class="source-cite" ' +
    'data-source-ref="S9">מקור: בדוי</cite></aside></section>' +
    '<section class="slide" data-slide><h1>ציטוט גלוי</h1>' +
    '<p data-source-ref="S1">70% מהמדידות תקינות תוך 3 ימים.</p>' +
    '<cite class="source-cite" data-source-ref="S1">מקור: guideline</cite>' +
    '<div class="ps-unanchored" data-ps-unanchored="1">⚠ טענה ללא עוגן מקור, לבדיקה</div>' +
    '<aside class="notes">הסבר בלבד</aside></section>' +
    "</body></html>";
  const audit = PS.auditSourceAnchors(deckHtml, [journal], "only");
  assert.strictEqual(audit.citedSlides, 1,
    "only the notes citation on slide 1 anchors");
  assert.strictEqual(audit.unanchored.length, 3,
    "bare, invented-cite and visible-cite claims are all unanchored");
  assert.strictEqual(
    audit.unanchored.map((u) => u.slideIndex).join(","), "1,2,3");
  assert.strictEqual(audit.invalidRefs.length, 1);
  assert.strictEqual(audit.visibleMarks.length, 1);
  assert.strictEqual(audit.visibleMarks[0].slideIndex, 3);
  assert(audit.issues.some((i) => i.code === "unanchored-claim"));
  assert(audit.issues.some((i) => i.code === "invented-citation"));
  assert(audit.issues.some((i) => i.code === "visible-source-mark"));
  const marked = PS.markUnanchoredClaims(deckHtml, [journal], "only");
  assert.strictEqual(marked.marked, 2,
    "bare and invented claims warned in notes; visible cite moved");
  assert(marked.moved >= 2, "visible cite and badge moved to notes");
  const visiblePart = marked.html.replace(
    /<aside\b[^>]*class=["'][^"']*notes[^"']*["'][\s\S]*?<\/aside>/gi, " ");
  assert(!/source-cite|data-source-ref|data-ps-unanchored|מקור:|טענה ללא עוגן/.test(visiblePart),
    "visible slides are clean: " + visiblePart);
  assert(/data-ps-unanchored/.test(marked.html));
  assert(/טענה ללא עוגן מקור/.test(marked.html));
  assert(/<aside class="notes">[\s\S]*data-source-ref="S1"/.test(marked.html),
    "moved citation preserved in notes");
  const marked2 = PS.markUnanchoredClaims(marked.html, [journal], "only");
  assert.strictEqual(marked2.marked, 0, "marking is idempotent");
  assert.strictEqual(marked2.moved, 0, "cleaning is idempotent");
  /* finalize cleans an older deck the same way */
  const finalized = PS.finalizeScratchHtml(deckHtml);
  const finVisible = finalized.replace(
    /<aside\b[^>]*class=["'][^"']*notes[^"']*["'][\s\S]*?<\/aside>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ");
  assert(!/source-cite|data-ps-unanchored|מקור:/.test(finVisible),
    "finalize leaves visible slides clean");
  /* reliability is reported in the summary, not on the slide */
  const summary = PS.reliabilitySummary(marked.audit, [journal],
    marked.moved, marked.marked);
  assert(/בקרת אמינות/.test(summary) && /הערות הדובר בלבד/.test(summary) &&
    /מקור חזק/.test(summary));
  /* structured/template items: source lines move to notes */
  const item = { heading: "לחץ תוך־עיני [S1]",
    bullets: ["הלחץ התקין עד 21 מ״מ כספית [S1]", "מקור: [S1] guideline",
      "מדד אמינות: מקור חזק"],
    notes: "הסבר לדובר" };
  PS.cleanStructuredSourceMarks(item);
  assert(!/\[S1\]|מקור:|אמינות/.test(
    item.heading + " " + item.bullets.join(" ")),
    "structured visible fields clean");
  assert(/מקור: \[S1\]/.test(item.notes), "anchor preserved in notes");
  /* image credit lives in presenter notes, not on the slide */
  const creditSlide = { notes: "הסבר", elements: [
    { type: "image", credit: "Wikimedia Commons · CC BY" },
    { type: "text", role: "credit", text: "Wikimedia Commons · CC BY" }] };
  assert.strictEqual(PS.slideNotesWithCredits(creditSlide),
    "הסבר\nמקור תמונה: Wikimedia Commons · CC BY");
  /* review surfaces the same issues for the repair pass */
  const review = PS.reviewScratchHtml(deckHtml, 4,
    { sources: [journal], sourceScope: "only" });
  assert(review.issues.some((i) => i.code === "unanchored-claim"));
  assert(review.issues.some((i) => i.code === "invented-citation"));
  assert(review.issues.some((i) => i.code === "visible-source-mark"));

  /* topic focus + reliability in the build prompt, with and
     without uploaded sources */
  const focusPrompt = PS.buildScratchPrompt({
    request: "אנטומיה של העין", slideCount: 8 });
  assert(/מיקוד תוכן/.test(focusPrompt) &&
    /אנטומיה של העין/.test(focusPrompt) &&
    /לא בורחת למחלות/.test(focusPrompt));
  assert(/אמינות, דיוק וציטוט מקורות/.test(focusPrompt));
  assert(/המצגת עצמה נקייה/.test(focusPrompt) &&
    !/ציטוט מקור גלוי/.test(focusPrompt));
  assert(/לא הועלו מקורות/.test(focusPrompt));
  const srcPrompt = PS.buildScratchPrompt({
    request: "אנטומיה של העין", slideCount: 8,
    sources: [journal], sourceScope: "only" });
  assert(/\[S1\]/.test(srcPrompt) && /מיקוד תוכן/.test(srcPrompt));


  /* ---- source extraction must never freeze the page ----
     Regression: uploading an article PDF hung the tab ("page
     unresponsive") because every stream, images included, was
     inflated in parallel and regex-scanned in one synchronous
     pass. Budgeted yielding extraction on the page thread still
     froze on a real article, so extraction now runs in a Web
     Worker: the page only posts the File and receives progress,
     and cancel/timeout/a silence watchdog terminate the worker.
     The in-process fallback stays budgeted, sequential and
     yielding, and stops once enough text is collected. */
  const zlib = require("zlib");
  function pdfFile(name, objects) {
    const parts = [Buffer.from("%PDF-1.5\n", "latin1")];
    objects.forEach((obj, i) => {
      parts.push(Buffer.from((i + 1) + " 0 obj\n", "latin1"));
      if (obj.stream) {
        const data = zlib.deflateSync(Buffer.from(obj.stream, "latin1"));
        parts.push(Buffer.from("<< /Length " + data.length +
          (obj.dict || "") + " /Filter /FlateDecode >>\nstream\n", "latin1"));
        parts.push(data);
        parts.push(Buffer.from("\nendstream\n", "latin1"));
      } else {
        parts.push(Buffer.from(obj.dict || "<< >>", "latin1"));
      }
      parts.push(Buffer.from("\nendobj\n", "latin1"));
    });
    parts.push(Buffer.from("%%EOF", "latin1"));
    const buf = Buffer.concat(parts);
    const blob = new Blob([buf], { type: "application/pdf" });
    return { name, type: "application/pdf", size: buf.length,
      stream: () => blob.stream(),
      slice: (a, b) => blob.slice(a, b),
      arrayBuffer: () => blob.arrayBuffer() };
  }
  /* many heavy image streams + real text streams after them */
  const imgStream = "x".repeat(200000);
  const objects = [];
  for (let i = 0; i < 40; i++)
    objects.push({ dict: " /Type /XObject /Subtype /Image /Width 800 /Height 600",
      stream: imgStream });
  for (let i = 0; i < 30; i++)
    objects.push({ stream:
      "BT (Article finding number " + i + " about the heart) Tj " +
      "[(and) 20 ( more text here)] TJ " +
      "<4865782074657874206c696e65> Tj ET " +
      ("(filler sentence for the article body) Tj ").repeat(200) });
  const bigPdf = pdfFile("article.pdf", objects);
  const progressEvents = [];
  let ticks = 0;
  const ticker = setInterval(() => { ticks++; }, 1);
  const pdfSrc = await PS.extractSourceText(bigPdf, {
    onProgress: (p) => progressEvents.push(p) });
  clearInterval(ticker);
  assert(pdfSrc.text.includes("Article finding number 0"),
    "pdf text extracted past image streams");
  assert(pdfSrc.text.includes("and more text here"), "TJ array extracted");
  assert(pdfSrc.text.includes("Hex text line"), "hex Tj extracted");
  assert(pdfSrc.text.length <= 30000, "source text capped");
  assert(pdfSrc.truncated, "early stop reported as truncated");
  assert(progressEvents.length >= 3, "progress reported during extraction");
  assert(progressEvents.some((p) => p.percent != null && p.percent < 100),
    "intermediate progress percent reported");
  assert.strictEqual(progressEvents[progressEvents.length - 1].percent, 100);
  assert(ticks > 0, "event loop kept turning during extraction (no freeze)");
  /* Long article: domain conclusions after far more than the old
     36k head-only stop must still reach the kept source. */
  const longObjects = [];
  for (let i = 0; i < 12; i++)
    longObjects.push({ stream:
      ("(background filler sentence for the article body) Tj ").repeat(220) });
  longObjects.push({ stream:
    "BT (Conclusions by domain) Tj " +
    "(Domain alpha conclusion improves outcome) Tj " +
    "(Domain beta conclusion has no benefit) Tj ET" });
  const longSrc = await PS.extractSourceText(
    pdfFile("long-domains.pdf", longObjects), {});
  assert(longSrc.text.length <= 30000);
  assert(longSrc.text.includes("Conclusions by domain") &&
    longSrc.text.includes("Domain beta conclusion"),
    "PDF extraction reaches domain conclusions at the end");


  /* cancellation: aborting mid-extraction rejects as AbortError */
  const controller = new AbortController();
  let aborted = false;
  await PS.extractSourceText(pdfFile("article2.pdf", objects), {
    signal: controller.signal,
    onProgress: (p) => {
      if (!aborted && p.phase === "extracting") {
        aborted = true; controller.abort();
      }
    }
  }).then(
    () => { throw new Error("cancelled extraction resolved"); },
    (err) => assert.strictEqual(err.name, "AbortError",
      "cancel rejects with AbortError, got " + err));
  assert(aborted, "abort happened during extraction");

  /* oversized pdf rejected up front instead of grinding */
  await PS.extractSourceText(
    { name: "huge.pdf", type: "application/pdf", size: 40 * 1024 * 1024 })
    .then(
      () => { throw new Error("oversized pdf accepted"); },
      (err) => assert(/30MB/.test(err.message)));

  /* docx via central directory, stored entry */
  function storedZip(entries) {
    const locals = [], centrals = [];
    let offset = 0;
    for (const [name, content] of entries) {
      const nameBuf = Buffer.from(name, "utf8");
      const data = Buffer.from(content, "utf8");
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt32LE(data.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      locals.push(local, nameBuf, data);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
      central.writeUInt32LE(data.length, 20);
      central.writeUInt32LE(data.length, 24);
      central.writeUInt16LE(nameBuf.length, 28);
      central.writeUInt32LE(offset, 42);
      centrals.push(central, nameBuf);
      offset += 30 + nameBuf.length + data.length;
    }
    const centralSize = centrals.reduce((n, b) => n + b.length, 0);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralSize, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, ...centrals, eocd]);
  }
  const docxBuf = storedZip([["word/document.xml",
    '<?xml version="1.0"?><w:document><w:body>' +
    "<w:p><w:r><w:t>כותרת המאמר על הלב</w:t></w:r></w:p>" +
    "<w:p><w:r><w:t>גוף המאמר עם ממצאים חשובים למצגת</w:t></w:r></w:p>" +
    "</w:body></w:document>"]]);
  const docxBlob = new Blob([docxBuf]);
  const docxSrc = await PS.extractSourceText({
    name: "article.docx", size: docxBuf.length,
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    stream: () => docxBlob.stream(), slice: (a, b) => docxBlob.slice(a, b) });
  assert(docxSrc.text.includes("כותרת המאמר"), "docx text extracted");
  assert(docxSrc.text.includes("גוף המאמר"), "docx body extracted");

  /* pathological PDF: a stream full of unmatched "(" used to
     scan to the end of the stream per paren (quadratic freeze) */
  const evilPdf = pdfFile("evil.pdf", [{ stream:
    "(Valid article text about the heart and the vessels) Tj " +
    "(".repeat(300000) }]);
  const evilStart = Date.now();
  const evilSrc = await PS.extractSourceText(evilPdf);
  assert(evilSrc.text.includes("Valid article text"),
    "text before pathological parens extracted");
  assert(Date.now() - evilStart < 5000,
    "pathological parens stay bounded, took " +
    (Date.now() - evilStart) + "ms");

  /* extraction in a Web Worker: the serialised worker code runs
     standalone (no page globals), progress flows back, and the
     worker is terminated when done */
  const sourcesJs = fs.readFileSync(path.join(root, "js/sources.js"), "utf8");
  assert(!/FileReader/.test(sourcesJs),
    "no FileReader: media extraction works inside a worker");
  assert(/new Worker\(/.test(sourcesJs) &&
    /worker\.terminate\(\)/.test(sourcesJs) &&
    /source-worker-stuck/.test(sourcesJs),
    "worker with terminate + silence watchdog");
  const workerCode = PS.sourceWorkerCode();
  assert(/self\.onmessage/.test(workerCode),
    "serialised worker code carries its own bootstrap");
  let lastWorker = null;
  context.URL = URL;
  context.Worker = class {
    constructor(url) {
      this.url = url; this.terminated = false; lastWorker = this;
      const self = { postMessage: (msg) => {
        if (this.onmessage) this.onmessage({ data: msg }); } };
      this.self = self;
      const wctx = { console, setTimeout, clearTimeout, Promise, Blob,
        TextDecoder, TextEncoder, DecompressionStream, self };
      wctx.globalThis = wctx;
      vm.createContext(wctx);
      vm.runInContext(workerCode, wctx, { filename: "source-worker.js" });
    }
    postMessage(data) { this.self.onmessage({ data }); }
    terminate() { this.terminated = true; }
  };
  const workerFile = new File(
    ["הלב מזרים דם בכל פעימה ופעימה. ".repeat(40)],
    "מאמר.txt", { type: "text/plain" });
  assert(PS.sourceExtractionUsesWorker(workerFile),
    "real File is extracted in the worker");
  const wProgress = [];
  const wSrc = await PS.extractSourceText(workerFile,
    { onProgress: (p) => wProgress.push(p) });
  assert(wSrc.text.includes("הלב מזרים"), "worker extracted text source");
  assert(wProgress.length >= 2, "worker reported progress");
  assert(lastWorker.terminated, "worker terminated after result");
  const wPdf = await PS.extractSourceText(new File(
    [await bigPdf.arrayBuffer()], "article.pdf",
    { type: "application/pdf" }));
  assert(wPdf.text.includes("Article finding number 0"),
    "worker extracted the heavy article PDF");
  assert(lastWorker.terminated, "pdf worker terminated after result");
  /* media through the worker too (no FileReader there) */
  const wVid = await PS.extractSourceText(new File(
    [new Uint8Array([0, 1, 2, 3, 250, 251])], "clip.mp4",
    { type: "video/mp4" }));
  assert(wVid.kind === "video" &&
    wVid.mediaDataUri.startsWith("data:video/mp4;base64,"),
    "worker embedded media as data URI");

  /* a worker that never answers cannot freeze the page: cancel
     terminates it and rejects as AbortError */
  context.Worker = class {
    constructor() { this.terminated = false; lastWorker = this; }
    postMessage() { /* stuck inside the file, never replies */ }
    terminate() { this.terminated = true; }
  };
  const c2 = new AbortController();
  const pendingExtract = PS.extractSourceText(workerFile,
    { signal: c2.signal });
  setTimeout(() => c2.abort(), 10);
  await pendingExtract.then(
    () => { throw new Error("stuck worker extraction resolved"); },
    (err) => assert.strictEqual(err.name, "AbortError",
      "cancel of stuck worker rejects with AbortError"));
  assert(lastWorker.terminated, "cancel terminates the stuck worker");
  context.Worker = undefined;

  /* UI: pending row with progress + cancel, sequential queue */
  const appJs = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
  assert(/pendingSources/.test(appJs) && /source-progress/.test(appJs),
    "pending source progress row in UI");
  assert(/controller\.abort\(\)/.test(appJs), "cancel button aborts");
  assert(/המקור עדיין נקרא/.test(appJs),
    "build waits for a source still being read");
  const appCss = fs.readFileSync(path.join(root, "css/app.css"), "utf8");
  assert(/\.source-progress-bar/.test(appCss), "progress bar styled");

  console.log("new-deck tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
