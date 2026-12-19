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
for (const file of ["js/themes.js", "js/model.js", "js/style-guide.js",
                    "js/visual-story.js", "js/free-style.js",
                    "js/self-review.js", "js/free-illustrations.js",
                    "js/media.js", "js/ai.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context,
    { filename: file });
}
const PS = context.PS;

/* Catalogs: every provider offers described choices, default included. */
for (const provider of ["gemini", "openai"]) {
  const info = PS.AI_PROVIDERS[provider];
  assert.ok(Array.isArray(info.models) && info.models.length >= 3,
    provider + " has model choices");
  assert.ok(info.models.some((m) => m.id === info.model),
    provider + " default is one of the choices");
  const ids = new Set();
  for (const m of info.models) {
    assert.ok(m.id && m.label && m.description, provider + " choice described");
    assert.ok(!ids.has(m.id), provider + " ids unique");
    ids.add(m.id);
  }
}
assert.strictEqual(
  PS.AI_PROVIDERS.gemini.models.map((m) => m.id).join(","),
  "gemini-4-hydrogen,gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite");

/* Persistence: chosen and custom models round-trip per provider. */
PS.aiSaveModel("gemini", "gemini-3.8-flash");
assert.strictEqual(PS.aiLoadModel("gemini"), "gemini-3.8-flash");
PS.aiSaveModel("gemini", "my-custom-model");
assert.strictEqual(PS.aiLoadModel("gemini"), "my-custom-model");
assert.strictEqual(PS.aiLoadModel("openai"), "gpt-4o-mini");

/* Codex build settings: Astra 6.3 on high by default, explicit
   local-default and custom choices persist. */
assert.strictEqual(PS.DEFAULT_CODEX_MODEL, "gpt-6.3-astra");
assert.strictEqual(PS.DEFAULT_CODEX_EFFORT, "high");
assert.strictEqual(JSON.stringify(PS.loadCodexSettings()), JSON.stringify(
  { codexModel: "gpt-6.3-astra", codexEffort: "high" }));
PS.saveCodexSettings({ codexModel: "", codexEffort: "xhigh" });
assert.strictEqual(JSON.stringify(PS.loadCodexSettings()), JSON.stringify(
  { codexModel: "", codexEffort: "xhigh" }));
PS.saveCodexSettings({ codexModel: "my-codex-model", codexEffort: "bogus" });
assert.strictEqual(JSON.stringify(PS.loadCodexSettings()), JSON.stringify(
  { codexModel: "my-codex-model", codexEffort: "high" }));

/* UI wiring: select + custom field exist, old free-text field is gone,
   and the general overload fallback chain is in place. */
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
assert.ok(html.includes('id="aiModelSelect"'));
assert.ok(html.includes('id="aiModelCustom"'));
assert.ok(html.includes('id="codexModelSelect"'));
assert.ok(html.includes('value="gpt-6.3-astra" selected'));
assert.ok(html.includes('id="codexEffortSelect"'));
assert.ok(html.includes('value="high" selected'));
assert.ok(html.includes("חופש מוחלט בדרך"));
assert.ok(!html.includes('id="aiModel"'));
const app = fs.readFileSync(path.join(root, "js/app.js"), "utf8");
assert.ok(app.includes("selectedAiModel()"));
assert.ok(app.includes("selectedCodexModel()"));
assert.ok(app.includes("codexModel: selectedCodexModel()"));
assert.ok(app.includes("codexEffort: selectedCodexEffort()"));
assert.ok(!app.includes('$("aiModel")'));
const ai = fs.readFileSync(path.join(root, "js/ai.js"), "utf8");
assert.ok(ai.includes("PS.modelFallbackChain"));
assert.ok(ai.includes("gemini-3.5-flash-lite"));
assert.ok(ai.includes("עוברים אוטומטית למודל הבא"));

console.log("model-select tests passed");
