/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const path = require("node:path");

// OpenNext otherwise embeds every value from local .env files into this module.
// Production secrets must come from Cloudflare Worker bindings, not local files.
const cleanContent = ["production", "development", "test"]
  .map((mode) => `export const ${mode} = {};\n`)
  .join("");

function sanitize(file) {
  if (!fs.existsSync(file)) throw new Error("OpenNext environment module is missing");
  fs.writeFileSync(file, cleanContent);
}

function check(file) {
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== cleanContent) {
    throw new Error("Unsafe or missing OpenNext environment module; run npm run cf:build first");
  }
}

if (require.main === module) {
  const file = path.join(process.cwd(), ".open-next", "cloudflare", "next-env.mjs");
  try {
    if (process.argv[2] === "sanitize") sanitize(file);
    else if (process.argv[2] === "check") check(file);
    else throw new Error("Expected sanitize or check");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { sanitize, check };
