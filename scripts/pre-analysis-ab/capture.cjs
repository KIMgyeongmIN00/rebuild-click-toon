/* eslint-disable @typescript-eslint/no-require-imports */
// Records real workshop captures for the pre-analysis A/B experiment.
// Start the app first (e.g. `npx next dev --webpack -p 1069`), then:
//   node scripts/pre-analysis-ab/capture.cjs <outDir> [caseId...]
// Env: TEST_BASE_URL (default http://localhost:1069), CHROME_PATH.
//
// Each case's scene (scenes.mjs) is put in the workshop's localStorage, the page
// is loaded in headless Chrome as a signed-in member, and "이미지 생성" is
// pressed. The member session, the character list and /api/generate are faked
// in the browser only (nothing reaches the database or a model): the request
// body /api/generate would have received — the captured PNG (with lens
// distortion), the pose with the live capture camera, the layout with
// landmarks — is saved as <case>.png + <case>.json.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { chromium } = require("playwright");
const { launchOptions } = require("../browser-launch.cjs");

const repo = path.resolve(__dirname, "../..");
const origin = process.env.TEST_BASE_URL || "http://localhost:1069";
const [outDir, ...only] = process.argv.slice(2);
if (!outDir) throw new Error("usage: capture.cjs <outDir> [caseId...]");

// Only the public Supabase URL is read (to fake its auth endpoint); nothing is printed.
function publicSupabaseUrl() {
  const text = fs.readFileSync(path.join(repo, ".env.local"), "utf8");
  const match = text.match(/^NEXT_PUBLIC_SUPABASE_URL=(.*)$/m);
  if (!match) throw new Error("NEXT_PUBLIC_SUPABASE_URL missing in .env.local");
  return match[1].trim().replace(/^["']|["']$/g, "").replace(/\/$/, "");
}

const CHARACTER_REF = path.join(repo, "docs/rebuild/features/generation/verification/2026-11-28-styles/00-input-character.jpeg");
const USER = { id: "00000000-0000-4000-8000-00000000ab01", aud: "authenticated", role: "authenticated", app_metadata: { provider: "fixture" }, user_metadata: {}, created_at: "2026-12-06T00:00:00Z" };

async function captureCase(browser, supabaseUrl, c) {
  const ref = new URL(supabaseUrl).hostname.split(".")[0];
  const session = {
    access_token: "fixture-access-token", refresh_token: "fixture-refresh-token", token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER,
  };
  const cookie = `sb-${ref}-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}; path=/`;
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(({ scene, cookie, userId }) => {
    localStorage.setItem("clicktoon:photo-intro-seen:guest", "1");
    localStorage.setItem(`clicktoon:photo-intro-seen:${userId}`, "1");
    localStorage.setItem("clicktoon:pose:ultimate:last:v2", JSON.stringify(scene));
    document.cookie = cookie;
  }, { scene: c.pose, cookie, userId: USER.id });

  let request = null;
  let confirmText = null;
  await context.route(`${supabaseUrl}/**`, (route) => {
    const url = route.request().url();
    if (url.includes("/auth/v1/user")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(USER) });
    if (url.includes("/auth/v1/token")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(session) });
    return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  await context.route(`${origin}/fixture/character.jpeg`, (route) => route.fulfill({ status: 200, contentType: "image/jpeg", body: fs.readFileSync(CHARACTER_REF) }));
  await context.route(`${origin}/api/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === "/api/characters") {
      const now = "2026-12-06T00:00:00Z";
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [{
        id: "kyle", owner: USER.id, name: "카일", ref_path: "fixture/character.jpeg", thumb_path: null,
        meta: { mainConcept: "밝고 장난기 많은 대학생.", outfit: "네이비 후드 집업, 흰 티셔츠, 베이지 카고 바지, 흰 운동화.", gender: "male", proportions: {}, tags: ["예시"] },
        created_at: now, updated_at: now, ref_url: `${origin}/fixture/character.jpeg`, thumb_url: null,
      }] }) });
    }
    if (url.pathname === "/api/generate" && req.method() === "POST") {
      request = JSON.parse(req.postData());
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "fixture capture", code: "FIXTURE" }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });

  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  try {
    await page.goto(`${origin}/workshop`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByText(/장면 구성 · \d\/\d/).waitFor({ timeout: 60000 });
    // Models and textures load after the panel appears.
    await page.waitForTimeout(8000);
    if (process.env.AB_DEBUG) await page.screenshot({ path: path.join(outDir, `${c.id}.before.png`) });
    await page.getByRole("button", { name: "이미지 생성", exact: true }).click();
    const proceed = page.getByRole("button", { name: "이대로 생성" });
    const deadline = Date.now() + 20000;
    while (!request && Date.now() < deadline) {
      if (await proceed.isVisible().catch(() => false)) {
        confirmText = await page.getByRole("alertdialog").innerText().catch(() => "out-of-frame confirm");
        await proceed.click();
      }
      await page.waitForTimeout(250);
    }
    if (!request) throw new Error(`${c.id}: no /api/generate request was made`);
    await page.screenshot({ path: path.join(outDir, `${c.id}.workshop.png`) });
  } finally {
    await context.close();
  }

  const png = Buffer.from(request.poseRenderDataUrl.split(",")[1], "base64");
  const { poseRenderDataUrl, ...body } = request;
  void poseRenderDataUrl;
  return { png, body, confirmText };
}

async function main() {
  const { loadCases, facingMatches } = await import("./scenes.mjs");
  const { createRequire } = require("node:module");
  const { createJiti } = createRequire(path.join(repo, "package.json"))("jiti");
  const jiti = createJiti(path.join(repo, "x.js"), { alias: { "@": repo } });
  const { figureGeometry, cameraAngle } = await jiti.import("@/lib/generation/scene-facing");
  const P = await jiti.import("@/types/pose");

  const cases = (await loadCases(repo)).filter((c) => !only.length || only.includes(c.id));
  const supabaseUrl = publicSupabaseUrl();
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch(launchOptions({ timeout: 20000 }));
  try {
    for (const c of cases) {
      const { png, body, confirmText } = await captureCase(browser, supabaseUrl, c);
      // What the server will read: the stored request pose and its capture camera.
      const pose = P.parsePoseState(body.pose);
      const facing = pose.figures.map((f) => {
        const g = figureGeometry(f, pose.camera);
        return { body: g.body.facing, bodyYaw: g.body.yawDegrees, head: g.head.facing, headYaw: g.head.yawDegrees, source: g.body.source };
      });
      const expectOk = c.expect.figures.every((e, i) => facingMatches(e.body, facing[i]?.body) && facingMatches(e.head, facing[i]?.head));
      const fixture = {
        caseId: c.id, label: c.label, expect: c.expect, capturedAt: new Date().toISOString(), origin, viewport: "1280x900@1x",
        outOfFrameConfirm: confirmText,
        png: { file: `${c.id}.png`, bytes: png.length, sha256: crypto.createHash("sha256").update(png).digest("hex") },
        serverFacing: { figures: facing, camera: cameraAngle(pose.camera), matchesExpect: expectOk },
        injectedScene: c.pose,
        request: body,
      };
      fs.writeFileSync(path.join(outDir, `${c.id}.png`), png);
      fs.writeFileSync(path.join(outDir, `${c.id}.json`), JSON.stringify(fixture, null, 2));
      console.log(c.id, `${png.length}B`, JSON.stringify(facing.map((f) => `${f.body}/${f.head}`)), fixture.serverFacing.camera.angle, expectOk ? "expect ok" : "EXPECT MISMATCH", confirmText ? "(confirmed out of frame)" : "");
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
