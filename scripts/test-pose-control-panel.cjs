/* eslint-disable @typescript-eslint/no-require-imports */
// Workroom panel: the three tabs, pose cards, the adjust tab and the figure limit.
// Start the app first (npm run dev).
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

async function main() {
  const browser = await chromium.launch(launchOptions());
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    // Visitors get the photo popup on entry; skip it for the panel checks.
    await page.addInitScript(() => localStorage.setItem("clicktoon:photo-intro-skip:guest", "1"));
    await page.goto(`${process.env.TEST_BASE_URL || "http://localhost:1059"}/workshop`, { waitUntil: "domcontentloaded" });
    await page.getByText("장면 구성 · 1/2").waitFor();
    await page.waitForFunction(() => localStorage.getItem("clicktoon:pose:ultimate:last:v2"));

    // Three tabs, character first.
    const tab = (name) => page.getByRole("tab", { name, exact: true });
    for (const name of ["캐릭터", "자세", "세부조정"]) assert.equal(await tab(name).count(), 1);
    assert.equal(await tab("캐릭터").getAttribute("aria-selected"), "true");

    // Pose tab: category chips and a card that changes the figure's pose.
    await tab("자세").click();
    for (const chip of ["전체", "★내 자세", "앉기", "2인"]) assert.equal(await page.getByRole("tab", { name: chip, exact: true }).count(), 1);
    const before = await page.evaluate(() => localStorage.getItem("clicktoon:pose:ultimate:last:v2"));
    await page.getByRole("button", { name: "쪼그려 앉기", exact: true }).click();
    await page.waitForFunction((previous) => localStorage.getItem("clicktoon:pose:ultimate:last:v2") !== previous, before);
    await page.getByRole("button", { name: "되돌리기" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "되돌리기" }).isDisabled(), false);

    // Adjust tab: figure picker on top, placement sliders, then lens distortion,
    // aspect and light, all open (no sub-tabs, no whole-pose section).
    await tab("세부조정").click();
    assert.equal(await page.getByRole("radio", { name: /피규어 1/ }).getAttribute("aria-checked"), "true");
    for (const label of ["인물 배치", "렌즈 왜곡", "비율", "조명"]) assert.equal(await page.getByRole("region", { name: label }).count(), 1, label);
    assert.equal(await page.getByRole("button", { name: "관절 세부 조정", exact: true }).count(), 0);
    assert.equal(await page.getByRole("slider", { name: "좌우 위치" }).count(), 1);

    // Character tab: a second figure fills the scene and disables adding more.
    await tab("캐릭터").click();
    await page.getByRole("button", { name: "인물 추가" }).click();
    await page.getByText("장면 구성 · 2/2").waitFor();
    assert.equal(await page.getByRole("button", { name: "인물 추가" }).count(), 0, "no add card at the figure limit");

    // A 2-person card applies to both figures.
    await tab("자세").click();
    await page.getByRole("tab", { name: "2인", exact: true }).click();
    await page.getByRole("button", { name: /악수/ }).first().click();
    await page.waitForFunction(() => {
      try { return JSON.parse(localStorage.getItem("clicktoon:pose:ultimate:last:v2") ?? "{}").figures?.every((figure) => figure.rotationY !== 0); } catch { return false; }
    });
    await tab("캐릭터").click();
    await page.getByText("장면 구성 · 2/2").waitFor();
    console.log("Workroom tabs, pose and 2-person cards, adjust tab and figure limit passed.");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
