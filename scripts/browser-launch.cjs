/* eslint-disable @typescript-eslint/no-require-imports */
// Shared launch options for the Playwright browser tests: CHROME_PATH wins,
// then the system Chrome on macOS, so the tests run without downloading
// Playwright's own browser.
const fs = require("node:fs");

const SYSTEM_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function launchOptions(extra = {}) {
  const executablePath = process.env.CHROME_PATH || (fs.existsSync(SYSTEM_CHROME) ? SYSTEM_CHROME : undefined);
  return { headless: true, args: ["--enable-unsafe-swiftshader"], ...(executablePath ? { executablePath } : {}), ...extra };
}

module.exports = { launchOptions };
