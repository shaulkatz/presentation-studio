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
                      "aiProvider", "aiVisualMode", "buildScratchBtn"])
    assert(!gen.includes('id="' + tech + '"'), tech + " leaked into new deck");
  const settings = index.slice(index.indexOf('id="settingsModal"'),
    index.indexOf('id="iconModal"'));
  for (const tech of ["aiApiKey", "cloudflareToken", "aiPlanner", "aiProvider"])
    assert(settings.includes('id="' + tech + '"'), tech + " missing in settings");
  assert(index.includes('id="settingsBtn"'));
  /* audience, sources, style choice on the new-deck screen */
  for (const id of ["audienceChips", "sourceFiles", "sourceOnlyBtn",
                    "sourceBeyondBtn", "styleFreeBtn", "styleLibraryBtn",
                    "styleGuidance", "styleLibraryGrid"])
    assert(gen.includes('id="' + id + '"'), id + " missing");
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
  const noSrc = PS.reliabilityPromptLines([], "beyond").join("\n");
  assert(/לא הועלו מקורות/.test(noSrc) && /אל תמציא ציטוט/.test(noSrc));

  const deckHtml = "<html><body>" +
    '<section class="slide" data-slide><h1>אנטומיה של העין</h1>' +
    "<p>הקרנית בעובי 0.5 מ״מ במרכז.</p>" +
    '<cite class="source-cite" data-source-ref="S1">מקור: guideline</cite>' +
    '<aside class="notes">n</aside></section>' +
    '<section class="slide" data-slide><h1>מספרים</h1>' +
    "<p>70% מהחולים משתפרים תוך 3 ימים. מחקרים מראים שזה עובד.</p>" +
    '<aside class="notes">n</aside></section>' +
    '<section class="slide" data-slide><h1>ציטוט מומצא</h1>' +
    "<p>המינון 10 מ״ג ליום.</p>" +
    '<cite class="source-cite" data-source-ref="S9">מקור: בדוי</cite>' +
    '<aside class="notes">n</aside></section>' +
    "</body></html>";
  const audit = PS.auditSourceAnchors(deckHtml, [journal], "only");
  assert.strictEqual(audit.citedSlides, 1, "only slide 1 truly cited");
  assert.strictEqual(audit.unanchored.length, 2,
    "bare claim and invented-cite claim are both unanchored");
  assert.strictEqual(audit.unanchored[0].slideIndex, 1);
  assert.strictEqual(audit.unanchored[1].slideIndex, 2);
  assert.strictEqual(audit.invalidRefs.length, 1);
  assert(audit.issues.some((i) => i.code === "unanchored-claim"));
  assert(audit.issues.some((i) => i.code === "invented-citation"));
  const marked = PS.markUnanchoredClaims(deckHtml, [journal], "only");
  assert.strictEqual(marked.marked, 2);
  assert(/data-ps-unanchored/.test(marked.html));
  assert(/טענה ללא עוגן מקור/.test(marked.html));
  const marked2 = PS.markUnanchoredClaims(marked.html, [journal], "only");
  assert.strictEqual(marked2.marked, 0, "marking is idempotent");
  /* review surfaces the same issues for the repair pass */
  const review = PS.reviewScratchHtml(deckHtml, 3,
    { sources: [journal], sourceScope: "only" });
  assert(review.issues.some((i) => i.code === "unanchored-claim"));
  assert(review.issues.some((i) => i.code === "invented-citation"));

  /* topic focus + reliability in the build prompt, with and
     without uploaded sources */
  const focusPrompt = PS.buildScratchPrompt({
    request: "אנטומיה של העין", slideCount: 8 });
  assert(/מיקוד תוכן/.test(focusPrompt) &&
    /אנטומיה של העין/.test(focusPrompt) &&
    /לא בורחת למחלות/.test(focusPrompt));
  assert(/אמינות, דיוק וציטוט מקורות/.test(focusPrompt));
  assert(/לא הועלו מקורות/.test(focusPrompt));
  const srcPrompt = PS.buildScratchPrompt({
    request: "אנטומיה של העין", slideCount: 8,
    sources: [journal], sourceScope: "only" });
  assert(/\[S1\]/.test(srcPrompt) && /מיקוד תוכן/.test(srcPrompt));

  console.log("new-deck tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
