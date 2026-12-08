/**
 * Jump and collision rules of the wait game (click-runner.tsx), in canvas
 * pixels and seconds. A faster jump keeps its height when the jump speed is
 * scaled by k and gravity by k²; here k = 1.25 over the first version
 * (-200, 560), so rising and falling each take 20% less time.
 */
export const GRAVITY = 875, JUMP = -250;
export const GROUND = 52, CURSOR_HEIGHT = 16, CURSOR_X = 24;
/** The cursor's y while it stands on the ground. */
export const STAND_Y = GROUND - CURSOR_HEIGHT;
export const START_SPEED = 72, MAX_SPEED = 170;
/** Smallest distance between two obstacles at a running speed. */
export const minGap = (speed: number) => 60 + speed * 0.2;

/** One frame of the cursor's rise or fall. */
export function stepJump(y: number, vy: number, dt: number): { y: number; vy: number } {
  const speed = vy + GRAVITY * dt;
  const next = Math.min(STAND_Y, y + speed * dt);
  return { y: next, vy: next >= STAND_Y ? 0 : speed };
}

/** Collides on the cursor's body, not its empty corners. */
export function hits(y: number, x: number, width: number, height: number): boolean {
  return CURSOR_X + 1 < x + width - 1 && CURSOR_X + 7 > x + 1 && y + CURSOR_HEIGHT - 1 > GROUND - height + 1;
}
