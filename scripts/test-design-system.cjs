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

// 결제·정책 중앙화(F) 세션이 소유한 화면. 여기 남은 항목은 F 계약 뒤에 맞춘다.
const OWNED_BY_PAYMENTS = [
  "app/(app)/pricing/page.tsx",
  "components/account/plan-panel.tsx",
  "components/payments/payapp-button.tsx",
];
const outsidePayments = (hits) => hits.filter((hit) => !OWNED_BY_PAYMENTS.some((file) => hit.startsWith(`${file}:`)));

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
  assert.equal(listed.length, 16);
  for (const [name, value] of listed) assert.equal(tokens[name], value, name);
});

test("buttons and inputs are squared, cards use the card radius", () => {
  const button = read("components/ui/button.tsx");
  assert.deepEqual(rounded(button), ["rounded-md", "rounded"]);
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

test("no wide letter spacing outside the payment screens", () => {
  const wide = matches(screens, /tracking-(?:wide[a-z]*|\[0?\.\d+em\])/g);
  assert.deepEqual(outsidePayments(wide), []);
  assert.doesNotMatch(read("components/ui/label.tsx"), /tracking-/);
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

test("the example badge keeps its contrast on a white picture", () => {
  const feed = read("components/home/composition-feed.tsx");
  const badge = feed.match(/bg-\[var\(--foreground\)\]\/(\d+) px-2 py-1 text-\[10px\] text-\[var\(--accent-fg\)\]">운영 예시/);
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
