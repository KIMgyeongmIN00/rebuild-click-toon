/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function main() {
  const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const initial = await browser.newPage();
    await initial.goto(`${origin}/workshop`);
    await initial.waitForFunction(() => localStorage.getItem("clicktoon:pose:ultimate:last:v2"));
    const defaultPose = await initial.evaluate(() => JSON.parse(localStorage.getItem("clicktoon:pose:ultimate:last:v2")));
    await initial.close();

    for (const mode of ["legacy", "mixed", "ultimate", "three"]) {
      const page = await browser.newPage();
      const original = structuredClone(defaultPose);
      original.figures[0].position[0] = 0.37;
      if (mode === "legacy") delete original.figures[0].ultimateRigPose;
      if (mode === "mixed") {
        const legacy = structuredClone(original.figures[0]);
        legacy.id = "legacy";
        delete legacy.ultimateRigPose;
        original.figures.push(legacy);
      }
      if (mode === "three") {
        for (const id of ["second", "third"]) original.figures.push({ ...structuredClone(original.figures[0]), id });
      }
      const raw = JSON.stringify(original);
      const previousKey = mode === "three" ? "clicktoon:pose:ultimate:last:v1" : "omc:pose:last";
      await page.addInitScript(({ value, key }) => {
        if (!sessionStorage.getItem("fixture-set")) {
          localStorage.setItem(key, value);
          sessionStorage.setItem("fixture-set", "yes");
        }
      }, { value: raw, key: previousKey });
      await page.goto(`${origin}/workshop`);
      await page.waitForFunction(() => localStorage.getItem("clicktoon:pose:ultimate:last:v2"));
      const saved = await page.evaluate((key) => ({
        previous: localStorage.getItem(key),
        current: JSON.parse(localStorage.getItem("clicktoon:pose:ultimate:last:v2")),
      }), previousKey);
      assert.equal(saved.previous, raw, `${mode}: previous data must be preserved`);
      assert.ok(saved.current.figures.every((figure) => figure.ultimateRigPose));
      assert.equal(saved.current.figures[0].position[0], mode === "ultimate" ? 0.37 : 0);
      if (mode === "three") assert.equal(saved.current.figures.length, 1);
      assert.equal(await page.getByRole("button", { name: "간편 설정" }).count(), 1);
      await page.reload();
      await page.getByRole("button", { name: "간편 설정" }).waitFor();
      assert.equal(await page.getByRole("button", { name: "선택 인물을 새 모델로 전환" }).count(), 0);
      await page.close();
    }
    console.log("Legacy, mixed and three-figure scenes preserved; supported new-rig scene restored.");
  } finally {
    await browser.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
