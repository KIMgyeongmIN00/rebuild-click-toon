/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function main() {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ["--enable-unsafe-swiftshader"] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${process.env.TEST_BASE_URL || "http://localhost:1059"}/workshop`, { waitUntil: "domcontentloaded" });
    await page.getByText("장면 구성 · 1/2").waitFor();
    await page.waitForFunction(() => localStorage.getItem("clicktoon:pose:ultimate:last:v2"));
    await page.getByRole("button", { name: "포즈 및 구도 프리셋" }).click();
    assert.equal(await page.getByRole("button", { name: "1인 자세 프리셋" }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "2인 구도 프리셋" }).count(), 0);
    const figure = page.getByRole("button", { name: "인물 조작", exact: true });
    const joint = page.getByRole("button", { name: "관절 세부 조정", exact: true });
    assert.equal(await figure.getAttribute("aria-expanded"), "true");
    assert.equal(await page.locator("#pose-control-joint").isVisible(), false);
    await joint.click();
    await page.locator("#pose-control-joint").waitFor({ state: "visible" });
    assert.equal(await page.locator("#pose-control-joint").isVisible(), true);
    assert.equal(await page.locator("#pose-control-figure").isVisible(), false);
    const controls = page.getByRole("button", { name: "인물 및 관절 조작" });
    await controls.click();
    assert.equal(await page.locator("#pose-control-joint").isVisible(), false);
    await controls.click();
    assert.equal(await page.locator("#pose-control-joint").isVisible(), true);
    await joint.click();
    assert.equal(await page.locator("#pose-control-joint").isVisible(), false);
    await figure.click();
    await page.getByRole("button", { name: "캐릭터 추가" }).click();
    await page.getByText("장면 구성 · 2/2").waitFor();
    const duo = page.getByRole("button", { name: "2인 구도 프리셋" });
    assert.equal(await duo.count(), 1);
    await duo.click();
    assert.equal(await duo.getAttribute("aria-expanded"), "true");
    assert.equal(await page.getByRole("button", { name: "캐릭터 추가" }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "캔버스", exact: true }).count(), 0);
    const settings = page.getByRole("button", { name: "장면 및 출력 설정" });
    await settings.click();
    for (const label of ["캔버스", "카메라", "조명", "출력 스타일"]) assert.equal(await page.getByRole("button", { name: label, exact: true }).count(), 1);
    await settings.click();
    assert.equal(await page.getByRole("button", { name: "카메라", exact: true }).count(), 0);
    console.log("Control accordion, single/two-figure visibility, figure limit, and duo preset access passed.");
  } finally { await browser.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
