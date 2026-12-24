import { theme } from '../../../core/theme';
import { canvasOf, dice, spatter, stroke, wash } from '../../kit/brush';
import { dragonSounds } from '../sounds';
import { coiled, createDragon, DAY, EYE, GAP, NIGHT, type Joint, type Pose } from '../../kit/dragon';

/**
 * 畫龍點睛的舞台：先把龍從尾巴畫到頭，等人點上眼睛；點了就活過來飛，
 * 最後飛到後面守著那幅畫。順序由 SummonShow 決定，這裡只管怎麼動。
 */
type Mode = 'painting' | 'waking' | 'flying' | 'guarding' | 'leaving';
const TAU = Math.PI * 2, clamp = (t: number) => Math.max(0, Math.min(1, t)), ease = (t: number) => t * t * (3 - 2 * t);

export function createDragonScene(canvas: HTMLCanvasElement, eyeMoved: (x: number, y: number, size: number) => void) {
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('沒有畫布');
  const night = theme.get().dark, look = night ? NIGHT : DAY, dragon = createDragon(look), cloud = mist(night), brush = brushArt(night);
  const quiet = 'lite' in document.documentElement.dataset; // 省電模式：畫得粗一點
  let w = 1, h = 1, size = 60, sky: HTMLCanvasElement, mode: Mode = 'painting', alive = true, frame = 0, last = 0;
  let clock = 0, since = 0, speed = 1, drawn = 0, gather = 0, gathered = 0, eye = 0, glow = 0, shake = 0, flash = 0, lift = 0;
  let head = { x: 0, y: 0, a: 0, near: 1 }, joints: Joint[] = [], upright = 1, alpha = 1, passed = 0;
  let rings: { x: number; y: number; age: number; far: number }[] = [], drops: { x: number; y: number; vx: number; vy: number; r: number; age: number; gold: boolean }[] = [];
  let waits: { left: number; done: () => void }[] = [];
  const wait = (seconds: number) => new Promise<void>(done => { waits.push({ left: seconds, done }); });

  /** 一開始盤在雲裡的樣子。 */
  function coil() {
    size = Math.min(w * .138, h * .072, 78);
    joints = coiled(w / 2, h * .37, size);
    head = { x: joints[0].x, y: joints[0].y, a: .02, near: 1 };
    upright = 1; dragon.calm();
  }
  const pose = (): Pose => ({ joints, facing: head.a, upright, size, time: clock, drawn, eye, glow, alpha, lively: mode === 'painting' ? .35 : 1 });
  const tellEye = () => { const at = dragon.onHead(pose(), EYE); eyeMoved(at.x, at.y, size / 53 * 13); };
  function fit() {
    const sharp = Math.min(quiet ? 1 : 1.6, devicePixelRatio || 1);
    w = innerWidth; h = innerHeight; canvas.width = w * sharp; canvas.height = h * sharp; pen!.setTransform(sharp, 0, 0, sharp, 0, 0);
    sky = paintSky(w, h, night);
    if (mode === 'painting') { coil(); tellEye(); }
  }

  /** 龍頭要往哪裡飛：平常繞著畫面打轉，忽遠忽近。 */
  function steer(step: number) {
    const t = since, fast = mode === 'guarding' ? .55 : 1;
    const goal = mode === 'leaving' ? { x: w * 1.6, y: -h * .5, near: .8 }
      : mode === 'guarding' ? { x: w * (.5 + .56 * Math.cos(t * .62)), y: h * (.3 + .25 * Math.sin(t * 1.24 + .5)), near: .62 }
      : { x: w * (.5 + .5 * Math.sin(t * 1.55 + .6)), y: h * (.4 + .34 * Math.sin(t * 2.3 - .9)), near: 1 + .5 * Math.sin(t * 1.9 - .6) };
    const want = Math.atan2(goal.y - head.y, goal.x - head.x), turn = Math.atan2(Math.sin(want - head.a), Math.cos(want - head.a));
    head.a += Math.max(-3.4, Math.min(3.4, turn * 3.4)) * step * fast;
    const pace = Math.min(w, h) * (mode === 'guarding' ? .62 : 1.75) * ease(clamp(since * 1.1)) + (mode === 'leaving' ? h * .8 : 0);
    head.x += Math.cos(head.a) * pace * step; head.y += Math.sin(head.a) * pace * step; head.near += (goal.near - head.near) * (1 - .12 ** step);
    joints[0] = { x: head.x, y: head.y, near: head.near };
    for (let i = 1; i < joints.length; i += 1) {
      const a = joints[i - 1], b = joints[i], long = size * GAP * b.near, d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      b.x = a.x + (b.x - a.x) / d * long; b.y = a.y + (b.y - a.y) / d * long; b.near += (a.near - b.near) * (1 - .00001 ** step);
    }
    upright += ((Math.cos(head.a) < 0 ? -1 : 1) - upright) * (1 - .0004 ** step);
    const beat = Math.floor(t * .55); if (mode === 'flying' && beat > passed) { passed = beat; dragonSounds.pass(Math.cos(head.a) * .7); }
  }

  /** 毛筆：蘸飽了墨停在旁邊，愈按愈靠近眼睛。 */
  function drawBrush() {
    const at = dragon.onHead(pose(), EYE), near = ease(gather), tremble = gather > 0 && gather < 1 ? Math.sin(clock * 31) * gather * 1.6 : 0, far = size * (1.15 * (1 - near));
    const x = at.x + far * .8 + tremble + Math.sin(clock * 1.3) * 4 * (1 - near), y = at.y - far * .75 + Math.cos(clock * 1.7) * 4 * (1 - near) - lift * h * .6, scale = size / 62 * clamp(drawn * 6 - 5);
    pen!.save(); pen!.globalAlpha = clamp(drawn * 6 - 5) * (1 - clamp(lift * 1.5)); pen!.translate(x, y); pen!.rotate(.62 - near * .12); pen!.scale(scale, scale); pen!.drawImage(brush, -40, -400, 80, 400); pen!.restore();
    if (gather > .02 && gather < 1) { pen!.save(); pen!.globalAlpha = .5 * gather; pen!.strokeStyle = look.gold; pen!.lineWidth = 2.5; pen!.beginPath(); pen!.arc(at.x, at.y, size * (.55 - gather * .3), 0, TAU); pen!.stroke(); pen!.restore(); }
  }

  function draw(now: number) {
    if (!alive) return;
    frame = requestAnimationFrame(draw);
    const step = Math.min(.045, (now - last) / 1000); last = now;
    const quick = step * speed; clock += step; since += quick;
    for (const item of waits) item.left -= quick;
    const over = waits.filter(item => item.left <= 0); waits = waits.filter(item => item.left > 0); over.forEach(item => item.done());
    if (mode === 'painting') { if (drawn < 1) { drawn = Math.min(1, drawn + step / 1.7); if (drawn === 1) tellEye(); } gathered += (gather - gathered) * (1 - .001 ** step); }
    else if (mode !== 'waking') steer(quick);
    if (mode !== 'painting') lift = Math.min(1, lift + step * 1.6);
    glow += ((mode === 'painting' ? 0 : mode === 'waking' ? 1.5 : .5) - glow) * (1 - .05 ** step);
    shake *= .02 ** step; flash = Math.max(0, flash - step * 1.5);
    alpha += ((mode === 'guarding' ? .5 : 1) - alpha) * (1 - .1 ** step);

    const p = pen!;
    p.save();
    p.globalAlpha = 1; p.drawImage(sky, 0, 0, w, h);
    if (shake > .01) p.translate((Math.random() - .5) * 22 * shake, (Math.random() - .5) * 22 * shake);
    const behind = 5, all = 9;
    // 雲：一半在龍後面，一半在龍前面，龍才像在雲裡穿來穿去
    const drift = (from: number, to: number) => { for (let i = from; i < to; i += 1) { const t = clock * (.012 + i * .0035) + i * .37, x = ((t % 1.5) - .25) * w, y = h * (.12 + (i * .219) % .72) + Math.sin(clock * .3 + i * 2) * 12, s = Math.max(w * .8, 420) * (.6 + i % 3 * .25); p.globalAlpha = (i < behind ? .75 : mode === 'painting' ? .62 : .5) * (.8 + .2 * Math.sin(clock * .5 + i)); p.drawImage(cloud, x - s / 2, y - s * .22, s, s * .44); } };
    drift(0, behind);
    for (const ring of rings) ring.age += step;
    rings = rings.filter(ring => ring.age < 1.3);
    for (const { x, y, age, far } of rings) if (age > 0) { const t = age / 1.3; p.strokeStyle = look.ink; for (const [wide, dark, late] of [[15, .5, 1], [5, .9, 1.03], [1.6, .7, .93]] as const) { p.globalAlpha = (1 - t) ** 2 * dark; p.lineWidth = wide * (1 - t) ** 2 + .6; p.beginPath(); p.arc(x, y, far * (1 - (1 - t) ** 3) * late, 0, TAU); p.stroke(); } }
    dragon.draw(p, pose(), step);
    if (mode === 'painting') drift(behind, all); else if (mode === 'flying') drift(behind, all - 2);
    if (mode === 'painting' || lift < 1) drawBrush();
    for (const drop of drops) { drop.age += step; drop.vy += 900 * step; drop.x += drop.vx * step; drop.y += drop.vy * step; p.globalAlpha = clamp(2.2 - drop.age * 1.6); p.fillStyle = drop.gold ? look.gold : look.ink; p.beginPath(); p.ellipse(drop.x, drop.y, drop.r * (1 + Math.hypot(drop.vx, drop.vy) / 1400), drop.r, Math.atan2(drop.vy, drop.vx), 0, TAU); p.fill(); }
    drops = drops.filter(drop => drop.age < 1.4);
    p.restore();
    if (flash > 0) { p.globalAlpha = flash * .8; p.fillStyle = night ? '#ffe9b0' : '#fffaf0'; p.fillRect(0, 0, w, h); p.globalAlpha = 1; }
  }
  const splash = (x: number, y: number, count: number, power: number, gold = .4) => { for (let i = 0; i < count; i += 1) { const a = Math.random() * TAU, v = (80 + Math.random() ** 2 * 900) * power; drops.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, r: 1.2 + Math.random() ** 3 * 8, age: Math.random() * .2, gold: Math.random() < gold }); } };

  addEventListener('resize', fit);
  fit();
  last = performance.now(); frame = requestAnimationFrame(draw);
  return {
    wait,
    /** 點上去的力道 0–1。 */
    gather(level: number) { gather = level; },
    /** 重新畫一條還沒有眼睛的龍。上一段演到一半的也一起取消，不然牠會自己飛走。 */
    repaint() { waits = []; mode = 'painting'; drawn = 0; eye = 0; glow = 0; gather = 0; lift = 0; speed = 1; alpha = 1; since = 0; passed = 0; coil(); tellEye(); },
    async awaken() {
      const at = dragon.onHead(pose(), EYE);
      mode = 'waking'; since = 0; eye = 1; shake = 1; flash = .9;
      rings.push({ x: at.x, y: at.y, age: 0, far: Math.max(w, h) * .9 }, { x: at.x, y: at.y, age: -.22, far: Math.max(w, h) * .7 }); splash(at.x, at.y, 60, 1);
      dragonSounds.awaken();
      await wait(.85);
      mode = 'flying'; since = 0;
    },
    /** 使用者等不及，點一下就飛快一點。 */
    hurry() { speed = 2.4; },
    guard() { mode = 'guarding'; since = 0; speed = 1; },
    settle() { speed = 1; },
    splash,
    destroy() { alive = false; cancelAnimationFrame(frame); removeEventListener('resize', fit); waits = []; canvas.width = 1; }
  };
}
export type DragonScene = ReturnType<typeof createDragonScene>;

/** 天：紙色、遠遠的墨雲，底下幾道浪。 */
function paintSky(w: number, h: number, night: boolean) {
  const [canvas, pen] = canvasOf(w, h), roll = dice(33), ink = night ? '#3a4a70' : '#3b352d', paper = pen.createRadialGradient(w / 2, h * .4, 0, w / 2, h * .4, Math.max(w, h) * .75);
  paper.addColorStop(0, night ? '#1d2947' : '#fbf5e7'); paper.addColorStop(1, night ? '#0b111f' : '#e2d5b8');
  pen.fillStyle = paper; pen.fillRect(0, 0, w, h);
  for (let i = 0; i < 34; i += 1) { const low = i % 2, x = roll() * w, y = (low ? .72 + roll() * .32 : roll() * .2 - .04) * h, r = Math.max(w, 500) * (.08 + roll() * .16), fade = pen.createRadialGradient(x, y, 0, x, y, r); fade.addColorStop(0, `${ink}${night ? '55' : '40'}`); fade.addColorStop(1, `${ink}00`); pen.fillStyle = fade; pen.save(); pen.translate(0, y * .4); pen.scale(1, .6); pen.fillRect(x - r, y - r, r * 2, r * 2); pen.restore(); }
  const line = night ? '#b99a55' : '#2a241d', unit = Math.max(26, Math.min(46, w / 11));
  // 浪花：一排一排像魚鱗的弧
  for (let row = 0; row < 3; row += 1) for (let i = -1; i < w / unit / 2 + 2; i += 1) {
    const x = i * unit * 2 + (row % 2) * unit + roll() * 6, y = h - (2 - row) * unit * .56 + unit * .55;
    pen.save(); pen.fillStyle = night ? '#141d34' : '#eee2c8'; pen.beginPath(); pen.arc(x, y, unit * 1.04, Math.PI, 0); pen.fill(); pen.restore();
    for (let k = 0; k < 4; k += 1) stroke(pen, Array.from({ length: 7 }, (_, j) => { const a = Math.PI + .12 + j / 6 * (Math.PI - .24), r = unit * (1 - k * .24); return [x + Math.cos(a) * r, y + Math.sin(a) * r, unit * (.09 - k * .014) * Math.sin(.4 + j / 6 * 2.4)] as const; }), { color: line, ink: .62 - k * .1, dry: .55, seed: row * 50 + i * 4 + k });
  }
  spatter(pen, w * .2, h * .16, w * .3, 26, { color: line, ink: .35, size: .7, seed: 4 });
  return canvas;
}

/** 一團雲霧，紙的顏色，邊緣勾幾筆淡墨。 */
function mist(night: boolean) {
  const [canvas, pen] = canvasOf(640, 280), roll = dice(8), color = night ? '#1c2743' : '#f7efde';
  for (let i = 0; i < 46; i += 1) { const x = 90 + roll() * 460, y = 140 + (roll() - .5) * 110 * (1 - Math.abs(x - 320) / 330), r = 34 + roll() * 62, fade = pen.createRadialGradient(x, y, 0, x, y, r); fade.addColorStop(0, `${color}d0`); fade.addColorStop(1, `${color}00`); pen.fillStyle = fade; pen.fillRect(x - r, y - r, r * 2, r * 2); }
  const curl = (x: number, y: number, r: number, side: number, seed: number) => stroke(pen, Array.from({ length: 16 }, (_, i) => { const t = i / 15, a = t * 4.6 * side + (side > 0 ? 3.4 : -.3), k = r * (1 - t * .78); return [x + Math.cos(a) * k, y + Math.sin(a) * k * .62, 5 * (1 - t * .7)] as const; }), { color: night ? '#a98f52' : '#6b6255', ink: .4, dry: .7, seed });
  curl(210, 150, 62, 1, 3); curl(380, 128, 74, -1, 4); curl(480, 170, 46, 1, 5);
  stroke(pen, [[120, 196, 2], [260, 204, 5], [430, 200, 4], [540, 190, 1]], { color: night ? '#a98f52' : '#6b6255', ink: .32, dry: .8, seed: 6 });
  return canvas;
}

/** 一枝大毛筆，筆尖朝下。 */
function brushArt(night: boolean) {
  const [canvas, pen] = canvasOf(160, 800);
  pen.scale(2, 2);
  const wood = pen.createLinearGradient(30, 0, 50, 0); for (const [at, color] of [[0, '#4d2f18'], [.35, '#b98a55'], [.6, '#8a5f36'], [1, '#3a2110']] as const) wood.addColorStop(at, color);
  pen.fillStyle = wood; pen.beginPath(); pen.roundRect(32.5, 20, 15, 270, 4); pen.fill();
  pen.fillStyle = '#c9a04a'; pen.fillRect(32, 16, 16, 9); pen.fillRect(30.5, 284, 19, 13);
  pen.strokeStyle = '#b5342a'; pen.lineWidth = 2; pen.beginPath(); pen.moveTo(40, 17); pen.bezierCurveTo(22, -4, 58, -4, 40, 17); pen.stroke();
  const hair = pen.createLinearGradient(0, 297, 0, 400); hair.addColorStop(0, '#d8c3a0'); hair.addColorStop(.32, '#6b5a45'); hair.addColorStop(.6, '#120d09'); hair.addColorStop(1, '#000');
  pen.fillStyle = hair; pen.beginPath(); pen.moveTo(31, 297); pen.bezierCurveTo(24, 330, 28, 360, 40, 400); pen.bezierCurveTo(52, 360, 56, 330, 49, 297); pen.fill();
  if (night) { pen.strokeStyle = '#e6cb87'; pen.globalAlpha = .55; pen.lineWidth = 1; pen.stroke(); }
  wash(pen, 40, 380, 5, { color: '#b5342a', ink: .7, seed: 2, rim: 0 });
  return canvas;
}
