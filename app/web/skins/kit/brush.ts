/**
 * 毛筆。一筆是很多根筆毛各畫各的：每根帶的墨不一樣多，墨快用完時有些先乾掉，就會出現「飛白」。
 * 背景的竹、梅、松，墨龍，還有按鈕和邊框的形狀，全部用這支筆畫出來，沒有任何圖檔。
 */
export type Pen = CanvasRenderingContext2D;
/** 經過的點和那裡的筆寬。 */
export type Dot = readonly [x: number, y: number, width: number];
export const INK = '#15120f';

/** 有種子的亂數：同一個種子每次都畫出一樣的東西。 */
export function dice(seed: number) {
  return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/** 一維的平滑起伏，-1 到 1。 */
export function wobble(seed: number) {
  const roll = dice(seed), table = Array.from({ length: 256 }, () => roll() * 2 - 1);
  return (x: number) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return table[i & 255] * (1 - u) + table[i + 1 & 255] * u; };
}
export const canvasOf = (w: number, h: number) => { const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(w)); canvas.height = Math.max(1, Math.round(h)); return [canvas, canvas.getContext('2d')!] as const; };

/** 把幾個點連成順的曲線，密密地取樣。 */
export function smooth(path: readonly Dot[], step = 3): Dot[] {
  const out: Dot[] = [];
  for (let i = 0; i < path.length - 1; i += 1) {
    const a = path[Math.max(0, i - 1)], b = path[i], c = path[i + 1], d = path[Math.min(path.length - 1, i + 2)];
    const count = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = 0; k < count; k += 1) {
      const t = k / count, t2 = t * t, t3 = t2 * t;
      const mix = (axis: 0 | 1) => .5 * (2 * b[axis] + (c[axis] - a[axis]) * t + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t2 + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t3);
      out.push([mix(0), mix(1), b[2] + (c[2] - b[2]) * t]);
    }
  }
  out.push(path[path.length - 1]);
  return out;
}

export type Stroke = { color?: string; /** 墨色濃淡 0–1 */ ink?: number; /** 0 飽滿、1 乾枯 */ dry?: number; seed?: number; /** 只畫到哪裡，做「正在寫」的動畫用 */ to?: number; from?: number; /** 邊緣毛躁程度 */ rough?: number };
/** 畫一筆。 */
export function stroke(pen: Pen, path: readonly Dot[], { color = INK, ink = .92, dry = .35, seed = 7, from = 0, to = 1, rough = 1 }: Stroke = {}) {
  const dots = path.length > 2 || path.length === 2 ? smooth(path, 3) : [...path];
  const last = dots.length - 1;
  if (last < 1) return;
  const widest = Math.max(...dots.map(dot => dot[2])), hairs = Math.max(5, Math.min(90, Math.round(widest / 1.25)));
  const roll = dice(seed), edge = [wobble(seed + 1), wobble(seed + 2)], vein = wobble(seed + 3);
  const normal = dots.map((_, i) => { const p = dots[Math.max(0, i - 1)], q = dots[Math.min(last, i + 1)], length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [-(q[1] - p[1]) / length, (q[0] - p[0]) / length] as const; });
  const first = Math.floor(from * last), end = Math.ceil(Math.min(1, to) * last);
  if (end <= first) return;
  pen.save();
  pen.fillStyle = pen.strokeStyle = color; pen.lineCap = 'round'; pen.lineJoin = 'round';
  // 墨還多的地方是實的一片
  const solid = Math.min(end, Math.round(last * (1 - dry * .85)));
  if (solid > first) {
    const side = (sign: 1 | -1, i: number) => { const w = dots[i][2] / 2, e = edge[sign > 0 ? 0 : 1], j = 1 + rough * (.1 * e(i * .13) + .07 * e(i * .9 + 40)); return [dots[i][0] + normal[i][0] * sign * w * j, dots[i][1] + normal[i][1] * sign * w * j] as const; };
    pen.globalAlpha = ink * .84;
    pen.beginPath();
    for (let i = first; i <= solid; i += 1) pen.lineTo(...side(1, i));
    for (let i = solid; i >= first; i -= 1) pen.lineTo(...side(-1, i));
    pen.closePath(); pen.fill();
  }
  // 一根一根的筆毛
  for (let h = 0; h < hairs; h += 1) {
    const across = (h + .5) / hairs * 2 - 1 + (roll() - .5) * .06, load = .45 + roll() * .75, shade = ink * (.35 + roll() * .65), thick = 1.1 + roll() * 1.3, lane = roll() * 200;
    let open = false;
    for (let i = first; i <= end; i += 1) {
      const wet = load - dry * (i / last) * 1.35 + vein(lane + i * .045) * dry * .7 - Math.abs(across) ** 4 * .25 * rough;
      const x = dots[i][0] + normal[i][0] * across * dots[i][2] / 2, y = dots[i][1] + normal[i][1] * across * dots[i][2] / 2;
      if (wet > .12) {
        if (!open) { pen.beginPath(); pen.moveTo(x, y); open = true; pen.globalAlpha = shade * Math.min(1, .35 + wet); pen.lineWidth = Math.max(.5, thick * Math.min(1.4, dots[i][2] / widest + .25)); } else pen.lineTo(x, y);
      } else if (open) { pen.stroke(); open = false; }
    }
    if (open) pen.stroke();
  }
  pen.restore();
}

/** 一片葉：筆尖落下、壓開、提起收尖。竹葉、蘭葉都是它。 */
export function leaf(pen: Pen, x: number, y: number, angle: number, length: number, width: number, { color = INK, ink = .85, bend = .12 }: { color?: string; ink?: number; bend?: number } = {}) {
  pen.save();
  pen.translate(x, y); pen.rotate(angle); pen.globalAlpha = ink; pen.fillStyle = color;
  const lift = length * bend;
  pen.beginPath(); pen.moveTo(0, 0);
  pen.bezierCurveTo(length * .16, -width * .62, length * .5, -width * .62 + lift * .5, length, lift);
  pen.bezierCurveTo(length * .55, width * .42 + lift * .5, length * .18, width * .5, 0, 0);
  pen.fill();
  pen.globalAlpha = ink * .35; pen.lineWidth = Math.max(.6, width * .1); pen.strokeStyle = color;
  pen.beginPath(); pen.moveTo(length * .05, 0); pen.quadraticCurveTo(length * .5, lift * .2, length * .96, lift); pen.stroke();
  pen.restore();
}

/** 一團水墨：中間淡、邊上積墨，像水滴在宣紙上乾掉。 */
export function wash(pen: Pen, x: number, y: number, radius: number, { color = INK, ink = .3, seed = 3, rim = .5, squash = 1, turn = 0 }: { color?: string; ink?: number; seed?: number; rim?: number; squash?: number; turn?: number } = {}) {
  const e = wobble(seed), shape = new Path2D(), count = 64;
  for (let i = 0; i <= count; i += 1) { const a = i / count * Math.PI * 2, r = radius * (1 + .1 * e(Math.cos(a) * 1.6 + 9) + .07 * e(Math.sin(a) * 3.1 + 30) + .035 * e(Math.cos(a * 2) * 6 + 60)); shape.lineTo(Math.cos(a) * r, Math.sin(a) * r * squash); }
  shape.closePath();
  pen.save(); pen.translate(x, y); pen.rotate(turn);
  const fade = pen.createRadialGradient(0, 0, radius * .1, 0, 0, radius * 1.08);
  pen.fillStyle = fade; pen.globalAlpha = ink;
  fade.addColorStop(0, `${color}99`); fade.addColorStop(.7, `${color}cc`); fade.addColorStop(1, color);
  pen.fill(shape);
  if (rim) { pen.globalAlpha = ink * rim; pen.strokeStyle = color; pen.lineWidth = Math.max(.8, radius * .035); pen.stroke(shape); }
  pen.restore();
}

/** 甩出去的墨點。 */
export function spatter(pen: Pen, x: number, y: number, reach: number, count: number, { color = INK, ink = .8, seed = 5, size = 1 }: { color?: string; ink?: number; seed?: number; size?: number } = {}) {
  const roll = dice(seed);
  pen.save(); pen.fillStyle = color;
  for (let i = 0; i < count; i += 1) {
    const a = roll() * Math.PI * 2, far = reach * (.25 + roll() ** .6), r = size * (1 + roll() ** 4 * 7);
    pen.globalAlpha = ink * (.4 + roll() * .6);
    pen.beginPath(); pen.ellipse(x + Math.cos(a) * far, y + Math.sin(a) * far, r * (1 + roll() * .8), r, a, 0, 7); pen.fill();
  }
  pen.restore();
}
