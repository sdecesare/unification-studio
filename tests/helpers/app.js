"use strict";

// Loads the app's own script files into a Node context, in the order
// index.html lists them. The app is written as classic browser scripts that
// share one global scope, so they are run the same way here. No file is
// modified or copied.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {standIn, memoryStorage} = require("./stand-in-dom.js");

// The app lives in app/. Change this one line if it moves.
const root = path.join(__dirname, "..", "..", "app");
const scriptNames = [...fs.readFileSync(path.join(root, "index.html"), "utf8")
  .matchAll(/<script src="\.\/([^"]+)"/g)].map(match => match[1]);
const compiled = new Map();

function script(name) {
  if (!compiled.has(name)) {
    compiled.set(name, new vm.Script(fs.readFileSync(path.join(root, name), "utf8"), {filename: name}));
  }
  return compiled.get(name);
}

function wrap(context) {
  // Functions declared by the scripts are properties of the context.
  // Top-level const and let bindings are not, so read those with value().
  context.value = expression => vm.runInContext(expression, context);
  return context;
}

// These two files touch the page while loading: elements.js looks up the
// fixed page elements and main.js starts the app. Every other file only
// declares functions and constants.
const needsPageAtLoad = new Set(["elements.js", "main.js"]);

/** Every file that only declares functions and constants, with no page at all. */
function loadEngine() {
  const context = vm.createContext({console, TextEncoder, Blob});
  for (const name of scriptNames) if (!needsPageAtLoad.has(name)) script(name).runInContext(context);
  return wrap(context);
}

/** Every file except main.js (which starts the app), with a stand-in page. */
function loadApp() {
  const context = vm.createContext({
    console, TextEncoder, Blob, crypto: globalThis.crypto,
    document: standIn(), MutationObserver: standIn(), URL: standIn(),
    localStorage: memoryStorage(), setTimeout: () => 0, queueMicrotask: () => {}
  });
  for (const name of scriptNames) if (name !== "main.js") script(name).runInContext(context);
  return wrap(context);
}

/** Values built inside the app context belong to another realm. Copy them
 *  into plain data before comparing with assert.deepStrictEqual. */
function plain(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

module.exports = {loadEngine, loadApp, plain, scriptNames, needsPageAtLoad, root};
