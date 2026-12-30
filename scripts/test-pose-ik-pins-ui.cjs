/* eslint-disable @typescript-eslint/no-require-imports */
// Workroom IK, hips drag, W axis arrows, position fields, pins, IK/FK chip and one-step undo
// (분석 문서 6장 5~8단계). Start the app first (npm run dev); optionally set TEST_BASE_URL,
// CHROME_PATH and SCREENSHOT_DIR (saves PC and 390px screenshots there).
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const shots = process.env.SCREENSHOT_DIR;
const KEY = "clicktoon:pose:ultimate:last:v2";

async function open(browser, viewport) {
  const page = await browser.newPage({ locale: "ko-KR", viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => { localStorage.setItem("clicktoon:photo-intro-seen:guest", "1"); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); });
  await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByText(/장면 구성 · \d\/\d/).waitFor({ timeout: 60000 });
  await page.waitForSelector("[data-joint-dot]", { state: "attached", timeout: 60000 });
  await page.waitForTimeout(3000);
  return { page, errors };
}

function helpers(page) {
  const read = (id) => page.$eval(`[data-joint-dot="${id}"]`, (el) => {
    const r = el.querySelector("circle:last-of-type").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  // A point's place once it holds still (the model, the camera and the grounding settle first).
  const dot = async (id) => {
    let last = await read(id);
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(150);
      const now = await read(id);
      if (Math.hypot(now.x - last.x, now.y - last.y) < 0.5) return now;
      last = now;
    }
    return last;
  };
  // Clicks a point until it is the selected one.
  const pick = async (id, tap = false) => {
    for (let i = 0; i < 5; i++) {
      const at = await dot(id);
      if (tap) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
      await page.waitForTimeout(250);
      if (await page.locator(`[data-joint-dot="${id}"][data-selected]`).count()) return;
    }
    throw new Error(`could not select ${id}`);
  };
  const center = (id) => page.$eval(`[data-joint-dot="${id}"]`, (el) => {
    // The point's own circle (the lock badge, when pinned, is drawn after it).
    const circles = [...el.querySelectorAll(":scope > circle")];
    const r = circles[circles.length - 1].getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const scene = async () => { await page.waitForTimeout(700); return JSON.parse(await page.evaluate((key) => localStorage.getItem(key), KEY)).figures[0]; };
  const key = (code, keyText, extra = {}) => page.evaluate(([code, keyText, extra]) => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { code, key: keyText, bubbles: true, cancelable: true, ...extra }));
  }, [code, keyText, extra]);
  const drag = async (from, dx, dy, { hold } = {}) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 6 });
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
    if (hold) await hold();
    await page.mouse.up();
  };
  const arrowTip = (name) => page.$eval(`[data-axis-arrow="${name}"] polygon`, (el) => {
    const [x, y] = el.getAttribute("points").split(" ")[0].split(",").map(Number);
    const canvas = document.querySelector("canvas").getBoundingClientRect();
    const line = el.parentElement.querySelector("line");
    const mx = (Number(line.getAttribute("x1")) + Number(line.getAttribute("x2"))) / 2, my = (Number(line.getAttribute("y1")) + Number(line.getAttribute("y2"))) / 2;
    return { tip: { x: canvas.x + x, y: canvas.y + y }, mid: { x: canvas.x + mx, y: canvas.y + my } };
  });
  const visibleArrows = () => page.$$eval("[data-axis-arrow]", (els) => els.filter((el) => el.getAttribute("visibility") === "visible").map((el) => el.getAttribute("data-axis-arrow")).sort());
  const position = async () => {
    await page.waitForTimeout(300);
    return Promise.all(["X", "Y", "Z"].map(async (axis) => Number(await page.getByLabel(`${axis} 위치 (cm)`).inputValue())));
  };
  const undo = async () => { await page.keyboard.press("Control+z"); await page.waitForTimeout(300); };
  const near = (a, b, px) => Math.hypot(a.x - b.x, a.y - b.y) <= px;
  return { read, dot, pick, center, scene, key, drag, arrowTip, visibleArrows, position, undo, near };
}

async function desktop(browser) {
  const { page, errors } = await open(browser, { width: 1440, height: 900 });
  const { dot, pick, center, scene, key, drag, arrowTip, visibleArrows, position, undo, near } = helpers(page);
  const bar = page.locator("[data-gizmo-bar]");
  const chip = page.locator("[data-ik-chip]");
  await bar.waitFor();
  assert.equal(await chip.getAttribute("aria-pressed"), "true", "IK by default");
  assert.equal(await page.getByLabel("손·발 점 드래그").count(), 0, "the view option gave way to the chip");
  await page.getByRole("tab", { name: "세부조정" }).click();

  // W on the left wrist: three world-axis arrows and the position fields (cm) instead of sliders.
  await pick("wrist_l");
  await key("KeyW", "w");
  await page.waitForTimeout(400);
  // Front view: Z points at the camera, seen end-on, so it hides; X and Y show.
  assert.deepEqual((await visibleArrows()).filter((name) => name !== "Z"), ["X", "Y"], "W shows the arrows on the wrist");
  const start = await position();
  assert.ok(start.every(Number.isFinite), `position fields read the wrist (${start})`);
  assert.equal(await page.getByRole("slider", { name: /X축 회전/ }).count(), 0, "the sliders step aside in W");
  if (shots) await page.screenshot({ path: path.join(shots, "pc-1440-w-arrows.png") });

  // Typing a position moves the hand there (IK): pulling it 15 cm in bends the elbow.
  const before = await scene();
  await page.getByLabel("X 위치 (cm)").fill(String(start[0] - 15));
  await page.getByLabel("X 위치 (cm)").press("Enter");
  const bent = await position();
  assert.ok(Math.abs(bent[0] - (start[0] - 15)) < 0.8, `typed X reached (${bent[0]} vs ${start[0] - 15})`);

  // Dragging the Y arrow moves the wrist up along Y only; the drag is one undo step.
  const typedPose = await scene();
  const yArrow = await arrowTip("Y");
  await drag(yArrow.mid, 0, -45);
  const lifted = await position();
  assert.ok(lifted[1] - bent[1] > 3, `Y rises (${bent[1]} -> ${lifted[1]})`);
  assert.ok(Math.abs(lifted[0] - bent[0]) < 0.8 && Math.abs(lifted[2] - bent[2]) < 0.8, `X and Z stay (${bent} -> ${lifted})`);
  assert.notDeepEqual((await scene()).ultimateRigPose.joints, typedPose.ultimateRigPose.joints);
  await undo();
  assert.deepEqual((await scene()).ultimateRigPose.joints, typedPose.ultimateRigPose.joints, "one Ctrl+Z undoes the whole drag");
  await undo();
  assert.deepEqual((await scene()).ultimateRigPose.joints, before.ultimateRigPose.joints, "a second Ctrl+Z undoes the typed move");

  // Too far a target says so.
  await page.getByLabel("X 위치 (cm)").fill(String(start[0] + 250));
  await page.getByLabel("X 위치 (cm)").press("Enter");
  await page.getByText("그 위치까지 닿지 않아요").first().waitFor({ timeout: 3000 });
  await undo();

  // A drag past reach: dashed line and ring to the target, a red note above the bar, gone on release.
  const reach = await dot("wrist_l");
  await drag(reach, 380, -320, { hold: async () => {
    await page.waitForTimeout(250);
    assert.equal(await page.$eval("[data-reach-target]", (el) => el.getAttribute("visibility")), "visible", "dashed ring at the target");
    assert.match(await page.locator("[data-canvas-hint][data-reach-miss]").textContent(), /팔이 닿지 않아요/);
    if (shots) await page.screenshot({ path: path.join(shots, "pc-1440-reach-miss.png") });
  } });
  await page.waitForTimeout(200);
  assert.equal(await page.$eval("[data-reach-target]", (el) => el.getAttribute("visibility")), "hidden");
  assert.equal(await page.locator("[data-reach-miss]").count(), 0);
  await undo();

  // The hips: dragging the point up lifts the whole body off the floor (a jump), one undo step.
  const standing = await scene();
  await drag(await dot("root"), 0, -60);
  const jumped = await scene();
  assert.ok(jumped.position[1] > 0.05, `the body leaves the floor (${jumped.position[1]})`);
  assert.deepEqual(jumped.ultimateRigPose.joints, standing.ultimateRigPose.joints, "a hips drag without pins keeps the pose");
  // Pushed into the floor it stays on it.
  await drag(await dot("root"), 0, 200);
  assert.ok(Math.abs((await scene()).position[1]) < 1e-3, "never below the floor");
  await undo();
  await undo();
  assert.deepEqual((await scene()).position, standing.position);

  // Pins: lock both feet on the body map, then lower the hips: the knees bend, the feet stay.
  await page.locator('[data-pin-lock="ankle_l"]').click();
  await page.locator('[data-pin-lock="ankle_r"]').click();
  assert.equal(await page.locator('[data-pin-lock="ankle_l"]').getAttribute("aria-pressed"), "true");
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-joint-dot="ankle_l"]').getAttribute("data-pinned"), "", "the pinned foot's point shows a lock");
  const feet = [await center("ankle_l"), await center("ankle_r")];
  const rootAt = await dot("root");
  let grab = null;
  await drag(rootAt, 0, 70, { hold: async () => { grab = await page.$eval("[data-joint-overlay]", (el) => el.parentElement.style.cursor); } });
  const squat = await scene();
  assert.ok(squat.ultimateRigPose.joints.knee_l?.[0] > 0.2 && squat.ultimateRigPose.joints.knee_r?.[0] > 0.2, `both knees bend (cursor mid-drag ${grab}, pressed at ${JSON.stringify(rootAt)}, now ${JSON.stringify(await dot("root"))}, selected ${await page.$eval("[data-joint-dot][data-selected]", (el) => el.getAttribute("data-joint-dot")).catch(() => "none")}, scene ${JSON.stringify(squat.position)} ${JSON.stringify(squat.ultimateRigPose.joints)}, pins ${await page.locator('[data-joint-dot="ankle_r"]').getAttribute("data-pinned")})`);
  assert.ok(near(await center("ankle_l"), feet[0], 4) && near(await center("ankle_r"), feet[1], 4), "the pinned feet stay put");
  // With joint limits on, the hips stop at the deepest squat whose feet stay flat: nothing settles after the release.
  assert.deepEqual((await scene()).ultimateRigPose.joints, squat.ultimateRigPose.joints, "the squat holds after the release");
  if (shots) await page.screenshot({ path: path.join(shots, "pc-1440-pinned-squat.png") });
  await undo();
  const unsquatted = await scene();
  assert.ok(!(unsquatted.ultimateRigPose.joints.knee_l?.[0] > 0.2), "one Ctrl+Z stands back up");
  await undo();
  await undo();
  assert.equal(await page.locator('[data-pin-lock="ankle_l"]').getAttribute("aria-pressed"), "false", "undo takes the pins back too");

  // A pinned hand stays while the chest turns (ring-free: the card's slider in E).
  await key("KeyE", "e");
  await pick("wrist_l");
  await page.getByRole("button", { name: "이 위치에 고정", exact: true }).click();
  const handAt = await center("wrist_l");
  await page.locator('[data-joint="chest"]').click();
  const slider = page.getByRole("slider", { name: /Y축 회전/ });
  await slider.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(600);
  const turned = await scene();
  assert.ok(Math.abs(turned.ultimateRigPose.joints.chest?.[1] ?? 0) > 0.15, "the chest turned");
  assert.ok(near(await center("wrist_l"), handAt, 5), "the pinned hand stays");

  // FK: hands no longer drag (W turns them), the hips still move; the pin rests.
  await chip.click();
  assert.equal(await chip.getAttribute("aria-pressed"), "false");
  await key("KeyW", "w");
  const fkBefore = await scene();
  await drag(await dot("wrist_r"), -60, 60);
  assert.deepEqual((await scene()).ultimateRigPose.joints, fkBefore.ultimateRigPose.joints, "FK: no hand dragging");
  assert.equal(await page.locator('[data-joint-dot="wrist_l"]').getAttribute("data-pinned"), "inactive", "the pin rests in FK");
  await drag(await dot("root"), 80, 0);
  const moved = await scene();
  assert.ok(Math.abs(moved.position[0] - fkBefore.position[0]) > 0.05, "FK: the hips still move the body");
  // Undo by key code: a Korean IME reports Ctrl+Z as "ㅋ".
  await page.mouse.move(2, 2);
  await key("KeyZ", "ㅋ", { ctrlKey: true });
  await page.waitForTimeout(300);
  assert.deepEqual((await scene()).position, fkBefore.position, "Ctrl+ㅋ undoes the hips drag");
  await chip.click();
  assert.equal(await chip.getAttribute("aria-pressed"), "true");
  assert.deepEqual(errors, [], "no page errors");
  await page.close();
}

async function mobile(browser) {
  const { page, errors } = await open(browser, { width: 390, height: 844 });
  const { pick, visibleArrows } = helpers(page);
  const bar = page.locator("[data-gizmo-bar]");
  await bar.waitFor();
  const chip = await page.locator("[data-ik-chip]").boundingBox();
  assert.ok(chip.height >= 44 && chip.width >= 44, `IK chip is a 44px touch target (${chip.width}x${chip.height})`);
  // The canvas toolbar's 36px buttons answer touches across 44px (an invisible ring on touch screens).
  const wide = await page.$$eval('button[aria-label="되돌리기 (Ctrl+Z)"], button[aria-label="보기 옵션"], button[aria-label="자연스러운 범위"], button[aria-label="조작 안내 (?)"]', (buttons) => buttons.map((button) => {
    const r = button.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2 + 20);
    return { label: button.getAttribute("aria-label") ?? button.textContent, size: Math.round(r.height), reaches: !!hit && (hit === button || button.contains(hit)) };
  }));
  assert.equal(wide.length, 4, `toolbar buttons found (${JSON.stringify(wide)})`);
  for (const button of wide) assert.ok(button.reaches, `${button.label}: a touch 20px below the center still hits (${button.size}px button)`);
  const barBox = await bar.boundingBox();
  const canvasBox = await page.locator("canvas").boundingBox();
  assert.ok(barBox.x >= canvasBox.x && barBox.x + barBox.width <= canvasBox.x + canvasBox.width, "the bar with the chip fits the canvas");
  await pick("wrist_r", true);
  await bar.getByRole("button", { name: "이동 (W)", exact: true }).tap();
  await page.waitForTimeout(400);
  assert.deepEqual((await visibleArrows()).filter((name) => name !== "Z"), ["X", "Y"]);
  if (shots) await page.screenshot({ path: path.join(shots, "mobile-390-w-arrows.png") });
  assert.deepEqual(errors, []);
  await page.close();
}

async function main() {
  const browser = await chromium.launch(launchOptions({ timeout: 10000 }));
  try {
    await desktop(browser);
    await mobile(browser);
    console.log("IK and pins: arrows move one axis, typed positions, reach misses, hips drag with grounding, pins, IK/FK chip, one undo step per drag.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
