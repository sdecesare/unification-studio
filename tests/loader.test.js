"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {scriptNames, needsPageAtLoad, root, loadEngine, loadApp} = require("./helpers/app.js");
const {standIn, memoryStorage} = require("./helpers/stand-in-dom.js");

test("every script listed in index.html exists", () => {
  assert.ok(scriptNames.length > 0);
  for (const name of scriptNames) assert.ok(fs.existsSync(path.join(root, name)), name);
});

test("every script file in app/ is listed in index.html", () => {
  const present = fs.readdirSync(root).filter(name => name.endsWith(".js")).sort();
  assert.deepStrictEqual(present, [...scriptNames].sort());
});

// This guards the layering: engine, model and view files only declare
// functions and constants, so they can be loaded and tested without a page.
test("only elements.js and main.js need a page while loading", () => {
  for (const name of scriptNames) {
    const context = vm.createContext({console, TextEncoder, Blob});
    let failure = "";
    try {
      for (const earlier of scriptNames.slice(0, scriptNames.indexOf(name))) {
        if (!needsPageAtLoad.has(earlier)) new vm.Script(fs.readFileSync(path.join(root, earlier), "utf8")).runInContext(context);
      }
      new vm.Script(fs.readFileSync(path.join(root, name), "utf8"), {filename: name}).runInContext(context);
    } catch (error) { failure = error.message; }
    assert.equal(Boolean(failure), needsPageAtLoad.has(name), name + (failure ? " failed to load: " + failure : " loaded without a page"));
  }
});

test("the engine context and the full app context both load", () => {
  assert.equal(typeof loadEngine().parseCsv, "function");
  assert.equal(typeof loadApp().showSingleCompleteness, "function");
});

// Runs every script, including main.js, the way the browser does. This catches
// a name that is used at startup before the file declaring it has loaded.
test("the app starts against a stand-in page", () => {
  const context = vm.createContext({console, TextEncoder, Blob, crypto: globalThis.crypto, document: standIn(),
    MutationObserver: standIn(), URL: standIn(), localStorage: memoryStorage(), setTimeout: () => 0, queueMicrotask: () => {}});
  for (const name of scriptNames) new vm.Script(fs.readFileSync(path.join(root, name), "utf8"), {filename: name}).runInContext(context);
  assert.equal(vm.runInContext("session.run.history.length", context), 0);
});

test("elements.js and main.js are the last two scripts", () => {
  assert.deepStrictEqual(scriptNames.slice(-2), ["elements.js", "main.js"]);
});
