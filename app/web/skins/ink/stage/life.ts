import { dice, INK, leaf, wash, type Pen } from '../../kit/brush';
import type { SceneName } from './land';

/** 畫裡的活物：小舟、雁、鶴、錦鯉、落花、竹葉、蝴蝶。跟著手指和捲動有反應。 */
type Touch = { x: number; y: number; at: number };
type World = { w: number; h: number; time: number; step: number; night: boolean; ink: string; seal: string; wind: number; touch: Touch };
type Being = (pen: Pen, world: World) => void;
const TAU = Math.PI * 2, random = (low: number, high: number) => low + Math.random() * (high - low);

/** 一葉小舟，舟上有人垂釣。 */
function boat(): Being {
  let x = .3;
  return (pen, { w, h, time, step, ink, wind }) => {
    x = (x + step * (.0035 + wind * .03)) % 1.3;
    const s = Math.min(1.5, .8 + w / 1600), y = h * .795 + Math.sin(time * .9) * 1.6;
    pen.save(); pen.translate((x - .15) * w, y); pen.rotate(Math.sin(time * .7) * .025); pen.scale(s, s); pen.fillStyle = pen.strokeStyle = ink; pen.lineCap = 'round';
    pen.globalAlpha = .9; pen.beginPath(); pen.moveTo(-30, -4); pen.quadraticCurveTo(-12, 6, 6, 5); pen.quadraticCurveTo(26, 4, 34, -7); pen.quadraticCurveTo(20, 1, 0, 1); pen.quadraticCurveTo(-18, 1, -30, -4); pen.fill();
    pen.beginPath(); pen.moveTo(-15, 0); pen.quadraticCurveTo(-13, -13, -2, -13); pen.quadraticCurveTo(7, -13, 9, 0); pen.closePath(); pen.globalAlpha = .62; pen.fill();
    pen.globalAlpha = .9; pen.beginPath(); pen.moveTo(17, 0); pen.quadraticCurveTo(15, -9, 19, -12); pen.quadraticCurveTo(24, -9, 24, 0); pen.fill(); pen.beginPath(); pen.moveTo(11, -13); pen.lineTo(19.5, -18.5); pen.lineTo(28, -13); pen.closePath(); pen.fill();
    pen.lineWidth = .9; pen.beginPath(); pen.moveTo(22, -8); pen.quadraticCurveTo(38, -24, 54, -25); pen.stroke(); pen.globalAlpha = .4; pen.lineWidth = .5; pen.beginPath(); pen.moveTo(54, -25); pen.lineTo(54 + Math.sin(time) * 1.2, 7); pen.stroke();
    pen.globalAlpha = .22; pen.lineWidth = 1.4; for (const [a, b, d] of [[-26, 24, 11], [-14, 32, 16], [46, 62, 8]]) { pen.beginPath(); pen.moveTo(a + Math.sin(time + d) * 3, d); pen.lineTo(b + Math.sin(time * 1.2 + d) * 3, d); pen.stroke(); }
    pen.restore();
  };
}

/** 一行雁，排成人字，慢慢飛過天空。 */
function geese(): Being {
  let x = 1.15, wait = 1.5, height = .2;
  return (pen, { w, h, time, step, ink }) => {
    if ((wait -= step) > 0) return;
    x -= step * .035;
    if (x < -.5) { x = 1.2; wait = random(9, 20); height = random(.12, .3); }
    pen.save(); pen.strokeStyle = ink; pen.lineCap = 'round';
    for (let i = 0; i < 9; i += 1) {
      const side = i % 2 ? 1 : -1, rank = Math.ceil(i / 2), px = x * w + rank * 17, py = h * height + side * rank * 8.5 + Math.sin(time * .8 + i) * 2, flap = Math.sin(time * 5.2 - rank * .55) * 4.2;
      pen.globalAlpha = .72 - rank * .06; pen.lineWidth = 1.7 - rank * .12;
      pen.beginPath(); pen.moveTo(px - 7, py - flap); pen.quadraticCurveTo(px - 3, py - 1.5 - flap * .3, px, py); pen.quadraticCurveTo(px + 3, py - 1.5 - flap * .3, px + 7, py - flap); pen.stroke();
    }
    pen.restore();
  };
}

/** 仙鶴：頸、腿伸直，翅膀緩緩拍動，丹頂一點紅。 */
function crane(offset: number): Being {
  let x = -.2 - offset * .35, y = .3 + offset * .07;
  return (pen, { w, h, time, step, ink, seal, night }) => {
    x += step * .034; if (x > 1.25) { x = -.35 - Math.random() * .5; y = random(.16, .42); }
    const s = Math.min(1.35, .72 + w / 1700) * (1 - offset * .18), beat = Math.sin(time * 2.1 + offset * 2), glide = Math.sin(time * .5 + offset) * 8;
    pen.save(); pen.translate(x * w, y * h + glide - beat * 3); pen.scale(s, s); pen.rotate(-.06); pen.strokeStyle = pen.fillStyle = ink; pen.lineCap = 'round';
    pen.lineWidth = 1.4; pen.globalAlpha = .85; pen.beginPath(); pen.moveTo(-20, 2); pen.quadraticCurveTo(-36, 5, -50, 3); pen.moveTo(-20, 3.4); pen.quadraticCurveTo(-34, 8, -47, 8); pen.stroke();
    for (const far of [1, 0]) for (let k = 0; k < 7; k += 1) { // 遠的那隻翅膀先畫
      const lift = beat * .8 + (far ? .22 : 0), a = -1.57 - lift * .75 + (k - 3) * .19 + .35, l = 42 - Math.abs(k - 2) * 3.6;
      leaf(pen, -2 - k * 2.4, -1, beat > -.25 ? a : a + (beat + .25) * 2.6, l, 7.5, { color: k > 3 ? ink : night ? '#efe6cf' : '#8d8a84', ink: far ? .34 : k > 3 ? .9 : .62, bend: .16 });
    }
    pen.fillStyle = night ? '#efe6cf' : '#f7f2e6'; pen.globalAlpha = 1; pen.beginPath(); pen.moveTo(16, -2); pen.quadraticCurveTo(0, -9, -24, 2); pen.quadraticCurveTo(-4, 8, 16, -2); pen.fill(); pen.lineWidth = 1; pen.globalAlpha = .8; pen.stroke();
    pen.lineWidth = 3; pen.globalAlpha = .9; pen.beginPath(); pen.moveTo(13, -2); pen.bezierCurveTo(22, -8, 24, 1, 37, -4); pen.stroke();
    pen.beginPath(); pen.arc(38, -4.6, 2.6, 0, TAU); pen.fill(); pen.fillStyle = seal; pen.globalAlpha = 1; pen.beginPath(); pen.arc(38, -6.4, 2.1, 0, TAU); pen.fill(); pen.lineWidth = 1.2; pen.beginPath(); pen.moveTo(40, -4.4); pen.lineTo(50, -3); pen.stroke();
    pen.restore();
  };
}

const PROFILE = [.42, .78, .98, 1, .97, .9, .8, .68, .55, .43, .32, .23, .16, .12];
/** 錦鯉：身體是一節一節跟著頭游，所以轉彎時會彎成弧線。點一下水面，牠們會游過來。 */
function koi(seed: number, index: number): Being {
  const roll = dice(seed), big = 7.5 + roll() * 3.5, spine = Array.from({ length: 14 }, (_, i) => ({ x: -60 - i * 9, y: 300 + index * 90 }));
  const patches = Array.from({ length: 4 }, () => ({ at: Math.floor(1 + roll() * 9), side: (roll() - .5) * .8, r: .75 + roll() * .75, red: roll() < .72 }));
  let angle = 0, goal = { x: .5, y: .5 }, until = 0, swim = roll() * 9;
  return (pen, { w, h, time, step, night, seal, touch }) => {
    const called = performance.now() - touch.at < 2600, head = spine[0];
    if (called) goal = { x: (touch.x + Math.cos(index * 2.1 + time) * 34) / w, y: (touch.y + Math.sin(index * 2.1 + time) * 34) / h };
    else if (time > until) { goal = { x: random(-.05, 1.05), y: random(.3, .97) }; until = time + random(4, 9); }
    const want = Math.atan2(goal.y * h - head.y, goal.x * w - head.x), turn = Math.atan2(Math.sin(want - angle), Math.cos(want - angle)), speed = called ? 118 : 34 + 12 * Math.sin(time * .6 + index);
    angle += Math.max(-1.7, Math.min(1.7, turn * 1.8)) * step; swim += step * (called ? 13 : 5.4);
    const sway = angle + Math.sin(swim) * .2;
    head.x += Math.cos(sway) * speed * step; head.y += Math.sin(sway) * speed * step;
    const gap = big * .82;
    for (let i = 1; i < spine.length; i += 1) { const a = spine[i - 1], b = spine[i], d = Math.hypot(b.x - a.x, b.y - a.y) || 1; b.x = a.x + (b.x - a.x) / d * gap; b.y = a.y + (b.y - a.y) / d * gap; }
    const facing = (i: number) => { const a = spine[Math.max(0, i - 1)], b = spine[Math.min(13, i + 1)]; return Math.atan2(a.y - b.y, a.x - b.x); };
    const line = night ? '#e6d6a4' : INK, skin = night ? '#e9dfc4' : '#faf5ea';
    pen.save(); pen.lineJoin = 'round';
    for (const side of [1, -1]) { const a = facing(3) + side * (2.15 + Math.sin(swim * .5) * .22), s = spine[2], n = facing(2) + side * 1.57; leaf(pen, s.x + Math.cos(n) * big * .8, s.y + Math.sin(n) * big * .8, a, big * 1.9, big * 1.05, { color: line, ink: .34, bend: side * -.12 }); }
    for (const side of [.42, -.42, 0]) leaf(pen, spine[12].x, spine[12].y, facing(12) + Math.PI + side + Math.sin(swim - 2.4) * .4, big * (side ? 3 : 2.3), big * 1.15, { color: line, ink: .36, bend: 0 });
    const body = new Path2D(), left: [number, number][] = [], right: [number, number][] = [];
    spine.forEach((s, i) => { const a = facing(i) + 1.57, r = big * PROFILE[i]; left.push([s.x + Math.cos(a) * r, s.y + Math.sin(a) * r]); right.push([s.x - Math.cos(a) * r, s.y - Math.sin(a) * r]); });
    const nose = [head.x + Math.cos(facing(0)) * big * .75, head.y + Math.sin(facing(0)) * big * .75] as const;
    body.moveTo(...nose); [...left, ...right.reverse()].forEach(([px, py], i, all) => { const next = all[i + 1] || nose; body.quadraticCurveTo(px, py, (px + next[0]) / 2, (py + next[1]) / 2); }); body.closePath();
    pen.globalAlpha = .93; pen.fillStyle = skin; pen.fill(body);
    pen.save(); pen.clip(body);
    for (const { at, side, r, red } of patches) { const a = facing(at) + 1.57; wash(pen, spine[at].x + Math.cos(a) * side * big, spine[at].y + Math.sin(a) * side * big, big * r, { color: red ? seal : INK, ink: red ? .95 : .78, seed: seed + at, rim: .4 }); }
    pen.strokeStyle = line; pen.globalAlpha = .3; pen.lineWidth = big * .16; pen.beginPath(); spine.slice(2, 12).forEach(({ x, y }, i) => i ? pen.lineTo(x, y) : pen.moveTo(x, y)); pen.stroke();
    pen.restore();
    pen.globalAlpha = .55; pen.strokeStyle = line; pen.lineWidth = .9; pen.stroke(body);
    pen.fillStyle = INK; pen.globalAlpha = .9; for (const side of [1, -1]) { const a = facing(0) + side * 1.0; pen.beginPath(); pen.arc(head.x + Math.cos(a) * big * .5, head.y + Math.sin(a) * big * .5, big * .11, 0, TAU); pen.fill(); }
    pen.restore();
  };
}

/** 飄落的花瓣或竹葉。捲動和手指會把它們吹開。 */
function drift(count: number, kind: 'petal' | 'leaf'): Being {
  const bits = Array.from({ length: count }, () => ({ x: Math.random(), y: Math.random() * 1.2 - .2, vx: 0, turn: Math.random() * TAU, spin: random(-1.4, 1.4), size: random(.7, 1.3), phase: Math.random() * TAU, fall: random(.028, .055) }));
  return (pen, { w, h, time, step, ink, seal, wind, touch }) => {
    const near = performance.now() - touch.at < 300;
    for (const bit of bits) {
      bit.vx += (-wind * .5 - bit.vx) * Math.min(1, step * 1.6);
      if (near) { const dx = bit.x * w - touch.x, dy = bit.y * h - touch.y, d = Math.hypot(dx, dy); if (d < 130) { bit.vx += dx / d * step * 3; bit.y += dy / d * step * .4; bit.spin += step * 6; } }
      bit.x += (bit.vx + Math.sin(time * .8 + bit.phase) * .028 - .012) * step; bit.y += bit.fall * step; bit.turn += bit.spin * step;
      if (bit.y > 1.05 || bit.x < -.1 || bit.x > 1.15) Object.assign(bit, { x: random(.25, 1.1), y: -.05, vx: 0, spin: random(-1.4, 1.4) });
      const flat = Math.cos(time * 1.7 + bit.phase);
      pen.save(); pen.translate(bit.x * w, bit.y * h); pen.rotate(bit.turn); pen.scale(1, .35 + Math.abs(flat) * .65);
      if (kind === 'petal') { pen.fillStyle = seal; pen.globalAlpha = .62; pen.beginPath(); pen.moveTo(0, 5.5 * bit.size); pen.bezierCurveTo(-7 * bit.size, 1, -5 * bit.size, -6 * bit.size, 0, -4 * bit.size); pen.bezierCurveTo(5 * bit.size, -6 * bit.size, 7 * bit.size, 1, 0, 5.5 * bit.size); pen.fill(); } else leaf(pen, -10, 0, 0, 22 * bit.size, 5 * bit.size, { color: ink, ink: .55 });
      pen.restore();
    }
  };
}

function butterfly(seed: number): Being {
  let x = .6, y = .5, a = seed;
  return (pen, { w, h, time, step, ink, seal, touch }) => {
    if (performance.now() - touch.at < 500) a = Math.atan2(y * h - touch.y, x * w - touch.x);
    a += Math.sin(time * .9 + seed) * step * 1.8; x += Math.cos(a) * step * .05; y += Math.sin(a) * step * .035 + Math.sin(time * 5 + seed) * .0006;
    if (x < .04 || x > .96) a = Math.PI - a; if (y < .1 || y > .9) a = -a; x = Math.max(.03, Math.min(.97, x)); y = Math.max(.09, Math.min(.91, y));
    const flap = Math.abs(Math.sin(time * 7 + seed * 3)) * .85 + .15;
    pen.save(); pen.translate(x * w, y * h); pen.rotate(a + 1.57);
    for (const side of [1, -1]) { pen.save(); pen.scale(side * flap, 1); wash(pen, 8, -5, 8, { color: seal, ink: .62, seed: 4, rim: 1, squash: .8, turn: -.5 }); wash(pen, 6.5, 5, 5.6, { color: ink, ink: .5, seed: 9, rim: .8 }); pen.restore(); }
    pen.strokeStyle = ink; pen.lineCap = 'round'; pen.lineWidth = 1.8; pen.beginPath(); pen.moveTo(0, -6); pen.lineTo(0, 7); pen.stroke(); pen.lineWidth = .7; pen.beginPath(); pen.moveTo(0, -6); pen.quadraticCurveTo(-2, -11, -5, -13); pen.moveTo(0, -6); pen.quadraticCurveTo(2, -11, 5, -13); pen.stroke();
    pen.restore();
  };
}

const CAST: Record<SceneName, () => Being[]> = {
  home: () => [boat(), geese()], track: () => [drift(9, 'leaf')], rankings: () => [crane(0), crane(1)], people: () => [drift(26, 'petal')], me: () => [koi(3, 0), koi(8, 1), koi(21, 2)], quiet: () => [butterfly(1), butterfly(4), geese()]
};

export function createLife(canvas: HTMLCanvasElement) {
  const pen = canvas.getContext('2d')!;
  let cast: Being[] = [], rings: { x: number; y: number; age: number }[] = [], pond = false, shown = 0;
  const world: World = { w: 1, h: 1, time: 0, step: 0, night: false, ink: INK, seal: '#b8362a', wind: 0, touch: { x: 0, y: 0, at: -1e9 } };
  const resize = () => { const sharp = Math.min(1.5, devicePixelRatio || 1); canvas.width = innerWidth * sharp; canvas.height = innerHeight * sharp; pen.setTransform(sharp, 0, 0, sharp, 0, 0); world.w = innerWidth; world.h = innerHeight; };
  resize();
  return {
    resize,
    cast(name: SceneName) { cast = CAST[name](); pond = name === 'me'; rings = []; shown = 0; },
    theme(night: boolean, seal: string) { Object.assign(world, { night, seal, ink: night ? '#dcc88f' : INK }); },
    touch(x: number, y: number, tapped: boolean) { world.touch = { x, y, at: performance.now() }; if (tapped && pond) rings.push({ x, y, age: 0 }, { x, y, age: -.25 }); },
    clear() { pen.clearRect(0, 0, world.w, world.h); },
    draw(step: number, wind: number) {
      world.time += step; world.step = step; world.wind = wind; shown = Math.min(1, shown + step * .7);
      pen.clearRect(0, 0, world.w, world.h);
      pen.save(); canvas.style.opacity = shown.toFixed(2);
      rings = rings.filter(ring => (ring.age += step) < 2);
      for (const { x, y, age } of rings) if (age > 0) { pen.globalAlpha = (1 - age / 2) * .5; pen.strokeStyle = world.ink; pen.lineWidth = 1.6 * (1 - age / 2) + .4; pen.beginPath(); pen.ellipse(x, y, age * 62, age * 46, 0, 0, TAU); pen.stroke(); }
      pen.globalAlpha = 1;
      for (const being of cast) being(pen, world);
      pen.restore();
    }
  };
}
export type Life = ReturnType<typeof createLife>;
