import { circle, fade, fit, glow, grain, line, picture, poster, put, qr, round, say, shade, signed, W, type CardFacts, type CardLook } from '../../features/share/card/poster';
import { dice, starPath, type Pen } from '../kit/art';

/** 金色劇院的圖卡：紅絨幕拉開，聚光燈打在拱形金框上，標題是燙金字，最下面是一張入場券。 */
const SONG = '"Echo Song","Noto Serif TC","Songti TC","PMingLiU",serif';
const PAD = 104, IN = W - PAD * 2, CREAM = '#ffeccb', TAN = '#e2b98a';
const FOIL: [number, string][] = [[0, '#fff3c4'], [.28, '#f3cf79'], [.5, '#c8862c'], [.62, '#fbe6a2'], [.82, '#d79a3c'], [1, '#fff0bd']];

/** 絨布：一道一道直的皺褶，亮面偏紅、暗面近黑。 */
function velvet(pen: Pen, x: number, y: number, w: number, h: number, folds: number, seed: number, deep = 1) {
  const roll = dice(seed), sway = Array.from({ length: folds + 1 }, () => roll() * .5);
  for (let i = 0; i < w; i += 2) {
    const t = i / w * folds, f = t % 1, bend = sway[Math.floor(t)], v = Math.sin(Math.PI * Math.min(1, f / (1 - bend * .6))) ** 1.4;
    pen.fillStyle = `rgb(${Math.round((44 + v * 128) * deep)} ${Math.round((4 + v * 16) * deep)} ${Math.round((12 + v * 24) * deep)})`;
    pen.fillRect(x + i, y, 2.5, h);
  }
}
function stage(pen: Pen, height: number, focus: number) {
  velvet(pen, 0, 0, W, height, 13, 4, .52);
  // 中間暗下來，字才讀得清楚
  const dark = fade(pen, [0, 0], [W, 0], [0, 'rgb(20 2 6 / .1)'], [.12, 'rgb(20 2 6 / .74)'], [.5, 'rgb(20 2 6 / .82)'], [.88, 'rgb(20 2 6 / .74)'], [1, 'rgb(20 2 6 / .1)']);
  pen.fillStyle = dark; pen.fillRect(0, 0, W, height);
  // 三道聚光燈
  pen.save(); pen.globalCompositeOperation = 'screen';
  for (const [from, to, spread, a] of [[-60, W * .5, 300, .3], [W + 60, W * .5, 300, .3], [W * .5, W * .5, 380, .22]]) {
    const light = pen.createRadialGradient(from, -20, 0, from, -20, focus + 400);
    for (const [at, color] of [[0, `rgb(255 214 140 / ${a})`], [.55, `rgb(255 190 110 / ${a * .45})`], [1, 'rgb(255 180 100 / 0)']] as const) light.addColorStop(at, color);
    pen.fillStyle = light;
    pen.beginPath(); pen.moveTo(from - 14, -20); pen.lineTo(from + 14, -20); pen.lineTo(to + spread, focus + 420); pen.lineTo(to - spread, focus + 420); pen.fill();
  }
  glow(pen, W / 2, focus, 620, '#ff9c4a', .34);
  const roll = dice(8);
  for (let i = 0; i < 90; i += 1) glow(pen, W / 2 + (roll() + roll() - 1) * 560, roll() * (focus + 500), 3 + roll() * 9, '#ffd98f', .5);
  pen.restore();
}
/** 上緣的帷幔和金流蘇。 */
function valance(pen: Pen) {
  const n = 5, w = W / n;
  for (let i = -1; i < n; i += 1) {
    const x = i * w + w / 2, shape = new Path2D(`M${x - 20} -10 H${x + w + 20} C${x + w} 96 ${x + w * .72} 132 ${x + w / 2} 132 C${x + w * .28} 132 ${x} 96 ${x - 20} -10 Z`);
    shade(pen, 'rgb(0 0 0 / .7)', 30, 14, () => { pen.fillStyle = '#5a0a16'; pen.fill(shape); });
    pen.save(); pen.clip(shape);
    for (let k = 0; k < 9; k += 1) { const cy = k * 17; pen.strokeStyle = fade(pen, [x, 0], [x + w, 0], [0, '#3b040c'], [.3, '#a01c30'], [.5, '#d23a4c'], [.7, '#9a1a2d'], [1, '#3b040c']); pen.lineWidth = 11; pen.beginPath(); pen.moveTo(x - 30, cy - 90); pen.quadraticCurveTo(x + w / 2, cy + 100, x + w + 30, cy - 90); pen.stroke(); }
    pen.restore();
    pen.strokeStyle = fade(pen, [x, 0], [x + w, 0], ...FOIL); pen.lineWidth = 7; pen.beginPath(); pen.moveTo(x - 20, -10); pen.bezierCurveTo(x, 96, x + w * .28, 132, x + w / 2, 132); pen.bezierCurveTo(x + w * .72, 132, x + w, 96, x + w + 20, -10); pen.stroke();
    for (let t = .1; t <= .9; t += .035) { const u = 1 - t, fx = u ** 3 * (x - 20) + 3 * u * u * t * x + 3 * u * t * t * (x + w) + t ** 3 * (x + w + 20), arc = 4 * u * t, fy = -10 + arc * 142; if (fy > 40) line(pen, 'rgb(232 178 84 / .85)', 3, [fx, fy], [fx, fy + 20]); }
  }
}
/** 裝飾藝術的四角金線框。 */
function deco(pen: Pen, x: number, y: number, w: number, h: number, corner = 42) {
  pen.strokeStyle = fade(pen, [x, y], [x + w, y + h], ...FOIL);
  pen.lineJoin = 'miter';
  for (const [inset, width] of [[0, 3], [11, 1.4]]) {
    const [l, t, r, b] = [x + inset, y + inset, x + w - inset, y + h - inset], c = corner - inset * .4;
    pen.lineWidth = width; pen.beginPath();
    pen.moveTo(l + c, t); pen.lineTo(r - c, t); pen.lineTo(r - c, t + c / 2); pen.lineTo(r - c / 2, t + c / 2); pen.lineTo(r - c / 2, t + c); pen.lineTo(r, t + c);
    pen.lineTo(r, b - c); pen.lineTo(r - c / 2, b - c); pen.lineTo(r - c / 2, b - c / 2); pen.lineTo(r - c, b - c / 2); pen.lineTo(r - c, b);
    pen.lineTo(l + c, b); pen.lineTo(l + c, b - c / 2); pen.lineTo(l + c / 2, b - c / 2); pen.lineTo(l + c / 2, b - c); pen.lineTo(l, b - c);
    pen.lineTo(l, t + c); pen.lineTo(l + c / 2, t + c); pen.lineTo(l + c / 2, t + c / 2); pen.lineTo(l + c, t + c / 2); pen.closePath(); pen.stroke();
  }
}
const arch = (x: number, y: number, w: number, h: number) => { const path = new Path2D(); path.moveTo(x, y + h); path.lineTo(x, y + w / 2); path.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); path.lineTo(x + w, y + h); path.closePath(); return path; };
/** 拱形金框和一圈燈泡。 */
function frame(pen: Pen, { photo, speaker }: CardFacts, y: number, w: number, h: number) {
  const x = (W - w) / 2, foil = fade(pen, [x - 40, y - 40], [x + w + 40, y + h + 40], ...FOIL);
  shade(pen, 'rgb(0 0 0 / .8)', 60, 24, () => { pen.fillStyle = '#2a060b'; pen.fill(arch(x - 44, y - 44, w + 88, h + 66)); });
  pen.fillStyle = foil; pen.fill(arch(x - 44, y - 44, w + 88, h + 66));
  pen.fillStyle = fade(pen, [0, y - 40], [0, y + h], [0, '#6d1020'], [1, '#2c050b']); pen.fill(arch(x - 36, y - 36, w + 72, h + 50));
  pen.fillStyle = foil; pen.fill(arch(x - 7, y - 7, w + 14, h + 14));
  picture(pen, photo, speaker, arch(x, y, w, h), [x, y, w, h], ['#8a1f30', '#3a0810', '#ffe3a6'], `900 {} ${SONG}`);
  const r = w / 2 + 21, bulbs: [number, number][] = [], arc = 17;
  for (let i = 0; i <= arc; i += 1) { const a = Math.PI + i / arc * Math.PI; bulbs.push([W / 2 + Math.cos(a) * r, y + w / 2 + Math.sin(a) * r]); }
  const side = h - w / 2, count = Math.round(side / (Math.PI * r / arc));
  for (let i = 1; i <= count; i += 1) for (const s of [-1, 1]) bulbs.push([W / 2 + s * r, y + w / 2 + side * i / (count + .15)]);
  for (const [bx, by] of bulbs) {
    pen.save(); pen.globalCompositeOperation = 'screen'; glow(pen, bx, by, 34, '#ffb648', .75); pen.restore();
    const bulb = pen.createRadialGradient(bx - 3, by - 3, 1, bx, by, 10); bulb.addColorStop(0, '#ffffff'); bulb.addColorStop(.5, '#fff0c0'); bulb.addColorStop(1, '#ffc35a'); pen.fillStyle = bulb; pen.fill(circle(bx, by, 9.5));
  }
}
/** 入場券：兩側有缺口，中間是撕票的虛線。 */
function ticket(pen: Pen, y: number, h: number, tear: number) {
  const x = 64, w = W - 128, shape = new Path2D();
  shape.moveTo(x + 18, y); shape.lineTo(x + w - 18, y); shape.arc(x + w, y, 18, Math.PI, Math.PI / 2, true); shape.lineTo(x + w, y + h - 18); shape.arc(x + w, y + h, 18, -Math.PI / 2, Math.PI, true);
  shape.lineTo(x + 18, y + h); shape.arc(x, y + h, 18, 0, -Math.PI / 2, true); shape.lineTo(x, y + 18); shape.arc(x, y, 18, Math.PI / 2, 0, true); shape.closePath();
  shade(pen, 'rgb(0 0 0 / .7)', 44, 20, () => { pen.fillStyle = '#f7e3b8'; pen.fill(shape); });
  pen.fillStyle = fade(pen, [x, y], [x + w, y + h], [0, '#fff3d6'], [.5, '#f8e2b4'], [1, '#e9c888']); pen.fill(shape);
  pen.strokeStyle = 'rgb(140 84 28 / .6)'; pen.lineWidth = 2; pen.stroke(round(x + 24, y + 20, w - 48, h - 40, 4));
  if (!tear) return;
  pen.setLineDash([3, 13]); line(pen, '#9a6430', 5, [tear, y + 14], [tear, y + h - 12]); pen.setLineDash([]);
}

function draw(facts: CardFacts) {
  const { title, speaker, rank, about, summary, line: warm, note, sharer, face, link } = facts, [w, h] = note ? [330, 380] : [430, 480];
  const name = fit(title, { font: `900 {} ${SONG}`, leading: 1.26, gap: .06 }, note ? [70, 62, 54] : [122, 108, 94, 82, 68], IN + 40, { want: 2, max: 3, balance: true, single: note ? 58 : 94 });
  const body = note ? fit(note.text, { font: `900 {} ${SONG}`, leading: 1.7 }, [48, 44, 40, 36, 33], IN - 84, { want: 8, max: 40 }) : fit(summary, { font: `900 {} ${SONG}`, leading: 1.74 }, [35, 34], IN - 84);
  const words = !note && fit(warm, { font: `900 {} ${SONG}`, leading: 1.5, gap: .06 }, summary ? [52, 47, 43] : [74, 66, 58], IN, { want: 2, max: 3, balance: true }), text = Boolean(note || summary);
  return poster({
    top: 232, bottom: 66, min: 1660,
    parts: [
      { name: 'photo', height: h, draw(pen, y) { frame(pen, facts, y, w, h); } },
      { name: 'title', height: name.height, gap: 76, grow: .4, draw(pen, y) {
        shade(pen, 'rgb(0 0 0 / .85)', 16, 7, () => put(pen, name, W / 2, y, '#7a4310', { align: 'center' }));
        put(pen, name, W / 2, y, fade(pen, [W / 2 - name.width / 2, y], [W / 2 + name.width / 2, y + name.height], ...FOIL), { align: 'center' });
      } },
      { name: 'by', height: 104, gap: 14, draw(pen, y) {
        const wide = say(pen, speaker, W / 2, y + 28, `900 {} ${SONG}`, 44, CREAM, { width: 620, align: 'center', gap: .04 });
        for (const s of [-1, 1]) { const x = W / 2 + s * (wide / 2 + 30); line(pen, fade(pen, [x, 0], [x + s * 130, 0], [0, '#f3cf79'], [1, 'rgb(243 207 121 / 0)']), 3, [x + s * 14, y + 28], [x + s * 130, y + 28]); pen.fillStyle = '#f3cf79'; pen.fill(starPath(x, y + 28, 10)); }
        say(pen, [rank, ...about].filter(Boolean).join('　'), W / 2, y + 84, `900 {} ${SONG}`, 30, TAN, { width: IN, align: 'center', gap: .04 });
      } },
      text && { name: 'panel', height: body.height + (note ? 184 : 100), gap: 50, draw(pen, y, tall) {
        pen.fillStyle = 'rgb(28 3 9 / .72)'; pen.fillRect(PAD - 20, y, IN + 40, tall); deco(pen, PAD - 20, y, IN + 40, tall);
        put(pen, body, PAD + 42, y + 50, CREAM, { justify: IN - 84 });
        if (note) { say(pen, `${note.name} 的聽後心得`, PAD + 42, y + tall - 76, `900 {} ${SONG}`, 34, '#f3cf79', { width: 520 }); say(pen, note.date, W - PAD - 42, y + tall - 76, `900 {} ${SONG}`, 28, TAN, { align: 'right' }); }
      } },
      words && { name: 'warm', height: words.height, gap: text ? 64 : 80, grow: 1, draw(pen, y) {
        pen.shadowColor = 'rgb(255 170 70 / .7)'; pen.shadowBlur = 30;
        put(pen, words, W / 2, y, fade(pen, [0, y], [0, y + words.height], [0, '#fff6d8'], [1, '#ffd98a']), { align: 'center' });
      } },
      { name: 'foot', height: 256, gap: 66, grow: .7, draw(pen, y, tall) {
        const m = y + tall / 2, tear = link ? W - 64 - 296 : 0;
        ticket(pen, y, tall, tear);
        signed(pen, { face, sharer }, { x: 118, m: m + 24, size: 118, width: (tear || W - 90) - 150, name: `900 {} ${SONG}`, small: `900 {} ${SONG}`, ink: '#4a0d14', soft: '#8a5a2c', blank: ['#a3243a', '#5a0d1a', '#ffe9b8'], big: 46 });
        say(pen, '繁 星 回 聲 　 入 場 券', 118, y + 56, `900 {} ${SONG}`, 27, '#a3243a');
        if (link) qr(pen, link, W - 64 - 148 - 97, m - 97, 194, { dark: '#3c0a10', light: '#fffaf0', radius: 8 });
      } }
    ],
    back(pen, height, at) { stage(pen, height, at.photo.y + h * .45); },
    front(pen, height) { valance(pen); grain(pen, height, .09, .05); }
  });
}
export default { fonts: ['900 40px "Echo Song"'], words: '入場券', draw } satisfies CardLook;
