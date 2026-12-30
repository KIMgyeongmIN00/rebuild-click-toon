/* eslint-disable @typescript-eslint/no-require-imports */
// Browser regression test. Start the rebuild app first: npm run dev
// Optionally set TEST_BASE_URL and CHROME_PATH.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

async function main() {
  const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
  const browser = await chromium.launch(launchOptions({ timeout: 10000 }));
  const context = await browser.newContext({ locale: "ko-KR", viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(`${origin}/studio/new-rig`, { waitUntil: "domcontentloaded", timeout: 10000 });
    await page.getByRole("heading", { name: "새 모델 포즈 작업실" }).waitFor();
    await page.locator("canvas").waitFor({ state: "visible" });
    // Allow the GLB and its 3D joint handles to finish loading.
    await page.waitForTimeout(3000);
    const canvasBounds = await page.locator("canvas").boundingBox();
    assert.ok(canvasBounds, "캔버스 위치를 확인해야 합니다.");
    // Fixture coordinates were recorded against a 708x630 canvas at (232, 112),
    // whose centre was (586, 427). The model is drawn around the canvas centre
    // with a fixed vertical field of view, so map each point relative to the
    // centre: the canvas may move or grow wider without moving the model's joints
    // relative to that centre (it grew when the side navigation left the page).
    const move = (x, y, options) => page.mouse.move(
      canvasBounds.x + canvasBounds.width / 2 + (x - 586),
      canvasBounds.y + canvasBounds.height / 2 + (y - 427),
      options,
    );
    const joint = page.locator("label").filter({ hasText: "관절" }).locator("select");
    const axes = ["X", "Y", "Z"].map((axis) => page.locator("label").filter({ hasText: new RegExp(`^${axis}:`) }).locator('input[type="range"]'));
    await move(586, 382);
    await page.waitForTimeout(200);
    await move(600, 367);
    await page.mouse.down();
    await page.waitForFunction(() => document.querySelector('select') !== null);
    await page.waitForTimeout(200);
    assert.equal(await joint.inputValue(), "chest", "링을 잡으면 가슴 관절이 선택되어야 합니다.");
    const before = await Promise.all(axes.map((axis) => axis.inputValue()));
    await move(610, 367, { steps: 8 });
    await page.waitForTimeout(200);
    assert.equal(await joint.inputValue(), "chest", "드래그 중 포인터가 다른 위치로 이동해도 관절 선택은 고정되어야 합니다.");
    const after = await Promise.all(axes.map((axis) => axis.inputValue()));
    assert.equal(after[0], before[0], "Z 링 조작 시 X축은 변경되면 안 됩니다.");
    assert.equal(after[1], before[1], "Z 링 조작 시 Y축은 변경되면 안 됩니다.");
    assert.notEqual(after[2], before[2], `Z 링 조작 시 Z축 회전이 변경되어야 합니다: ${before} → ${after}`);
    await move(620, 367, { steps: 8 });
    const farther = await Promise.all(axes.map((axis) => axis.inputValue()));
    const firstDelta = Number(after[2]) - Number(before[2]);
    const secondDelta = Number(farther[2]) - Number(before[2]);
    assert.ok(Math.abs(secondDelta - firstDelta * 2) <= 1, "동일한 방향의 드래그 거리가 두 배면 각도 변화도 두 배여야 합니다.");
    await move(600, 367, { steps: 8 });
    const returned = await Promise.all(axes.map((axis) => axis.inputValue()));
    assert.deepEqual(returned, before, "마우스를 시작 위치로 돌리면 기존 관절 각도로 복귀해야 합니다.");
    await move(700, 310, { steps: 5 });
    assert.equal(await joint.inputValue(), "chest", "포인터가 핸들을 벗어나도 드래그 관절은 유지되어야 합니다.");
    await page.mouse.up();
    // Releasing the ring permits selecting the centre point, but a non-effector
    // point identifies the joint rather than rotating it by dragging.
    await move(586, 382);
    await page.mouse.down();
    const releasedBefore = await Promise.all(axes.map((axis) => axis.inputValue()));
    await move(606, 402, { steps: 8 });
    const releasedAfter = await Promise.all(axes.map((axis) => axis.inputValue()));
    assert.deepEqual(releasedAfter, releasedBefore, "회전 전용 관절의 가운데 점을 드래그해도 각도가 변하면 안 됩니다.");
    await page.mouse.up();
    // Start from the original pose so the centre point remains in the same place.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    await move(586, 382);
    await page.mouse.down();
    assert.equal(await joint.inputValue(), "chest", "가운데 점을 잡으면 가슴 관절이 선택되어야 합니다.");
    const pointBefore = await Promise.all(axes.map((axis) => axis.inputValue()));
    await move(606, 402, { steps: 8 });
    const pointAfter = await Promise.all(axes.map((axis) => axis.inputValue()));
    assert.deepEqual(pointAfter, pointBefore, "가슴 점은 선택 전용이며 어떤 축도 회전시키면 안 됩니다.");
    await move(1100, 200, { steps: 5 });
    await page.mouse.up();
    const afterRelease = await Promise.all(axes.map((axis) => axis.inputValue()));
    await move(650, 450, { steps: 5 });
    const afterUnpressedMove = await Promise.all(axes.map((axis) => axis.inputValue()));
    assert.deepEqual(afterUnpressedMove, afterRelease, "캔버스 밖에서 놓은 뒤에는 클릭 없는 이동이 관절을 변경하면 안 됩니다.");
    // The hand point remains a draggable IK effector; the arm's shoulder or
    // elbow must change in response to the pointer movement.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const armValues = async () => {
      const values = [];
      for (const id of ["shoulder_r", "elbow_r"]) {
        await joint.selectOption(id);
        values.push(...await Promise.all(axes.map((axis) => axis.inputValue())));
      }
      return values;
    };
    const armBefore = await armValues();
    await move(510, 379);
    await page.mouse.down();
    assert.equal(await joint.inputValue(), "wrist_r", "손 점을 누르면 손목이 선택되어야 합니다.");
    await move(520, 405, { steps: 8 });
    await page.mouse.up();
    const armAfter = await armValues();
    assert.notDeepEqual(armAfter, armBefore, "손 점 드래그는 IK를 통해 팔 관절을 변경해야 합니다.");
    console.log("가슴 점은 선택 전용, 링은 단일 축 회전, 손 점은 IK 이동으로 동작합니다.");
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
