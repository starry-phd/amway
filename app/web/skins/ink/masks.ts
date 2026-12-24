import { canvasOf, dice, INK, stroke, wobble, type Dot, type Pen } from './paint/brush';

/**
 * 按鈕、標籤、邊框、照片的形狀都是當場用毛筆畫的，再交給 CSS 當遮罩（顏色由 CSS 決定，所以 24 種主題色都能用）。
 * 名稱就是 ink.css 裡用的變數。
 */
const pic = (w: number, h: number, paint: (pen: Pen, w: number, h: number) => void) => { const [canvas, pen] = canvasOf(w, h); paint(pen, w, h); return `url("${canvas.toDataURL()}")`; };

/** 橫著掃過去的一大筆：左邊飽滿，右邊帶一點飛白。中間一定是實的，字放上去才清楚。 */
function sweep(pen: Pen, w: number, h: number, seed: number, dry: number) {
  const m = h * .5, e = wobble(seed), line = (y: number, thick: number, s: number, d: number, a = 0, b = 1) => stroke(pen, [[w * a + thick * .42, y + e(s) * h * .03, thick * .9], [w * (a + (b - a) * .3), y + e(s + 3) * h * .035, thick], [w * (a + (b - a) * .7), y + e(s + 6) * h * .035, thick * .98], [w * b - thick * .16, y + e(s + 9) * h * .05, thick * .9]], { color: '#000', ink: 1, dry: d, seed: seed + s, rough: .7 });
  line(m, h * .84, 1, dry); line(m - h * .05, h * .72, 2, dry * .9); line(m + h * .06, h * .66, 3, dry * .8, .01, .985);
  pen.globalAlpha = 1; pen.fillStyle = '#000'; pen.beginPath(); pen.roundRect(w * .035, h * .2, w * .9, h * .6, h * .22); pen.fill();
}
/** 印章：四邊有石頭崩掉的小缺角。 */
function chip(pen: Pen, w: number, h: number) {
  const roll = dice(12), e = wobble(31), n = 40, edge: [number, number][] = [], m = w * .05;
  for (const [ax, ay, bx, by] of [[m, m, w - m, m], [w - m, m, w - m, h - m], [w - m, h - m, m, h - m], [m, h - m, m, m]]) for (let i = 0; i < n; i += 1) { const t = i / n, j = e(edge.length * .33) * w * .016 + (roll() < .06 ? w * .03 : 0), nx = -(by - ay) / w, ny = (bx - ax) / w; edge.push([ax + (bx - ax) * t + nx * j, ay + (by - ay) * t + ny * j]); }
  pen.beginPath(); edge.forEach(([x, y]) => pen.lineTo(x, y)); pen.closePath(); pen.fill();
  pen.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 90; i += 1) { pen.globalAlpha = .25 + roll() * .5; pen.beginPath(); pen.arc(roll() * w, roll() * h, roll() ** 3 * w * .016 + .4, 0, 7); pen.fill(); }
}
/** 照片邊緣：像顏料刷到這裡為止。 */
function torn(pen: Pen, w: number, h: number) {
  const m = w * .055;
  pen.fillRect(m * 1.5, m * 1.5, w - m * 3, h - m * 3);
  const side = (a: Dot, b: Dot, seed: number) => { const e = wobble(seed), dots: Dot[] = []; for (let i = 0; i <= 8; i += 1) { const t = i / 8; dots.push([a[0] + (b[0] - a[0]) * t + e(t * 7) * m * .22, a[1] + (b[1] - a[1]) * t + e(t * 7 + 20) * m * .22, m * 2.1 * (.86 + .2 * e(t * 5 + 40))]); } stroke(pen, dots, { color: '#000', ink: 1, dry: .34, seed, rough: 1.3 }); };
  side([m * .4, m * 1.25, 1], [w - m * .2, m * 1.2, 1], 5); side([w - m * 1.25, m * .5, 1], [w - m * 1.2, h - m * .2, 1], 6); side([w - m * .5, h - m * 1.25, 1], [m * .2, h - m * 1.2, 1], 7); side([m * 1.25, h - m * .4, 1], [m * 1.2, m * .3, 1], 8);
}
/** 圓相：禪畫裡一筆畫成的圓，起筆重、收筆乾。 */
export const ensoPath = (size: number, thick: number, turns = .965): Dot[] => Array.from({ length: 33 }, (_, i) => { const t = i / 32, a = -Math.PI / 2 + .12 + t * Math.PI * 2 * turns, r = size / 2 - thick * .72 - t * thick * .12; return [size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r * .985, thick * (.82 + .32 * Math.sin(t * 3.1) - t * .38)] as const; });

/** 卡片外框，手畫的線，粗細不一。拿來當九宮格邊框，四個角不會變形。 */
function frame(pen: Pen, w: number, h: number, color: string) {
  const m = 9, e = wobble(77);
  const side = (ax: number, ay: number, bx: number, by: number, seed: number) => { const dots: Dot[] = []; for (let i = 0; i <= 10; i += 1) { const t = i / 10; dots.push([ax + (bx - ax) * t + e(seed + t * 6) * 1.1, ay + (by - ay) * t + e(seed + 30 + t * 6) * 1.1, 2.5 + e(seed + 60 + t * 8) * 1.3]); } stroke(pen, dots, { color, ink: .8, dry: .3, seed, rough: 1.4 }); };
  side(m - 5, m, w - m + 3, m + .8, 1); side(w - m, m - 4, w - m - .6, h - m + 4, 2); side(w - m + 5, h - m, m - 3, h - m - .8, 3); side(m, h - m + 4, m + .6, m - 3, 4);
}

/** 墨慢慢暈開的連續圖，一格一格播放就能讓任何東西「被墨染出來」。 */
export const BLEED = 18;
function bleed() {
  const s = 112, [canvas, pen] = canvasOf(s * BLEED, s), image = pen.createImageData(s * BLEED, s), field = new Float32Array(s * s), rows = [wobble(3), wobble(4), wobble(5), wobble(6), wobble(7), wobble(8)];
  for (let y = 0; y < s; y += 1) for (let x = 0; x < s; x += 1) {
    const u = x / s, v = y / s, n = rows[0](u * 5 + rows[1](v * 4) * 1.6) * .5 + rows[2](v * 6 + rows[3](u * 5) * 1.5) * .5 + rows[4](u * 17 + v * 9) * .22 + rows[5](v * 21 - u * 7) * .16;
    field[y * s + x] = Math.hypot(u - .5, v - .54) * 1.35 + n * .17;
  }
  for (let f = 0; f < BLEED; f += 1) { const reach = f === BLEED - 1 ? 9 : (f + .4) / (BLEED - 1) * 1.28; for (let y = 0; y < s; y += 1) for (let x = 0; x < s; x += 1) image.data[((y * s * BLEED) + f * s + x) * 4 + 3] = Math.max(0, Math.min(1, (reach - field[y * s + x]) / .13 + .15)) * 255; }
  pen.putImageData(image, 0, 0);
  return `url("${canvas.toDataURL()}")`;
}

export function hangMasks() {
  const { style } = document.documentElement, set = (name: string, value: string) => style.setProperty(name, value);
  set('--sweep', pic(560, 128, (pen, w, h) => sweep(pen, w, h, 21, .5)));
  set('--dab', pic(220, 96, (pen, w, h) => sweep(pen, w, h, 33, .22)));
  set('--blot', pic(150, 150, (pen, w) => { const e = wobble(9), path = new Path2D(); for (let i = 0; i <= 90; i += 1) { const a = i / 90 * Math.PI * 2, r = w * .455 * (1 + .035 * e(Math.cos(a) * 3 + 5) + .03 * e(Math.sin(a) * 5 + 40)); path.lineTo(w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r); } pen.fill(path); }));
  set('--chip', pic(150, 150, chip));
  set('--frame-day', pic(180, 180, (pen, w, h) => frame(pen, w, h, INK)));
  set('--frame-night', pic(180, 180, (pen, w, h) => frame(pen, w, h, '#cdb67a')));
  set('--torn', pic(300, 300, torn));
  set('--rule', pic(600, 18, (pen, w, h) => stroke(pen, [[8, h * .5, h * .6], [w * .4, h * .46, h * .42], [w * .8, h * .56, h * .34], [w - 6, h * .5, h * .12]], { color: '#000', ink: 1, dry: .5, seed: 3 })));
  // 這兩個比較慢畫，等畫面出來再說
  const later = setTimeout(() => {
    set('--enso', pic(520, 520, (pen, w) => { stroke(pen, ensoPath(w, 40), { color: '#000', ink: 1, dry: .62, seed: 14 }); stroke(pen, ensoPath(w, 26, .8), { color: '#000', ink: .8, dry: .4, seed: 15 }); }));
    set('--bleed', bleed());
  }, 60);
  return () => { clearTimeout(later); for (const name of ['--sweep', '--dab', '--blot', '--chip', '--frame-day', '--frame-night', '--torn', '--rule', '--enso', '--bleed']) style.removeProperty(name); };
}
