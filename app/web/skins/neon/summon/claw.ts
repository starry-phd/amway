import { clamp, easeInOut, easeOut, lerp } from '../../kit/art';

/** 機台的座標：viewBox 360×620，玻璃櫃是 x 30–330、y 98–392，左邊是出貨口。 */
export const GLASS = { x: 30, y: 98, w: 300, h: 294 }, RAIL = 112, REST = 180, CHUTE = 67, RANGE = [142, 302] as const;
export type Star = { x: number; y: number; tilt: number; color: string; wink: number };
/** 前四顆疊在最上面，夾的是其中離爪子最近的。 */
export const STARS: Star[] = [
  { x: 150, y: 318, tilt: 12, color: '#67e8ff', wink: 1 }, { x: 199, y: 312, tilt: -14, color: '#ffcf3a', wink: 0 }, { x: 249, y: 316, tilt: 8, color: '#8dff9e', wink: 2 }, { x: 297, y: 312, tilt: -9, color: '#ff7ac8', wink: 0 },
  { x: 130, y: 366, tilt: -10, color: '#ffa03a', wink: 0 }, { x: 177, y: 362, tilt: 8, color: '#ff6a7c', wink: 1 }, { x: 225, y: 366, tilt: -6, color: '#c49bff', wink: 2 }, { x: 272, y: 362, tilt: 14, color: '#67e8ff', wink: 0 }, { x: 314, y: 367, tilt: -12, color: '#ffcf3a', wink: 1 }
];
type Parts = { cart: SVGGElement; arm: SVGGElement; cable: SVGRectElement; claw: SVGGElement; left: SVGGElement; right: SVGGElement; stars: SVGGElement[] };

/** 夾娃娃機的爪子：會加速、會晃、會夾、會提、會放。一定夾得到。 */
export function createClaw(parts: Parts, onMotor: (on: boolean) => void) {
  const my = { x: 222, v: 0, push: 0, goal: null as number | null, tilt: 0, spin: 0, hub: REST, open: 1, held: -1, wander: 0, free: true };
  const shake = STARS.map(() => 0), tasks = new Set<(step: number) => boolean>(), place = STARS.map(({ x, y, tilt }) => ({ x, y, tilt }));
  let frame = 0, last = performance.now(), humming = false;
  const glide = (seconds: number, paint: (t: number) => void) => new Promise<void>(done => { let t = 0; tasks.add(step => { t = Math.min(1, t + step / seconds); paint(t); if (t === 1) done(); return t === 1; }); });
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    const step = Math.min(.04, (now - last) / 1000), before = my.v; last = now;
    if (my.free) {
      const wish = my.wander ? Math.sin(now / 1100) * 70 : my.goal !== null ? clamp((my.goal - my.x) * 5, -190, 190) : my.push * 165;
      my.v = lerp(my.v, wish, Math.min(1, step * 9)); my.x += my.v * step;
      const kept = clamp(my.x, RANGE[0], RANGE[1]); if (kept !== my.x) { my.x = kept; my.v = 0; }
    }
    for (const task of [...tasks]) if (task(step)) tasks.delete(task);
    const speed = my.v, pull = step ? (speed - before) / step : 0;
    my.spin += (-my.tilt * 42 - my.spin * 2.4 - pull * .55) * step; my.tilt = clamp(my.tilt + my.spin * step, -24, 24);
    const loud = !my.wander && my.free && Math.abs(speed) > 14; if (loud !== humming) { humming = loud; onMotor(loud); }
    parts.cart.setAttribute('transform', `translate(${my.x.toFixed(1)} 0)`);
    parts.arm.setAttribute('transform', `rotate(${my.tilt.toFixed(2)} 0 ${RAIL})`);
    parts.cable.setAttribute('height', String(Math.max(1, my.hub - RAIL - 12)));
    parts.claw.setAttribute('transform', `translate(0 ${my.hub.toFixed(1)})`);
    parts.left.setAttribute('transform', `rotate(${(my.open * 24 - 6).toFixed(1)})`); parts.right.setAttribute('transform', `scale(-1 1) rotate(${(my.open * 24 - 6).toFixed(1)})`);
    parts.stars.forEach((star, i) => {
      shake[i] *= 1 - Math.min(1, step * 2.6);
      const spot = place[i], buzz = shake[i] * Math.sin(now / 46 + i);
      if (i === my.held) { const a = -my.tilt * Math.PI / 180, long = my.hub - RAIL + 50; spot.x = my.x + Math.sin(a) * long; spot.y = RAIL + Math.cos(a) * long; spot.tilt = lerp(spot.tilt, my.tilt, Math.min(1, step * 8)); }
      star.setAttribute('transform', `translate(${spot.x.toFixed(1)} ${(spot.y - Math.abs(buzz) * .4).toFixed(1)}) rotate(${(spot.tilt + buzz).toFixed(1)}) scale(.82)`);
    });
  };
  frame = requestAnimationFrame(loop);
  const nearest = () => [0, 1, 2, 3].reduce((best, i) => Math.abs(STARS[i].x - my.x) < Math.abs(STARS[best].x - my.x) ? i : best);
  return {
    /** 沒有人玩的時候自己左右晃。 */
    wander(on: boolean) { my.wander = Number(on); if (!on) my.goal = null; },
    steer(push: number) { my.push = push; if (push) my.goal = null; },
    aim(x: number) { my.goal = clamp(x, RANGE[0], RANGE[1]); },
    nudge(by: number) { my.goal = clamp((my.goal ?? my.x) + by, RANGE[0], RANGE[1]); },
    /** 下去、夾住、提起來。回傳夾到第幾顆。 */
    async grab(sound: { clamp(): void; lift(): void }) {
      const pick = nearest(), from = my.x, star = STARS[pick];
      my.free = false; my.v = 0; my.wander = 0;
      await glide(.85, t => { my.x = lerp(from, star.x, easeInOut(Math.min(1, t * 1.6))); my.hub = lerp(REST, star.y - 50, easeInOut(t)); my.open = 1; });
      shake.forEach((_, i) => { shake[i] = 9 / (1 + Math.abs(STARS[i].x - star.x) / 40); });
      sound.clamp();
      await glide(.26, t => { my.open = 1 - easeOut(t); });
      my.held = pick;
      await glide(.12, () => undefined);
      sound.lift();
      await glide(1.05, t => { my.hub = lerp(star.y - 50, REST, easeInOut(t)); if (t > .2 && t < .3) shake.fill(4); });
      return pick;
    },
    /** 帶到左邊的出貨口，放開。 */
    async carry(sound: () => void) {
      const from = my.x;
      let was = my.x;
      await glide(.95, t => { my.x = lerp(from, CHUTE, easeInOut(t)); my.v = (my.x - was) * 60; was = my.x; });
      my.v = 0;
      await glide(.3, () => undefined);
      const i = my.held, top = place[i].y; my.held = -1; sound();
      await glide(.5, t => { my.open = easeOut(Math.min(1, t * 3)); place[i].y = lerp(top, 460, t * t); place[i].tilt += 4; });
    },
    stop() { cancelAnimationFrame(frame); if (humming) onMotor(false); }
  };
}
