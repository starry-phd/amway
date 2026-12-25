import { circle, fade, fit, glow, picture, poster, put, qr, round, say, shade, signed, W, type CardFacts, type CardLook } from '../../features/share/card/poster';
import { dice, mix, wobble, type Pen } from '../kit/art';
import { CLOUD, grain, LAMP, PINE, RIBS } from './art';

/** 紙雕天燈的圖卡：一層一層的紙框往裡面退，圍出一片黃昏的天空；講師在月亮前面的大天燈裡，腳下是平溪的山。 */
const CACTUS = '"Echo Cactus","Noto Serif TC","Songti TC","PMingLiU",serif';
const PAD = 124, IN = W - PAD * 2, CREAM = '#fff1d8', ROSE = '#f3c3c8', LAMPLIGHT = '#ffd27a';
const SHEETS = ['#1d4359', '#3a2f66', '#64346f', '#93407a'], HILLS = ['#8a3a72', '#5f3069', '#37305f', '#1b4257'];

/** 紙的纖維。 */
const fiber = (pen: Pen, shape: Path2D | null, height: number, rule: CanvasFillRule = 'nonzero') => { pen.save(); if (shape) pen.clip(shape, rule); pen.fillStyle = pen.createPattern(grain(), 'repeat')!; pen.fillRect(0, 0, W, height); pen.restore(); };
/** 挖了一個洞的紙框，洞的邊緣像剪刀隨手剪出來的波浪。 */
function sheet(height: number, inset: number, seed: number) {
  const path = new Path2D(), wave = wobble(seed), r = 120, w = W - inset * 2, h = height - inset * 2, points: [number, number][] = [];
  const push = (x: number, y: number, nx: number, ny: number, at: number) => { const off = 13 * wave(at / 120) + 5 * wave(at / 41 + 90); points.push([x + nx * off, y + ny * off]); };
  let far = 0;
  const side = (x: number, y: number, dx: number, dy: number, long: number) => { for (let d = 0; d < long; d += 12) push(x + dx * d, y + dy * d, -dy, dx, far + d); far += long; };
  const corner = (cx: number, cy: number, from: number) => { for (let a = 0; a < Math.PI / 2; a += .1) push(cx + Math.cos(from + a) * r, cy + Math.sin(from + a) * r, -Math.cos(from + a), -Math.sin(from + a), far + a * r); far += r * Math.PI / 2; };
  side(inset + r, inset, 1, 0, w - r * 2); corner(inset + w - r, inset + r, -Math.PI / 2);
  side(inset + w, inset + r, 0, 1, h - r * 2); corner(inset + w - r, inset + h - r, 0);
  side(inset + w - r, inset + h, -1, 0, w - r * 2); corner(inset + r, inset + h - r, Math.PI / 2);
  side(inset, inset + h - r, 0, -1, h - r * 2); corner(inset + r, inset + r, Math.PI);
  path.rect(-60, -60, W + 120, height + 120);
  points.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y)); path.closePath();
  return path;
}
/** 一盞小天燈。 */
function lamp(pen: Pen, x: number, y: number, s: number, turn: number) {
  pen.save(); pen.globalCompositeOperation = 'screen'; glow(pen, x, y + 20 * s, 150 * s, '#ff9a3d', .6); pen.restore();
  pen.save(); pen.translate(x, y); pen.rotate(turn); pen.scale(s, s);
  shade(pen, 'rgb(40 8 40 / .5)', 16, 8, () => { pen.fillStyle = fade(pen, [0, -74], [0, 72], [0, '#e8542f'], [.55, '#ff9a3d'], [1, '#fff0a8']); pen.fill(new Path2D(LAMP)); });
  pen.fillStyle = 'rgb(160 36 20 / .26)'; pen.fill(new Path2D(RIBS[0])); pen.fillStyle = 'rgb(255 255 255 / .18)'; pen.fill(new Path2D(RIBS[1]));
  pen.fillStyle = '#7c2a18'; pen.fillRect(-38, 70, 76, 4);
  pen.restore();
}
/** 講師的大天燈：燈紙、照片、燈骨，火光從底下透上來。 */
function lantern(pen: Pen, { photo, speaker }: CardFacts, y: number, h: number) {
  const k = h / 156, wide = k * 1.32, x = W / 2, top = y + 84 * k, at = (path: string, sx: number, sy: number, down = 0) => { const shape = new Path2D(); shape.addPath(new Path2D(path), new DOMMatrix([sx, 0, 0, sy, x, top + down])); return shape; };
  const body = at(LAMP, wide, k), pane = at(LAMP, wide * .86, k * .8, -4 * k), half = 58 * wide * .86;
  pen.save(); pen.globalCompositeOperation = 'screen'; glow(pen, x, top + 20 * k, h * .98, '#ff9a3d', .6); pen.restore();
  shade(pen, 'rgb(40 6 34 / .65)', 50, 26, () => { pen.fillStyle = '#d3472c'; pen.fill(body); });
  pen.fillStyle = fade(pen, [0, y], [0, y + h], [0, '#d9482c'], [.5, '#f07a35'], [.84, '#ffc25e'], [1, '#fff3b4']); pen.fill(body);
  fiber(pen, body, y + h + 40);
  shade(pen, 'rgb(90 20 10 / .7)', 22, 8, () => { pen.fillStyle = '#7c2a18'; pen.fill(pane); });
  picture(pen, photo, speaker, pane, [x - half, top - 84 * k * .8 - 4 * k, half * 2, 156 * k * .8], ['#f08a3c', '#a8332a', '#fff1c9'], `400 {} ${CACTUS}`);
  pen.save(); pen.clip(pane); pen.fillStyle = fade(pen, [0, top + 30 * k], [0, top + 60 * k], [0, 'rgb(255 170 70 / 0)'], [1, 'rgb(255 176 74 / .55)']); pen.fillRect(0, top, W, h); pen.restore();
  pen.strokeStyle = '#fff0cf'; pen.lineWidth = 5; pen.stroke(pane);
  pen.fillStyle = '#7c2a18'; pen.fill(round(x - 39 * wide, top + 69 * k, 78 * wide, 4.4 * k, 6));
}
function hills(pen: Pen, height: number, top: number) {
  const roll = dice(11);
  HILLS.forEach((color, i) => {
    const base = top + i * 46, wave = wobble(31 + i * 7), y = (x: number) => base + 46 * wave(x / (250 - i * 26)) + 9 * wave(x / 50 + 40);
    const shape = new Path2D(); shape.moveTo(-40, height + 60); for (let x = -40; x <= W + 40; x += 10) shape.lineTo(x, y(x)); shape.lineTo(W + 40, height + 60); shape.closePath();
    shade(pen, 'rgb(28 6 36 / .55)', 30, -9, () => { pen.fillStyle = color; pen.fill(shape); });
    pen.fillStyle = fade(pen, [0, base - 40], [0, base + 170], [0, 'rgb(255 214 170 / .2)'], [1, 'rgb(255 214 170 / 0)']); pen.fill(shape); fiber(pen, shape, height + 60);
    // 山腰上的松樹和亮著燈的小房子
    if (i === 2) for (let k = 0; k < 13; k += 1) {
      const x = 120 + k * 70 + roll() * 34, s = .7 + roll() * .45, foot = y(x);
      pen.save(); pen.translate(x, foot - 14 * s); pen.scale(s, s);
      shade(pen, 'rgb(20 4 30 / .5)', 9, 4, () => {
        if (k % 4 !== 2) { pen.fillStyle = ['#2c6f6b', '#1f5a60', '#3a8274'][k % 3]; pen.fill(new Path2D(PINE)); return; }
        pen.fillStyle = '#ffe3bd'; pen.fillRect(-24, -20, 48, 42); pen.fillStyle = k % 8 === 2 ? '#e8542f' : '#d13b5c'; pen.fill(new Path2D('M-33-18 0-46 33-18Z'));
      });
      if (k % 4 === 2) { pen.fillStyle = '#ffb53d'; pen.fillRect(-15, -8, 11, 13); pen.fillRect(5, -8, 11, 13); }
      pen.restore();
    }
  });
}

function draw(facts: CardFacts) {
  const { title, speaker, rank, about, summary, line: warm, note, sharer, face, link, brand } = facts, H = note ? 380 : 510;
  const name = fit(title, { font: `400 {} ${CACTUS}`, leading: 1.24, gap: .05 }, note ? [74, 66, 56] : [120, 106, 94, 82, 68], IN + 30, { want: 2, max: 3, balance: true, single: note ? 56 : 92 });
  const body = note ? fit(note.text, { font: `400 {} ${CACTUS}`, leading: 1.66 }, [52, 47, 42, 38, 35], IN, { want: 8, max: 40 }) : fit(summary, { font: `400 {} ${CACTUS}`, leading: 1.66 }, [38, 37], IN);
  const words = !note && fit(warm, { font: `400 {} ${CACTUS}`, leading: 1.44, gap: .05 }, summary ? [58, 53, 47] : [80, 72, 62], IN, { want: 2, max: 3, balance: true }), text = Boolean(note || summary);
  // 仙人掌體比較細，描一圈同色的邊，縮小看也清楚
  const bold = (pen: Pen, color: string | CanvasGradient, size: number) => (char: string, x: number, y: number) => { pen.strokeStyle = color; pen.lineWidth = size * .024; pen.lineJoin = 'round'; pen.strokeText(char, x, y); pen.fillText(char, x, y); };
  return poster({
    top: 128, bottom: 118, min: 1680,
    parts: [
      { name: 'head', height: 44, draw(pen, y) { say(pen, '繁星回聲', W / 2, y + 22, `400 {} ${CACTUS}`, 44, LAMPLIGHT, { align: 'center', gap: .22 }); } },
      { name: 'photo', height: H, gap: 58, draw(pen, y) { lantern(pen, facts, y, H); } },
      { name: 'title', height: name.height, gap: 50, grow: .4, draw(pen, y) {
        const paint = fade(pen, [0, y], [0, y + name.height], [0, '#fffaf0'], [1, '#ffe1b0']);
        shade(pen, 'rgb(40 6 40 / .7)', 10, 7, () => put(pen, name, W / 2, y, paint, { align: 'center', each: bold(pen, paint, name.size * 1.6) }));
      } },
      { name: 'by', height: 104, gap: 12, draw(pen, y) {
        say(pen, speaker, W / 2, y + 28, `400 {} ${CACTUS}`, 48, LAMPLIGHT, { width: IN, align: 'center', gap: .03 });
        say(pen, [rank, ...about].filter(Boolean).join('　'), W / 2, y + 86, `400 {} ${CACTUS}`, 33, ROSE, { width: IN, align: 'center' });
      } },
      text && { name: 'body', height: body.height + (note ? 84 : 0), gap: 38, draw(pen, y) {
        put(pen, body, PAD, y, CREAM, { justify: IN, each: bold(pen, CREAM, body.size) });
        if (note) { say(pen, `${note.name} 的聽後心得`, PAD, y + body.height + 52, `400 {} ${CACTUS}`, 38, LAMPLIGHT, { width: 560 }); say(pen, note.date, W - PAD, y + body.height + 52, `400 {} ${CACTUS}`, 31, ROSE, { align: 'right' }); }
      } },
      words && { name: 'warm', height: words.height, gap: text ? 56 : 70, grow: 1, draw(pen, y) {
        pen.shadowColor = 'rgb(255 160 60 / .65)'; pen.shadowBlur = 28; put(pen, words, W / 2, y, LAMPLIGHT, { align: 'center', each: bold(pen, LAMPLIGHT, words.size * 1.2) });
      } },
      { name: 'foot', height: 196, gap: 256, grow: .7, draw(pen, y) {
        const m = y + 98, size = 124;
        signed(pen, { face, sharer }, { x: PAD, m, size, width: IN - (link ? 222 : 0), name: `400 {} ${CACTUS}`, small: `400 {} ${CACTUS}`, ink: '#fffaf0', soft: '#cfe3df', blank: ['#f08a3c', '#c23f2c', '#fff1c9'], big: 52 });
        pen.strokeStyle = LAMPLIGHT; pen.lineWidth = 4; pen.stroke(circle(PAD + size / 2, m, size / 2 + 5));
        if (link) shade(pen, 'rgb(8 20 40 / .5)', 22, 10, () => qr(pen, link, W - PAD - 188, m - 94, 188, { dark: '#2a1a4a', light: '#fff6e2', radius: 16 }));
      } }
    ],
    back(pen, height, at) {
      const land = at.foot.y - 210, moon = at.photo.y + H * .46;
      pen.fillStyle = fade(pen, [0, 0], [0, land + 120], [0, '#23123f'], [.35, '#371a56'], [.66, '#4f2463'], [.86, '#833768'], [1, '#e07a5c']); pen.fillRect(0, 0, W, height); fiber(pen, null, height);
      const roll = dice(21);
      for (let i = 0; i < 90; i += 1) { pen.fillStyle = `rgb(255 236 196 / ${.25 + roll() * .55})`; pen.fill(circle(100 + roll() * (W - 200), 100 + roll() * (at.title.y - 120), .9 + roll() ** 3 * 2.6)); }
      const wide = H * .57;
      pen.save(); pen.globalCompositeOperation = 'screen'; glow(pen, W / 2, moon, wide * 1.7, '#ffb870', .4, wide * .8); pen.restore();
      shade(pen, 'rgb(28 6 40 / .5)', 34, 14, () => { pen.fillStyle = '#7d4684'; pen.fill(circle(W / 2, moon, wide)); });
      shade(pen, 'rgb(28 6 40 / .4)', 26, 10, () => { pen.fillStyle = mix('#c56f86', brand, .16); pen.fill(circle(W / 2, moon, wide * .87)); }); fiber(pen, circle(W / 2, moon, wide), height);
      for (const [x, y, s, color] of [[212, moon + H * .3, 1.5, '#9a5590'], [W - 200, moon + H * .1, 1.25, '#8a4a88'], [W - 268, moon + H * .4, 1.7, '#b0607f']] as const) { pen.save(); pen.translate(x, y); pen.scale(s * 1.5, s * 1.5); shade(pen, 'rgb(28 6 40 / .5)', 16, 8, () => { pen.fillStyle = color; pen.fill(new Path2D(CLOUD)); }); pen.restore(); }
      lamp(pen, 178, at.photo.y + 56, .5, -.1); lamp(pen, W - 172, at.photo.y + 34, .4, .12); lamp(pen, W - 214, at.photo.y + H * .5, .27, .05); lamp(pen, 232, at.photo.y + H * .47, .24, -.06);
      // 遠山後面剛升起來的兩盞
      lamp(pen, 176, land + 12, .32, -.08); lamp(pen, W - 168, land + 2, .4, .1);
      hills(pen, height, land + 26);
    },
    front(pen, height) {
      // 最裡面那層先放，外面的紙影子落在裡面那層上
      for (let i = SHEETS.length - 1; i >= 0; i -= 1) { const shape = sheet(height, 20 + i * 19, 60 + i * 5); shade(pen, 'rgb(24 4 34 / .6)', 26, 12, () => { pen.fillStyle = SHEETS[i]; pen.fill(shape, 'evenodd'); }); fiber(pen, shape, height, 'evenodd'); pen.strokeStyle = 'rgb(255 226 190 / .2)'; pen.lineWidth = 1.6; pen.stroke(shape); }
    }
  });
}
export default { fonts: ['400 40px "Echo Cactus"'], draw } satisfies CardLook;
