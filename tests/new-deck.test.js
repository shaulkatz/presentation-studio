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

  console.log("new-deck tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
