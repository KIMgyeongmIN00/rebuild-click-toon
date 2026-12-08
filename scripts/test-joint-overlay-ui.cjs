/* eslint-disable @typescript-eslint/no-require-imports */
// Workroom joint points and bone lines (components/pose-editor/workshop/joint-overlay.tsx).
// Start the app first (npm run dev); optionally set TEST_BASE_URL and CHROME_PATH.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const KEY = "clicktoon:pose:ultimate:last:v2";

async function main() {
  const browser = await chromium.launch(launchOptions({ timeout: 10000 }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => localStorage.setItem("clicktoon:photo-intro-seen:guest", "1"));
    await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.getByText(/장면 구성 · \d\/\d/).waitFor({ timeout: 30000 });
    await page.waitForSelector("[data-joint-dot]", { state: "attached", timeout: 30000 });
    await page.waitForTimeout(2000);
    const dot = (id) => page.$eval(`[data-joint-dot="${id}"]`, (el) => {
      const r = el.querySelector("circle:last-of-type").getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, visible: el.getAttribute("visibility") === "visible" };
    });
    const selected = () => page.evaluate(() => document.querySelector("[data-joint-dot][data-selected]")?.getAttribute("data-joint-dot") ?? null);
    const joints = async () => { await page.waitForTimeout(700); return JSON.parse(await page.evaluate((key) => localStorage.getItem(key), KEY)).figures[0].ultimateRigPose.joints; };

    // Every body joint has a point on the figure by default (the waist and neck joints included); knuckles wait for a hand.
    const shown = await page.$$eval("[data-joint-dot]", (els) => els.map((el) => el.getAttribute("data-joint-dot")));
    assert.equal(shown.length, 24, `body points: ${shown}`);
    for (const id of ["spine1", "spine2", "neck1", "clavicle_l", "toes_r"]) assert.ok(shown.includes(id), id);
    assert.ok((await dot("head")).y < (await dot("neck1")).y && (await dot("neck1")).y < (await dot("chest")).y, "trunk points stack like the model");
    // Bone lines: four tapered limb shapes per side, thin lines for the rest.
    assert.equal(await page.locator("[data-joint-overlay] path[data-bone]").count(), 8);
    assert.ok(await page.locator("[data-joint-overlay] line[data-bone]").count() > 30);

    // A press selects, and the body map follows; hovering another point keeps the selection.
    const elbow = await dot("elbow_l");
    await page.mouse.click(elbow.x, elbow.y);
    assert.equal(await selected(), "elbow_l");
    await page.getByRole("tab", { name: "세부조정", exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-joint="elbow_l"]')?.getAttribute("aria-pressed") === "true");
    const knee = await dot("knee_r");
    await page.mouse.move(knee.x, knee.y, { steps: 4 });
    await page.waitForTimeout(200);
    assert.equal(await selected(), "elbow_l", "hovering another point keeps the selection");
    // The body map selects on the canvas too, a hidden-before joint included.
    await page.getByRole("button", { name: "몸통 · 목 2", exact: true }).click();
    assert.equal(await selected(), "neck1");

    // A wrist point drags the hand (IK) and becomes the selection.
    const wrist = await dot("wrist_l");
    await page.mouse.move(wrist.x, wrist.y);
    await page.mouse.down();
    await page.mouse.move(wrist.x - 40, wrist.y + 60, { steps: 6 });
    await page.mouse.move(wrist.x - 80, wrist.y + 120, { steps: 6 });
    await page.mouse.up();
    assert.equal(await selected(), "wrist_l");
    const bent = await joints();
    assert.ok(bent.shoulder_l && bent.elbow_l, "the arm turned");
    const moved = await dot("wrist_l");
    assert.ok(Math.hypot(moved.x - wrist.x, moved.y - wrist.y) > 60, "the wrist point follows the hand");

    // Dragging from any other point turns the view, never the pose; the wheel zooms over a point.
    const chest = await dot("chest");
    const span = async () => Math.abs((await dot("shoulder_l")).x - (await dot("shoulder_r")).x);
    const before = await span();
    await page.mouse.move(chest.x, chest.y);
    await page.mouse.down();
    await page.mouse.move(chest.x + 200, chest.y, { steps: 10 });
    await page.mouse.up();
    assert.deepEqual(await joints(), bent, "a view drag from the chest point keeps the pose");
    assert.equal(await selected(), "wrist_l");
    assert.notEqual(Math.round(await span()), Math.round(before), "the view turned");
    const height = async () => (await dot("ankle_l")).y - (await dot("head")).y;
    const hip = await dot("hip_l");
    const far = await height();
    await page.mouse.move(hip.x, hip.y);
    for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, -200); await page.waitForTimeout(50); }
    await page.waitForTimeout(500);
    assert.ok(await height() > far * 1.05, `the wheel over a point zooms in (${Math.round(far)} → ${Math.round(await height())}px)`);

    // The selected hand shows its knuckles; "관절 점 상시 표시" off leaves the brief's 13 and the selected arm.
    assert.equal(await page.locator("[data-joint-dot^='finger'][data-joint-dot*='_l'], [data-joint-dot^='thumb_l']").count(), 15);
    await page.getByRole("button", { name: "보기 옵션" }).click();
    await page.getByLabel("관절 점 상시 표시").uncheck();
    await page.getByLabel("손가락 점").check();
    await page.getByRole("button", { name: "보기 옵션" }).click(); // Esc would also clear the joint.
    assert.equal(await selected(), "wrist_l");
    const ids = await page.$$eval("[data-joint-dot]", (els) => els.map((el) => el.getAttribute("data-joint-dot")));
    assert.equal(ids.filter((id) => /^(finger|thumb)/.test(id)).length, 30, "손가락 점 shows both hands");
    assert.equal(ids.includes("spine1"), false);
    assert.equal(ids.includes("clavicle_l"), true, "the selected arm's helpers stay");
    assert.equal(ids.length, 13 + 1 + 30, "13 base points, the selected arm's collarbone, both hands' knuckles");
    console.log("Joint points: shown on the figure, press selects, wrist drags, other points turn the view, toggles work.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
