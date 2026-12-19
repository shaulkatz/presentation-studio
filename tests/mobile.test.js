"use strict";
/* Phone layout: stacked workspace, touch strips, full-screen
   modals, presenter fit. CSS assertions, no browser here. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const css = fs.readFileSync(path.join(root, "css/app.css"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scratch = fs.readFileSync(path.join(root, "js/scratch.js"), "utf8");

assert(index.includes("viewport-fit=cover"), "viewport-fit for notched phones");
const phone = css.slice(css.indexOf("@media (max-width: 860px)"));
assert(phone.length > 1000, "phone media query exists");
for (const needle of [
  "#workspace { flex-direction: column; }",
  "#stageCol { order: 1;",
  "#rail {", "flex-direction: row; overflow-x: auto",
  "#toolRail {", "order: 3;",
  "#props {", "order: 4;",
  ".modal-card, .modal-wide {", "height: 100dvh",
  ".hud-hint { display: none; }",
  "#presenterNotes {",
  "min-height: 44px", "min-height: 52px",
  "font-size: 16px",
  ".style-grid { grid-template-columns: 1fr 1fr;",
  "env(safe-area-inset-bottom)"
]) assert(phone.includes(needle), "phone CSS missing: " + needle);
assert(css.includes("orientation: landscape"), "landscape phone layout");
assert(scratch.includes(".ps-drag-handle{position:fixed;left:0;top:0;width:32px"),
  "touch-sized selection handles inside the scaled deck");
console.log("mobile.test.js ok");
