/** 畫圖共用的小工具。 */
export type Pen = CanvasRenderingContext2D;
export function dice(seed: number) {
  return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
/** 一維的平滑起伏，-1 到 1。 */
export function wobble(seed: number) {
  const roll = dice(seed), table = Array.from({ length: 256 }, () => roll() * 2 - 1);
  return (x: number) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return table[i & 255] * (1 - u) + table[i + 1 & 255] * u; };
}
export const canvasOf = (w: number, h: number) => { const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(w)); canvas.height = Math.max(1, Math.round(h)); return [canvas, canvas.getContext('2d')!] as const; };
/** 先畫好存起來的圖，之後每一格只要貼上，手機才跑得動。 */
export function sprite(w: number, h: number, draw: (pen: Pen, w: number, h: number) => void, scale = Math.min(2, globalThis.devicePixelRatio || 1)) {
  const [canvas, pen] = canvasOf(w * scale, h * scale);
  pen.scale(scale, scale); draw(pen, w, h);
  return canvas;
}
export const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** t 走到 from–to 這一段的幾成。 */
export const part = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
export const easeOut = (t: number, power = 3) => 1 - (1 - t) ** power;
export const easeInOut = (t: number) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
/** 衝過頭一點再回來。 */
export const spring = (t: number) => t >= 1 ? 1 : 1 - Math.cos(t * Math.PI * 2.4) * (1 - t) ** 2.4;
/** 星星的頂點，SVG 的 points 或 Path2D 都能用。 */
export const starPoints = (cx: number, cy: number, r: number, inner = .46, count = 5) => Array.from({ length: count * 2 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / count, q = i % 2 ? r * inner : r; return [cx + q * Math.cos(a), cy + q * Math.sin(a)] as const; });
export const starText = (...args: Parameters<typeof starPoints>) => starPoints(...args).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
export function starPath(...args: Parameters<typeof starPoints>) { const path = new Path2D(); starPoints(...args).forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y)); path.closePath(); return path; }
export function mix(a: string, b: string, t: number) { const at = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16); return `#${[1, 3, 5].map(i => Math.round(lerp(at(a, i), at(b, i), t)).toString(16).padStart(2, '0')).join('')}`; }
export const alpha = (hex: string, a: number) => `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join()},${a.toFixed(3)})`;
export const brandColor = () => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#c13f6f';
