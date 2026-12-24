import { dice, stroke, wobble, type Dot, type Pen } from '../../kit/brush';

/** 一座山：先一筆勾出山稜，再用乾筆擦出山壁的紋理（皴），山腳留白化成霧。t 是畫到幾成。 */
export function paintPeak(pen: Pen, w: number, h: number, tall: number, seed: number, t: number, color: string) {
  const roll = dice(seed), e = wobble(seed + 9), top = h * (1 - tall) + h * .03, base = h * .985, high = base - top;
  // 主峰旁邊有兩座矮一點的肩峰，才像山，不像帳篷
  const crests = [[.47 + roll() * .06, 1, .3], [.2 + roll() * .08, .46 + roll() * .12, .24], [.74 + roll() * .08, .52 + roll() * .12, .24]] as const, mid = w * crests[0][0];
  const height = (x: number) => { let up = 0; for (const [at, size, wide] of crests) { const far = Math.abs(x / w - at) / wide; up = Math.max(up, size * Math.max(0, 1 - far) ** 1.25); } const edge = Math.min(1, Math.min(x, w - x) / (w * .08)); return base - high * Math.max(0, up + (e(x * .05) * .055 + e(x * .16 + 50) * .03) * (1 - up * .8)) * edge; };
  const ridge: Dot[] = Array.from({ length: 47 }, (_, i) => { const x = w * (.02 + .96 * i / 46); return [x, height(x), w * (.016 + .026 * (base - height(x)) / high)] as const; });
  pen.save();
  // 山身一片淡墨，愈往下愈淡
  const fade = pen.createLinearGradient(0, top, 0, base); fade.addColorStop(0, `${color}c8`); fade.addColorStop(.45, `${color}72`); fade.addColorStop(.95, `${color}00`);
  pen.fillStyle = fade; pen.globalAlpha = Math.min(1, t * 1.6) * .8;
  pen.beginPath(); pen.moveTo(0, base); for (let x = 0; x <= w; x += 4) pen.lineTo(x, height(x)); pen.lineTo(w, base); pen.fill();
  pen.save(); pen.clip();
  const lines = 26;
  for (let i = 0; i < lines * t; i += 1) {
    const crest = crests[i % 3][0] * w, from = crest + (roll() - .5) * w * .3, y = height(from) + roll() * h * .04, side = Math.sign(from - crest) || 1, long = (base - y) * (.3 + roll() * .4);
    stroke(pen, [[from, y, w * .012], [from + side * long * .14 + roll() * 4, y + long * .5, w * (.02 + roll() * .022)], [from + side * long * (.3 + roll() * .2), y + long, w * .006]], { color, ink: .26 + roll() * .36, dry: .75, seed: seed + i, rough: 1.6 });
  }
  pen.restore();
  stroke(pen, ridge, { color, ink: .95, dry: .42, seed, to: Math.min(1, t * 1.5), rough: 1.5 });
  pen.restore();
}
