import { canvasOf, dice, leaf, smooth, stroke, wash, type Dot, type Pen } from './brush';

/**
 * 墨龍。頭、鱗片、背鰭、爪子先用毛筆各畫一張小圖，再沿著一串脊椎點拼起來，所以整條龍可以任意彎曲、飛行。
 * 座標：頭朝右、背在上。眼睛一開始是空白的，點上去才會活。
 */
export type Look = { ink: string; skin: string; shade: string; seal: string; gold: string };
export const DAY: Look = { ink: '#17130f', skin: '#f6eedb', shade: '#4a433a', seal: '#b5342a', gold: '#c08f2c' };
export const NIGHT: Look = { ink: '#e6cb87', skin: '#16203a', shade: '#8d7a48', seal: '#e0563f', gold: '#ffdc8a' };

export type Sprite = { image: HTMLCanvasElement; /** 接到身體的點（像素） */ x: number; y: number; /** 一單位等於幾像素 */ unit: number };
/** 頭的圖用 3 倍畫，這些座標都是 200×160 的格子。 */
export const HEAD = 3, PAD_X = 110, PAD_Y = 90;
export const EYE = { x: 103, y: 59 }, NECK = { x: 40, y: 90 }, NOSE = { x: 178, y: 62 };

export function head(look: Look): Sprite {
  const [image, pen] = canvasOf((230 + PAD_X) * HEAD, (180 + PAD_Y) * HEAD), roll = dice(17);
  pen.scale(HEAD, HEAD); pen.translate(PAD_X, PAD_Y);
  const { ink, skin, shade, seal } = look;
  const line = (path: Dot[], options = {}) => stroke(pen, path, { color: ink, ink: .95, dry: .25, seed: Math.floor(roll() * 1e6), ...options });
  const mane = (x: number, y: number, a: number, l: number, w: number, bend: number, dark: number) => { leaf(pen, x, y, a, l, w * 1.25, { color: skin, ink: .9, bend }); leaf(pen, x, y, a, l, w, { color: ink, ink: dark, bend }); };
  // 遠的那支角、鬃毛
  line([[84, 44, 8], [70, 18, 7], [44, -6, 5.4], [14, -14, 2]], { ink: .55, dry: .4 }); line([[58, 6, 4.5], [56, -10, 4], [46, -24, 1.4]], { ink: .55 });
  for (let i = 0; i < 26; i += 1) { const t = i / 25; mane(74 - t * 6 + roll() * 6, 46 + t * 74, Math.PI + .72 - t * 1.35 + (roll() - .5) * .22, 62 + roll() * 46, 8 + roll() * 5, (roll() - .5) * .5, .5 + roll() * .45); }
  // 下巴、舌頭、嘴裡
  const mouth = new Path2D('M92 96C112 94 140 86 180 78L172 108C150 118 116 114 92 100Z');
  pen.globalAlpha = 1; pen.fillStyle = seal; pen.fill(mouth); pen.globalAlpha = .5; pen.fillStyle = '#1a0806'; pen.fill(new Path2D('M90 96C110 94 134 90 150 86C146 98 120 108 92 101Z')); pen.globalAlpha = 1;
  const jaw = new Path2D('M66 92C80 100 96 100 108 106C126 114 148 116 164 106C170 103 175 108 172 116C166 130 140 134 116 131C92 129 70 126 52 122Z');
  pen.fillStyle = skin; pen.fill(jaw);
  for (const [x, l] of [[120, 7], [132, 8], [158, 13]]) { pen.fillStyle = '#fffaf0'; pen.beginPath(); pen.moveTo(x - 3, 112); pen.lineTo(x + 1.5, 112 - l); pen.lineTo(x + 4, 112); pen.fill(); }
  line([[96, 101, 4], [126, 100, 7], [150, 97, 6], [170, 92, 4], [184, 96, 1.4]], { color: '#e8795f', dry: .1 });
  line([[100, 103, 1.4], [118, 111, 2.6], [146, 114, 2.6], [163, 106, 2], [173, 108, 3.4], [169, 122, 4], [140, 133, 5], [108, 131, 4.4], [74, 125, 3]], { dry: .35 });
  for (let i = 0; i < 9; i += 1) mane(158 - i * 9, 128 + roll() * 3, 1.9 + roll() * .5, 26 + roll() * 22, 5, .28, .6 + roll() * .35);
  // 上半個頭
  const skull = new Path2D('M36 58C52 46 70 40 84 38C98 34 112 42 121 53C132 58 142 55 150 50C160 42 176 42 184 52C191 60 190 72 183 79C172 77 160 80 148 84C132 90 116 96 94 100C76 104 54 116 40 120Z');
  pen.fillStyle = skin; pen.fill(skull);
  pen.save(); pen.clip(skull);
  wash(pen, 62, 48, 34, { color: shade, ink: .55, seed: 3, rim: 0 }); wash(pen, 92, 40, 18, { color: ink, ink: .4, seed: 4, rim: 0 }); wash(pen, 150, 52, 13, { color: shade, ink: .55, seed: 5, rim: 0 }); wash(pen, 60, 112, 22, { color: shade, ink: .4, seed: 6, rim: 0 }); wash(pen, 78, 80, 26, { color: shade, ink: .34, seed: 7, rim: 0 }); wash(pen, 136, 72, 20, { color: shade, ink: .26, seed: 9, rim: 0, squash: .6 });
  pen.strokeStyle = ink; pen.lineWidth = 1; for (let i = 0; i < 30; i += 1) { pen.globalAlpha = .22 + roll() * .3; const x = 44 + roll() * 42, y = 54 + roll() * 50; pen.beginPath(); pen.arc(x, y, 4 + roll() * 2, -.9, 1.5); pen.stroke(); }
  pen.restore(); pen.globalAlpha = 1;
  for (const [x, l, w] of [[177, 17, 5], [162, 9, 4], [150, 8, 3.6], [139, 7, 3.4], [128, 6, 3.2]]) { const y = 79 + (177 - x) * .2; pen.fillStyle = '#fffaf0'; pen.beginPath(); pen.moveTo(x - w, y); pen.quadraticCurveTo(x - 1, y + l * .6, x - 3, y + l); pen.quadraticCurveTo(x + w * .7, y + l * .5, x + w * .6, y - 1); pen.fill(); pen.strokeStyle = '#2a2018'; pen.lineWidth = .8; pen.stroke(); }
  line([[40, 58, 2.6], [62, 45, 4.4], [84, 38, 6.5], [102, 38, 4.6], [120, 53, 3], [136, 57, 3.4], [150, 50, 4], [165, 43, 5], [181, 49, 5], [188, 62, 4.4], [183, 78, 4]], { dry: .3, rough: 1.3 });
  line([[184, 78, 3.4], [168, 78, 3], [146, 84, 3.2], [118, 95, 3.6], [94, 100, 3], [78, 92, 1.6]], { dry: .2 });
  // 鼻子：一個往上捲的渦
  line([[158, 60, 1.6], [166, 54, 4], [177, 55, 4.4], [180, 64, 3.6], [173, 69, 2.6], [167, 64, 1.4]], { dry: .1 }); pen.fillStyle = ink; pen.beginPath(); pen.ellipse(173, 62, 4, 2.7, -.5, 0, 7); pen.fill();
  line([[146, 62, 1], [138, 70, 2.4], [124, 78, 2.8], [106, 84, 1.2]], { ink: .55 }); line([[152, 68, 1], [142, 76, 2], [128, 84, 1.2]], { ink: .45 });
  // 眼眶（眼珠留白）、眉毛像火焰
  pen.fillStyle = '#fffdf4'; pen.beginPath(); pen.ellipse(EYE.x, EYE.y, 11.5, 9.4, .12, 0, 7); pen.fill();
  line([[88, 62, 2], [94, 50, 5.4], [106, 47.5, 6.4], [117, 55, 4.6], [118, 64, 2]], { dry: .1 }); line([[90, 64, 1.4], [101, 70, 2.8], [114, 67, 1.6]], { dry: .1 });
  for (const [a, l, w, bend] of [[-2.6, 40, 9, .3], [-2.25, 34, 8, .25], [-1.9, 26, 7, .2], [-2.95, 34, 8, .3]]) { leaf(pen, 104, 45, a, l, w * 1.4, { color: skin, ink: .95, bend }); leaf(pen, 104, 45, a, l, w, { color: ink, ink: .9, bend }); }
  // 蓋在頸子上的鬃毛，把頭和身體接起來
  for (let i = 0; i < 34; i += 1) { const t = (i * 7 % 34) / 33; mane(70 - Math.sin(t * 3.1) * 8 + roll() * 7, 44 + t * 78, Math.PI + .5 - t * 1.05 + (roll() - .5) * .24, 46 + roll() * 44, 9 + roll() * 6, (roll() - .5) * .5, .55 + roll() * .43); }
  // 近的角、耳朵
  line([[82, 43, 10], [62, 24, 9], [34, 10, 6.6], [2, 12, 2]], { dry: .45, rough: 1.4 }); line([[46, 15, 5.6], [38, -2, 5], [24, -14, 1.6]], { dry: .35 }); line([[24, 10, 3.4], [14, 0, 2.6], [4, -4, 1]], {});
  leaf(pen, 72, 62, Math.PI + .3, 34, 15, { color: skin, ink: 1, bend: -.2 }); leaf(pen, 72, 62, Math.PI + .3, 34, 12, { color: shade, ink: .8, bend: -.2 }); line([[72, 60, 2], [54, 54, 3], [40, 58, 1]], {});
  return { image, x: (PAD_X + NECK.x) * HEAD, y: (PAD_Y + NECK.y) * HEAD, unit: HEAD };
}

export const SLICE_W = 34, SLICE_H = 96, ROLLS = 13;
/**
 * 身體像一根圓柱：先畫攤平的鱗紋（中間是背、兩邊是肚子），再算出它轉到 13 種角度時看起來的樣子。
 * 轉 0 是背在上，轉一半是正對著背，轉到底是背在下，所以身體扭轉時不會突然翻面。
 */
export function slices(look: Look): HTMLCanvasElement[] {
  const { ink, skin, shade } = look, flat = 300, [, pen] = canvasOf(SLICE_W * 2, flat);
  pen.scale(2, 1);
  const fill = pen.createLinearGradient(0, 0, 0, flat);
  for (const [at, color] of [[0, skin], [.18, skin], [.2, mix(shade, skin, .72)], [.32, mix(shade, skin, .56)], [.42, mix(shade, skin, .16)], [.5, ink], [.58, mix(shade, skin, .16)], [.68, mix(shade, skin, .56)], [.8, mix(shade, skin, .72)], [.82, skin], [1, skin]] as const) fill.addColorStop(at, color);
  pen.fillStyle = fill; pen.fillRect(0, 0, SLICE_W, flat);
  pen.strokeStyle = ink; pen.lineCap = 'round';
  for (let row = 0; row < 11; row += 1) for (const col of [-1, 0, 1, 2]) {
    const x = col * SLICE_W / 2 + (row % 2 ? SLICE_W / 4 : 0), y = 62 + row * 17.6, away = Math.abs(row - 5) / 5;
    const glaze = pen.createRadialGradient(x - 3, y, 0, x, y, 14); glaze.addColorStop(0, `${ink}00`); glaze.addColorStop(1, `${ink}70`);
    pen.fillStyle = glaze; pen.globalAlpha = 1 - away * .5; pen.beginPath(); pen.ellipse(x, y, 9.8, 13.6, 0, -1.9, 1.9); pen.fill();
    pen.globalAlpha = .98 - away * .34; pen.lineWidth = 2.1 - away * .7; pen.beginPath(); pen.ellipse(x, y, 9.8, 13.6, 0, -1.6, 1.6); pen.stroke();
  }
  pen.fillStyle = ink; for (const y of [54, flat - 56]) { pen.globalAlpha = .85; pen.fillRect(0, y, SLICE_W, 2.6); }
  for (const x of [0, SLICE_W / 2, SLICE_W]) for (const [y, h] of [[0, 54], [flat - 54, 54]]) { pen.globalAlpha = .6; pen.lineWidth = 1.5; pen.beginPath(); pen.moveTo(x, y); pen.quadraticCurveTo(x + 4, y + h / 2, x, y + h); pen.stroke(); }
  // 圓柱的明暗：上下兩邊暗、收成一條墨線
  return roll(pen, flat, (out, h) => {
    const round = out.createLinearGradient(0, 0, 0, h); for (const [at, tone] of [[0, ''], [.045, 'cc'], [.2, '22'], [.42, '00'], [.86, '11'], [.96, '88'], [1, '']] as const) round.addColorStop(at, `${ink}${tone}`);
    out.fillStyle = round; out.fillRect(0, 0, SLICE_W * 2, h);
  });
}
/** 把攤平的皮捲成圓柱，算出轉到每一種角度時看起來的樣子；shade 再加上明暗。 */
export function roll(pen: Pen, flat: number, shade: (out: Pen, height: number) => void): HTMLCanvasElement[] {
  const wide = SLICE_W * 2, rows = new Uint32Array(pen.getImageData(0, 0, wide, flat).data.buffer);
  return Array.from({ length: ROLLS }, (_, step) => {
    const theta = step / (ROLLS - 1) * Math.PI, h = SLICE_H * 2, [image, out] = canvasOf(wide, h), pixels = out.createImageData(wide, h), to = new Uint32Array(pixels.data.buffer);
    for (let y = 0; y < h; y += 1) { const around = Math.acos(1 - 2 * (y + .5) / h) - theta, row = Math.floor(((around / (Math.PI * 2) + .5) % 1 + 1) % 1 * flat) * wide; to.set(rows.subarray(row, row + wide), y * wide); }
    out.putImageData(pixels, 0, 0);
    shade(out, h);
    // 兩端淡出，疊起來才沒有接縫
    out.globalCompositeOperation = 'destination-in'; const soft = out.createLinearGradient(0, 0, wide, 0); for (const [at, tone] of [[0, '#0000'], [.18, '#000'], [.82, '#000'], [1, '#0000']] as const) soft.addColorStop(at, tone); out.fillStyle = soft; out.fillRect(0, 0, wide, h);
    return image;
  });
}
export function mix(a: string, b: string, t: number) { const part = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16); return `#${[1, 3, 5].map(at => Math.round(part(a, at) * (1 - t) + part(b, at) * t).toString(16).padStart(2, '0')).join('')}`; }

/** 背鰭：一片往後飄的火焰。 */
export function fin(look: Look): HTMLCanvasElement {
  const [image, pen] = canvasOf(140, 120);
  pen.scale(2, 2);
  for (const [x, a, l, w, ink] of [[44, -2.5, 46, 17, .95], [50, -2.3, 40, 12, .7], [38, -2.75, 34, 10, .8]]) { leaf(pen, x, 54, a, l, w + 4, { color: look.skin, ink: 1, bend: .18 }); leaf(pen, x, 54, a, l, w, { color: look.ink, ink, bend: .18 }); }
  return image;
}

/** 腿和爪：往前抓。 */
export function leg(look: Look): Sprite {
  const [image, pen] = canvasOf(460, 420), roll = dice(5);
  pen.scale(2.4, 2.4); pen.translate(30, 26);
  const line = (path: Dot[], options = {}) => stroke(pen, path, { color: look.ink, ink: .95, dry: .3, seed: Math.floor(roll() * 1e6), ...options });
  for (let i = 0; i < 7; i += 1) { const a = 2.5 + roll() * .9, l = 26 + roll() * 22; leaf(pen, 40, 70, a, l, 8, { color: look.skin, ink: 1, bend: .2 }); leaf(pen, 40, 70, a, l, 6, { color: look.ink, ink: .6 + roll() * .35, bend: .2 }); }
  const limb = new Path2D('M4 6C22-2 40 12 50 34C56 48 58 58 62 66C70 70 82 74 92 82C96 92 86 98 74 94C58 92 44 90 38 82C30 66 14 50 2 34Z');
  pen.fillStyle = mix(look.shade, look.skin, .72); pen.fill(limb);
  pen.save(); pen.clip(limb); wash(pen, 22, 16, 26, { color: look.shade, ink: .6, seed: 8, rim: 0 }); wash(pen, 58, 80, 15, { color: look.shade, ink: .4, seed: 9, rim: 0 });
  pen.strokeStyle = look.ink; pen.lineWidth = 1.5; for (let i = 0; i < 5; i += 1) for (let k = 0; k < 4; k += 1) { pen.globalAlpha = .65; pen.beginPath(); pen.arc(8 + i * 10 + k * 5, 10 + k * 14 + i * 5, 5.4, -.7, 1.7); pen.stroke(); }
  pen.restore(); pen.globalAlpha = 1;
  line([[4, 4, 3], [28, 6, 5], [46, 28, 5], [56, 54, 4], [64, 66, 3]], { rough: 1.3 }); line([[2, 34, 2.4], [18, 54, 4], [34, 78, 4.6], [46, 90, 3]], { rough: 1.3 });
  for (const [x, y, a, l] of [[84, 78, -.5, 24], [90, 86, .1, 27], [82, 92, .75, 25], [66, 92, 1.35, 22], [46, 84, 2.3, 18]]) {
    const tx = x + Math.cos(a) * l * .55, ty = y + Math.sin(a) * l * .55;
    line([[x, y, 9], [tx, ty, 8], [x + Math.cos(a) * l * .8, y + Math.sin(a) * l * .8, 5.5]], { color: look.shade, dry: .1, ink: 1 }); line([[x, y - 3, 1.6], [tx + 1, ty - 4, 2.6], [x + Math.cos(a) * l * .85, y + Math.sin(a) * l * .85 - 2, 1.4]], {});
    leaf(pen, x + Math.cos(a) * l * .72, y + Math.sin(a) * l * .72, a + .2, 17, 7.4, { color: '#fffaf0', ink: 1, bend: .35 }); leaf(pen, x + Math.cos(a) * l * .72, y + Math.sin(a) * l * .72, a + .2, 17, 5.4, { color: look.ink, ink: .95, bend: .35 });
  }
  return { image, x: (30 + 18) * 2.4, y: (26 + 14) * 2.4, unit: 2.4 };
}

export type Joint = { x: number; y: number; /** 遠近：1 是平常大小 */ near: number; /** 1 在字的前面、-1 在後面 */ z?: number };
export type Pose = { joints: Joint[]; /** 頭朝哪裡 */ facing: number; /** 頭有沒有翻過來：1 正、-1 反，中間是正在翻 */ upright: number; size: number; time: number; /** 畫到第幾節（從尾巴算起，0–1） */ drawn: number; /** 眼睛 0 空白、1 點上 */ eye: number; glow: number; alpha?: number; lively: number };

/** 一節脊椎的長度，和身體粗細的關係。 */
export const JOINTS = 78, GAP = .19;
/** 盤在雲裡的姿勢，從頭到尾。 */
export function coiled(cx: number, cy: number, size: number): Joint[] {
  const path: Dot[] = ([[.55, -1.75], [-1.2, -2.7], [-2.75, -1.35], [-2.1, .65], [.1, 1.05], [2.3, .75], [2.75, 2.35], [1.1, 3.55], [-1.1, 3], [-2.65, 3.7], [-2.2, 5.05], [-.6, 5.35]] as const).map(([x, y]) => [cx + x * size, cy + y * size, 1]);
  const dense = smooth(path, Math.max(.4, size * .025)), joints: Joint[] = [{ x: dense[0][0], y: dense[0][1], near: 1 }];
  let far = 0;
  for (let i = 1; i < dense.length && joints.length < JOINTS; i += 1) { far += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]); if (far >= size * GAP) { joints.push({ x: dense[i][0], y: dense[i][1], near: 1 }); far = 0; } }
  while (joints.length < JOINTS) { const a = joints.at(-1)!, b = joints.at(-2)!; joints.push({ x: a.x * 2 - b.x, y: a.y * 2 - b.y, near: 1 }); }
  return joints;
}
export const girth = (t: number) => .16 + .84 * Math.sin(Math.min(1, (1 - t) * 1.55 + .09) * 1.571) * (t < .16 ? .74 + t / .16 * .26 : 1); // t：0 是頭、1 是尾
export const LEGS = [[.2, 1], [.23, 0], [.6, 1], [.63, 0]] as const;

/** 換掉墨龍的某些部位，就是另一條龍。 */
export type Art = { head?: Sprite; bodies?: HTMLCanvasElement[]; fin?: HTMLCanvasElement; leg?: Sprite; /** 尾巴的底色、深色 */ tail?: [string, string]; whisker?: string };
export function createDragon(look: Look, art: Art = {}) {
  const skull = art.head ?? head(look), bodies = art.bodies ?? slices(look), flame = art.fin ?? fin(look), limb = art.leg ?? leg(look), tail = art.tail ?? [look.skin, look.ink], beard = art.whisker ?? look.ink;
  const whiskers = [-1, 1].map(side => ({ side, points: Array.from({ length: 13 }, () => ({ x: 0, y: 0 })), fresh: true }));
  const roll = dice(2), tuft = Array.from({ length: 19 }, () => [roll() - .5, .8 + roll() * 1.1, roll()] as const);
  /** 頭上某一點現在在螢幕的哪裡。 */
  const onHead = (pose: Pick<Pose, 'joints' | 'facing' | 'upright' | 'size'>, point: { x: number; y: number }) => { const { x, y, near } = pose.joints[0], unit = pose.size / 53 * near, c = Math.cos(pose.facing), s = Math.sin(pose.facing), flip = pose.upright, dx = (point.x - NECK.x) * unit, dy = (point.y - NECK.y) * unit * flip; return { x: x + dx * c - dy * s, y: y + dx * s + dy * c }; };

  /** side：只畫在字前面（1）或後面（-1）的那幾節；0 全部都畫。 */
  function draw(pen: Pen, pose: Pose, step: number, side = 0) {
    const here = (i: number) => !side || (pose.joints[i].z ?? 1) === side;
    const { joints, size, time, drawn, eye, glow, lively } = pose, count = joints.length, last = count - 1, shown = Math.floor((1 - drawn) * count);
    // 背永遠朝上：往右走的那幾段不轉，往左走的轉半圈，中間慢慢轉過去
    const spots = joints.map((joint, i) => {
      const a = joints[Math.max(0, i - 1)], b = joints[Math.min(last, i + 1)], angle = Math.atan2(a.y - b.y, a.x - b.x), t = i / last;
      return { ...joint, angle, w: size * girth(t) * joint.near, twist: 1 - Math.max(-1, Math.min(1, Math.cos(angle) * 1.7)) };
    });
    // 前後平均，扭轉才會分散在一整段身體上
    const twists = spots.map((_, i) => { let sum = 0, n = 0; for (let k = Math.max(0, i - 5); k <= Math.min(last, i + 5); k += 1) { sum += spots[k].twist; n += 1; } return sum / n * Math.PI / 2; });
    pen.save(); pen.globalAlpha = pose.alpha ?? 1;
    const legs = (near: 0 | 1, i: number) => { for (const [at, side] of LEGS) if (side === near && Math.round(at * last) === i && i >= shown) {
      const { x, y, angle, w } = spots[i], unit = w / 56, turn = Math.cos(twists[i]), up = Math.sign(turn || 1) * Math.max(.45, Math.abs(turn));
      pen.save(); pen.translate(x, y); pen.rotate(angle); pen.scale(unit / limb.unit, unit / limb.unit * up); pen.translate(side ? 10 : -18, w / unit * .2 * limb.unit); pen.rotate(.1 + Math.sin(time * 2.2 + at * 20) * .2 * lively - (side ? 0 : .3)); if (!side) pen.globalAlpha *= .8; pen.drawImage(limb.image, -limb.x, -limb.y); pen.restore();
    } };
    // 尾巴的火焰
    if (drawn > .02 && here(last)) { const { x, y, angle } = spots[last], l = size * .95 * spots[last].near; for (const [spread, long, dark] of tuft) { const a = angle + Math.PI + spread * 1.5 + Math.sin(time * 3 + dark * 6) * .12 * lively; leaf(pen, x, y, a, l * long, l * .3, { color: tail[0], ink: .9 * (pose.alpha ?? 1), bend: .25 * Math.sign(spread) }); leaf(pen, x, y, a, l * long, l * .22, { color: tail[1], ink: (.5 + dark * .45) * (pose.alpha ?? 1), bend: .25 * Math.sign(spread) }); } }
    for (let i = last; i >= Math.max(1, shown); i -= 1) {
      if (!here(i)) continue;
      const { x, y, angle, w, near } = spots[i], up = Math.cos(twists[i]), long = size * GAP * 2.25 * near;
      legs(0, i);
      const ridge = () => { if (i % 3 || i > last - 3) return; const l = w * .96; pen.save(); pen.translate(x, y); pen.rotate(angle); pen.translate(-l * .12, -w * .43 * up); pen.scale(1, Math.sign(up || 1) * Math.max(.34, Math.abs(up))); pen.rotate(Math.sin(time * 4 - i * .5) * .1 * lively); pen.drawImage(flame, -l * .75, -l * .92, l * 1.1, l * .95); pen.restore(); };
      const facing = Math.sin(twists[i]) > .8; // 背正對著我們時，鰭在身體前面
      if (!facing) ridge();
      pen.save(); pen.translate(x, y); pen.rotate(angle); pen.drawImage(bodies[Math.round(twists[i] / Math.PI * (ROLLS - 1))], -long / 2, -w / 2, long, w); pen.restore();
      if (facing) ridge();
      legs(1, i);
    }
    if (drawn > .9 && here(0)) {
      const { x, y, near } = joints[0], unit = size / 53 * near, turn = pose.facing, up = pose.upright, come = Math.min(1, (drawn - .9) * 10);
      pen.globalAlpha = (pose.alpha ?? 1) * come;
      pen.save(); pen.translate(x, y); pen.rotate(turn); pen.scale(unit / skull.unit, unit / skull.unit * up); pen.drawImage(skull.image, -skull.x, -skull.y); pen.restore();
      const at = onHead(pose, EYE), r = unit * 6.4;
      if (eye > 0) {
        if (glow > .01) { const shine = pen.createRadialGradient(at.x, at.y, 0, at.x, at.y, r * (5 + glow * 13)); shine.addColorStop(0, `${look.gold}ee`); shine.addColorStop(.25, `${look.gold}66`); shine.addColorStop(1, `${look.gold}00`); pen.globalCompositeOperation = 'screen'; pen.globalAlpha = Math.min(1, glow); pen.fillStyle = shine; pen.beginPath(); pen.arc(at.x, at.y, r * (5 + glow * 13), 0, 7); pen.fill(); pen.globalCompositeOperation = 'source-over'; }
        pen.globalAlpha = (pose.alpha ?? 1); pen.fillStyle = look.gold; pen.beginPath(); pen.arc(at.x, at.y, r * eye, 0, 7); pen.fill(); pen.fillStyle = '#120d09'; pen.beginPath(); pen.ellipse(at.x, at.y, r * .62 * eye, r * .8 * eye, turn, 0, 7); pen.fill(); pen.fillStyle = '#fff'; pen.beginPath(); pen.arc(at.x - r * .26, at.y - r * .32, r * .25 * eye, 0, 7); pen.fill();
      }
      // 兩條長鬚，跟著頭甩
      for (const whisker of whiskers) {
        const root = onHead(pose, { x: NOSE.x - 6, y: NOSE.y + (whisker.side > 0 ? 8 : -2) }), long = unit * 11.5;
        if (whisker.fresh) { whisker.points.forEach((point, i) => Object.assign(point, { x: root.x - i * long * .8 * Math.cos(turn), y: root.y - i * long * .8 * Math.sin(turn) + i * long * .3 * whisker.side })); whisker.fresh = false; }
        whisker.points[0] = root;
        for (let i = 1; i < whisker.points.length; i += 1) { const a = whisker.points[i - 1], b = whisker.points[i], wave = Math.sin(time * 2.1 - i * .55 + whisker.side) * long * .11 * (.4 + lively), away = turn + Math.PI * (i < 4 ? .32 - i * .08 : 0) * whisker.side * up * -1; const tx = a.x - Math.cos(turn) * long + Math.cos(away + 1.57) * wave * i * .4 + (i < 4 ? Math.cos(away) * long * .7 : 0), ty = a.y - Math.sin(turn) * long + Math.sin(away + 1.57) * wave * i * .4 + (i < 4 ? Math.sin(away) * long * .7 : 0), k = 1 - .0008 ** step; b.x += (tx - b.x) * k; b.y += (ty - b.y) * k; const d = Math.hypot(b.x - a.x, b.y - a.y) || 1; if (d > long * 1.15) { b.x = a.x + (b.x - a.x) / d * long * 1.15; b.y = a.y + (b.y - a.y) / d * long * 1.15; } }
        pen.globalAlpha = (pose.alpha ?? 1) * come * .95; pen.strokeStyle = beard; pen.lineCap = 'round';
        for (let i = 1; i < whisker.points.length - 1; i += 1) { const a = whisker.points[i - 1], b = whisker.points[i], c = whisker.points[i + 1]; pen.lineWidth = unit * 3.4 * (1 - i / 13) + .5; pen.beginPath(); pen.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2); pen.quadraticCurveTo(b.x, b.y, (b.x + c.x) / 2, (b.y + c.y) / 2); pen.stroke(); }
      }
    }
    pen.restore();
  }
  return { draw, onHead, calm: () => whiskers.forEach(whisker => { whisker.fresh = true; }) };
}
export type Dragon = ReturnType<typeof createDragon>;
