import { clamp, wrap } from './text';

/** 畫學習卡用的工具：夜空、方框照片、文字。錄音圖卡在 poster.ts，每款介面各有自己的樣子。 */

const WIDTH = 1080;
const PAD = 84;
const MAX_LINES = 90;
export const GOLD = '#ffd56a';
export const font = (size: number, weight = 700) => `${weight} ${size}px "PingFang TC","Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",system-ui,sans-serif`;

type Pen = CanvasRenderingContext2D;
type Block = { lines: string[]; size: number; leading: number };

export const loadImage = (src: string) => new Promise<HTMLImageElement | null>(resolve => {
  if (!src) return resolve(null);
  const image = new Image();
  // 沒有這個設定的話，畫上外部頭像後畫布會被瀏覽器鎖住，存不了檔
  image.crossOrigin = 'anonymous';
  image.referrerPolicy = 'no-referrer';
  const timer = setTimeout(() => resolve(null), 8000);
  image.onload = () => { clearTimeout(timer); resolve(image); };
  image.onerror = () => { clearTimeout(timer); resolve(null); };
  image.src = src;
});

export function block(pen: Pen, text: string, size: number, width: number, { max = MAX_LINES, weight = 700, leading = 1.5, balance = false } = {}): Block {
  pen.font = font(size, weight);
  const fold = (limit: number) => wrap(text, limit, value => pen.measureText(value).width);
  let lines = fold(width);
  // 標題的每一行盡量一樣長，最後一行才不會只剩一兩個字
  for (let limit = width - size / 2; balance && limit > width / 2; limit -= size / 2) {
    const tighter = fold(limit);
    if (tighter.length > lines.length) break;
    lines = tighter;
  }
  return { lines: clamp(lines, max), size, leading: Math.round(size * leading) };
}
export const heightOf = ({ lines, leading }: Block) => lines.length * leading;

export function write(pen: Pen, { lines, size, leading }: Block, x: number, y: number, color: string, weight = 700) {
  pen.font = font(size, weight);
  pen.fillStyle = color;
  lines.forEach((line, i) => pen.fillText(line, x, y + leading * i + leading / 2));
}

/** 名字太長時用刪節號收尾，不會壓到旁邊的東西。 */
export function writeLine(pen: Pen, text: string, x: number, y: number, size: number, width: number, color: string, weight = 700) {
  pen.font = font(size, weight);
  let shown = text;
  while (shown.length > 1 && pen.measureText(shown).width > width) shown = `${[...shown.replace(/…$/, '')].slice(0, -1).join('')}…`;
  pen.fillStyle = color;
  pen.fillText(shown, x, y);
}

export function picture(pen: Pen, image: HTMLImageElement | null, fallback: string, x: number, y: number, size: number, radius: number) {
  pen.save();
  pen.beginPath();
  pen.roundRect(x, y, size, size, radius);
  pen.clip();
  if (image) {
    // 照片填滿方框，直式照片保留上半部，臉才不會被切掉
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    pen.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) * .2, side, side, x, y, size, size);
  } else {
    pen.fillStyle = '#3a4384';
    pen.fillRect(x, y, size, size);
    pen.textAlign = 'center';
    pen.font = font(size * .42);
    pen.fillStyle = '#ffffff';
    pen.fillText([...fallback][0] || '星', x + size / 2, y + size / 2);
  }
  pen.restore();
}

export function sky(pen: Pen, height: number, glowX: number, glowY: number) {
  const base = pen.createLinearGradient(0, 0, WIDTH * .35, height);
  [['0', '#0d1230'], ['.55', '#1c2456'], ['1', '#33296b']].forEach(([at, color]) => base.addColorStop(Number(at), color));
  pen.fillStyle = base;
  pen.fillRect(0, 0, WIDTH, height);
  const glow = pen.createRadialGradient(glowX, glowY, 0, glowX, glowY, 720);
  glow.addColorStop(0, 'rgb(120 138 255 / .38)');
  glow.addColorStop(1, 'rgb(120 138 255 / 0)');
  pen.fillStyle = glow;
  pen.fillRect(0, 0, WIDTH, height);
  // 回聲：從照片往外擴散的圈
  for (let ring = 1; ring <= 5; ring += 1) {
    pen.beginPath();
    pen.arc(glowX, glowY, 210 + ring * 105, 0, Math.PI * 2);
    pen.strokeStyle = `rgb(255 255 255 / ${.1 - ring * .016})`;
    pen.lineWidth = 2;
    pen.stroke();
  }
  // 星星位置固定，同一張圖重做一次也長得一樣
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 130; i += 1) {
    const [x, y, size] = [random() * WIDTH, random() * height, random()];
    pen.fillStyle = `rgb(255 255 255 / ${.16 + size * .5})`;
    pen.beginPath();
    pen.arc(x, y, .8 + size * 1.9, 0, Math.PI * 2);
    pen.fill();
  }
}

function sparkle(pen: Pen, x: number, y: number, size: number, color: string) {
  pen.fillStyle = color;
  pen.beginPath();
  pen.moveTo(x, y - size);
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) pen.quadraticCurveTo(x, y, x + dx * size, y + dy * size);
  pen.fill();
}

export const brand = (pen: Pen, y: number) => {
  sparkle(pen, PAD + 20, y, 24, GOLD);
  writeLine(pen, '繁星回聲', PAD + 58, y, 38, 400, '#ffffff', 800);
};

export const toFile = (canvas: HTMLCanvasElement, name: string) => new Promise<File>((resolve, reject) => canvas.toBlob(
  blob => blob ? resolve(new File([blob], `${name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60)}.jpg`, { type: 'image/jpeg' })) : reject(new Error('圖片沒有做成功，請再試一次')), 'image/jpeg', .92));
