"use strict";
/* Build the single-file studio: inline css/*.css and js/*.js into
   index.html, in the exact order index.html references them.
   Usage: node tools/build-standalone.js [output-path]
   Default output: ../presentation-studio-standalone.html */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const out = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, "..", "presentation-studio-standalone.html");

let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
/* index.html carries ?v= cache-busting on css/js; strip it here */
html = html.replace(/<link rel="stylesheet" href="(css\/[^"?]+)(?:\?[^"]*)?">/g, (m, file) =>
  "<style>\n" + fs.readFileSync(path.join(root, file), "utf8") + "\n</style>");
html = html.replace(/<script src="(js\/[^"?]+)(?:\?[^"]*)?"><\/script>/g, (m, file) =>
  "<script>\n" + fs.readFileSync(path.join(root, file), "utf8") + "\n</script>");
if (/<link rel="stylesheet" href="css\/|<script src="js\//.test(html))
  throw new Error("standalone build left external css/js references");
fs.writeFileSync(out, html);
console.log("standalone written:", out, html.length, "bytes");
