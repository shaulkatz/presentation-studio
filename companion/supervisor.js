#!/usr/bin/env node
/*
 * Presentation Studio companion supervisor.
 *
 * start-companion.bat runs this instead of server.js directly.
 * The supervisor keeps the companion alive without anyone at the
 * computer:
 *  - server exits 75  -> self-update finished, restart at once.
 *  - server crashes   -> restart with growing delay (2s..30s),
 *    reset after a minute of stable running.
 *  - server exits 0   -> intentional stop (Ctrl+C, or another
 *    instance already holds the port): do not restart.
 * Closing this window stops everything, as before.
 *
 * PRESENTATION_STUDIO_SUPERVISOR_SERVER overrides the server
 * script (tests). No dependencies.
 */
"use strict";

const path = require("path");
const { spawn } = require("child_process");

const SERVER_SCRIPT = process.env.PRESENTATION_STUDIO_SUPERVISOR_SERVER
  ? path.resolve(process.env.PRESENTATION_STUDIO_SUPERVISOR_SERVER)
  : path.join(__dirname, "server.js");
const RESTART_EXIT_CODE = 75;

let child = null;
let stopping = false;
let delayMs = 2000;

function start() {
  const startedAt = Date.now();
  child = spawn(process.execPath, [SERVER_SCRIPT], {
    cwd: __dirname,
    stdio: "inherit",
    env: Object.assign({}, process.env,
      { PRESENTATION_STUDIO_SUPERVISED: "1" })
  });
  child.on("error", (err) => {
    console.error("השרת המלווה לא הצליח להתחיל:", err.message);
    scheduleRestart(startedAt);
  });
  child.on("exit", (code, signal) => {
    child = null;
    if (stopping) process.exit(0);
    if (code === 0) {
      console.log("השרת המלווה נעצר.");
      process.exit(0);
    }
    if (code === RESTART_EXIT_CODE) {
      console.log("השרת עודכן ומופעל מחדש…");
      delayMs = 2000;
      setTimeout(start, 500);
      return;
    }
    console.log("השרת המלווה נפל" +
      (signal ? " (" + signal + ")" : " (קוד יציאה " + code + ")") +
      ", מופעל מחדש לבד.");
    scheduleRestart(startedAt);
  });
}

function scheduleRestart(startedAt) {
  if (stopping) process.exit(0);
  if (Date.now() - startedAt > 60000) delayMs = 2000;
  setTimeout(start, delayMs);
  delayMs = Math.min(30000, delayMs * 2);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true;
    if (child) {
      try { child.kill(signal); } catch (_) {}
      setTimeout(() => process.exit(0), 3000).unref();
    } else {
      process.exit(0);
    }
  });
}

start();
