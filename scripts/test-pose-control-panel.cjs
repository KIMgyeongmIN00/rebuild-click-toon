/* eslint-disable @typescript-eslint/no-require-imports */
// Workroom panel: the three tabs, pose cards, the adjust tab and the figure limit.
// Start the app first (npm run dev).
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

async function main() {
  const browser = await chromium.launch(launchOptions());
  try {
    const page = await browser.newPage({ locale: "ko-KR", viewport: { width: 1440, height: 900 } });
    // Visitors get the photo popup on entry; skip it for the panel checks.
    await page.addInitScript(() => { localStorage.setItem("clicktoon:photo-intro-seen:guest", "1"); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); });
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

    // Adjust tab: figure picker on top, then the 마네킹 and 카메라 inner tabs.
    await tab("세부조정").click();
    assert.equal(await page.getByRole("radio", { name: /피규어 1/ }).getAttribute("aria-checked"), "true");
    assert.equal(await tab("마네킹").getAttribute("aria-selected"), "true");
    // The scene is saved 300ms after each change; read one joint in degrees.
    const joint = async (id) => {
      await page.waitForTimeout(800);
      const saved = JSON.parse(await page.evaluate(() => localStorage.getItem("clicktoon:pose:ultimate:last:v2")));
      return (saved.figures[0].ultimateRigPose.joints[id] ?? [0, 0, 0]).map((value) => Math.round(value * 180 / Math.PI));
    };
    // Body map: 24 body points (every waist and neck joint) and 15 knuckles per hand, select only.
    assert.equal(await page.locator("[data-joint]").count(), 54);
    const elbowDot = page.getByRole("button", { name: "왼팔 · 팔꿈치", exact: true });
    await elbowDot.click();
    assert.equal(await elbowDot.getAttribute("aria-pressed"), "true");
    const card = page.getByRole("region", { name: "선택한 관절" });
    await card.getByText("왼팔 · 팔꿈치").waitFor();
    // The elbow is a hinge: bend (Y) and forearm twist (X) only while limits are on.
    assert.equal(await card.getByRole("slider").count(), 2);
    const bend = card.getByRole("slider", { name: "Y축 회전 (굽힘)" });
    const bentBefore = await joint("elbow_l");
    // Every bend slider starts straight at its left end: the left elbow shows its -Y bend as positive.
    assert.equal(Number(await bend.getAttribute("min")), 0);
    assert.equal(Number(await bend.inputValue()), -bentBefore[1]);
    await bend.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
    assert.equal((await joint("elbow_l"))[1], bentBefore[1] - 5, "bending further writes the elbow's Y channel, sign kept");
    // Reset goes to the standing pose's elbow, not to the T pose.
    await card.getByRole("button", { name: "관절 초기화" }).click();
    assert.deepEqual(await joint("elbow_l"), [0, -10, 0]);
    // The joint limit toggle on the toolbar shows every axis when off.
    const limit = page.getByRole("button", { name: "자연스러운 범위" });
    assert.equal(await limit.getAttribute("aria-pressed"), "true");
    await limit.click();
    assert.equal(await limit.getAttribute("aria-pressed"), "false");
    assert.equal(await card.getByRole("slider").count(), 3);
    await limit.click();
    // Esc clears the selection on the map too.
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector('[data-joint="elbow_l"]')?.getAttribute("aria-pressed") === "false");
    await card.getByText("캔버스나 바디맵에서 관절을 고르세요.").waitFor();
    // A joint picked on the canvas lights up on the map: walk up the body's centre line until one is picked.
    const bounds = await page.locator("canvas").first().boundingBox();
    let picked = null;
    for (let dy = 0; dy >= -200 && !picked; dy -= 10) {
      await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2 + dy);
      picked = await page.evaluate(() => document.querySelector('[data-joint][aria-pressed="true"]')?.getAttribute("data-joint") ?? null);
    }
    assert.ok(picked, "a canvas joint selects its body map point");
    await page.keyboard.press("Escape");

    // Hand shapes: with a right-hand joint picked, 주먹 curls that hand only (every finger on its own).
    await page.getByRole("button", { name: "오른손 · 약지 2", exact: true }).click();
    await page.getByRole("region", { name: "손 모양" }).getByText("대상: 오른손").waitFor();
    await page.getByRole("button", { name: "주먹", exact: true }).click();
    assert.deepEqual(await joint("finger3_r2"), [0, 0, 95]);
    assert.deepEqual(await joint("finger3_l2"), [0, 0, 0]);
    // Pose tools: flipping moves the fist to the left hand, flipping again brings it back.
    await page.getByRole("button", { name: "좌우 뒤집기", exact: true }).click();
    assert.deepEqual(await joint("finger3_l2"), [0, 0, -95]);
    await page.getByRole("button", { name: "좌우 뒤집기", exact: true }).click();
    assert.deepEqual(await joint("finger3_r2"), [0, 0, 95]);
    await page.getByRole("button", { name: "전체 초기화", exact: true }).click();
    assert.deepEqual(await joint("finger3_r2"), [0, 0, 0]);
    assert.deepEqual(await joint("shoulder_l"), [0, 0, -78], "reset is the standing pose");
    await page.keyboard.press("Escape");

    // 카메라: placement sliders, then lens distortion, aspect and light.
    await tab("카메라").click();
    for (const label of ["인물 배치", "렌즈 왜곡", "비율", "조명"]) assert.equal(await page.getByRole("region", { name: label }).count(), 1, label);
    assert.equal(await page.getByRole("slider", { name: "좌우 위치" }).count(), 1);
    await tab("마네킹").click();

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
