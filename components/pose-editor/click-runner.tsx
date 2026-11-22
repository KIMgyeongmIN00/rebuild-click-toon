"use client";

import { useEffect, useRef, useState } from "react";

/**
 * ClickToon's wait game, in the spirit of the offline dinosaur: the pixel
 * cursor from the favicon runs along a sketchbook line and jumps over
 * pencils and erasers. Before the first jump it idles as a clicking cursor,
 * which doubles as the brand spinner. Space, ↑, click or tap to jump.
 */
const W = 160, H = 60, GROUND = 52;
const COLORS: Record<string, string> = { B: "#1a1523", W: "#9348ff", Y: "#ffd24a", P: "#ff8fb1", S: "#f2e6d8", G: "#6b6475", K: "#ffffff" };
// Same drawing as app/icon.svg (scripts/generate-favicon.mjs).
const CURSOR = [
  "B.........", "BB........", "BWB.......", "BWWB......", "BWWWB.....", "BWWWWB....", "BWWWWWB...", "BWWWWWWB..",
  "BWWWWWWWB.", "BWWWWWBBBB", "BWWBWWB...", "BWB.BWWB..", "BB..BWWB..", "B....BWWB.", ".....BWWB.", "......BB..",
];
const PENCIL = ["..B..", ".BGB.", ".SGS.", "BSSSB", "BYYYB", "BYYYB", "BYYYB", "BYYYB", "BYYYB", "BPPPB", "BPPPB", "BBBBB"];
const ERASER = ["BBBBBBBB", "BPPPPKKB", "BPPPPKKB", "BPPPPKKB", "BBBBBBBB"];
const SPRITES = [PENCIL, ERASER];
const GRAVITY = 560, JUMP = -200, START_SPEED = 72, MAX_SPEED = 170;
const BEST_KEY = "clicktoon:runner-best";

type Obstacle = { x: number; sprite: string[] };
type Phase = "idle" | "play" | "over";

function drawSprite(ctx: CanvasRenderingContext2D, sprite: string[], x: number, y: number) {
  sprite.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const color = COLORS[row[dx]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x) + dx, Math.round(y) + dy, 1, 1);
    }
  });
}

const readBest = () => { try { return Number(window.localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; } };
const writeBest = (value: number) => { try { window.localStorage.setItem(BEST_KEY, String(value)); } catch { /* best score lasts this visit */ } };

export function ClickRunner() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const game = useRef({ phase: "idle" as Phase, y: GROUND - CURSOR.length, vy: 0, speed: START_SPEED, distance: 0, obstacles: [] as Obstacle[], nextGap: 90, sinceSpawn: 0, time: 0 });

  useEffect(() => { setBest(readBest()); }, []);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const g = game.current;
    const reset = () => Object.assign(g, { y: GROUND - CURSOR.length, vy: 0, speed: START_SPEED, distance: 0, obstacles: [], nextGap: 90, sinceSpawn: 0 });
    const jump = () => {
      if (g.phase !== "play") { reset(); g.phase = "play"; setPhase("play"); setScore(0); }
      if (g.y >= GROUND - CURSOR.length - 0.5) g.vy = JUMP;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === " " || event.key === "ArrowUp") { event.preventDefault(); jump(); }
    };
    const onPointer = (event: PointerEvent) => { event.preventDefault(); jump(); };
    const element = canvas.current!;
    window.addEventListener("keydown", onKey);
    element.addEventListener("pointerdown", onPointer);

    let frame = 0, last = performance.now(), shown = -1;
    const cursorX = 24;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      g.time += dt;
      ctx.clearRect(0, 0, W, H);

      // Sketchbook ground: a line with dashes that scroll while running.
      ctx.fillStyle = COLORS.B;
      ctx.fillRect(0, GROUND, W, 1);
      ctx.fillStyle = COLORS.G;
      const offset = Math.floor(g.distance) % 12;
      for (let x = -offset; x < W; x += 12) ctx.fillRect(x, GROUND + 4, 4, 1);

      if (g.phase === "idle") {
        // Brand spinner: the cursor clicks and sends out a ring.
        const beat = (g.time % 0.9) / 0.9;
        const pressed = beat < 0.18;
        const cx = W / 2 - 5, cy = 22;
        if (beat > 0.12) {
          ctx.strokeStyle = COLORS.W;
          ctx.globalAlpha = 1 - beat;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(cx + 0.5, cy + 0.5, 2 + beat * 16, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        drawSprite(ctx, CURSOR, cx + (pressed ? 1 : 0), cy + (pressed ? 1 : 0));
      } else {
        if (g.phase === "play") {
          g.speed = Math.min(MAX_SPEED, g.speed + dt * 3);
          g.distance += g.speed * dt;
          g.vy += GRAVITY * dt;
          g.y = Math.min(GROUND - CURSOR.length, g.y + g.vy * dt);
          if (g.y >= GROUND - CURSOR.length) g.vy = 0;
          for (const obstacle of g.obstacles) obstacle.x -= g.speed * dt;
          g.obstacles = g.obstacles.filter((obstacle) => obstacle.x > -12);
          // Spawn by distance run since the last obstacle. Measuring from the
          // screen edge stopped working once the gap outgrew the screen and
          // no obstacle was left on it: nothing ever spawned again.
          g.sinceSpawn += g.speed * dt;
          if (g.sinceSpawn >= g.nextGap) {
            g.obstacles.push({ x: W + 2, sprite: SPRITES[Math.random() < 0.55 ? 0 : 1] });
            g.sinceSpawn = 0;
            g.nextGap = 60 + Math.random() * 70 + g.speed * 0.2;
          }
          // Collide on the cursor's body, not its empty corners.
          for (const { x, sprite } of g.obstacles) {
            const top = GROUND - sprite.length;
            if (cursorX + 1 < x + sprite[0].length - 1 && cursorX + 7 > x + 1 && g.y + CURSOR.length - 1 > top + 1) {
              g.phase = "over";
              setPhase("over");
              const final = Math.floor(g.distance / 5);
              if (final > readBest()) { writeBest(final); setBest(final); }
            }
          }
        }
        for (const { x, sprite } of g.obstacles) drawSprite(ctx, sprite, x, GROUND - sprite.length);
        // Legs: the cursor tip taps the ground while running.
        const step = g.phase === "play" && g.y >= GROUND - CURSOR.length - 0.5 && Math.floor(g.distance / 6) % 2 === 0;
        drawSprite(ctx, CURSOR, cursorX, g.y - (step ? 1 : 0));
      }
      const current = Math.floor(g.distance / 5);
      if (current !== shown && frame % 4 === 0) { shown = current; setScore(current); }
      frame++;
      raf = requestAnimationFrame(loop);
    };
    let raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      element.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  return (
    <div className="w-full select-none">
      <div className="mb-1 flex justify-between font-mono text-[10px] tabular-nums text-[var(--muted)]">
        <span>최고 {String(best).padStart(5, "0")}</span>
        <span className="text-[var(--foreground)]">{String(score).padStart(5, "0")}</span>
      </div>
      <div className="relative overflow-hidden rounded-xl border border-[var(--border)] bg-[#fbf8ff]">
        <canvas ref={canvas} width={W} height={H} aria-label="기다리는 동안 하는 점프 게임. 스페이스나 클릭으로 점프" className="block h-auto w-full cursor-pointer touch-none [image-rendering:pixelated]" />
        {phase !== "play" && (
          <p className="pointer-events-none absolute inset-x-0 top-2 text-center text-[11px] font-medium text-[var(--accent)]">
            {phase === "idle" ? "스페이스·클릭으로 점프해서 놀아 보세요" : `앗! ${score}점 · 다시 하려면 클릭`}
          </p>
        )}
      </div>
    </div>
  );
}
