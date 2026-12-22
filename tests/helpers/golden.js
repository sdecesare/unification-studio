"use strict";

// Stored expected outputs ("golden files"). A test compares what the app
// produces now with the stored file. Run with UPDATE_GOLDEN=1 to rewrite the
// stored files after an intended change, then review the diff before committing.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const goldenRoot = path.join(__dirname, "..", "golden");
const updating = process.env.UPDATE_GOLDEN === "1";

// One row per line, so that a changed cell shows as a one-line diff.
function format(value, indent = "") {
  const inner = indent + "  ";
  if (Array.isArray(value)) {
    if (value.every(item => item === null || typeof item !== "object")) return JSON.stringify(value);
    return "[\n" + value.map(item => inner + format(item, inner)).join(",\n") + "\n" + indent + "]";
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined);
    if (!entries.length) return "{}";
    return "{\n" + entries.map(([key, item]) => inner + JSON.stringify(key) + ": " + format(item, inner)).join(",\n") + "\n" + indent + "}";
  }
  return JSON.stringify(value);
}

function assertMatchesGolden(name, actual) {
  const file = path.join(goldenRoot, name + ".json");
  if (updating) {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, format(actual) + "\n");
    return;
  }
  assert.ok(fs.existsSync(file), "No stored expected output for " + name + ". Run with UPDATE_GOLDEN=1 to create it.");
  assert.deepStrictEqual(actual, JSON.parse(fs.readFileSync(file, "utf8")),
    name + " differs from tests/golden/" + name + ".json. If the change is intended, run with UPDATE_GOLDEN=1 and review the diff.");
}

function digest(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

module.exports = {assertMatchesGolden, digest, updating};
