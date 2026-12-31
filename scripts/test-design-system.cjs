/* eslint-disable @typescript-eslint/no-require-imports */
// Design system sync (DESIGN.md 2장·9장): shared primitives, tokens, letter spacing, overlays and
// the sign-in screens. Reads source only — no app, no browser, no network.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function tsxFiles(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(file);
    return entry.name.endsWith(".tsx") ? [file] : [];
  });
}

function matches(files, pattern) {
  return files.flatMap((file) => read(file).split("\n").flatMap((line, index) => {
    const found = line.match(pattern);
    return found ? found.map((hit) => `${file}:${index + 1} ${hit}`) : [];
  }));
}

const screens = [...tsxFiles("app"), ...tsxFiles("components")];

const rounded = (source) => source.match(/(?<![\w-])rounded(?:-[a-z0-9]+)*(?![\w-])/g) ?? [];

function rootTokens(css) {
  const block = css.match(/:root\s*\{([\s\S]*?)\n\}/)[1];
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const hexToRgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
const over = (color, alpha, backdrop) => color.map((value, index) => value * alpha + backdrop[index] * (1 - alpha));

test("the CSS tokens carry the values DESIGN.md lists", () => {
  const tokens = rootTokens(read("app/globals.css"));
  const listed = [...read("DESIGN.md").matchAll(/^\| ((?:`--[\w-]+`(?: · )?)+) \| ((?:`#[0-9a-f]{6}`(?: · )?)+) \|/gm)]
    .flatMap(([, names, values]) => {
      const keys = names.match(/--[\w-]+/g);
      return values.match(/#[0-9a-f]{6}/g).map((value, index) => [keys[index], value]);
    });
  assert.equal(listed.length, 25);
  // Every plain color in :root has a row in the document.
  assert.deepEqual(Object.keys(tokens).filter((name) => tokens[name].startsWith("#")).sort(), listed.map(([name]) => name).sort());
  for (const [name, value] of listed) assert.equal(tokens[name], value, name);
});

test("buttons and inputs are squared, cards use the card radius", () => {
  const button = read("components/ui/button.tsx");
  // 6px, 4px for small and text buttons; round only for buttons floating on the canvas or a picture.
  assert.deepEqual([...new Set(rounded(button))].sort(), ["rounded", "rounded-full", "rounded-md"]);
  assert.match(button, /const CONTROL = "[^"]*\brounded-md\b/);
  assert.match(button, /sm: "h-8 rounded px-3 text-xs"/);
  assert.deepEqual(rounded(read("components/ui/input.tsx")), ["rounded-md"]);
  assert.deepEqual(rounded(read("components/ui/textarea.tsx")), ["rounded-md"]);
  assert.deepEqual(rounded(read("components/ui/card.tsx")), ["rounded-lg"]);
});

test("button sizes keep the documented heights", () => {
  const button = read("components/ui/button.tsx");
  assert.match(button, /default: "h-9 /);
  assert.match(button, /sm: "h-8 /);
  assert.match(button, /lg: "h-10 /);
  assert.match(button, /icon: "h-9 w-9"/);
  assert.match(button, /focus-visible:ring-2 focus-visible:ring-\[var\(--accent\)\]\/50/);
});

test("callers do not restate the shared button radius", () => {
  // The confirm dialog and the result dialog used to pin rounded-md on top of a rounder Button.
  const pinned = matches(screens, /<Button\b[^>]*\brounded-md\b|buttonVariants\([^)]*\)[^)]*\brounded-md\b/g);
  assert.deepEqual(pinned, []);
});

test("no wide letter spacing across all screens", () => {
  const wide = matches(screens, /tracking-(?:wide[a-z]*|\[0?\.\d+em\])/g);
  assert.deepEqual(wide, []);
  assert.doesNotMatch(read("components/ui/label.tsx"), /tracking-/);
});

test("pricing and payment result copy stays left aligned", () => {
  for (const route of ["pricing", "charge/success", "charge/fail"]) {
    const screen = read(`app/(app)/${route}/page.tsx`);
    assert.doesNotMatch(screen, /text-center/);
    assert.match(screen, /text-left/);
  }
});

test("the sign-in screens use tokens, not literal colors", () => {
  for (const file of ["app/login/page.tsx", "app/signup/page.tsx", "app/auth/consent/page.tsx"]) {
    assert.deepEqual(matches([file], /#[0-9a-fA-F]{3,8}\b|\b(?:bg|text|border)-(?:black|white)\b/g), [], file);
  }
});

test("text on the sign-in screens is left aligned", () => {
  // The brand panel's logo lockup (logo + one caption line) is the only centered block.
  assert.deepEqual(matches(["app/login/page.tsx"], /text-center/g).length, 1);
  assert.match(read("app/login/page.tsx"), /text-center mix-blend-multiply/);
  assert.deepEqual(matches(["app/signup/page.tsx", "app/auth/consent/page.tsx"], /text-center/g), []);
});

test("the sign-in screens keep to the squared shapes", () => {
  const soft = matches(["app/login/page.tsx", "app/signup/page.tsx"], /rounded-(?:xl|2xl|3xl|full)/g);
  assert.deepEqual(soft, []);
});

test("the home feed overlay is the brand scrim, not black", () => {
  const feed = read("components/home/composition-feed.tsx");
  assert.doesNotMatch(feed, /(?:from|via|to)-black/);
  assert.match(feed, /bg-\[image:var\(--gradient-scrim\)\]/);
  const css = read("app/globals.css");
  const scrim = css.match(/--gradient-scrim:\s*linear-gradient\(([\s\S]*?)\);/);
  assert.ok(scrim, "--gradient-scrim is defined");
  assert.doesNotMatch(scrim[1], /black|white|#[0-9a-f]{3,8}|\brgba?\(/i);
  assert.match(scrim[1], /var\(--foreground\)/);
});

test("white text stays readable on the scrim over a white picture", () => {
  const css = read("app/globals.css");
  const tokens = rootTokens(css);
  const scrim = css.match(/--gradient-scrim:\s*linear-gradient\(([\s\S]*?)\);/)[1];
  const stops = [...scrim.matchAll(/var\(--foreground\)\s+(\d+)%/g)].map(([, percent]) => Number(percent) / 100);
  assert.ok(stops.length >= 2);
  const white = [255, 255, 255];
  // The like/view counts sit on the last stop; the worst case is a white picture underneath.
  const bottom = over(hexToRgb(tokens["--foreground"]), stops.at(-1), white);
  assert.ok(contrast(hexToRgb(tokens["--accent-fg"]), bottom) >= 4.5, `bottom stop ${contrast(white, bottom).toFixed(2)}:1`);
  assert.ok(stops.every((stop, index) => index === 0 || stop >= stops[index - 1]), "darker towards the bottom");
});

test("the always visible card buttons are readable over a white picture", () => {
  const feed = read("components/home/composition-feed.tsx");
  assert.match(feed, /bg-\[image:var\(--gradient-scrim-foot\)\]/);
  assert.doesNotMatch(feed.match(/const MAKE_BUTTON = "([^"]+)"/)[1], /opacity-0|group-hover/, "no hover needed");
  const css = read("app/globals.css");
  const foot = css.match(/--gradient-scrim-foot:\s*linear-gradient\(([\s\S]*?)\);/)[1];
  const stops = [...foot.matchAll(/var\(--foreground\)\s+(\d+)%/g)].map(([, percent]) => Number(percent) / 100);
  assert.equal(stops.length, 2);
  const tokens = rootTokens(css);
  for (const stop of stops) {
    const ratio = contrast(hexToRgb(tokens["--accent-fg"]), over(hexToRgb(tokens["--foreground"]), stop, [255, 255, 255]));
    assert.ok(ratio >= 4.5, `${stop}: ${ratio.toFixed(2)}:1`);
  }
});

test("the example badge keeps its contrast on a white picture", () => {
  const feed = read("components/home/composition-feed.tsx");
  const badge = feed.match(/bg-\[var\(--foreground\)\]\/(\d+) px-2 py-1 text-\[10px\] text-\[var\(--accent-fg\)\]">\{t\("운영 예시"\)\}/);
  assert.ok(badge, "the badge uses the foreground token");
  const tokens = rootTokens(read("app/globals.css"));
  const surface = over(hexToRgb(tokens["--foreground"]), Number(badge[1]) / 100, [255, 255, 255]);
  assert.ok(contrast([255, 255, 255], surface) >= 4.5);
});

test("the primary button's white label meets 4.5:1 on the accent", () => {
  const tokens = rootTokens(read("app/globals.css"));
  assert.ok(contrast(hexToRgb(tokens["--accent-fg"]), hexToRgb(tokens["--accent"])) >= 4.5);
  assert.ok(contrast(hexToRgb(tokens["--muted"]), hexToRgb(tokens["--background"])) >= 4.5);
  assert.ok(contrast(hexToRgb(tokens["--foreground"]), hexToRgb(tokens["--background"])) >= 4.5);
});

// A color written into a screen cannot be changed from globals.css. These files draw something that
// is not page UI: WebGL materials and lights, exported pictures, a cursor image, a pixel sprite.
const COLOR_EXCEPTIONS = {
  "components/pose-editor/click-runner.tsx": "pixel sprite",
  "components/pose-editor/figure-mannequin.tsx": "WebGL",
  "components/pose-editor/scene.tsx": "WebGL",
  "components/pose-editor/ultimate-rig-studio.tsx": "WebGL axes",
  "components/pose-editor/light-pad.tsx": "shaded ball that previews the light",
  "components/pose-editor/photo-pose-flow.tsx": "exported picture",
  "components/pose-editor/photo-pose-review.tsx": "WebGL tint",
  "components/profile/profile-settings.tsx": "exported picture",
  "components/pose-editor/workshop/gizmo-bar.tsx": "cursor image",
  "components/pose-editor/workshop/generation-drawer.tsx": "copy that names the output color",
};

test("screens take every color from a token", () => {
  const files = [...screens];
  const literal = matches(files, /#[0-9a-fA-F]{6}\b|\brgba?\(/g);
  const found = new Set(literal.map((hit) => hit.split(":")[0]));
  assert.deepEqual([...found].filter((file) => !COLOR_EXCEPTIONS[file]), []);
  assert.deepEqual(Object.keys(COLOR_EXCEPTIONS).filter((file) => !found.has(file)), [], "remove exceptions that are gone");
  // Exceptions cover values passed to a renderer, never a class name.
  assert.deepEqual(matches(files, /-\[(?:#[0-9a-fA-F]{3,8}|rgba?\()/g), []);
  assert.deepEqual(matches(files, /\b(?:bg|text|border|ring|from|via|to|fill|stroke|outline|divide|accent)-(?:white|black|(?:gray|slate|zinc|neutral|stone|red|orange|amber|yellow|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose)-\d+)/g), []);
  assert.deepEqual(matches(files, /\bdark:/g), [], "light theme only");
});

test("every token a screen names exists", () => {
  const tokens = rootTokens(read("app/globals.css"));
  const named = matches(screens, /var\(--[a-z][\w-]*\)/g).map((hit) => hit.match(/--[\w-]+/)[0]);
  // Set by the screens themselves: the feed's card slots (--w2, --t3 …) and the workshop's panel width.
  assert.deepEqual([...new Set(named)].filter((name) => !tokens[name] && name !== "--panel-width" && !/^--[wtlh][2-4]$/.test(name)), []);
});

test("WebGL colors match their tokens", () => {
  const tokens = rootTokens(read("app/globals.css"));
  const canvas = read("lib/pose/canvas-colors.ts");
  assert.ok(canvas.includes(`CANVAS_SURROUND = "${tokens["--canvas-surround"]}"`));
  assert.ok(canvas.includes(`FIGURE_MOVING = "${tokens["--figure-moving"]}"`));
  assert.ok(read("components/pose-editor/photo-pose-review.tsx").includes(`EXCLUDED_COLOR = "${tokens["--muted"]}"`));
  const figures = [...read("lib/pose/figure-colors.ts").matchAll(/hex: "(#[0-9a-f]{6})"/g)].map(([, hex]) => hex);
  assert.deepEqual(figures, [tokens["--figure-1"], tokens["--figure-2"]]);
});

test("cards stop at 8px and only dialogs reach 12px", () => {
  assert.deepEqual(matches(screens, /\brounded-(?:[trbl]-)?(?:2xl|3xl)\b/g), []);
  const wide = matches(screens, /\brounded-(?:t-)?xl\b/g).map((hit) => hit.split(":")[0]);
  assert.deepEqual([...new Set(wide)].sort(), [
    "components/characters/choice-group.tsx", "components/characters/share-panel.tsx",
    "components/cookie-consent.tsx",
    "components/home/feed-detail.tsx",
    "components/home/make-from-work.tsx",
    "components/payments/payapp-button.tsx",
    "components/pose-editor/busy-overlay.tsx",
    "components/pose-editor/photo-pose-flow.tsx",
    "components/pose-editor/photo-pose-review.tsx",
    "components/pose-editor/workshop/resume-generation-dialog.tsx",
    "components/pose-editor/workshop/save-scene-dialog.tsx",
    "components/profile-menu.tsx",
    "components/result-detail-dialog.tsx",
    "components/ui/confirm-dialog.tsx",
  ]);
});

test("the shared selected look stays readable and is the only filled one", () => {
  const tokens = rootTokens(read("app/globals.css"));
  const [accent, page, soft, muted, warning] = ["--accent", "--background", "--surface-2", "--muted", "--warning"].map((name) => hexToRgb(tokens[name]));
  assert.match(read("lib/ui/selected.ts"), /bg-\[var\(--accent\)\]\/10/);
  assert.ok(contrast(accent, over(accent, 0.1, page)) >= 4.5);
  assert.ok(contrast(muted, soft) >= 4.5);
  assert.ok(contrast(warning, over(warning, 0.1, page)) >= 4.5);
});

test("every button comes from components/ui", () => {
  const callers = screens.filter((file) => !file.startsWith("components/ui/"));
  assert.deepEqual(matches(callers, /<button\b/g), []);
  // A link drawn as a filled button is a ButtonLink; a button inside a link is invalid HTML.
  assert.deepEqual(matches(callers, /<(?:Link|a)\b[^>]*\bbg-\[var\(--accent\)\](?!\/)/g), []);
  for (const file of callers) assert.doesNotMatch(read(file), /<Link\b[^<]*>\s*<Button\b/, file);
});

test("selected looks and empty screens each have one source", () => {
  const callers = screens.filter((file) => !file.startsWith("components/ui/"));
  assert.deepEqual(matches(callers, /ring-1 ring-\[var\(--accent\)\]/g), []);
  const empty = read("components/ui/empty-state.tsx");
  assert.match(empty, /items-center/);
  assert.match(empty, /text-center/);
  for (const file of ["app/(app)/gallery/page.tsx", "app/(app)/characters/page.tsx", "app/(app)/characters/[id]/page.tsx", "components/account/payments-panel.tsx", "components/account/usage-panel.tsx", "components/account/credits-panel.tsx", "components/home/composition-feed.tsx", "components/profile/creator-profile-view.tsx"]) {
    assert.match(read(file), /<EmptyState\b/, file);
  }
});

test("Pretendard is served from this site, in pieces, with its license", () => {
  const dir = "app/fonts/pretendard";
  const css = read(`${dir}/pretendard.css`);
  const pieces = [...css.matchAll(/url\(\.\/([^)]+)\)/g)].map(([, file]) => file);
  assert.equal(pieces.length, 92);
  for (const file of pieces) assert.ok(fs.existsSync(path.join(root, dir, file)), file);
  assert.equal((css.match(/unicode-range:/g) ?? []).length, pieces.length);
  assert.equal((css.match(/font-display: swap/g) ?? []).length, pieces.length);
  assert.doesNotMatch(css, /https?:\/\/(?!github\.com|scripts\.sil\.org)/);
  assert.match(read(`${dir}/LICENSE.txt`), /SIL OPEN FONT LICENSE/i);
  assert.match(read("app/globals.css"), /--font-sans: "Pretendard Variable"/);
  assert.match(read("app/layout.tsx"), /fonts\/pretendard\/pretendard\.css/);
  // Without a long cache every visit would ask the server about each piece again.
  assert.match(read("public/_headers"), /\/_next\/static\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/);
});
