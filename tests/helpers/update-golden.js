"use strict";

// Rewrites the stored expected outputs from the current code.
// Review the resulting diff before committing it.
const {spawnSync} = require("node:child_process");
const result = spawnSync(process.execPath, ["--test", "tests/**/*.test.js"],
  {stdio: "inherit", env: {...process.env, UPDATE_GOLDEN: "1"}});
process.exit(result.status ?? 1);
