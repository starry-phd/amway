import { skin, slab } from './clay';

/** 圖片換成短短的 blob: 網址。變數會傳給每一個元素，直接放十幾萬字的 data: 網址，手機每次算樣式都要重讀一遍。 */
function urlOf(canvas: HTMLCanvasElement) {
  const text = atob(canvas.toDataURL().split(',')[1]);
  return URL.createObjectURL(new Blob([Uint8Array.from(text, letter => letter.charCodeAt(0))], { type: 'image/png' }));
}

/** 黏土片的邊緣和表面紋路，掛成變數給 clay.css 用：--cl-slab 厚片、--cl-pill 薄一點的（按鈕）、--cl-skin 表面。 */
export function hangClay() {
  const { style } = document.documentElement;
  const list = { '--cl-slab': urlOf(slab(120, 40, { round: 15, rough: .45 })), '--cl-pill': urlOf(slab(96, 40, { round: 21, rough: .35, deep: .95 })), '--cl-skin': urlOf(skin()) };
  for (const [name, url] of Object.entries(list)) style.setProperty(name, `url("${url}")`);
  return () => { for (const [name, url] of Object.entries(list)) { style.removeProperty(name); URL.revokeObjectURL(url); } };
}
