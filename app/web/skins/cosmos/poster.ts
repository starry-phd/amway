import { circle, fade, fit, frost, glow, grain, line, picture, poster, put, qr, round, say, shade, signed, sparkle, W, type CardFacts, type CardLook } from '../../features/share/card/poster';
import { alpha, dice, mix, type Pen } from '../kit/art';

/** 3D 星際的圖卡：銀河從右上流到左下，講師的照片是一顆有軌道的星球，最下面是發光的地平線。 */
const SANS = '"PingFang TC","Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",system-ui,sans-serif';
const PAD = 84, IN = W - PAD * 2, GOLD = '#ffdc8f', SOFT = '#c3caf2';

function space(pen: Pen, height: number, focus: number, r: number, brand: string) {
  pen.fillStyle = fade(pen, [0, 0], [W * .3, height], [0, '#04061a'], [.38, '#0b1140'], [.72, '#1a1750'], [1, '#070a24']);
  pen.fillRect(0, 0, W, height);
  const roll = dice(29);
  pen.globalCompositeOperation = 'screen';
  // 星雲：大片的顏色
  for (const [x, y, r, color, power] of [[980, 120, 620, '#4b5bff', .5], [120, focus + 60, 560, '#7a3cff', .42], [900, focus + 340, 640, mix(brand, '#6a45ff', .45), .4], [240, height * .72, 620, '#1f6dff', .34], [860, height * .86, 520, '#8a4dff', .3]] as const) glow(pen, x, y, r, color, power);
  // 銀河：很多小團霧沿著一條斜線散開，中間亮、兩邊暗
  for (let i = 0; i < 420; i += 1) {
    const t = roll(), off = (roll() + roll() + roll() - 1.5) * 260, x = W * 1.1 - t * W * 1.25 + off * .75, y = -60 + t * height * .95 + off * .55, near = 1 - Math.min(1, Math.abs(off) / 300);
    glow(pen, x, y, 40 + roll() * 130, ['#8fa2ff', '#c7a6ff', '#ffd9c2', '#6f8bff'][i % 4], .02 + near * .05);
  }
  for (let i = 0; i < 900; i += 1) {
    const band = roll() < .55, t = roll(), off = (roll() + roll() - 1) * 230, x = band ? W * 1.1 - t * W * 1.25 + off : roll() * W, y = band ? -60 + t * height * .95 + off * .6 : roll() * height, size = roll() ** 5;
    pen.fillStyle = alpha(['#ffffff', '#cfdcff', '#ffe6c8'][i % 3], .18 + roll() * .55);
    pen.fill(circle(x, y, .5 + size * 2.5));
  }
  for (const [x, y, size] of [[150, 300, 34], [948, 216, 24], [986, focus + r - 36, 40], [84, focus + r + 8, 20], [1010, 330, 13]]) {
    glow(pen, x, y, size * 1.5, '#cfe0ff', .55); sparkle(pen, x, y, size, '#ffffff', .04);
  }
  pen.globalCompositeOperation = 'source-over';
}
/** 腳下的行星：一道發光的地平線。 */
function horizon(pen: Pen, height: number, top: number) {
  const r = 1500, y = top + r;
  const air = pen.createRadialGradient(W / 2, y, r - 30, W / 2, y, r + 150);
  for (const [at, color] of [[0, 'rgb(150 200 255 / .95)'], [.1, 'rgb(98 140 255 / .6)'], [.35, 'rgb(96 92 255 / .24)'], [1, 'rgb(90 80 255 / 0)']] as const) air.addColorStop(at, color);
  pen.fillStyle = air; pen.fillRect(0, top - 200, W, height - top + 200);
  const land = pen.createRadialGradient(W / 2, y, r - 420, W / 2, y, r);
  for (const [at, color] of [[0, '#060922'], [.75, '#0b1138'], [.96, '#1a2570'], [1, '#5f86f5']] as const) land.addColorStop(at, color);
  pen.fillStyle = land; pen.fill(circle(W / 2, y, r));
}
/** 一圈傾斜的軌道，照片會蓋在上面，才不會壓到臉。 */
function orbit(pen: Pen, x: number, y: number, rx: number, ry: number, turn: number, color: string) {
  pen.save(); pen.translate(x, y); pen.rotate(turn);
  for (const [width, a] of [[10, .1], [4, .3], [1.6, .95]]) {
    pen.strokeStyle = fade(pen, [-rx, 0], [rx, 0], [0, alpha(color, 0)], [.2, alpha(color, a)], [.55, alpha('#ffffff', a)], [1, alpha(color, a * .2)]);
    pen.lineWidth = width; pen.beginPath(); pen.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); pen.stroke();
  }
  pen.restore();
}
function planet(pen: Pen, x: number, y: number, r: number, light: string, dark: string) {
  glow(pen, x, y, r * 2.4, light, .5);
  const ball = pen.createRadialGradient(x - r * .4, y - r * .45, r * .1, x, y, r); ball.addColorStop(0, '#ffffff'); ball.addColorStop(.3, light); ball.addColorStop(1, dark);
  pen.fillStyle = ball; pen.fill(circle(x, y, r));
}
function glass(pen: Pen, y: number, height: number) {
  const shape = round(PAD - 12, y, IN + 24, height, 46), box = [PAD - 12, y, IN + 24, height] as const;
  shade(pen, 'rgb(3 5 30 / .55)', 60, 26, () => { pen.fillStyle = 'rgb(12 16 60 / .6)'; pen.fill(shape); });
  frost(pen, shape, box);
  pen.fillStyle = fade(pen, [0, y], [W * .5, y + height], [0, 'rgb(170 186 255 / .24)'], [.5, 'rgb(110 124 230 / .13)'], [1, 'rgb(60 60 160 / .22)']); pen.fill(shape);
  pen.strokeStyle = fade(pen, [PAD, y], [W - PAD, y + height], [0, 'rgb(255 255 255 / .85)'], [.3, 'rgb(180 196 255 / .28)'], [.72, 'rgb(180 196 255 / .1)'], [1, 'rgb(255 255 255 / .5)']);
  pen.lineWidth = 2; pen.stroke(shape);
}

function draw({ title, speaker, rank, about, summary, line: warm, note, sharer, photo, face, link, brand }: CardFacts) {
  const R = note ? 176 : 236;
  const name = fit(title, { font: `900 {} ${SANS}`, leading: 1.24, gap: .02 }, note ? [74, 66, 58] : [118, 104, 90, 78, 66], IN, { want: 2, max: 3, balance: true, single: note ? 58 : 90 });
  const body = note ? fit(note.text, { font: `500 {} ${SANS}`, leading: 1.72 }, [46, 42, 38, 35, 32], IN - 88, { want: 8, max: 40 }) : fit(summary, { font: `400 {} ${SANS}`, leading: 1.74 }, [35, 34, 33], IN - 88, { want: 7 });
  const words = !note && fit(warm, { font: `500 {} ${SANS}`, leading: 1.5, gap: .05 }, summary ? [50, 46, 42] : [66, 60, 54], IN - 60, { want: 2, max: 3, balance: true });
  const text = Boolean(note || summary);
  return poster({
    top: 72, bottom: 72, min: 1620,
    parts: [
      { name: 'head', height: 56, draw(pen, y) {
        sparkle(pen, PAD + 18, y + 28, 24, GOLD);
        say(pen, '繁星回聲', PAD + 56, y + 28, `800 {} ${SANS}`, 38, '#ffffff', { gap: .1 });
        say(pen, about.join('　·　'), W - PAD, y + 28, `500 {} ${SANS}`, 30, SOFT, { align: 'right', width: 560 });
      } },
      { name: 'photo', height: R * 2, gap: 74, grow: 1, draw(pen, y) {
        const x = W / 2, m = y + R, rings = [[R * 1.62, R * .5, -.34, '#8fb4ff'], [R * 1.9, R * .74, .28, GOLD]] as const;
        glow(pen, x, m, R * 1.9, '#8f9dff', .75, R * .6);
        for (const [rx, ry, turn, color] of rings) orbit(pen, x, m, rx, ry, turn, color);
        shade(pen, 'rgb(160 178 255 / .9)', 70, 0, () => { pen.fillStyle = '#1a1f5a'; pen.fill(circle(x, m, R)); });
        picture(pen, photo, speaker, circle(x, m, R), [x - R, y, R * 2, R * 2]);
        // 球面的光：左上亮、右下有一點陰影
        pen.strokeStyle = fade(pen, [x - R, y], [x + R, y + R * 2], [0, '#ffffff'], [.35, '#b9c6ff'], [.7, alpha(GOLD, .9)], [1, '#ffffff']); pen.lineWidth = 7; pen.stroke(circle(x, m, R + 2));
        pen.strokeStyle = 'rgb(255 255 255 / .28)'; pen.lineWidth = 2; pen.stroke(circle(x, m, R + 20));
        planet(pen, x + Math.cos(-.34) * R * 1.56, m + Math.sin(-.34) * R * 1.56 + 44, 23, GOLD, '#a3541d');
        planet(pen, x - Math.cos(.28) * R * 1.78, m - Math.sin(.28) * R * 1.78 + 54, 15, mix(brand, '#ffffff', .35), mix(brand, '#000000', .5));
      } },
      { name: 'title', height: name.height, gap: 66, draw(pen, y) {
        pen.shadowColor = 'rgb(140 160 255 / .85)'; pen.shadowBlur = 46;
        put(pen, name, W / 2, y, fade(pen, [0, y], [0, y + name.height], [0, '#ffffff'], [.55, '#f3f1ff'], [1, '#b9c4ff']), { align: 'center' });
      } },
      { name: 'by', height: 60, gap: 18, draw(pen, y) {
        const who = fit(speaker, { font: `700 {} ${SANS}`, leading: 1 }, [42, 38, 34], rank ? 560 : IN, { want: 1, max: 1 }), badge = rank && fit(rank, { font: `700 {} ${SANS}`, leading: 1 }, [28, 25], 330, { want: 1, max: 1 });
        const wide = who.width + (badge ? badge.width + 70 : 0), x = (W - wide) / 2;
        put(pen, who, x, y + 30 - who.step / 2, GOLD);
        if (!badge) return;
        const left = x + who.width + 22;
        pen.fillStyle = fade(pen, [left, y], [left + badge.width, y + 52], [0, '#ffe9b8'], [1, '#e8ac4e']); pen.fill(round(left, y + 5, badge.width + 48, 50, 25));
        put(pen, badge, left + 24, y + 30 - badge.step / 2, '#3b2405');
      } },
      text && { name: 'panel', height: body.height + (note ? 190 : 108), gap: 52, draw(pen, y, h) {
        glass(pen, y, h);
        put(pen, body, PAD + 32, y + 54, '#eef0ff', { justify: IN - 64 });
        if (note) { line(pen, 'rgb(255 255 255 / .22)', 2, [PAD + 32, y + h - 108], [W - PAD - 32, y + h - 108]); say(pen, `${note.name} 的聽後心得`, PAD + 32, y + h - 58, `700 {} ${SANS}`, 32, GOLD, { width: 600 }); say(pen, note.date, W - PAD - 32, y + h - 58, `500 {} ${SANS}`, 28, SOFT, { align: 'right' }); }
      } },
      words && { name: 'warm', height: words.height, gap: text ? 62 : 84, grow: text ? .4 : 1, draw(pen, y) {
        pen.shadowColor = 'rgb(255 214 130 / .5)'; pen.shadowBlur = 34;
        put(pen, words, W / 2, y, fade(pen, [W / 2 - words.width / 2, 0], [W / 2 + words.width / 2, 0], [0, '#ffe7b3'], [.5, '#ffffff'], [1, '#ffd98a']), { align: 'center' });
      } },
      { name: 'foot', height: 208, gap: 96, grow: .6, draw(pen, y) {
        const m = y + 104, size = 128;
        shade(pen, 'rgb(120 150 255 / .8)', 34, 0, () => { pen.fillStyle = '#26307e'; pen.fill(circle(PAD + size / 2, m, size / 2)); });
        signed(pen, { face, sharer }, { x: PAD, m, size, width: link ? IN - 248 : IN, name: `800 {} ${SANS}`, small: `500 {} ${SANS}`, ink: '#ffffff', soft: SOFT });
        pen.strokeStyle = GOLD; pen.lineWidth = 3; pen.stroke(circle(PAD + size / 2, m, size / 2 + 6));
        if (link) shade(pen, 'rgb(120 150 255 / .55)', 40, 0, () => qr(pen, link, W - PAD - 208, y, 208, { dark: '#111844', radius: 30 }));
      } }
    ],
    back(pen, height, at) {
      space(pen, height, at.photo.y + R, R, brand);
      horizon(pen, height, at.foot.y - 62);
      grain(pen, height, .1, .07);
    }
  });
}
export default { fonts: [], draw } satisfies CardLook;
