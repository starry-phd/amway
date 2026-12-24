import { dice, type Pen } from '../kit/art';

/**
 * 黏土窯：把畫好的平面形狀「捏」成有厚度的黏土。
 * 先把輪廓推成圓邊的高度圖，加上手捏的起伏和指紋，再用左上方的光算出每一點的明暗。
 * 每樣東西只燒一次，存成圖之後就只是貼上，手機才跑得動。
 */
export type Look = {
  /** 圓邊有多寬（px）。 */ round?: number;
  /** 立體感多強。 */ deep?: number;
  /** 手捏的凹凸，0 是光滑。 */ rough?: number;
  /** 解析度。 */ scale?: number;
  /** 指紋從哪裡取樣，不同東西才不會長一樣。 */ seed?: number;
};
/** 要一直讀寫每一點的畫布，放在一般記憶體比放在顯示卡快很多。 */
const canvasOf = (w: number, h: number) => { const canvas = document.createElement('canvas'); canvas.width = Math.ceil(w); canvas.height = Math.ceil(h); return [canvas, canvas.getContext('2d', { willReadFrequently: true })!] as const; };
const SIZE = 256, MASK = SIZE - 1;
let bumps: Float32Array | undefined;
/** 一張可以無限接下去的凹凸圖：大的手捏起伏、小的顆粒，再按上幾個指紋。 */
function surface() {
  if (bumps) return bumps;
  const out = new Float32Array(SIZE * SIZE), roll = dice(41);
  const layer = (cells: number, power: number) => {
    const grid = Float32Array.from({ length: cells * cells }, () => roll() * 2 - 1), step = cells / SIZE;
    for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
      const gx = x * step, gy = y * step, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), jx = (ix + 1) % cells, jy = (iy + 1) % cells;
      out[y * SIZE + x] += power * ((grid[iy * cells + ix] * (1 - u) + grid[iy * cells + jx] * u) * (1 - v) + (grid[jy * cells + ix] * (1 - u) + grid[jy * cells + jx] * u) * v);
    }
  };
  layer(6, 2.2); layer(14, .9); layer(37, .3); layer(90, .12);
  for (const [cx, cy, r, tilt] of [[62, 70, 40, .5], [190, 40, 34, -.7], [150, 176, 44, 1.2], [36, 200, 32, 2.1]]) for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) {
    const far = Math.hypot(x, y * 1.25) / r;
    if (far > 1) continue;
    const u = x * Math.cos(tilt) + y * Math.sin(tilt), v = -x * Math.sin(tilt) + y * Math.cos(tilt), ring = Math.hypot(u * .72, v + r * .34 + u * u * .006);
    out[(cy + y & MASK) * SIZE + (cx + x & MASK)] += (Math.sin(ring * 1.55) * .3 - .5) * (1 - far * far) ** 1.5;
  }
  return bumps = out;
}
/** 三次方塊模糊，結果很接近高斯模糊，速度和半徑無關。 */
function soften(field: Float32Array, w: number, h: number, radius: number) {
  const r = Math.max(1, Math.round(radius)), across = r * 2 + 1, line = new Float32Array(Math.max(w, h));
  const sweep = (start: number, step: number, count: number) => {
    let sum = 0;
    for (let i = 0; i < count; i += 1) line[i] = field[start + i * step];
    for (let i = -r; i <= r; i += 1) sum += i < 0 || i >= count ? 0 : line[i];
    for (let i = 0; i < count; i += 1) { field[start + i * step] = sum / across; const add = i + r + 1, drop = i - r; sum += (add < count ? line[add] : 0) - (drop >= 0 ? line[drop] : 0); }
  };
  for (let pass = 0; pass < 2; pass += 1) { for (let y = 0; y < h; y += 1) sweep(y * w, 1, w); for (let x = 0; x < w; x += 1) sweep(x, w, h); }
  return field;
}

const LIGHT = [-.46, -.62, .64], HALF = (() => { const [x, y, z] = [LIGHT[0], LIGHT[1], LIGHT[2] + 1], far = Math.hypot(x, y, z); return [x / far, y / far, z / far]; })();
const DARK = .36, BRIGHT = 1.34, TONES = 200;
let tones: Uint8ClampedArray | undefined;
/** 每種顏色、每種亮度的結果先算好成一張表。暗的地方顏色變濃而不是變灰，才像真的黏土。 */
function toneTable() {
  if (tones) return tones;
  tones = new Uint8ClampedArray(256 * (TONES + 1));
  for (let v = 0; v < 256; v += 1) for (let s = 0; s <= TONES; s += 1) { const value = v / 255, shade = DARK + (BRIGHT - DARK) * s / TONES; tones[v * (TONES + 1) + s] = 255 * (shade < 1 ? value * shade ** (.66 + (1 - value) * .7) : value + (1 - value) * (shade - 1) * 1.2); }
  return tones;
}
/** 每個點面向光的程度和反光。 */
function light(solid: Float32Array, w: number, h: number, { round = 9, deep = 1, rough = .5, scale = 2, seed = 0 }: Look, each: (i: number, shade: number, shine: number) => void) {
  const r = round * scale, field = soften(Float32Array.from(solid), w, h, r * .62), marks = surface(), bump = rough * scale * .62, ox = seed * 53, oy = seed * 97, zoom = 1.6 / scale, rise = r * 1.3 * deep;
  for (let y = 0, i = 0; y < h; y += 1) for (let x = 0; x < w; x += 1, i += 1) {
    if (!solid[i]) { field[i] = 0; continue; }
    const t = Math.max(0, Math.min(1, (field[i] - .3) * 1.48)); // 離邊緣多遠
    field[i] = Math.sqrt(1 - (1 - t) ** 2) * rise + bump * marks[(y * zoom + oy & MASK) * SIZE + (x * zoom + ox & MASK)] * Math.min(1, t * 1.6);
  }
  for (let y = 0, i = 0; y < h; y += 1) for (let x = 0; x < w; x += 1, i += 1) {
    if (!solid[i]) continue;
    const nx = ((x ? field[i - 1] : 0) - (x < w - 1 ? field[i + 1] : 0)) * .5, ny = ((y ? field[i - w] : 0) - (y < h - 1 ? field[i + w] : 0)) * .5, far = 1 / Math.sqrt(nx * nx + ny * ny + 1);
    const facing = (nx * LIGHT[0] + ny * LIGHT[1] + LIGHT[2]) * far / LIGHT[2], back = Math.max(0, ny * far) * .17; // 下緣有一點地面反上來的光
    let shine = Math.max(0, (nx * HALF[0] + ny * HALF[1] + HALF[2]) * far); shine *= shine; shine *= shine; shine *= shine; // 八次方，再三次方，就是一小點反光
    each(i, Math.max(DARK, Math.min(BRIGHT, .4 + .62 * facing + back)), shine * shine * shine);
  }
}
/** 有畫東西的範圍，外面空白的地方不用算。 */
function inkOf(pen: Pen, w: number, h: number) {
  const { data } = pen.getImageData(0, 0, w, h);
  let left = w, right = 0, top = h, bottom = 0;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (data[(y * w + x) * 4 + 3]) { if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; bottom = y; }
  return right < left ? null : [left, top, right - left + 1, bottom - top + 1] as const;
}
const solidOf = (data: Uint8ClampedArray) => { const solid = new Float32Array(data.length / 4); for (let i = 0; i < solid.length; i += 1) solid[i] = data[i * 4 + 3] / 255; return solid; };

/** 捏一樣東西。draw 照平常畫（顏色、形狀），回傳的圖已經是立體的。 */
export function knead(w: number, h: number, draw: (pen: Pen) => void, look: Look = {}) {
  const { scale = 2 } = look, [canvas, pen] = canvasOf(w * scale, h * scale);
  pen.scale(scale, scale); pen.lineCap = 'round'; pen.lineJoin = 'round'; draw(pen);
  pen.setTransform(1, 0, 0, 1, 0, 0);
  const box = inkOf(pen, canvas.width, canvas.height);
  if (!box) return canvas;
  const image = pen.getImageData(...box), { data } = image, table = toneTable();
  light(solidOf(data), box[2], box[3], look, (i, shade, shine) => {
    const at = i * 4, flash = shine * 66, step = (shade - DARK) / (BRIGHT - DARK) * TONES | 0;
    data[at] = table[data[at] * (TONES + 1) + step] + flash; data[at + 1] = table[data[at + 1] * (TONES + 1) + step] + flash; data[at + 2] = table[data[at + 2] * (TONES + 1) + step] + flash;
  });
  pen.putImageData(image, box[0], box[1]);
  return canvas;
}
/** 只有明暗、沒有顏色：蓋在任何顏色上，那個顏色就變成黏土。 */
function glaze(size: number, draw: (pen: Pen) => void, look: Look, darkest = .92) {
  const { scale = 2 } = look, [canvas, pen] = canvasOf(size * scale, size * scale), n = canvas.width;
  pen.scale(scale, scale); draw(pen);
  const image = pen.getImageData(0, 0, n, n), { data } = image, solid = solidOf(data);
  data.fill(0);
  light(solid, n, n, look, (i, shade, shine) => {
    const dark = shade < 1 ? (1 - shade) * darkest : 0, bright = Math.min(.8, Math.max(0, shade - 1.02) * 1.7 + Math.max(0, shine - .1) * .34), at = i * 4, white = bright > dark;
    data[at] = white ? 255 : 74; data[at + 1] = white ? 255 : 26; data[at + 2] = white ? 255 : 74; data[at + 3] = (white ? bright : dark) * solid[i] * 255;
  });
  pen.setTransform(1, 0, 0, 1, 0, 0); pen.putImageData(image, 0, 0);
  return canvas;
}
/** 圓角厚片的邊緣，給 CSS 當九宮格邊框（border-image）。 */
export const slab = (size: number, radius: number, look: Look) => glaze(size, pen => { pen.beginPath(); pen.roundRect(0, 0, size, size, radius); pen.fill(); }, look);
/** 可以一直接下去的黏土表面：手捏的起伏和淡淡的指紋。 */
export function skin(size = 300, power = 3.4) {
  const [canvas, pen] = canvasOf(size, size), image = pen.createImageData(size, size), marks = surface(), zoom = SIZE / size;
  const at = (x: number, y: number) => marks[((y + size) % size * zoom & MASK) * SIZE + ((x + size) % size * zoom & MASK)];
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) { const lean = (at(x + 1, y) - at(x - 1, y)) * LIGHT[0] + (at(x, y + 1) - at(x, y - 1)) * LIGHT[1], i = (y * size + x) * 4, white = lean > 0; image.data[i] = white ? 255 : 90; image.data[i + 1] = white ? 255 : 40; image.data[i + 2] = white ? 255 : 90; image.data[i + 3] = Math.min(90, Math.abs(lean) * power * (white ? 30 : 11)); }
  pen.putImageData(image, 0, 0);
  return canvas;
}

export type Layer = Look & { draw: (pen: Pen) => void; /** 影子多濃，0 是沒有 */ drop?: number };
/** 一層一層疊上去：每一塊都有自己的厚度，落在下面那塊上的影子也在。 */
export function stack(w: number, h: number, layers: Layer[], scale = 2) {
  const [canvas, pen] = canvasOf(w * scale, h * scale);
  layers.forEach(({ draw, drop = .3, ...look }, i) => {
    pen.shadowColor = `rgba(74,26,74,${drop})`; pen.shadowBlur = 5 * scale; pen.shadowOffsetY = 3 * scale; pen.shadowOffsetX = 1.2 * scale;
    pen.drawImage(knead(w, h, draw, { seed: i + 1, ...look, scale }), 0, 0);
  });
  return canvas;
}
