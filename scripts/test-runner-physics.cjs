/* eslint-disable @typescript-eslint/no-require-imports */
// The wait game's jump: quicker than the first version, same height, and every
// obstacle can still be cleared: node --test scripts/test-runner-physics.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { GRAVITY, JUMP, STAND_Y, START_SPEED, MAX_SPEED, CURSOR_X, minGap, stepJump, hits } = require("../components/pose-editor/runner-physics.ts");

const OBSTACLES = { pencil: { width: 5, height: 12 }, eraser: { width: 8, height: 5 } };

test("same height, about 20% less time up and down", () => {
  const before = { height: 200 ** 2 / (2 * 560), air: (2 * 200) / 560 };
  assert.ok(Math.abs(JUMP ** 2 / (2 * GRAVITY) - before.height) < 0.01);
  assert.ok(Math.abs((2 * -JUMP) / GRAVITY / before.air - 0.8) < 0.001);
});

/** Runs obstacles past the cursor, jumping at the given frames. */
function clears(obstacles, jumps, speed, dt) {
  let y = STAND_Y, vy = 0;
  const xs = obstacles.map((o) => o.x);
  for (let frame = 0; xs.some((x, i) => x + obstacles[i].width > CURSOR_X); frame++) {
    if (jumps.includes(frame)) {
      if (y < STAND_Y - 0.5) return false; // still in the air: the press would be ignored
      vy = JUMP;
    }
    ({ y, vy } = stepJump(y, vy, dt));
    for (let i = 0; i < xs.length; i++) {
      xs[i] -= speed * dt;
      if (hits(y, xs[i], obstacles[i].width, obstacles[i].height)) return false;
    }
  }
  return true;
}

test("each obstacle can be cleared at every speed, also on slow frames", () => {
  for (const dt of [1 / 60, 1 / 30, 0.05]) {
    for (const speed of [START_SPEED, 120, MAX_SPEED]) {
      for (const [name, size] of Object.entries(OBSTACLES)) {
        const good = [...Array(120).keys()].filter((frame) => clears([{ x: 80, ...size }], [frame], speed, dt));
        // At least 0.2s of leeway for the press.
        assert.ok(good.length * dt >= 0.2, `${name} at ${speed}px/s, dt ${dt}: ${good.length} frames`);
      }
    }
  }
});

test("two pencils at the closest spacing can both be cleared", () => {
  const dt = 1 / 60;
  for (const speed of [START_SPEED, 120, MAX_SPEED]) {
    const pair = [{ x: 80, ...OBSTACLES.pencil }, { x: 80 + minGap(speed), ...OBSTACLES.pencil }];
    const found = [...Array(90).keys()].some((first) => [...Array(90).keys()].some((later) => clears(pair, [first, first + 1 + later], speed, dt)));
    assert.ok(found, `at ${speed}px/s`);
  }
});
