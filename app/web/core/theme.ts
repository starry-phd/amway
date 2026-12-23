import { createStore, saved } from './store';

export const PALETTES = [
  ['rose', '經典玫瑰', '#c13f6f'], ['crimson', '緋紅', '#b82f3f'], ['vermilion', '朱砂紅', '#c94b2a'], ['tangerine', '橘焰', '#c05f10'],
  ['amber', '琥珀金', '#9c6a06'], ['mustard', '芥末黃', '#857312'], ['olive', '橄欖綠', '#657422'], ['lime', '萊姆綠', '#47842a'],
  ['forest', '森林綠', '#2e7d45'], ['emerald', '翡翠綠', '#16805f'], ['teal', '孔雀青', '#0b7e78'], ['cyan', '湖水青', '#0b7c93'],
  ['sky', '晴空藍', '#2b75ae'], ['cobalt', '鈷藍', '#3a63bd'], ['indigo', '靛青', '#5552b5'], ['violet', '紫羅蘭', '#7048b5'],
  ['purple', '皇家紫', '#8b3fa4'], ['magenta', '洋紅', '#aa367f'], ['fuchsia', '桃紫', '#b5349f'], ['hot-pink', '亮粉紅', '#c2417b'],
  ['cocoa', '可可棕', '#8b5b3f'], ['copper', '赤銅', '#a85c32'], ['slate', '岩灰藍', '#526b82'], ['charcoal', '石墨灰', '#5d6570']
] as const;
export const FONT_ZOOMS = [1, 1.1, 1.2, 1.3, 1.4];

// 沿用舊版的儲存位置，大家原本選好的主題和字級不會跑掉。
const legacyPalette = () => { try { return localStorage.getItem('sq_light_palette_v1') || 'rose'; } catch { return 'rose'; } };
export const theme = createStore({
  palette: saved.get('echo_palette', legacyPalette()),
  dark: saved.get<boolean | null>('echo_dark', null) ?? matchMedia('(prefers-color-scheme: dark)').matches,
  zoom: saved.get('echo_zoom', 1)
});

export function applyTheme() {
  const { palette, dark, zoom } = theme.get();
  const color = PALETTES.find(([id]) => id === palette)?.[2] || PALETTES[0][2];
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.setProperty('--brand', color);
  root.style.setProperty('--font-zoom', String(zoom));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0e18' : color);
}
theme.subscribe(applyTheme);

export function setPalette(palette: string) { saved.set('echo_palette', palette); theme.set({ palette }); }
export function setDark(dark: boolean) { saved.set('echo_dark', dark); theme.set({ dark }); }
export function setZoom(zoom: number) { saved.set('echo_zoom', zoom); theme.set({ zoom }); }
/** 好心情：隨機換一個顏色。 */
export function surprisePalette() {
  const others = PALETTES.filter(([id]) => id !== theme.get().palette);
  const [id, name] = others[Math.floor(Math.random() * others.length)];
  setPalette(id);
  return name;
}
