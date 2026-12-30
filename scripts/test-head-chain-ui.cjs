/* eslint-disable @typescript-eslint/no-require-imports */
// Browser regression test for QA-07. Start the rebuild app first: npm run dev
// Optionally set TEST_BASE_URL and CHROME_PATH (DEBUG_HEAD_CHAIN=1 logs each try).
// Dragging a head ring past the head limit must turn neck1 and then neck
// (lib/pose/head-chain.ts); dragging back must restore them. In the workshop
// the whole drag must be one undo step.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { launchOptions } = require("./browser-launch.cjs");

const origin = process.env.TEST_BASE_URL || "http://localhost:1059";
const debug = (...args) => { if (process.env.DEBUG_HEAD_CHAIN) console.log(...args); };
// Upper limit in degrees per axis (lib/pose/ultimate-rig-limits.ts, the same for head, neck1, neck).
const LIMITS = [20, 30, 15];

async function main() {
  const browser = await chromium.launch(launchOptions({ timeout: 10000 }));
  try {
    await studio(browser);
    await workshop(browser);
  } finally {
    await browser.close();
  }
}

/** /studio/new-rig: per-joint sliders show every value during one drag. */
async function studio(browser) {
  const context = await browser.newContext({ locale: "ko-KR", viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(`${origin}/studio/new-rig`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await page.getByRole("heading", { name: "새 모델 포즈 작업실" }).waitFor({ timeout: 20000 });
    await page.locator("canvas").waitFor({ state: "visible" });
    await page.waitForTimeout(3000);
    const bounds = await page.locator("canvas").boundingBox();
    assert.ok(bounds, "캔버스 위치를 확인해야 합니다.");
    const joint = page.locator("label").filter({ hasText: "관절" }).locator("select");
    const axes = ["X", "Y", "Z"].map((axis) => page.locator("label").filter({ hasText: new RegExp(`^${axis}:`) }).locator('input[type="range"]'));
    const read = async (id) => { await joint.selectOption(id); return Promise.all(axes.map((axis) => axis.inputValue().then(Number))); };

    // Click up the body's centre line until a click selects the head (its rings
    // then stay visible). Clicking a rotation-only point never turns it.
    const head = { x: bounds.x + bounds.width / 2, y: 0 };
    for (let dy = -20; dy >= -160; dy -= 2) {
      head.y = bounds.y + bounds.height / 2 + dy;
      // A selected neck keeps its rings up, which would catch the next click: release it.
      await page.keyboard.press("Escape");
      await page.mouse.move(bounds.x + 20, bounds.y + 20);
      await page.waitForTimeout(30);
      await page.mouse.move(head.x, head.y);
      await page.mouse.down();
      await page.mouse.up();
      if (await joint.inputValue() === "head") break;
    }
    assert.equal(await joint.inputValue(), "head", "머리 점을 누르면 머리가 선택되어야 합니다.");
    let grab = null;
    for (const [ox, oy] of [[14, -15], [15, -14], [20, 0], [-14, -15], [0, -21], [0, 21]]) {
      await page.mouse.move(head.x, head.y);
      await page.waitForTimeout(100);
      await page.mouse.move(head.x + ox, head.y + oy);
      await page.waitForTimeout(100);
      await page.mouse.down();
      await page.waitForTimeout(100);
      // Probe: a small move tells which ring (axis) this is.
      await page.mouse.move(head.x + ox + 6, head.y + oy, { steps: 3 });
      await page.waitForTimeout(100);
      const value = await joint.inputValue();
      const probe = await Promise.all(axes.map((axis) => axis.inputValue().then(Number)));
      debug("studio probe", ox, oy, value, probe);
      if (value === "head" && probe.filter((degrees) => degrees !== 0).length === 1) {
        grab = { x: head.x + ox, y: head.y + oy, axis: probe.findIndex((degrees) => degrees !== 0) };
        break;
      }
      await page.mouse.move(head.x + ox, head.y + oy, { steps: 3 });
      await page.mouse.up();
      await page.waitForTimeout(100);
    }
    assert.ok(grab, "머리 링 하나를 잡아야 합니다.");
    const { x: gx, y: gy, axis } = grab;
    const limit = LIMITS[axis];
    const chain = async () => ({ head: await read("head"), neck1: await read("neck1"), neck: await read("neck") });
    const on = (state) => [state.head[axis], state.neck1[axis], state.neck[axis]];
    // The whole check stays inside one drag, which computes from its start pose (rest).
    // 0.01 rad per pixel, so 400px ≈ 229°, far past the three ranges together.
    await page.mouse.move(gx + 400, gy, { steps: 10 });
    await page.waitForTimeout(150);
    const far = await chain();
    // Back to (limit + 6)° from the start: the neck lets go first, neck1 keeps 6°.
    await page.mouse.move(gx + Math.round((limit + 6) * Math.PI / 180 * 100), gy, { steps: 10 });
    await page.waitForTimeout(150);
    const unwinding = await chain();
    await page.mouse.move(gx, gy, { steps: 10 });
    await page.waitForTimeout(150);
    const back = await chain();
    await page.mouse.up();
    console.log(`새 모델 작업실 axis ${"XYZ"[axis]} (limit ${limit}°) [head, neck1, neck]: far ${JSON.stringify(on(far))}, unwinding ${JSON.stringify(on(unwinding))}, back ${JSON.stringify(on(back))}`);
    assert.deepEqual(on(far), [limit, limit, limit], "머리 한계를 넘긴 회전은 목 2, 목 순서로 이어받고 합계는 세 범위의 합에서 멈춰야 합니다.");
    for (const state of [far, unwinding, back]) {
      for (const id of ["head", "neck1", "neck"]) assert.ok(state[id].every((degrees, i) => i === axis || degrees === 0), "다른 축은 변하면 안 됩니다.");
    }
    assert.deepEqual(on(unwinding), [limit, 6, 0], "되돌릴 때는 목부터 풀려야 합니다.");
    assert.deepEqual(on(back), [0, 0, 0], "시작 위치로 돌아오면 세 관절 모두 시작 각도로 돌아와야 합니다.");
  } finally {
    await context.close();
  }
}

/** Workshop (guest): the chain applies there too, and one drag is one undo step. */
async function workshop(browser) {
  const context = await browser.newContext({ locale: "ko-KR", viewport: { width: 1280, height: 900 } });
  await context.addInitScript(() => { localStorage.setItem("clicktoon:photo-intro-seen:guest", "1"); localStorage.setItem("clicktoon:workshop-guide-seen", "1"); });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded", timeout: 20000 });
    await page.getByText(/장면 구성 · \d\/\d/).waitFor({ timeout: 30000 });
    await page.waitForTimeout(3000);
    const bounds = await page.locator("canvas").first().boundingBox();
    assert.ok(bounds, "캔버스 위치를 확인해야 합니다.");
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    // The scene is saved 300ms after each change (app/(app)/workshop/page.tsx); read it in degrees.
    const joints = async () => {
      await page.waitForTimeout(800);
      const raw = await page.evaluate(() => localStorage.getItem("clicktoon:pose:ultimate:last:v2"));
      const saved = JSON.parse(raw).figures[0].ultimateRigPose.joints;
      return Object.fromEntries(Object.entries(saved).map(([id, r]) => [id, r.map((v) => Math.round(v * 180 / Math.PI))]));
    };
    assert.deepEqual(await joints(), {}, "기본 장면은 관절 회전이 없어야 합니다.");
    // Default camera: 50° FOV about 4 units away, so the 0.18-unit rings are this many pixels wide.
    const ring = bounds.height / (2 * 4 * Math.tan(25 * Math.PI / 180)) * 0.18;
    // The head and neck points overlap on screen. Walk up from the neck: click a
    // point, drag its face-on (Z) ring up-right past every limit, and undo if the
    // drag turned anything other than the head.
    let after = null;
    for (let dy = -60; dy >= -140 && !after; dy -= 5) {
      await page.mouse.move(cx, cy + dy);
      await page.mouse.down();
      await page.mouse.up();
      const gx = cx + ring * Math.SQRT1_2;
      const gy = cy + dy - ring * Math.SQRT1_2;
      await page.mouse.move(gx, gy);
      await page.waitForTimeout(100);
      await page.mouse.down();
      await page.mouse.move(gx + 6, gy, { steps: 3 });
      await page.mouse.move(gx + 400, gy, { steps: 12 });
      await page.mouse.up();
      const now = await joints();
      debug("workshop try", dy, JSON.stringify(now));
      if (now.head) { after = now; break; }
      if (Object.keys(now).length) {
        await page.keyboard.press("ControlOrMeta+z");
        assert.deepEqual(await joints(), {}, "다른 관절을 돌린 시도는 되돌려져야 합니다.");
      }
    }
    assert.ok(after, "작업실에서 머리 링을 잡아야 합니다.");
    const axis = after.head.findIndex((degrees) => degrees !== 0);
    const limit = LIMITS[axis];
    console.log(`작업실 axis ${"XYZ"[axis]}: ${JSON.stringify(after)}`);
    assert.deepEqual(Object.keys(after).sort(), ["head", "neck", "neck1"]);
    for (const id of ["head", "neck1", "neck"]) assert.equal(after[id][axis], limit, `${id}가 한계(${limit}°)까지 이어 돌아야 합니다.`);
    // One undo returns all three joints together; redo brings them back together.
    await page.keyboard.press("ControlOrMeta+z");
    const undone = await joints();
    for (const id of ["head", "neck1", "neck"]) assert.deepEqual(undone[id] ?? [0, 0, 0], [0, 0, 0], `되돌리기 한 번에 ${id}도 함께 돌아와야 합니다.`);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    assert.deepEqual(await joints(), after, "다시 실행하면 세 관절이 함께 돌아와야 합니다.");
    console.log("작업실: 머리 링 드래그가 목까지 이어지고, 되돌리기·다시 실행은 한 단계로 묶입니다.");
  } finally {
    await context.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
