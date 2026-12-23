export type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255) as Rgb;

/** 轉動色相、拉高鮮豔度，從主題色推出另外兩個搭配色。 */
export function shift([r, g, b]: Rgb, degrees: number, vivid = 1, light = 0): Rgb {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const hue = (h * 60 + degrees + 360) % 360, sat = Math.min(1, s * vivid), lum = Math.min(.92, l + light);
  const c = (1 - Math.abs(2 * lum - 1)) * sat, x = c * (1 - Math.abs(hue / 60 % 2 - 1)), m = lum - c / 2;
  const [p, q, t] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hue / 60) % 6];
  return [p + m, q + m, t + m];
}
/** a 主色、b 冷色搭檔、c 亮點。 */
export function trio(hex: string): [Rgb, Rgb, Rgb] {
  const base = toRgb(hex);
  return [shift(base, 0, 1.25, .06), shift(base, -78, 1.35, .14), shift(base, 62, 1.4, .24)];
}
