/* eslint-disable @typescript-eslint/no-require-imports */
// Workroom Q/W/E modes and the gizmo bar (components/pose-editor/workshop/gizmo-bar.tsx).
// Start the app first (npm run dev); optionally set TEST_BASE_URL, CHROME_PATH and
// SCREENSHOT_DIR (saves PC and 390px screenshots there).
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const shots = process.env.SCREENSHOT_DIR;
const KEY = "clicktoon:pose:ultimate:last:v2";

async function open(browser, viewport) {
  const page = await browser.newPage({ viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });
  await page.addInitScript(() => localStorage.setItem("clicktoon:photo-intro-seen:guest", "1"));
  await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.getByText(/장면 구성 · \d\/\d/).waitFor({ timeout: 30000 });
  await page.waitForSelector("[data-joint-dot]", { state: "attached", timeout: 30000 });
  await page.waitForTimeout(3000);
  return page;
}

function helpers(page) {
  const dot = (id) => page.$eval(`[data-joint-dot="${id}"]`, (el) => {
    const r = el.querySelector("circle:last-of-type").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const selected = async () => { await page.waitForTimeout(200); return page.evaluate(() => document.querySelector("[data-joint-dot][data-selected]")?.getAttribute("data-joint-dot") ?? null); };
  const joints = async () => { await page.waitForTimeout(700); return JSON.parse(await page.evaluate((key) => localStorage.getItem(key), KEY)).figures[0].ultimateRigPose.joints; };
  const bar = page.locator("[data-gizmo-bar]");
  const pressed = async () => {
    const values = await Promise.all(["선택 (Q)", "이동 (W)", "회전 (E)"].map((name) => bar.getByRole("button", { name, exact: true }).getAttribute("aria-pressed")));
    return ["select", "move", "rotate"][values.indexOf("true")];
  };
  // The hover hint wins over the mode hint: read it with the pointer off the canvas.
  const hint = async () => { await page.mouse.move(2, 2); await page.waitForTimeout(100); return page.locator("[data-canvas-hint]").textContent(); };
  // A synthetic key as a Korean IME sends it: `key` is the jamo, `code` the physical key.
  const key = (code, keyText, extra = {}) => page.evaluate(([code, keyText, extra]) => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { code, key: keyText, bubbles: true, cancelable: true, ...extra }));
  }, [code, keyText, extra]);
  // WebGL pixels (no DOM overlay) in a box around a point: rings are the only thing that changes there.
  const pixels = (at, half = 60) => page.evaluate(([at, half]) => {
    const canvas = document.querySelector("canvas");
    const bounds = canvas.getBoundingClientRect();
    const scale = canvas.width / bounds.width;
    const copy = document.createElement("canvas");
    copy.width = canvas.width; copy.height = canvas.height;
    const context = copy.getContext("2d");
    context.drawImage(canvas, 0, 0);
    const x = Math.round((at.x - bounds.left - half) * scale), y = Math.round((at.y - bounds.top - half) * scale);
    return Array.from(context.getImageData(x, y, Math.round(half * 2 * scale), Math.round(half * 2 * scale)).data);
  }, [at, half]);
  const changed = (a, b) => { let count = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) count++; return count; };
  const still = async () => { await page.mouse.move(2, 2); await page.waitForTimeout(400); };
  const drag = async (from, dx, dy) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 6 });
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
    await page.mouse.up();
  };
  return { dot, selected, joints, bar, pressed, hint, key, pixels, changed, still, drag };
}

async function desktop(browser) {
  const page = await open(browser, { width: 1440, height: 900 });
  const { dot, selected, joints, bar, pressed, hint, key, pixels, changed, still, drag } = helpers(page);

  // Nothing selected: no bar, the hint says how to start.
  assert.equal(await bar.count(), 0, "no bar without a selected joint");
  assert.match(await hint(), /점을 눌러 관절을 골라요/);

  // A joint opens the bar in the default mode: rotate (rings, hands and feet still drag).
  const elbow = await dot("elbow_l");
  await page.mouse.click(elbow.x, elbow.y);
  assert.equal(await selected(), "elbow_l");
  await bar.waitFor();
  assert.equal(await pressed(), "rotate", "default mode keeps the rings");
  assert.match(await hint(), /링을 돌려/);
  await still();
  const withRings = await pixels(elbow);

  // Q (as a Korean IME sends it: ㅂ on KeyQ) hides the rings.
  await key("KeyQ", "ㅂ");
  assert.equal(await pressed(), "select");
  assert.equal(await hint(), "W 이동 · E 회전");
  await still();
  const bare = await pixels(elbow);
  assert.ok(changed(withRings, bare) > 150, `rings leave in select mode (${changed(withRings, bare)} px)`);

  // W on the elbow: it only rotates, so the rings come back and a toast says why.
  await bar.getByRole("button", { name: "이동 (W)", exact: true }).click();
  assert.equal(await pressed(), "rotate", "move falls back to rotate on a rotate-only joint");
  assert.match(await hint(), /^이 관절은 회전만 돼요/);
  await page.getByText("이동은 손목·발목만 돼요", { exact: false }).waitFor();
  await still();
  assert.ok(changed(await pixels(elbow), bare) > 150, "rings show again");

  // Keys that do not switch: a modifier, another physical key with the same letter, typing in a field.
  await key("KeyQ", "q", { ctrlKey: true });
  await key("KeyQ", "q", { metaKey: true });
  await key("KeyA", "q");
  assert.equal(await page.evaluate(() => document.querySelector('[data-gizmo-bar] [aria-pressed="true"]')?.getAttribute("aria-label")), "회전 (E)");
  await page.evaluate(() => { const input = document.createElement("input"); input.id = "probe-input"; document.body.append(input); });
  await page.focus("#probe-input");
  await page.keyboard.press("q");
  assert.equal(await page.inputValue("#probe-input"), "q", "the field gets the letter");
  await page.evaluate(() => document.getElementById("probe-input").remove());
  assert.notEqual(await pressed(), "select", "typing q in a field keeps the mode");
  // Inside the open 보기 menu the keys belong to it.
  await page.getByRole("button", { name: "보기 옵션" }).click();
  await page.getByLabel("관절 점 상시 표시").focus();
  await page.keyboard.press("KeyQ");
  assert.notEqual(await pressed(), "select", "the 보기 menu keeps its keys");
  await page.getByRole("button", { name: "보기 옵션" }).click();
  await page.locator("body").focus();

  // Select mode: a wrist point only selects; dragging it turns the view, never the pose.
  await key("KeyQ", "q");
  const before = await joints();
  const wrist = await dot("wrist_l");
  await drag(wrist, -80, 120);
  assert.deepEqual(await joints(), before, "no hand dragging in select mode");
  await page.keyboard.press("Escape");
  await bar.waitFor({ state: "detached" });
  // Reload to put the camera back for the next drags.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-joint-dot]", { state: "attached", timeout: 30000 });
  await page.waitForTimeout(2000);

  // The mode is editor state: a reload starts in rotate again. Move mode: the wrist drags (IK), no rings.
  const start = await dot("wrist_l");
  await page.mouse.click(start.x, start.y);
  assert.equal(await pressed(), "rotate", "a reload starts in the default mode");
  await key("KeyW", "ㅈ");
  assert.equal(await pressed(), "move");
  assert.match(await hint(), /점 끌기: 팔 전체/);
  await still();
  const moveView = await pixels(start);
  await key("KeyE", "ㄷ");
  await still();
  assert.ok(changed(await pixels(start), moveView) > 150, "rotate mode adds the wrist rings");
  await key("KeyW", "w");
  await still();
  assert.ok(changed(await pixels(start), moveView) < 40, "move mode has no rings");
  const unbent = await joints();
  await drag(start, -80, 120);
  assert.equal(await selected(), "wrist_l");
  const bent = await joints();
  assert.notDeepEqual(bent, unbent, "move mode drags the hand");
  // Rotate mode drags it too, as before the modes.
  await key("KeyE", "e");
  await drag(await dot("wrist_l"), 40, -40);
  assert.notDeepEqual(await joints(), bent, "rotate mode still drags the hand");

  // "손·발 점 드래그" off: nothing moves, so W acts as rotate and the wrist no longer drags.
  await page.getByRole("button", { name: "보기 옵션" }).click();
  await page.getByLabel("손·발 점 드래그").uncheck();
  await page.getByRole("button", { name: "보기 옵션" }).click();
  await key("KeyW", "w");
  assert.equal(await pressed(), "rotate");
  await page.getByText("손·발 점 드래그가 꺼져 있어 회전만 돼요").waitFor();
  const frozen = await joints();
  await drag(await dot("wrist_l"), -60, 60);
  assert.deepEqual(await joints(), frozen, "no hand dragging while the toggle is off");

  // Help names the modes; a dialog open keeps Q/W/E away from the canvas.
  await page.keyboard.press("?");
  await page.getByRole("region", { name: "포즈 조작 안내" }).getByText("모드", { exact: true }).waitFor();
  await page.keyboard.press("?");
  await page.evaluate(() => { const dialog = document.createElement("div"); dialog.id = "probe-dialog"; dialog.setAttribute("aria-modal", "true"); document.body.append(dialog); });
  await key("KeyQ", "q");
  assert.notEqual(await pressed(), "select", "an open dialog keeps the keys");
  await page.evaluate(() => document.getElementById("probe-dialog").remove());

  if (shots) {
    await page.getByRole("button", { name: "보기 옵션" }).click();
    await page.getByLabel("손·발 점 드래그").check();
    await page.getByRole("button", { name: "보기 옵션" }).click();
    await key("KeyE", "e");
    await page.mouse.click(...Object.values(await dot("elbow_r")));
    await still();
    await page.screenshot({ path: path.join(shots, "pc-1440-rotate.png") });
    await key("KeyQ", "q");
    await still();
    await page.screenshot({ path: path.join(shots, "pc-1440-select.png") });
  }

  // Esc clears the joint and hides the bar.
  await page.keyboard.press("Escape");
  await bar.waitFor({ state: "detached" });
  await page.close();
}

async function mobile(browser) {
  const page = await open(browser, { width: 390, height: 844 });
  const { dot, bar, pressed, still } = helpers(page);
  const wrist = await dot("wrist_r");
  await page.touchscreen.tap(wrist.x, wrist.y);
  await bar.waitFor();
  for (const name of ["선택 (Q)", "이동 (W)", "회전 (E)"]) {
    const box = await bar.getByRole("button", { name, exact: true }).boundingBox();
    assert.ok(box.height >= 44 && box.width >= 44, `${name} is a 44px touch target (${box.width}x${box.height})`);
  }
  await bar.getByRole("button", { name: "이동 (W)", exact: true }).tap();
  assert.equal(await pressed(), "move");
  // The bar stays inside the canvas frame, below the toolbar and the figure's points.
  const barBox = await bar.boundingBox();
  const canvasBox = await page.locator("canvas").boundingBox();
  assert.ok(barBox.y + barBox.height <= canvasBox.y + canvasBox.height && barBox.x >= canvasBox.x && barBox.x + barBox.width <= canvasBox.x + canvasBox.width, "bar inside the canvas");
  const lowest = await page.$$eval("[data-joint-dot][visibility='visible']", (els) => Math.max(...els.map((el) => el.getBoundingClientRect().bottom)));
  assert.ok(barBox.y > lowest, `bar below the points (${Math.round(barBox.y)} > ${Math.round(lowest)})`);
  if (shots) { await still(); await page.screenshot({ path: path.join(shots, "mobile-390-move.png") }); }
  await page.close();
}

async function main() {
  const browser = await chromium.launch(launchOptions({ timeout: 10000 }));
  try {
    await desktop(browser);
    await mobile(browser);
    console.log("Gizmo modes: bar on selection, Q/W/E by key code and buttons, rings and hand dragging per mode, guarded keys.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
