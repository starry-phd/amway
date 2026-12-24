import { dice, INK, leaf, spatter, stroke, wash, wobble, type Dot, type Pen } from '../../kit/brush';

/** 每一頁的主角。畫在和螢幕一樣大的透明畫布上：w、h 是畫布大小，u 是「一筆的單位」，手機和電腦的比例才會一樣。 */
type Paint = (pen: Pen, w: number, h: number, u: number) => void;
const GREEN = '#3c5a44', OCHRE = '#8a5a34', PLUM = '#b8384a', PINK = '#d8707c', TEAL = '#3f5f62';

/** 一竿竹子：一節一節往上，節上長細枝，葉子成「个」字。 */
function bamboo(pen: Pen, x: number, bottom: number, top: number, width: number, lean: number, ink: number, seed: number, u: number) {
  const roll = dice(seed), height = bottom - top;
  let y = bottom, at = x, joint = 0;
  while (y > top) {
    const long = height * (.13 + roll() * .035), next = y - long, to = at + lean * long, w = width * (1 - (bottom - y) / height * .45);
    stroke(pen, [[at, y - u * .25, w * 1.12], [at + (to - at) * .12, y - long * .12, w * .9], [at + (to - at) * .85, next + long * .12, w * .9], [to, next + u * .25, w * 1.14]], { ink, dry: .42, seed: seed + joint, rough: .5 });
    stroke(pen, [[to - w * .62, next + u * .12, u * .16], [to, next - u * .05, u * .3], [to + w * .62, next + u * .14, u * .16]], { ink: Math.min(1, ink * 1.35), dry: .1, seed: seed + joint + 50 });
    if (joint > 1 && roll() < .8) {
      const side = roll() < .5 ? -1 : 1, reach = u * (3.4 + roll() * 4), a = side > 0 ? -.5 - roll() * .5 : Math.PI + .5 + roll() * .5;
      const tip = [to + Math.cos(a) * reach, next + Math.sin(a) * reach * .8] as const;
      stroke(pen, [[to, next, u * .22], [to + (tip[0] - to) * .5, next + (tip[1] - next) * .65, u * .16], [tip[0], tip[1], u * .1]], { ink, dry: .2, seed: seed + joint + 90 });
      for (let k = 0; k < 3; k += 1) {
        const t = .5 + k * .25, bx = to + (tip[0] - to) * t, by = next + (tip[1] - next) * t;
        for (const spread of [-.55, 0, .5]) leaf(pen, bx, by, (side > 0 ? .5 : Math.PI - .5) + spread * side + (roll() - .5) * .3, u * (3 + roll() * 2.6), u * (.62 + roll() * .3), { ink: ink * (.7 + roll() * .35), bend: side * .1 });
      }
    }
    at = to; y = next - u * .1; joint += 1;
  }
}

/** 梅枝：老幹盤曲，枝上開花。 */
function branch(pen: Pen, x: number, y: number, angle: number, length: number, width: number, depth: number, roll: () => number, u: number, blossoms: [number, number, number][]) {
  const path: Dot[] = [[x, y, width]];
  let a = angle, px = x, py = y;
  const parts = 4;
  for (let i = 1; i <= parts; i += 1) { a += (roll() - .5) * .75; px += Math.cos(a) * length / parts; py += Math.sin(a) * length / parts; path.push([px, py, width * (1 - i / parts * .55) * (.85 + roll() * .3)]); }
  stroke(pen, path, { ink: .55 + roll() * .4, dry: .42, seed: Math.floor(roll() * 1e6), rough: 1.7 });
  for (let i = 1; i <= parts; i += 1) {
    const [bx, by] = path[i];
    if (depth > 0 && roll() < .82) branch(pen, bx, by, a + (roll() < .5 ? -1 : 1) * (.5 + roll() * .7), length * (.42 + roll() * .25), width * .5, depth - 1, roll, u, blossoms);
    if (depth < 2 && roll() < .85) blossoms.push([bx + (roll() - .5) * u, by + (roll() - .5) * u, u * (.62 + roll() * .5)]);
  }
}
function blossom(pen: Pen, x: number, y: number, r: number, roll: () => number) {
  const turn = roll() * 6, open = roll();
  if (open < .28) { wash(pen, x, y, r * .55, { color: PLUM, ink: .85, seed: Math.floor(roll() * 999), rim: .6 }); return; }
  for (let k = 0; k < 5; k += 1) { const a = turn + k / 5 * Math.PI * 2; wash(pen, x + Math.cos(a) * r * .62, y + Math.sin(a) * r * .62 * .86, r * .52, { color: k % 2 ? PINK : PLUM, ink: .42 + roll() * .32, seed: Math.floor(roll() * 999), rim: 1.1 }); }
  pen.save(); pen.strokeStyle = pen.fillStyle = '#5c1420'; pen.lineWidth = Math.max(.6, r * .07);
  for (let k = 0; k < 9; k += 1) { const a = turn + k / 9 * 6.28, l = r * (.4 + roll() * .28); pen.globalAlpha = .75; pen.beginPath(); pen.moveTo(x, y); pen.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * .86); pen.stroke(); pen.beginPath(); pen.arc(x + Math.cos(a) * l, y + Math.sin(a) * l * .86, r * .07, 0, 7); pen.fill(); }
  pen.restore();
}

/** 荷葉：一大片潑出來的墨，葉脈是留白。 */
function lotus(pen: Pen, x: number, y: number, r: number, squash: number, ink: number, seed: number) {
  const roll = dice(seed);
  for (let i = 0; i < 4; i += 1) wash(pen, x + (roll() - .5) * r * .3, y + (roll() - .5) * r * .2, r * (.86 + roll() * .2), { color: i === 1 ? GREEN : INK, ink: ink * (.3 + roll() * .22), seed: seed + i, rim: .35, squash });
  pen.save(); pen.globalCompositeOperation = 'destination-out'; pen.lineCap = 'round';
  for (let k = 0; k < 15; k += 1) { const a = k / 15 * Math.PI * 2 + roll() * .1, far = .8 + roll() * .12; pen.globalAlpha = .32; pen.lineWidth = Math.max(.8, r * .018); pen.beginPath(); pen.moveTo(x + Math.cos(a) * r * .1, y + Math.sin(a) * r * .1 * squash); pen.quadraticCurveTo(x + Math.cos(a + .1) * r * .5, y + Math.sin(a + .1) * r * .5 * squash, x + Math.cos(a) * r * far, y + Math.sin(a) * r * far * squash); pen.stroke(); }
  pen.restore();
}
function lotusFlower(pen: Pen, x: number, y: number, r: number, seed: number) {
  const roll = dice(seed);
  for (const [a, size, ink] of [[-1.57, 1, .34], [-2.25, .96, .36], [-.9, .96, .36], [-2.75, .82, .44], [-.4, .82, .44], [-1.95, .78, .46], [-1.2, .78, .46]] as const) {
    leaf(pen, x, y, a + (roll() - .5) * .08, r * size, r * .62, { color: PINK, ink, bend: 0 });
    pen.save(); pen.translate(x, y); pen.rotate(a); pen.globalAlpha = .75; pen.strokeStyle = PLUM; pen.lineWidth = Math.max(.7, r * .025); pen.beginPath(); pen.moveTo(0, 0); pen.bezierCurveTo(r * size * .16, -r * .38, r * size * .5, -r * .38, r * size, 0); pen.bezierCurveTo(r * size * .55, r * .28, r * size * .18, r * .3, 0, 0); pen.stroke(); pen.restore();
  }
}

/** 松枝：針葉一叢一叢像扇子。 */
function pine(pen: Pen, x: number, y: number, r: number, turn: number, ink: number, seed: number) {
  const roll = dice(seed);
  wash(pen, x, y, r * .8, { ink: ink * .18, seed, rim: 0, color: TEAL, squash: .55, turn });
  pen.save(); pen.translate(x, y); pen.rotate(turn); pen.strokeStyle = INK; pen.lineCap = 'round';
  for (let i = 0; i < 30; i += 1) { const a = -Math.PI * (.04 + i / 30 * .92) + (roll() - .5) * .12, l = r * (.75 + roll() * .32); pen.globalAlpha = ink * (.5 + roll() * .5); pen.lineWidth = Math.max(.7, r * .028 * (.7 + roll() * .8)); pen.beginPath(); pen.moveTo((roll() - .5) * r * .2, 0); pen.quadraticCurveTo(Math.cos(a) * l * .5, Math.sin(a) * l * .42, Math.cos(a) * l, Math.sin(a) * l * .72); pen.stroke(); }
  pen.restore();
}

export const PLANTS = {
  /** 首頁：右上角探出一枝老松。 */
  pine(pen, w, _h, u) {
    const roll = dice(41), x = w + u * 2, y = u * 9;
    const trunk: Dot[] = [[x, y - u * 5, u * 2.1], [x - u * 5, y - u * 2, u * 1.7], [x - u * 9, y - u * 2.4, u * 1.2], [x - u * 13, y + u * .4, u * .8], [x - u * 17, y + u * .2, u * .35]];
    stroke(pen, trunk, { ink: .85, dry: .6, seed: 11, rough: 1.8 });
    stroke(pen, [[x - u * 6, y - u * 2, u * .9], [x - u * 8.5, y + u * 1.8, u * .6], [x - u * 11, y + u * 3.4, u * .28]], { ink: .8, dry: .5, seed: 12, rough: 1.6 });
    for (const [px, py, r, a] of [[-4, -4.6, 3.4, -.1], [-7.5, -4.4, 3.6, .05], [-10.6, -3, 3.4, -.12], [-13.6, -1.2, 3.2, .1], [-16.8, -.6, 2.8, -.05], [-9.4, 1.1, 2.6, .1], [-11.8, 2.6, 2.5, -.1], [-5.4, .2, 2.6, 0]] as const) pine(pen, x + px * u, y + py * u, r * u, a, .7 + roll() * .25, Math.floor(roll() * 1e5));
  },
  /** 錄音頁：兩側的竹。 */
  bamboo(pen, w, h, u) {
    bamboo(pen, w - u * 1.2, h + u * 2, -u * 4, u * 1.05, -.03, .26, 71, u);
    bamboo(pen, u * .6, h + u * 2, h * .06, u * .9, .02, .22, 72, u);
    bamboo(pen, w - u * 3.6, h + u * 2, h * .1, u * .8, .045, .5, 73, u);
    bamboo(pen, u * 2.4, h + u * 2, h * .32, u * .66, -.05, .44, 74, u);
    bamboo(pen, w + u * .1, h + u * 2, h * .02, u * 1.25, -.06, .78, 75, u);
  },
  /** 講師頁：一枝紅梅。 */
  plum(pen, w, _h, u) {
    const roll = dice(23), flowers: [number, number, number][] = [];
    branch(pen, w + u, u * 5, 2.86, u * 21, u * 1.9, 2, roll, u, flowers);
    branch(pen, w + u, u * 15, 2.5, u * 10, u * 1.1, 1, roll, u, flowers);
    flowers.forEach(([x, y, r]) => blossom(pen, x, y, r * 1.15, roll));
    spatter(pen, w - u * 8, u * 9, u * 9, 24, { color: PLUM, ink: .5, size: u * .09, seed: 8 });
  },
  /** 我的：荷塘。 */
  lotus(pen, w, h, u) {
    const stem = (x: number, y: number, x2: number, y2: number, ink: number, seed: number) => stroke(pen, [[x, y, u * .24], [(x + x2) / 2 + u * .8, (y + y2) / 2, u * .3], [x2, y2, u * .34]], { ink, dry: .3, seed });
    const leaves: [number, number, number, number, number][] = [[w - u * 4, h - u * 12, 6.4, .5, .62], [u * 2, h - u * 7.5, 5.6, .46, .7], [w - u * 13, h - u * 5, 4.6, .36, .5], [w * .42, h - u * 1.4, 6.6, .34, .78], [w - u * 1, h - u * 2.4, 6, .38, .85]];
    for (const [i, [x, y, r, squash, ink]] of leaves.entries()) { stem(x, y, x + (i % 2 ? -1 : 1) * u * 1.2, h + u * 3, ink * .8, 30 + i); lotus(pen, x, y, r * u, squash, ink, 60 + i); }
    stem(w - u * 9.5, h - u * 16, w - u * 8, h + u, .6, 44); lotusFlower(pen, w - u * 9.5, h - u * 16, u * 4, 5);
    stem(u * 7.6, h - u * 12, u * 6.8, h + u, .5, 45); leaf(pen, u * 7.6, h - u * 11.6, -1.62, u * 2.9, u * 1.7, { color: PINK, ink: .6, bend: 0 });
  },
  /** 其他頁：石頭邊一叢蘭。 */
  orchid(pen, w, h, u) {
    const roll = dice(9), x = w - u * 6, y = h - u * 3, e = wobble(4);
    for (let i = 0; i < 5; i += 1) wash(pen, w - u * (1 + i * 1.7), h - u * (.6 + i % 2 * 1.3), u * (3.4 - i * .4), { ink: .34, seed: 80 + i, squash: .66, color: i % 2 ? INK : OCHRE });
    for (let i = 0; i < 15; i += 1) {
      const a = -Math.PI * (.14 + i / 15 * .74), l = u * (9 + roll() * 8), fall = u * (3 + roll() * 5) * Math.sign(Math.cos(a));
      stroke(pen, [[x + e(i) * u, y, u * .2], [x + Math.cos(a) * l * .45, y + Math.sin(a) * l * .62, u * .52], [x + Math.cos(a) * l * .85 + fall * .3, y + Math.sin(a) * l * .8, u * .4], [x + Math.cos(a) * l + fall, y + Math.sin(a) * l * .62, u * .06]], { ink: .45 + roll() * .45, dry: .25, seed: 200 + i });
    }
    for (const [dx, dy] of [[-4.6, -8.4], [2.6, -9.4], [-1.4, -11.6]]) for (let k = 0; k < 5; k += 1) leaf(pen, x + dx * u, y + dy * u, k / 5 * 6.28 + dx, u * 1.5, u * .5, { color: k % 2 ? '#6d5a86' : '#8a76a6', ink: .62 });
  }
} satisfies Record<string, Paint>;
export type PlantName = keyof typeof PLANTS;
