import { canvasOf, dice, leaf, smooth, wash, type Dot, type Pen } from '../../skins/kit/brush';
import { createDragon, EYE, HEAD, NECK, PAD_X, PAD_Y, roll, SLICE_W, type Pose, type Sprite } from '../../skins/kit/dragon';
import { clamp, lerp, make, sheet, steer, TAU, trail, type Head, type Scene, type Spot, type Trail } from './common';
import { play } from './sounds';

type Stops = readonly (readonly [number, string])[];

/** 一、金龍戲珠：龍追著火珠游，從字的前面鑽到後面。珠子跟著手指走。 */
const C = { line: '#4a1206', deep: '#a4530e', gold: '#eda62a', light: '#ffe08a', pale: '#fff6d2', mane: '#0f7f78', maneLight: '#4fd3bd', maneDark: '#07443f', red: '#d3291c' };

/** 粗細會變的一筆，先描一圈深色邊。 */
function limb(pen: Pen, dots: Dot[], fill: string | CanvasGradient, edge = 1.6) {
  const path = smooth(dots, 2), shape = (extra: number) => { const p = new Path2D(), side = (sign: number) => (i: number): [number, number] => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = path[i][2] / 2 + extra; return [path[i][0] - (b[1] - a[1]) / l * w * sign, path[i][1] + (b[0] - a[0]) / l * w * sign]; }; for (let i = 0; i < path.length; i += 1) p.lineTo(...side(1)(i)); for (let i = path.length - 1; i >= 0; i -= 1) p.lineTo(...side(-1)(i)); p.closePath(); return p; };
  pen.fillStyle = C.line; pen.fill(shape(edge)); pen.fillStyle = fill; pen.fill(shape(0));
}
const line = (pen: Pen, dots: Dot[], color = C.line) => { pen.fillStyle = color; const path = smooth(dots, 2); for (let i = 1; i < path.length; i += 1) { pen.lineWidth = path[i][2]; pen.strokeStyle = color; pen.lineCap = 'round'; pen.beginPath(); pen.moveTo(path[i - 1][0], path[i - 1][1]); pen.lineTo(path[i][0], path[i][1]); pen.stroke(); } };
const flame = (pen: Pen, x: number, y: number, a: number, l: number, w: number, bend: number, tones = [C.maneDark, C.mane, C.maneLight]) => { leaf(pen, x, y, a, l + 3, w * 1.4, { color: tones[0], ink: 1, bend }); leaf(pen, x, y, a, l, w, { color: tones[1], ink: 1, bend }); leaf(pen, x, y, a, l * .8, w * .34, { color: tones[2], ink: .9, bend }); };
const shine = (pen: Pen, x: number, y: number, r: number, stops: Stops) => { const g = pen.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([at, c]) => g.addColorStop(at, c)); return g; };

function goldHead(): Sprite {
  const [image, pen] = canvasOf((230 + PAD_X) * HEAD, (180 + PAD_Y) * HEAD), roll = dice(17); pen.scale(HEAD, HEAD); pen.translate(PAD_X, PAD_Y);
  const horn = pen.createLinearGradient(84, 40, 10, 0); horn.addColorStop(0, '#c97d24'); horn.addColorStop(.5, '#ffe9b0'); horn.addColorStop(1, '#fffaf0');
  limb(pen, [[84, 44, 8], [70, 18, 7], [44, -6, 5.4], [14, -14, 1.6]], '#c08a3c'); limb(pen, [[58, 6, 4.5], [56, -10, 4], [46, -24, 1.2]], '#c08a3c');
  for (let i = 0; i < 22; i += 1) { const t = i / 21; flame(pen, 74 - t * 6 + roll() * 6, 46 + t * 74, Math.PI + .72 - t * 1.35 + (roll() - .5) * .2, 66 + roll() * 44, 10 + roll() * 5, (roll() - .5) * .5, [C.maneDark, i % 2 ? '#0b6a64' : C.mane, C.mane]); }
  // 嘴裡、舌頭、下巴
  pen.fillStyle = '#7a0d10'; pen.fill(new Path2D('M92 96C112 94 140 86 180 78L172 108C150 118 116 114 92 100Z'));
  limb(pen, [[96, 101, 4], [126, 100, 7], [150, 97, 6], [170, 92, 4], [184, 96, 1.4]], '#ff7a5c', 1);
  for (let i = 0; i < 9; i += 1) flame(pen, 158 - i * 9, 128 + roll() * 3, 1.9 + roll() * .5, 28 + roll() * 20, 6, .28);
  const jaw = new Path2D('M66 92C80 100 96 100 108 106C126 114 148 116 164 106C170 103 175 108 172 116C166 130 140 134 116 131C92 129 70 126 52 122Z'), under = pen.createLinearGradient(0, 100, 0, 134); under.addColorStop(0, C.light); under.addColorStop(.5, C.gold); under.addColorStop(1, C.deep);
  for (const [x, l] of [[120, 7], [132, 8], [158, 13]]) { pen.fillStyle = '#fffaf0'; pen.strokeStyle = C.line; pen.lineWidth = 1; pen.beginPath(); pen.moveTo(x - 3.4, 113); pen.lineTo(x + 1.5, 112 - l); pen.lineTo(x + 4.4, 113); pen.fill(); pen.stroke(); }
  pen.fillStyle = under; pen.fill(jaw); pen.strokeStyle = C.line; pen.lineWidth = 2.4; pen.lineJoin = 'round'; pen.stroke(jaw);
  // 頭：金色底、鱗、亮光
  const skull = new Path2D('M36 58C52 46 70 40 84 38C98 34 112 42 121 53C132 58 142 55 150 50C160 42 176 42 184 52C191 60 190 72 183 79C172 77 160 80 148 84C132 90 116 96 94 100C76 104 54 116 40 120Z');
  const face = pen.createLinearGradient(90, 36, 104, 112); face.addColorStop(0, C.pale); face.addColorStop(.28, C.light); face.addColorStop(.6, C.gold); face.addColorStop(1, C.deep); pen.fillStyle = face; pen.fill(skull);
  pen.save(); pen.clip(skull);
  for (let row = 0; row < 7; row += 1) for (let col = 0; col < 7; col += 1) { const x = 36 + col * 8 + row % 2 * 4, y = 52 + row * 9; if (x > 88 && y < 74) continue; pen.fillStyle = shine(pen, x - 2, y, 8, [[0, C.pale], [.5, C.gold], [1, C.deep]]); pen.strokeStyle = '#8a3c0c'; pen.lineWidth = 1; pen.beginPath(); pen.ellipse(x, y, 6, 6.6, 0, -1.9, 1.9); pen.fill(); pen.stroke(); }
  wash(pen, 74, 108, 24, { color: C.deep, ink: .5, seed: 6, rim: 0 }); wash(pen, 134, 80, 18, { color: C.deep, ink: .4, seed: 9, rim: 0, squash: .5 }); pen.fillStyle = shine(pen, 164, 50, 22, [[0, '#ffffffd0'], [1, '#ffffff00']]); pen.fillRect(140, 30, 60, 50);
  pen.restore();
  for (const [x, l, w] of [[177, 17, 5], [162, 9, 4], [150, 8, 3.6], [139, 7, 3.4], [128, 6, 3.2]]) { const y = 79 + (177 - x) * .2; pen.fillStyle = '#fffdf6'; pen.beginPath(); pen.moveTo(x - w, y); pen.quadraticCurveTo(x - 1, y + l * .6, x - 3, y + l); pen.quadraticCurveTo(x + w * .7, y + l * .5, x + w * .6, y - 1); pen.fill(); pen.strokeStyle = C.line; pen.lineWidth = 1; pen.stroke(); }
  pen.strokeStyle = C.line; pen.lineWidth = 2.8; pen.stroke(skull);
  line(pen, [[184, 78, 3.4], [168, 78, 3], [146, 84, 3.2], [118, 95, 3.6], [94, 100, 3], [78, 92, 1.6]]);
  // 鼻子、皺紋、眼睛
  limb(pen, [[156, 62, 2], [164, 53, 6], [178, 53, 7], [183, 64, 5], [175, 70, 3]], C.light, 1.4); pen.fillStyle = C.line; pen.beginPath(); pen.ellipse(172, 62, 4.4, 3, -.5, 0, 7); pen.fill();
  line(pen, [[146, 62, 1], [138, 70, 2.4], [124, 78, 2.6], [106, 84, 1.2]], '#8a3c0c'); line(pen, [[152, 68, 1], [142, 76, 2], [128, 84, 1.2]], '#8a3c0c');
  pen.fillStyle = '#fffef6'; pen.strokeStyle = C.line; pen.lineWidth = 3; pen.beginPath(); pen.ellipse(EYE.x, EYE.y, 12, 9.8, .12, 0, 7); pen.fill(); pen.stroke();
  for (const [a, l, w, bend] of [[-2.6, 42, 11, .3], [-2.25, 36, 10, .25], [-1.9, 28, 9, .2], [-2.95, 36, 10, .3]]) flame(pen, 105, 47, a, l, w, bend, [C.line, C.red, '#ff8f5a']);
  line(pen, [[88, 60, 2], [94, 50, 5], [106, 47.5, 6], [117, 55, 4.4], [118, 64, 2]]);
  for (let i = 0; i < 30; i += 1) { const t = (i * 7 % 30) / 29; flame(pen, 70 - Math.sin(t * 3.1) * 8 + roll() * 7, 44 + t * 78, Math.PI + .5 - t * 1.05 + (roll() - .5) * .22, 50 + roll() * 42, 12 + roll() * 6, (roll() - .5) * .5, [C.maneDark, i % 3 ? C.mane : '#17998e', C.maneLight]); }
  limb(pen, [[82, 43, 11], [62, 24, 9.6], [34, 10, 7], [0, 12, 1.6]], horn, 1.8); limb(pen, [[46, 15, 6], [38, -2, 5.4], [24, -15, 1.4]], horn, 1.6); limb(pen, [[24, 10, 4], [14, 0, 3], [4, -5, 1]], horn, 1.4);
  leaf(pen, 74, 62, Math.PI + .3, 38, 19, { color: C.line, ink: 1, bend: -.2 }); leaf(pen, 72, 62, Math.PI + .3, 33, 14, { color: C.gold, ink: 1, bend: -.2 }); leaf(pen, 68, 61, Math.PI + .3, 24, 7, { color: C.red, ink: .8, bend: -.2 });
  return { image, x: (PAD_X + NECK.x) * HEAD, y: (PAD_Y + NECK.y) * HEAD, unit: HEAD };
}

function goldBody() {
  const flat = 300, [, pen] = canvasOf(SLICE_W * 2, flat); pen.scale(2, 1);
  const back = pen.createLinearGradient(0, 0, 0, flat); for (const [at, c] of [[0, '#ffe9b4'], [.18, '#ffd787'], [.2, C.deep], [.34, C.gold], [.5, '#ffd15c'], [.66, C.gold], [.8, C.deep], [.82, '#ffd787'], [1, '#ffe9b4']] as const) back.addColorStop(at, c); pen.fillStyle = back; pen.fillRect(0, 0, SLICE_W, flat);
  for (let row = 0; row < 11; row += 1) for (const col of [2, 1, 0, -1]) { const x = col * SLICE_W / 2 + (row % 2 ? SLICE_W / 4 : 0), y = 62 + row * 17.6; pen.fillStyle = shine(pen, x + 3, y - 3, 15, [[0, '#fff3bd'], [.35, '#ffc945'], [.75, '#d9811a'], [1, '#8f3f0a']]); pen.beginPath(); pen.ellipse(x, y, 9.8, 12.6, 0, -1.75, 1.75); pen.fill(); pen.strokeStyle = '#6e2606'; pen.lineWidth = 1.5; pen.stroke(); }
  pen.fillStyle = '#8f3f0a'; for (const y of [53, flat - 56]) pen.fillRect(0, y, SLICE_W, 3);
  pen.strokeStyle = '#d0672a'; pen.lineWidth = 2; for (const x of [0, SLICE_W / 2, SLICE_W]) for (const [y, h] of [[0, 54], [flat - 54, 54]]) { pen.beginPath(); pen.moveTo(x, y); pen.quadraticCurveTo(x + 4, y + h / 2, x, y + h); pen.stroke(); }
  return roll(pen, flat, (out, h) => { const g = out.createLinearGradient(0, 0, 0, h); for (const [at, c] of [[0, '#3a0d03'], [.05, '#5c1a06cc'], [.16, '#8f3f0a44'], [.27, '#ffffff66'], [.36, '#ffffff10'], [.62, '#7a2c0600'], [.86, '#6b2005aa'], [1, '#3a0d03']] as const) g.addColorStop(at, c); out.fillStyle = g; out.fillRect(0, 0, SLICE_W * 2, h); });
}
function goldFin() { const [image, pen] = canvasOf(140, 120); pen.scale(2, 2); for (const [x, a, l, w] of [[50, -2.3, 38, 12], [38, -2.75, 32, 10], [44, -2.5, 44, 16]]) flame(pen, x, 54, a, l, w, .18); return image; }
function goldLeg(): Sprite {
  const [image, pen] = canvasOf(460, 420), roll = dice(5); pen.scale(2.4, 2.4); pen.translate(30, 26);
  for (let i = 0; i < 6; i += 1) flame(pen, 40, 70, 2.5 + roll() * .9, 28 + roll() * 20, 8, .2);
  const arm = new Path2D('M4 6C22-2 40 12 50 34C56 48 58 58 62 66C70 70 82 74 92 82C96 92 86 98 74 94C58 92 44 90 38 82C30 66 14 50 2 34Z'), g = pen.createLinearGradient(10, 60, 60, 30); g.addColorStop(0, C.deep); g.addColorStop(.6, C.gold); g.addColorStop(1, C.light);
  pen.fillStyle = g; pen.fill(arm); pen.save(); pen.clip(arm); pen.strokeStyle = '#8a3c0c'; pen.lineWidth = 1.4; for (let i = 0; i < 5; i += 1) for (let k = 0; k < 4; k += 1) { pen.beginPath(); pen.arc(8 + i * 10 + k * 5, 10 + k * 14 + i * 5, 5.4, -.7, 1.7); pen.stroke(); } pen.restore(); pen.strokeStyle = C.line; pen.lineWidth = 2.6; pen.stroke(arm);
  for (const [x, y, a, l] of [[84, 78, -.5, 24], [90, 86, .1, 27], [82, 92, .75, 25], [66, 92, 1.35, 22], [46, 84, 2.3, 18]]) { const at = (k: number): [number, number] => [x + Math.cos(a) * l * k, y + Math.sin(a) * l * k]; limb(pen, [[x, y, 9], [...at(.5), 8], [...at(.8), 5.5]], C.gold, 1.3); leaf(pen, ...at(.7), a + .2, 21, 10, { color: C.line, ink: 1, bend: .35 }); leaf(pen, ...at(.74), a + .2, 17, 6.4, { color: '#fffaf0', ink: 1, bend: .35 }); }
  return { image, x: (30 + 18) * 2.4, y: (26 + 14) * 2.4, unit: 2.4 };
}

/** 朱紅底：祥雲和海水江崖。 */
function wall(w: number, h: number) {
  const [image, pen] = canvasOf(w, h); pen.fillStyle = shine(pen, w / 2, h * .46, Math.max(w, h) * .75, [[0, '#cf2a22'], [.5, '#a51419'], [1, '#5e070f']]); pen.fillRect(0, 0, w, h);
  const cloud = (x: number, y: number, s: number, flip = 1) => { pen.save(); pen.translate(x, y); pen.scale(s * flip, s); pen.strokeStyle = '#ffc860'; pen.globalAlpha = .3; pen.lineWidth = 2 / s; pen.lineCap = 'round'; for (const [cx, cy, r] of [[0, 0, 20], [30, -10, 26], [64, 2, 18]]) for (let k = 0; k < 3; k += 1) { pen.beginPath(); pen.arc(cx, cy, r - k * 5.6, 3.1 - k * .3, 6.6 + k * .5); pen.stroke(); } pen.beginPath(); pen.moveTo(-34, 21); pen.bezierCurveTo(0, 30, 60, 12, 120, 24); pen.stroke(); pen.beginPath(); pen.moveTo(-10, 30); pen.bezierCurveTo(20, 36, 70, 22, 96, 32); pen.stroke(); pen.restore(); };
  for (let y = 0; y < h * .8; y += 150) for (let x = 0; x < w + 200; x += 250) cloud(x + (y / 150 % 2) * 125 - 40, y + 60, .8 + (x + y) % 3 * .12, (x + y) % 4 > 1 ? -1 : 1);
  const r = 34; for (let row = 4; row >= 0; row -= 1) for (let x = -r; x < w + r; x += r * 1.5) { const cx = x + (row % 2) * r * .75, cy = h - row * r * .42 + 6; for (let k = 0; k < 4; k += 1) { pen.beginPath(); pen.arc(cx, cy, r * .8 - k * 6.4, Math.PI, TAU); pen.fillStyle = k % 2 ? '#c9801f' : '#6b0c12'; pen.globalAlpha = 1; pen.fill(); } }
  pen.globalAlpha = 1; const fade = pen.createLinearGradient(0, h - r * 3.2, 0, h); fade.addColorStop(0, '#5e070f00'); fade.addColorStop(1, '#5e070fcc'); pen.fillStyle = fade; pen.fillRect(0, h - r * 3.2, w, r * 3.2); return image;
}

export default function gold(box: HTMLElement): Scene {
  const ground = sheet(box), behind = sheet(box), name = make('div', 'credit-name', '<span>系統設計</span><b>杜杜龍</b>'); box.append(name); const front = sheet(box);
  const dragon = createDragon({ ink: C.line, skin: C.gold, shade: C.deep, seal: C.red, gold: '#ffcf3a' }, { head: goldHead(), bodies: goldBody(), fin: goldFin(), leg: goldLeg(), tail: [C.maneDark, C.mane], whisker: '#ffd873' });
  let w = 1, h = 1, size = 30, time = 0, held = false, inside = false, path: Trail, word: Spot & { w: number; h: number }, head: Head, phase = 0, sparks: (Spot & { vx: number; vy: number; age: number; long: number; r: number; spin: number })[] = [], joy = 0;
  const pearl = { x: 0, y: 0, size: 1 };
  const route = (t: number): Spot => ({ x: w / 2 + Math.min(w * .43, 330) * Math.sin(t), y: word.y + word.h * .5 + Math.min(h * .27, 210) * Math.sin(t * 2 + .5) * (.75 + .25 * Math.sin(t * .37)) });
  function burst(x: number, y: number) { joy = 1; play.pearl(); for (let i = 0; i < 64; i += 1) { const a = Math.random() * TAU, v = 60 + Math.random() * 330; sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90, age: 0, long: .7 + Math.random() * .9, r: 1.5 + Math.random() * 4, spin: Math.random() * 6 }); } name.animate([{ transform: 'translate(-50%,-50%) scale(1)' }, { transform: 'translate(-50%,-50%) scale(1.09)' }, { transform: 'translate(-50%,-50%) scale(1)' }], { duration: 620, easing: 'cubic-bezier(.3,1.6,.5,1)' }); name.classList.remove('credit-shine'); void name.offsetWidth; name.classList.add('credit-shine'); }
  const drawPearl = (pen: Pen) => {
    const r = size * .52 * pearl.size, { x, y } = pearl; if (r < 1) return;
    pen.save(); pen.globalCompositeOperation = 'lighter'; pen.fillStyle = shine(pen, x, y, r * 5, [[0, '#ffb84acc'], [.35, '#ff6a1f55'], [1, '#ff6a1f00']]); pen.beginPath(); pen.arc(x, y, r * 5, 0, 7); pen.fill(); pen.restore();
    for (let i = 0; i < 14; i += 1) { const a = i / 14 * TAU + time * 2.2, l = r * (1.45 + .4 * Math.sin(time * 8 + i * 2.1)); leaf(pen, x + Math.cos(a) * r * .55, y + Math.sin(a) * r * .55, a + .5, l, r * .95, { color: i % 2 ? '#ff4a14' : '#ffa526', ink: .9, bend: .62 }); }
    pen.fillStyle = shine(pen, x - r * .3, y - r * .35, r * 1.5, [[0, '#ffffff'], [.35, '#fff3cf'], [.75, '#ffb65c'], [1, '#c9480f']]); pen.beginPath(); pen.arc(x, y, r, 0, 7); pen.fill();
    pen.strokeStyle = '#ffffffb0'; pen.lineWidth = r * .12; pen.beginPath(); pen.arc(x, y, r * .6, time * 2, time * 2 + 2.4); pen.stroke();
  };
  return {
    size(W, H) { w = W; h = H; for (const s of [ground, behind, front]) s.fit(w, h); ground.pen.drawImage(wall(w, h), 0, 0, w, h); const at = name.querySelector('b')!.getBoundingClientRect(), o = box.getBoundingClientRect(); word = { x: at.x - o.x, y: at.y - o.y, w: at.width, h: at.height }; size = clamp(Math.min(w, h) * .082, 28, 46); phase = 2.1; const p = route(phase); pearl.x = p.x; pearl.y = p.y; const q = route(phase - .5); head = { x: q.x, y: q.y, a: 0, near: 1, up: 1, z: 1 }; path = trail(size, head); path.fill(Array.from({ length: 160 }, (_, i) => { const t = phase - .5 - i * .022, p = route(t); return { ...p, near: 1, z: Math.floor((t + 40) / 1.57) % 2 ? 1 : -1 }; })); const r = route(phase - .52); head.a = Math.atan2(head.y - r.y, head.x - r.x); head.up = Math.cos(head.a) < 0 ? -1 : 1; dragon.calm(); },
    frame(step) {
      time += step; joy = Math.max(0, joy - step * .7);
      const mouth = dragon.onHead({ joints: [head], facing: head.a, upright: head.up, size }, { x: 186, y: 92 }), gap = Math.hypot(pearl.x - mouth.x, pearl.y - mouth.y);
      if (!held) { phase += step * lerp(.72, 1.5, clamp(1 - gap / (size * 5))); const p = route(phase); pearl.x += (p.x - pearl.x) * (1 - .02 ** step); pearl.y += (p.y - pearl.y) * (1 - .02 ** step); }
      pearl.size += (1 - pearl.size) * (1 - .03 ** step);
      if (gap < size * .8 && pearl.size > .85) { burst(pearl.x, pearl.y); pearl.size = 0; if (held) held = false; phase += 1.3; const p = route(phase); pearl.x = p.x; pearl.y = p.y; }
      steer(head, pearl, step, size * (held ? clamp(gap / size * 1.6, 5, 17) : clamp(gap / size * 1.35, 4.2, 9)) * (1 + joy), held ? 5 : 3.6);
      const edge = size * 1.1, within = head.x > word.x - edge && head.x < word.x + word.w + edge && head.y > word.y - edge && head.y < word.y + word.h + edge; if (within && !inside) head.z = -head.z; inside = within;
      path.go(head); const joints = path.joints(head, time), pose: Pose = { joints, facing: head.a, upright: head.up, size, time, drawn: 1, eye: 1, glow: .1 + joy, lively: 1 };
      behind.wipe(w, h); front.wipe(w, h); dragon.draw(behind.pen, pose, step, -1); dragon.draw(front.pen, pose, step, 1); drawPearl(front.pen);
      const pen = front.pen; pen.save(); pen.globalCompositeOperation = 'lighter'; sparks = sparks.filter(s => (s.age += step) < s.long); for (const s of sparks) { s.vy += 260 * step; s.x += s.vx * step; s.y += s.vy * step; s.vx *= .985; const k = 1 - s.age / s.long; pen.globalAlpha = k; pen.fillStyle = k > .5 ? '#fff0b0' : '#ffae2e'; pen.save(); pen.translate(s.x, s.y); pen.rotate(s.spin + time * 5); pen.fillRect(-s.r, -s.r * .28, s.r * 2, s.r * .56); pen.fillRect(-s.r * .28, -s.r, s.r * .56, s.r * 2); pen.restore(); } pen.restore();
    },
    down(x, y) { held = true; pearl.x = x; pearl.y = y; play.tap(); }, move(x, y, on) { if (on && held) { pearl.x = x; pearl.y = y; } }, up() { held = false; }, holds: (x, y) => Math.hypot(x - pearl.x, y - pearl.y) < size * 1.8
  };
}
