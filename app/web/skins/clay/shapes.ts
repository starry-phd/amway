import { brandColor, starPath, type Pen } from '../kit/art';
import { stack, type Layer } from './clay';

/** 樂園裡每一樣東西的形狀。名稱就是 <Clay shape="…"> 用的。 */
export const CLAY = { red: '#f2606a', orange: '#f79344', yellow: '#ffcd3a', green: '#62c46c', blue: '#4fb9ee', purple: '#a78bee', pink: '#ff8fa9', cream: '#fff6e8', white: '#fffdf9', wood: '#c08257', plum: '#4a2a45' };
/** 球、扭蛋、牌子輪流用的六個顏色。 */
export const SIX = [CLAY.red, CLAY.blue, CLAY.yellow, CLAY.green, CLAY.purple, CLAY.orange];

export const disc = (pen: Pen, x: number, y: number, r: number, color: string, ry = r) => { pen.fillStyle = color; pen.beginPath(); pen.ellipse(x, y, r, ry, 0, 0, 7); pen.fill(); };
export const bar = (pen: Pen, x: number, y: number, w: number, h: number, r: number, color: string) => { pen.fillStyle = color; pen.beginPath(); pen.roundRect(x, y, w, h, r); pen.fill(); };
export const rope = (pen: Pen, path: string, thick: number, color: string) => { pen.strokeStyle = color; pen.lineWidth = thick; pen.lineCap = 'round'; pen.lineJoin = 'round'; pen.stroke(new Path2D(path)); };
export const blob = (pen: Pen, path: string, color: string, puff = 0) => { const shape = new Path2D(path); pen.fillStyle = color; pen.fill(shape); if (puff) { pen.strokeStyle = color; pen.lineWidth = puff; pen.lineJoin = 'round'; pen.stroke(shape); } };
/** 胖胖的星星。 */
export const fatStar = (pen: Pen, x: number, y: number, r: number, color: string, fat = .34) => { const shape = starPath(x, y, r, .54); pen.fillStyle = color; pen.fill(shape); pen.strokeStyle = color; pen.lineWidth = r * fat; pen.lineJoin = 'round'; pen.stroke(shape); };

type Shape = { w: number; h: number; layers: Layer[] };
const icon = (color: string, draw: (pen: Pen) => void): Shape => ({ w: 48, h: 48, layers: [{ draw: pen => disc(pen, 24, 23, 20.5, color), round: 9, rough: .4 }, { draw, round: 3, rough: .12, drop: .4 }] });
const W = '#fffdf9';
export const headphones = (color: string): Layer[] => [
  { draw: pen => rope(pen, 'M48 110C44 22 156 22 152 110', 15, color), round: 7, rough: .3, drop: .35 },
  { draw: pen => { bar(pen, 30, 92, 30, 50, 14, color); bar(pen, 140, 92, 30, 50, 14, color); }, round: 10, rough: .35, drop: .4 }
];
export const SHAPES: Record<string, () => Shape> = {
  /** 星星夥伴的身體（臉另外畫，眼睛才會動）。 */
  buddy: () => ({ w: 200, h: 200, layers: [{ draw: pen => fatStar(pen, 100, 106, 78, CLAY.yellow, .36), round: 17, rough: .8, drop: 0 }, ...headphones(brandColor()), { draw: pen => { disc(pen, 71, 134, 9, '#ff9f8c', 6.5); disc(pen, 129, 134, 9, '#ff9f8c', 6.5); }, round: 4, rough: .1, drop: .12 }] }),
  star: () => ({ w: 60, h: 60, layers: [{ draw: pen => fatStar(pen, 30, 31.5, 21, CLAY.yellow, .4), round: 8, rough: .4, drop: 0 }] }),
  phones: () => ({ w: 200, h: 200, layers: headphones(brandColor()) }),
  home: () => icon(CLAY.red, pen => { blob(pen, 'M12.5 23 24 12.5 35.5 23', W, 3.5); bar(pen, 15.5, 21, 17, 13, 3, W); }),
  rankings: () => icon(CLAY.orange, pen => { blob(pen, 'M16 13.5H32V19A8 8 0 0 1 16 19Z', W, 2.5); bar(pen, 22, 25, 4, 6, 1, W); bar(pen, 16.5, 30, 15, 4.5, 2, W); }),
  notifications: () => icon(CLAY.blue, pen => { blob(pen, 'M14 30C17 27 16.5 22 16.5 20A7.5 7.5 0 0 1 31.5 20C31.5 22 31 27 34 30Z', W, 2.5); disc(pen, 24, 34, 3.6, W); }),
  me: () => icon(CLAY.purple, pen => { disc(pen, 24, 17.5, 6.2, W); blob(pen, 'M13.5 34C13.5 27.5 18 26 24 26S34.5 27.5 34.5 34Z', W, 2.5); }),
  lucky: () => ({ w: 80, h: 80, layers: [{ draw: pen => disc(pen, 40, 39, 36, '#ffb924'), round: 15, rough: .6, drop: 0 }, { draw: pen => fatStar(pen, 40, 40, 18, W, .4), round: 6, rough: .25, drop: .45 }] }),
  cloud: () => ({ w: 150, h: 92, layers: [{ draw: pen => { disc(pen, 52, 44, 30, W); disc(pen, 92, 38, 26, W); disc(pen, 26, 60, 18, W); disc(pen, 122, 58, 20, W); bar(pen, 12, 46, 128, 32, 16, W); }, round: 13, rough: .9, drop: 0 }] }),
  tree: () => ({ w: 90, h: 130, layers: [{ draw: pen => bar(pen, 37, 70, 16, 54, 8, CLAY.wood), round: 6, rough: .6, drop: 0 }, { draw: pen => { disc(pen, 45, 46, 36, '#4fb666'); disc(pen, 26, 62, 20, '#4fb666'); disc(pen, 66, 60, 20, '#4fb666'); }, round: 14, rough: 1, drop: .35 }, { draw: pen => { for (const [x, y] of [[32, 40], [56, 32], [60, 58], [36, 64]]) disc(pen, x, y, 5, CLAY.red); }, round: 3, rough: .1, drop: .3 }] }),
  pine: () => ({ w: 90, h: 140, layers: [{ draw: pen => bar(pen, 38, 104, 14, 32, 7, CLAY.wood), round: 6, rough: .6, drop: 0 }, ...[[88, 40, 40], [58, 33, 36], [28, 25, 30]].map(([y, r, tall]) => ({ draw: (pen: Pen) => blob(pen, `M45 ${y - tall * .6}L${45 + r} ${y + tall * .6}Q45 ${y + tall * .85} ${45 - r} ${y + tall * .6}Z`, '#3fa06d', 9), round: 9, rough: .8, drop: .3 }))] }),
  flower: () => ({ w: 60, h: 90, layers: [{ draw: pen => { rope(pen, 'M30 40Q34 62 30 86', 6, '#4fa85c'); blob(pen, 'M31 70Q44 58 48 68 42 78 31 74Z', '#4fa85c', 3); }, round: 3, rough: .3, drop: 0 }, { draw: pen => { for (let i = 0; i < 6; i += 1) disc(pen, 30 + 14 * Math.cos(i * Math.PI / 3), 28 + 14 * Math.sin(i * Math.PI / 3), 9.5, CLAY.pink); }, round: 5, rough: .3, drop: .2 }, { draw: pen => disc(pen, 30, 28, 9, CLAY.yellow), round: 5, rough: .3, drop: .3 }] }),
  mushroom: () => ({ w: 90, h: 96, layers: [{ draw: pen => bar(pen, 31, 44, 28, 46, 13, CLAY.cream), round: 9, rough: .5, drop: 0 }, { draw: pen => blob(pen, 'M8 52C6 8 84 8 82 52 60 60 30 60 8 52Z', CLAY.red, 5), round: 14, rough: .8, drop: .4 }, { draw: pen => { disc(pen, 30, 34, 7, W); disc(pen, 54, 24, 6, W); disc(pen, 66, 42, 6, W); }, round: 3, rough: .1, drop: .2 }] }),
  house: () => ({ w: 150, h: 140, layers: [{ draw: pen => { bar(pen, 100, 12, 16, 40, 5, CLAY.orange); bar(pen, 24, 56, 102, 78, 14, CLAY.cream); }, round: 9, rough: .8, drop: 0 }, { draw: pen => blob(pen, 'M75 16 138 66H12Z', CLAY.red, 16), round: 11, rough: .8, drop: .4 }, { draw: pen => { bar(pen, 60, 86, 30, 48, 14, CLAY.wood); bar(pen, 34, 80, 18, 20, 6, CLAY.blue); bar(pen, 98, 80, 18, 20, 6, CLAY.blue); }, round: 4, rough: .3, drop: .3 }, { draw: pen => disc(pen, 83, 112, 3, CLAY.yellow), round: 2, rough: 0 }] }),
  balloon: () => ({ w: 100, h: 140, layers: [{ draw: pen => { rope(pen, 'M34 84 42 114', 2.5, CLAY.plum); rope(pen, 'M66 84 58 114', 2.5, CLAY.plum); }, round: 1, rough: 0, drop: 0 }, { draw: pen => blob(pen, 'M50 6C78 6 94 26 92 50 90 70 68 80 62 92H38C32 80 10 70 8 50 6 26 22 6 50 6Z', CLAY.pink), round: 18, rough: .8, drop: 0 }, { draw: pen => { blob(pen, 'M50 6C62 26 60 66 54 92H46C40 66 38 26 50 6Z', CLAY.yellow); }, round: 6, rough: .4, drop: .2 }, { draw: pen => bar(pen, 36, 110, 28, 24, 8, CLAY.wood), round: 7, rough: .8, drop: .3 }] }),
  rainbow: () => ({ w: 320, h: 180, layers: [CLAY.red, CLAY.orange, CLAY.yellow, CLAY.green, CLAY.blue, CLAY.purple].map((color, i) => ({ draw: (pen: Pen) => { pen.strokeStyle = color; pen.lineWidth = 17; pen.lineCap = 'butt'; pen.beginPath(); pen.arc(160, 186, 156 - 10 - i * 15.5, Math.PI, 0); pen.stroke(); }, round: 8, rough: .6, drop: .22 })) }),
  trophy: () => ({ w: 110, h: 130, layers: [{ draw: pen => { rope(pen, 'M28 26C4 22 8 56 34 60M82 26C106 22 102 56 76 60', 9, '#f0a51c'); }, round: 4, rough: .3, drop: 0 }, { draw: pen => { blob(pen, 'M24 14H86C88 52 78 74 55 76 32 74 22 52 24 14Z', CLAY.yellow, 6); bar(pen, 47, 72, 16, 28, 5, CLAY.yellow); }, round: 12, rough: .7, drop: .3 }, { draw: pen => bar(pen, 27, 96, 56, 26, 9, CLAY.wood), round: 8, rough: .8, drop: .35 }, { draw: pen => fatStar(pen, 55, 42, 13, W, .4), round: 4, rough: .1 }] }),
  sun: () => ({ w: 130, h: 130, layers: [{ draw: pen => { for (let i = 0; i < 12; i += 1) disc(pen, 65 + 47 * Math.cos(i * Math.PI / 6), 65 + 47 * Math.sin(i * Math.PI / 6), 11, CLAY.orange); }, round: 5, rough: .4, drop: 0 }, { draw: pen => disc(pen, 65, 65, 42, CLAY.yellow), round: 18, rough: .8, drop: .3 }] }),
  moon: () => ({ w: 130, h: 130, layers: [{ draw: pen => disc(pen, 65, 65, 48, '#ffe9a8'), round: 20, rough: 1.2, drop: 0 }, { draw: pen => { disc(pen, 48, 50, 9, '#f2d27c'); disc(pen, 82, 70, 12, '#f2d27c'); disc(pen, 56, 86, 6, '#f2d27c'); }, round: 3, rough: .3, drop: 0 }] }),
  crown: () => ({ w: 300, h: 200, layers: [
    { draw: pen => bar(pen, 40, 142, 220, 44, 22, CLAY.pink), round: 18, rough: 1, drop: 0 },
    { draw: pen => blob(pen, 'M78 130 62 66 108 92 150 32 192 92 238 66 222 130Z', CLAY.yellow, 17), round: 14, rough: .9, drop: .4 },
    { draw: pen => bar(pen, 68, 116, 164, 32, 16, '#ffb01f'), round: 12, rough: .7, drop: .35 },
    { draw: pen => { disc(pen, 60, 56, 13, CLAY.blue); disc(pen, 150, 24, 16, CLAY.red); disc(pen, 240, 56, 13, CLAY.green); [CLAY.red, CLAY.blue, CLAY.purple, CLAY.green, CLAY.red].forEach((color, i) => disc(pen, 92 + i * 29, 132, 8.5, color)); }, round: 6, rough: .3, drop: .4 }] }),
  tinyCrown: () => ({ w: 60, h: 46, layers: [{ draw: pen => blob(pen, 'M13 38 9 15 21 24 30 9 39 24 51 15 47 38Z', CLAY.yellow, 6), round: 5, rough: .4, drop: 0 }, { draw: pen => { disc(pen, 9, 13, 4, CLAY.blue); disc(pen, 30, 7.5, 4.5, CLAY.red); disc(pen, 51, 13, 4, CLAY.green); }, round: 2.5, rough: .1 }] }),
  mound: () => ({ w: 420, h: 150, layers: [{ draw: pen => blob(pen, 'M12 160C20 60 120 8 212 8S400 60 408 160Z', '#a9df7d', 8), round: 16, rough: 1.1, drop: 0 }, { draw: pen => { for (const [x, y] of [[70, 84], [120, 50], [318, 46], [362, 88]]) { disc(pen, x - 5, y, 4, W); disc(pen, x + 5, y, 4, W); disc(pen, x, y - 5, 4, W); disc(pen, x, y + 5, 4, W); } }, round: 2, rough: .1, drop: .2 }, { draw: pen => { for (const [x, y] of [[70, 84], [120, 50], [318, 46], [362, 88]]) disc(pen, x, y, 3, CLAY.yellow); }, round: 2, rough: 0, drop: 0 }] }),
  machine: () => ({ w: 340, h: 270, layers: [
    { draw: pen => { bar(pen, 40, 244, 60, 24, 11, CLAY.plum); bar(pen, 240, 244, 60, 24, 11, CLAY.plum); }, round: 7, rough: .5, drop: 0 },
    { draw: pen => blob(pen, 'M42 22H298Q318 22 321 44L334 226Q336 250 312 250H28Q4 250 6 226L19 44Q22 22 42 22Z', brandColor()), round: 20, rough: 1, drop: .3 },
    { draw: pen => bar(pen, 14, 4, 312, 34, 17, CLAY.yellow), round: 13, rough: .9, drop: .4 },
    { draw: pen => disc(pen, 112, 132, 72, CLAY.cream), round: 15, rough: .7, drop: .4 },
    { draw: pen => fatStar(pen, 300, 76, 9, CLAY.yellow), round: 3, rough: .1 }] }),
  hatch: () => ({ w: 120, h: 130, layers: [{ draw: pen => { bar(pen, 4, 4, 112, 122, 24, CLAY.blue); pen.globalCompositeOperation = 'destination-out'; bar(pen, 17, 17, 86, 84, 15, '#000'); pen.globalCompositeOperation = 'source-over'; }, round: 7, rough: .6, drop: .35 }] }),
  knob: () => ({ w: 130, h: 130, layers: [{ draw: pen => disc(pen, 65, 65, 58, CLAY.blue), round: 13, rough: .7, drop: 0 }, { draw: pen => bar(pen, 10, 45, 110, 40, 20, W), round: 13, rough: .5, drop: .5 }, { draw: pen => fatStar(pen, 65, 66, 11, CLAY.yellow, .4), round: 4, rough: .1, drop: .4 }] }),
  lid: () => ({ w: 130, h: 40, layers: [{ draw: pen => bar(pen, 6, 8, 118, 26, 11, CLAY.red), round: 9, rough: .8, drop: 0 }] })
};
for (const [i, color] of SIX.entries()) SHAPES[`ball${i}`] = () => ({ w: 60, h: 60, layers: [{ draw: pen => disc(pen, 30, 30, 28, color), round: 14, rough: .6, seed: i * 3, drop: 0 }, ...(i % 2 ? [] : [{ draw: (pen: Pen) => fatStar(pen, 30, 31, 9.5, W, .4), round: 3.5, rough: .1, drop: .25 }])] });

/** 耳機、扭蛋機的顏色跟著主題色。 */
const BRANDED = new Set(['buddy', 'phones', 'machine']);
const baked = new Map<string, HTMLCanvasElement>();
/** 燒好的那一塊；第一次用到才燒，燒過就留著。 */
const keyOf = (name: string, scale: number) => `${name}@${scale}${BRANDED.has(name) ? brandColor() : ''}`;
export const ready = (name: string, scale = 2) => baked.has(keyOf(name, scale));
export function piece(name: string, scale = 2) {
  const key = keyOf(name, scale);
  let canvas = baked.get(key);
  if (!canvas) { const { w, h, layers } = SHAPES[name](); canvas = stack(w, h, layers, scale); baked.set(key, canvas); }
  return canvas;
}
/** 背景用的：還沒燒好就先不畫，排隊一次燒一個，手機才不會卡住。 */
const queue: (() => void)[] = [];
let busy = false;
const next = () => { const run = queue.shift(); busy = Boolean(run); if (run) { run(); setTimeout(next, 12); } };
export const later = (run: () => void) => { queue.push(run); if (!busy) { busy = true; setTimeout(next, 30); } };
const asked = new Set<string>();
export function pieceSoon(name: string, scale: number) {
  const key = `${name}@${scale}`;
  if (!asked.has(key)) { asked.add(key); if (!baked.has(key)) later(() => piece(name, scale)); }
  return baked.get(key);
}
const sizes = new Map<string, readonly [number, number]>();
export function sizeOf(name: string) { let size = sizes.get(name); if (!size) { const { w, h } = SHAPES[name](); sizes.set(name, size = [w, h]); } return size; }
