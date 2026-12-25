import { alpha, canvasOf, dice, type Pen } from '../../../skins/kit/art';
import { qrMatrix } from './qr';
import { clamp, phrase, wrap } from './text';

/**
 * 錄音圖卡的排版工具。每款介面各有一張自己設計的海報（skins/<名稱>/card.ts），
 * 這裡只管大家都一樣的事：量字、換行、兩端對齊、照片裁切、QR code，還有依內容多寡決定圖要多高。
 */
export const W = 1080;

/** 要印在圖卡上的內容。 */
export type CardFacts = {
  title: string; speaker: string; rank: string;
  /** 分類、長度這類短短的資料。 */
  about: string[];
  /** 200 字以內的摘要；還沒整理好就是空的。 */
  summary: string;
  /** 一段有溫度的話，隨機挑的。 */
  line: string;
  /** 心得圖卡才有：把心得放大，摘要和溫暖的話就不印。 */
  note?: { text: string; name: string; date: string };
  /** 分享的人；沒登入就是網站名稱。 */
  sharer: string;
  photo: CanvasImageSource | null; face: CanvasImageSource | null;
  link?: string;
  /** 使用者選的主題色。 */
  brand: string;
};
/** fonts：用到的字型，畫之前先把要用的字載好；words：這一款自己另外印的字。 */
export type CardLook = { fonts: string[]; words?: string; draw: (facts: CardFacts) => HTMLCanvasElement };

// ── 字 ─────────────────────────────────────────────────────────────────────

/** font 裡的 {} 會換成字的大小；gap 是字距，單位是一個字的幾成。 */
export type Style = { font: string; leading?: number; gap?: number };
export type Words = { lines: string[]; size: number; step: number; height: number; width: number; font: string; gap: number };
const ruler = () => canvasOf(1, 1)[1];
let shared: Pen | undefined;
const fontOf = (font: string, size: number) => font.replace('{}', `${size}px`);
const long = (pen: Pen, text: string, gap: number) => pen.measureText(text).width + gap * Math.max(0, [...text].length - 1);

/**
 * 從大到小試幾種字級，挑第一個不超過 want 行的；最小的還是太長，就截到 max 行。
 * balance：標題和短句用，照詞語換行，每一行差不多長；字級不小於 single 就排得成一行時，優先排成一行。
 */
export function fit(text: string, { font, leading = 1.4, gap = 0 }: Style, sizes: readonly number[], width: number, { want = 99, max = 99, balance = false, single = 0 } = {}): Words {
  const pen = shared ||= ruler();
  let words!: Words;
  const set = (size: number) => {
    pen.font = fontOf(font, size);
    const space = gap * size, lines = (balance ? phrase : wrap)(text, width, value => long(pen, value, space)), step = Math.round(size * leading), kept = clamp(lines, max);
    words = { lines: kept, size, step, height: step * kept.length, width: Math.max(...kept.map(line => long(pen, line, space))), font: pen.font, gap: space };
    return lines.length;
  };
  if (single) for (const size of sizes) if (size >= single && set(size) === 1) return words;
  for (const size of sizes) if (set(size) <= want) break;
  return words;
}
type Paint = string | CanvasGradient | CanvasPattern;
type Put = { align?: 'left' | 'center' | 'right'; /** 兩端對齊到這個寬度，最後一行除外 */ justify?: number; /** 自己畫每個字（描邊、發光） */ each?: (text: string, x: number, y: number) => void };
export function put(pen: Pen, { lines, step, font, gap, size }: Words, x: number, y: number, color: Paint, { align = 'left', justify = 0, each }: Put = {}) {
  pen.save();
  pen.font = font; pen.fillStyle = color; pen.textAlign = 'left'; pen.textBaseline = 'middle';
  lines.forEach((line, i) => {
    const wide = long(pen, line, gap), pieces = gap ? [...line] : line.match(/[A-Za-z0-9@#&'’./:_%+-]+|\s+|./gsu) || [];
    const spare = justify && i < lines.length - 1 ? (justify - wide) / Math.max(1, pieces.length - 1) : 0;
    const extra = spare > 0 && spare < size * .3 ? spare : 0, middle = y + step * (i + .5);
    let at = align === 'center' ? x - wide / 2 : align === 'right' ? x - wide : x;
    // 字距是 0 又不用對齊，就整行一起畫，標點的位置比較好
    for (const piece of gap || extra ? pieces : [line]) {
      if (each) each(piece, at, middle); else pen.fillText(piece, at, middle);
      at += pen.measureText(piece).width + gap + extra;
    }
  });
  pen.restore();
}
/** 只有一行的小字。太長就用刪節號收尾。 */
export function say(pen: Pen, text: string, x: number, middle: number, font: string, size: number, color: Paint, { width = W, gap = 0, align = 'left' as Put['align'] } = {}) {
  const words = fit(text, { font, gap, leading: 1 }, [size, size * .9, size * .8], width, { want: 1, max: 1 });
  put(pen, words, x, middle - words.step / 2, color, { align });
  return words.width;
}
/** 直排：由上到下，一欄寫完往左。標點不轉，靠右上角。 */
export function column(pen: Pen, text: string, right: number, top: number, font: string, size: number, color: Paint, { room = 99, gap = .06, lane = 1.25 } = {}) {
  pen.save();
  pen.font = fontOf(font, size); pen.fillStyle = color; pen.textAlign = 'center'; pen.textBaseline = 'middle';
  const all = [...text], count = Math.ceil(all.length / room), each = Math.ceil(all.length / count);
  all.forEach((char, i) => {
    const x = right - size / 2 - Math.floor(i / each) * size * lane, y = top + size * (.5 + i % each * (1 + gap));
    if (/[A-Za-z0-9]/.test(char) || !/[，。、「」『』（）！？—…：・]/.test(char)) pen.fillText(char, x, y);
    else if (/[，。、]/.test(char)) pen.fillText(char, x + size * .55, y - size * .55);
    else { pen.save(); pen.translate(x, y); pen.rotate(Math.PI / 2); pen.fillText(char, 0, 0); pen.restore(); }
  });
  pen.restore();
  return { width: size * (1 + (count - 1) * lane), height: size * (each * (1 + gap) - gap) };
}

// ── 圖 ─────────────────────────────────────────────────────────────────────

export const round = (x: number, y: number, w: number, h: number, r: number | number[]) => { const path = new Path2D(); path.roundRect(x, y, w, h, r); return path; };
export const circle = (x: number, y: number, r: number) => { const path = new Path2D(); path.arc(x, y, r, 0, Math.PI * 2); return path; };
export const line = (pen: Pen, color: Paint, width: number, ...points: [number, number][]) => { pen.strokeStyle = color; pen.lineWidth = width; pen.beginPath(); points.forEach(([x, y], i) => i ? pen.lineTo(x, y) : pen.moveTo(x, y)); pen.stroke(); };
export function fade(pen: Pen, from: [number, number], to: [number, number], ...stops: [number, string][]) { const paint = pen.createLinearGradient(...from, ...to); stops.forEach(stop => paint.addColorStop(...stop)); return paint; }
export function glow(pen: Pen, x: number, y: number, r: number, color: string, power = 1, inner = 0) {
  const paint = pen.createRadialGradient(x, y, inner, x, y, r);
  // 中間多幾個色階，邊緣才不會看得出一個圓
  for (const [at, a] of [[0, 1], [.25, .62], [.5, .28], [.75, .08], [1, 0]]) paint.addColorStop(at, alpha(color, a * power));
  pen.fillStyle = paint; pen.fillRect(x - r, y - r, r * 2, r * 2);
}
/** 把照片裁進一個形狀裡。直式照片保留上半部，臉才不會被切掉；沒有照片就放名字的第一個字。 */
export function picture(pen: Pen, image: CanvasImageSource | null, name: string, shape: Path2D, [x, y, w, h]: readonly [number, number, number, number], [from, to, text]: readonly [string, string, string] = ['#4a5296', '#2a2f63', '#ffffff'], font = '700 {} "PingFang TC","Noto Sans TC",sans-serif') {
  pen.save(); pen.clip(shape);
  const { naturalWidth: iw, naturalHeight: ih } = (image || {}) as HTMLImageElement;
  if (image && iw && ih) {
    const zoom = Math.max(w / iw, h / ih), sw = w / zoom, sh = h / zoom;
    pen.imageSmoothingQuality = 'high';
    // 橫的框更要靠上，頭頂才不會被切掉
    pen.drawImage(image, (iw - sw) / 2, (ih - sh) * (h < w * .9 ? .08 : .2), sw, sh, x, y, w, h);
  } else {
    pen.fillStyle = fade(pen, [x, y], [x + w * .4, y + h], [0, from], [1, to]); pen.fillRect(x, y, w, h);
    pen.font = fontOf(font, Math.min(w, h) * .42); pen.fillStyle = text; pen.textAlign = 'center'; pen.textBaseline = 'middle';
    pen.fillText([...name][0] || '星', x + w / 2, y + h / 2);
  }
  pen.restore();
}
/** 帶影子畫一次。 */
export function shade(pen: Pen, color: string, blur: number, down: number, draw: () => void, across = 0) { pen.save(); pen.shadowColor = color; pen.shadowBlur = blur; pen.shadowOffsetY = down; pen.shadowOffsetX = across; draw(); pen.restore(); }
/** 毛玻璃：把已經畫好的地方縮小再放大，就糊掉了（不用 filter，iPhone 才畫得出來）。 */
export function frost(pen: Pen, shape: Path2D, [x, y, w, h]: readonly [number, number, number, number], strength = 26) {
  const [small, tiny] = canvasOf(w / strength, h / strength), [half, middle] = canvasOf(w / strength * 3, h / strength * 3);
  tiny.imageSmoothingQuality = middle.imageSmoothingQuality = 'high';
  tiny.drawImage(pen.canvas, x, y, w, h, 0, 0, small.width, small.height);
  middle.drawImage(small, 0, 0, half.width, half.height);
  pen.save(); pen.clip(shape); pen.imageSmoothingQuality = 'high'; pen.drawImage(half, x, y, w, h); pen.restore();
}
/** 很細的顆粒，像印在好紙上，漸層也不會有一條一條的色階。 */
export function grain(pen: Pen, height: number, dark = .05, light = dark, seed = 3) {
  const size = 256, [tile, brush] = canvasOf(size, size), image = brush.createImageData(size, size), roll = dice(seed);
  for (let i = 0; i < size * size; i += 1) { const v = roll() * 2 - 1, p = i * 4; image.data[p] = image.data[p + 1] = image.data[p + 2] = v > 0 ? 255 : 0; image.data[p + 3] = Math.abs(v) ** 2 * 255 * (v > 0 ? light : dark); }
  brush.putImageData(image, 0, 0);
  pen.fillStyle = pen.createPattern(tile, 'repeat')!; pen.fillRect(0, 0, W, height);
}
/** 四角星芒。 */
export function sparkle(pen: Pen, x: number, y: number, size: number, color: Paint, slim = .12) {
  pen.fillStyle = color; pen.beginPath(); pen.moveTo(x, y - size);
  for (const [dx, dy, cx, cy] of [[1, 0, 1, -1], [0, 1, 1, 1], [-1, 0, -1, 1], [0, -1, -1, -1]]) pen.quadraticCurveTo(x + cx * size * slim, y + cy * size * slim, x + dx * size, y + dy * size);
  pen.fill();
}
/** QR code。三個定位框做成圓角，底一定是淺色，暗處也掃得到。回傳實際的邊長。 */
export function qr(pen: Pen, link: string, x: number, y: number, size: number, { dark = '#12152e', light = '#ffffff', radius = 20 } = {}) {
  const grid = qrMatrix(link), n = grid.length, cell = size / (n + 6), at = (i: number) => (i + 3) * cell;
  pen.save();
  pen.fillStyle = light; pen.fill(round(x, y, size, size, radius));
  pen.fillStyle = dark;
  const eye = (row: number, col: number) => (row < 7 || row >= n - 7) && col < 7 || row < 7 && col >= n - 7;
  // 同一列連在一起的一次畫完，縫隙才不會透出底色
  grid.forEach((row, i) => { for (let j = 0; j < n; j += 1) if (row[j] && !eye(i, j)) { let to = j; while (to + 1 < n && row[to + 1] && !eye(i, to + 1)) to += 1; pen.fillRect(x + at(j), y + at(i), (to - j + 1) * cell + .4, cell + .4); j = to; } });
  for (const [row, col] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    const left = x + at(col), top = y + at(row), ring = round(left, top, cell * 7, cell * 7, cell * 1.9);
    ring.addPath(round(left + cell, top + cell, cell * 5, cell * 5, cell * 1.2));
    pen.fill(ring, 'evenodd'); pen.fill(round(left + cell * 2, top + cell * 2, cell * 3, cell * 3, cell * .8));
  }
  pen.restore();
}

/** 分享的人：大頭照、名字，下面一行小字。m 是中線。 */
export function signed(pen: Pen, { face, sharer }: Pick<CardFacts, 'face' | 'sharer'>, { x, m, size, width, name, small, ink, soft, blank, big = 46 }: { x: number; m: number; size: number; width: number; name: string; small: string; ink: Paint; soft: Paint; blank?: readonly [string, string, string]; big?: number }) {
  const r = size / 2, left = x + size + 32, room = width - size - 32;
  picture(pen, face, sharer || '星', circle(x + r, m, r), [x, m - r, size, size], blank, name);
  say(pen, sharer || '繁星回聲', left, m - 27, name, big, ink, { width: room });
  say(pen, '把這場演講分享給你', left, m + 34, small, 31, soft, { width: room });
}

// ── 版面 ───────────────────────────────────────────────────────────────────

/** 由上往下排的一段。gap 是和上一段的距離，grow 是有多的空間時分到幾份。 */
export type Part = { name: string; height: number; gap?: number; grow?: number; draw?: (pen: Pen, y: number, height: number) => void };
export type Places = Record<string, { y: number; height: number }>;
/** 內容多就拉長，內容少就把空間分到各段之間。 */
export function poster({ top, bottom, min = 1500, parts, back, front }: { top: number; bottom: number; min?: number; parts: (Part | false | '' | undefined | null)[]; back: (pen: Pen, height: number, at: Places) => void; front?: (pen: Pen, height: number, at: Places) => void }): HTMLCanvasElement {
  const list = parts.filter(Boolean) as Part[], total = list.reduce((sum, part) => sum + part.height + (part.gap || 0), top + bottom);
  const height = Math.round(Math.max(min, total)), share = (height - total) / (list.reduce((sum, part) => sum + (part.grow || 0), 0) || 1);
  const [canvas, pen] = canvasOf(W, height), at: Places = {};
  let y = top;
  for (const part of list) { y += (part.gap || 0) + (part.grow || 0) * share; at[part.name] = { y, height: part.height }; y += part.height; }
  pen.textBaseline = 'middle'; pen.lineCap = 'round'; pen.lineJoin = 'round';
  back(pen, height, at);
  for (const part of list) { pen.save(); part.draw?.(pen, at[part.name].y, part.height); pen.restore(); }
  front?.(pen, height, at);
  return canvas;
}
