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
      (opts.illustration && i === 1
        ? '<img data-illustration="air conditioner copper coil cutaway, no text" alt="סליל נחושת">'
        : "") +
      (opts.tiny && i === 0 ? '<p style="font-size:10px">טקסט זעיר</p>' : "") +
      '<aside class="notes">הערות דובר לשקופית ' + (i + 1) + ", שני משפטים.</aside>" +
      "</section>");
  }
  return "<!DOCTYPE html><html lang=\"he\" dir=\"rtl\"><head><meta charset=\"UTF-8\">" +
    "<title>איך מזגן עובד</title><style>.slide{width:1280px;height:720px}" +
    ".label{font-size:18px}</style></head><body>" + slides.join("\n") +
    "<script>var i=0;window.__PS_GOTO__=function(n){i=n;};" +
    "document.addEventListener('keydown',function(){});<\/script></body></html>";
}
function healthV3() {
  return { ok: true, status: 200, json: async () => ({
    ok: true, service: "presentation-studio-companion", version: 3,
    capabilities: { illustrate: true, plan: true, buildHtml: true, cloudflareProxy: true },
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
  assert.ok(prompt.includes("אותיות ענק"), "no ghost letters");
  assert.ok(prompt.includes("__PS_GOTO__"), "presenter contract");
  assert.ok(prompt.includes("data-illustration"), "illustration placeholders");
  assert.strictEqual(PS.normalizeBuildMode(undefined), "scratch", "default scratch");
  assert.strictEqual(PS.normalizeBuildMode("template"), "template");
  console.log("✓ פרומפט מאפס: בלי תבנית, מספר מדויק, חוזה טכני");

  /* sanitize: external/dangerous stripped, inline kept, fonts kept */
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
    assert.ok(clean.includes("fonts.googleapis.com"), "fonts kept");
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
  }

  /* 1. Default mode + Codex available: Codex builds HTML from
        scratch, no API key, exact count, html deck saved/valid. */
  {
    const statuses = [];
    let buildCalls = 0;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/build-html")) {
        buildCalls++;
        const p = JSON.parse(options.body).prompt;
        assert.ok(p.includes("מאפס"), "scratch prompt to codex");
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
    assert.strictEqual(buildCalls, 1, "one build call, clean review");
    assert.ok(statuses.some((t) => t.includes("בונה את המצגת מאפס")), "status");
    console.log("✓ ברירת מחדל מאפס: Codex כותב HTML שלם בלי מפתח API");
  }

  /* 2. Wrong slide count -> repair request -> exact. */
  {
    let calls = 0;
    context.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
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
    assert.ok(statuses.some((t) => t.includes("השרת המקומי לא פועל")),
      "companion-off explained");
    console.log("✓ אין Codex: Gemini בונה HTML מאפס באותה צורה");
  }

  /* 4. Old companion v2 (no buildHtml): update hint + Gemini. */
  {
    const statuses = [];
    context.fetch = async (url) => {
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
    assert.ok(fields.includes("__PS_GOTO__"));
    console.log("✓ companion: חילוץ HTML ופרומפט מאפס משדות");
  }

  /* 7. Model returns 4 when 8 requested: fragment completion
        adds exactly the missing slides. */
  {
    let calls = 0;
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/build-html")) {
        calls++;
        const p = JSON.parse(options.body).prompt;
        const fragment = [5, 6, 7, 8].map((n) =>
          '<section class="slide" data-slide><h1>שקופית משלימה ' + n +
          '</h1><p style="font-size:22px">המשך הסיפור, שלב ' + n + ".</p>" +
          '<aside class="notes">הערות לשקופית ' + n + ".</aside></section>"
        ).join("\n");
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: p.includes("שקופיות נוספות") ? fragment : scratchHtml(4) }) };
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
    assert.strictEqual(calls, 2, "one build + one fragment completion");
    console.log("✓ מודל החזיר 4 מתוך 8: הושלם בדיוק ל־8");
  }

  /* 8. Model stubbornly returns 4: clear failure with completion
        flag, never a silent 4-slide deck. */
  {
    context.fetch = async (url, options) => {
      const u = String(url);
      if (u.endsWith("/health")) return healthV3();
      if (u.endsWith("/build-html")) {
        const p = JSON.parse(options.body).prompt;
        return { ok: true, status: 200, json: async () => ({
          ok: true, provider: "codex",
          html: p.includes("שקופיות נוספות") ? "אין לי עוד שקופיות"
            : scratchHtml(4) }) };
      }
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

  console.log("All scratch mock tests passed.");
})().catch((err) => { console.error(err); process.exit(1); });
