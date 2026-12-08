// The cave redraws the whole 3D scene, which costs CPU even when the party is just standing there. While nothing is
// moving only the slow pulses (party marker, exit arrows, selection rings) are left, so it redraws less often.
export const IDLE_FPS = 30;

/** Whether this screen refresh should redraw. `busy` is anything moving: every refresh is then drawn, which also keeps the
 *  camera's fixed step per redraw (flights, orbit damping) at its usual speed. The slack absorbs refresh-timing jitter. */
export function shouldDraw(now: number, lastDraw: number, busy: boolean): boolean {
  return busy || now - lastDraw >= 1000 / IDLE_FPS - 3;
}
