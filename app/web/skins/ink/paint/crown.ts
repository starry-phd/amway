import { spatter, stroke, wash, type Dot, type Pen } from '../../kit/brush';

/** 一筆從第幾成畫到第幾成。 */
const part = (t: number, from: number, to: number) => Math.max(0, Math.min(1, (t - from) / (to - from)));
/** 泥金皇冠：冠底兩筆、五個冠尖、寶石點上朱砂，最後甩一點金。t 是畫到幾成。 */
export function paintCrown(pen: Pen, w: number, h: number, t: number, night: boolean, seal: string) {
  const gold = night ? '#e3c069' : '#b0801f', deep = night ? '#a67f2c' : '#7a5410', ink = night ? '#dcc384' : '#1b1713', x = (n: number) => w * (.5 + n), y = (n: number) => h * n;
  if (t > .02) wash(pen, x(0), y(.52), h * .42 * (.6 + .4 * part(t, 0, .3)), { color: gold, ink: .17 * part(t, 0, .25), seed: 5, rim: 0, squash: .8 });
  const tips: [number, number][] = [[-.29, .3], [-.155, .2], [0, .1], [.155, .2], [.29, .3]], low: [number, number][] = [[-.245, .71], [-.145, .6], [-.055, .62], [.055, .62], [.145, .6], [.245, .71]];
  // 每個冠尖兩筆：從下往上收尖，再從尖上落下來壓開，尖角才會利
  for (let i = 0; i < 5; i += 1) {
    const [tx, ty] = tips[i], from = .08 + i * .1, left = low[i], right = low[i + 1], bow = (tx - (left[0] + tx) / 2) * .16;
    const up: Dot[] = [[x(left[0]), y(left[1]), 22], [x((left[0] + tx) / 2 + bow), y((left[1] + ty) / 2 + .03), 16], [x(tx), y(ty), 4]], fall: Dot[] = [[x(tx), y(ty), 5], [x((right[0] + tx) / 2 - (right[0] - tx) * .1), y((right[1] + ty) / 2 + .03), 17], [x(right[0]), y(right[1]), 23]];
    for (const [path, start, seed] of [[up, from, 31], [fall, from + .05, 41]] as const) if (t > start) { stroke(pen, path, { color: deep, ink: .5, dry: .2, seed: seed + i, to: part(t, start, start + .07) }); stroke(pen, path, { color: gold, ink: .95, dry: .55, seed: seed + i + 100, to: part(t, start, start + .07), rough: 1.3 }); }
  }
  const band = (at: number, bend: number, width: number, from: number, seed: number, color: string) => { if (t > from) stroke(pen, [[x(-.25), y(at), width * .8], [x(-.12), y(at + bend * .8), width], [x(.03), y(at + bend), width], [x(.15), y(at + bend * .7), width * .9], [x(.26), y(at - .01), width * .4]], { color, ink: .95, dry: .55, seed, to: part(t, from, from + .16), rough: 1.4 }); };
  band(.72, .05, 40, .52, 41, gold); band(.83, .055, 26, .62, 42, deep); band(.89, .055, 9, .7, 43, ink);
  tips.forEach(([px, py], i) => { const k = part(t, .66 + i * .035, .74 + i * .035); if (k) { wash(pen, x(px), y(py) - 12, (i === 2 ? 23 : 17) * k ** .5, { color: seal, ink: .95, seed: 50 + i, rim: .9 }); pen.save(); pen.fillStyle = '#fff'; pen.globalAlpha = .6 * k; pen.beginPath(); pen.arc(x(px) - 5, y(py) - 18, 3.4, 0, 7); pen.fill(); pen.restore(); } });
  [-.15, 0, .15].forEach((px, i) => { const k = part(t, .8 + i * .03, .87 + i * .03); if (k) wash(pen, x(px), y(.765 + (i === 1 ? .008 : 0)), 11 * k ** .5, { color: i === 1 ? seal : '#23606a', ink: .95, seed: 60 + i, rim: 1 }); });
  if (t > .86) spatter(pen, x(0), y(.42), w * .4 * part(t, .84, .96), 46, { color: gold, ink: .75 * part(t, .86, .95), size: 1.3, seed: 8 });
}
