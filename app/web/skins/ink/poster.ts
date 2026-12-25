import { circle, column, fade, fit, grain, line, poster, put, picture, qr, round, say, signed, W, type CardFacts, type CardLook } from '../../features/share/card/poster';
import { alpha } from '../kit/art';
import { canvasOf, dice, INK, spatter, stroke, wobble, type Dot, type Pen } from '../kit/brush';
import { PLANTS } from './paint/plants';

/** 2D 水墨的圖卡：一幅立軸。直排的大字標題、一筆圓相框住講師、遠山和紅梅，朱印落款。 */
const MAO = '"Ink Brush","Ink Kai","Kaiti TC","BiauKai",serif', KAI = '"Ink Kai","Kaiti TC","BiauKai","DFKai-SB",serif';
const PAD = 92, IN = W - PAD * 2, BLACK = '#1b1713', SOFT = '#6d6152';

function paper(pen: Pen, height: number) {
  pen.fillStyle = fade(pen, [0, 0], [W, height], [0, '#f8f1e0'], [.5, '#f4ead4'], [1, '#ecdfc4']); pen.fillRect(0, 0, W, height);
  const roll = dice(12);
  // 舊紙的水痕和纖維
  for (let i = 0; i < 34; i += 1) { const x = roll() * W, y = roll() * height, r = 120 + roll() * 260, spot = pen.createRadialGradient(x, y, 0, x, y, r); spot.addColorStop(0, `rgb(${roll() < .5 ? '255 252 240' : '176 140 84'} / .07)`); spot.addColorStop(1, 'rgb(176 140 84 / 0)'); pen.fillStyle = spot; pen.fillRect(x - r, y - r, r * 2, r * 2); }
  for (let i = 0; i < 260; i += 1) { const x = roll() * W, y = roll() * height, a = roll() * 6.3, l = 8 + roll() * 26; pen.strokeStyle = `rgb(${roll() < .5 ? '255 255 250' : '120 92 52'} / ${.06 + roll() * .13})`; pen.lineWidth = .6 + roll(); pen.beginPath(); pen.moveTo(x, y); pen.quadraticCurveTo(x + Math.cos(a) * l * .5 + 5, y + Math.sin(a) * l * .5, x + Math.cos(a) * l, y + Math.sin(a) * l); pen.stroke(); }
}
/** 一重山：山頭濃、山腳散進霧裡，再用乾筆皴幾下。 */
function mountain(pen: Pen, base: number, tall: number, seed: number, ink: number, sharp: number, foot: number) {
  const broad = wobble(seed), fine = wobble(seed + 9), roll = dice(seed);
  const top = (x: number) => base - tall * (.5 + .5 * broad(x / 260 * sharp)) ** 1.5 - tall * .09 * fine(x / 34) - tall * .035 * fine(x / 9 + 70);
  pen.beginPath(); pen.moveTo(0, base + foot);
  for (let x = 0; x <= W; x += 3) pen.lineTo(x, top(x));
  pen.lineTo(W, base + foot); pen.closePath();
  pen.fillStyle = fade(pen, [0, base - tall], [0, base + foot], [0, alpha('#2b2a2c', ink)], [.45, alpha('#3c3f42', ink * .42)], [.75, alpha('#5a5f60', ink * .1)], [1, alpha('#5a5f60', 0)]); pen.fill();
  for (let i = 0; i < 130 * sharp; i += 1) {
    const x = roll() * W, y = top(x), slope = top(x + 14) - y, l = tall * (.1 + roll() * .3);
    if (y > base - tall * .3) continue;
    stroke(pen, [[x, y + 3, 2 + roll() * 5], [x + (slope > 0 ? 1 : -1) * l * .28, y + l * .5, 3 + roll() * 5], [x + (slope > 0 ? 1 : -1) * l * .5, y + l, 1.5]], { ink: ink * (.3 + roll() * .5), dry: .8, seed: seed + i, rough: 1.6 });
  }
}
/** 朱印。字挖空，邊緣有缺角。 */
function seal(pen: Pen, text: string, x: number, y: number, size: number, color: string) {
  const [canvas, brush] = canvasOf(size * 2, size * 2), roll = dice(5), many = [...text], cols = many.length > 2 ? 2 : 1, rows = Math.ceil(many.length / cols), cell = size * 1.72 / Math.max(cols, rows);
  brush.fillStyle = color; brush.fill(round(4, 4, size * 2 - 8, size * 2 - 8, size * .2));
  brush.globalCompositeOperation = 'destination-out';
  brush.font = `${cell * 1.02}px ${KAI}`; brush.textAlign = 'center'; brush.textBaseline = 'middle';
  many.forEach((char, i) => brush.fillText(char, size + ((cols - 1) / 2 - Math.floor(i / rows)) * cell, size + (i % rows - (rows - 1) / 2) * cell + cell * .04));
  for (let i = 0; i < 70; i += 1) { const edge = roll() < .7, a = roll() * size * 2, b = edge ? (roll() < .5 ? 0 : size * 2) + (roll() - .5) * 9 : roll() * size * 2; brush.globalAlpha = .4 + roll() * .6; brush.fill(circle(roll() < .5 ? a : b, roll() < .5 ? b : a, .6 + roll() * (edge ? 4 : 1.8))); }
  pen.save(); pen.globalAlpha = .93; pen.drawImage(canvas, x, y, size, size); pen.restore();
}
/** 照片的邊慢慢化進紙裡，再用一筆圓相圈起來。 */
function portrait(pen: Pen, facts: CardFacts, x: number, y: number, r: number) {
  const [canvas, brush] = canvasOf(r * 2, r * 2);
  picture(brush, facts.photo, facts.speaker, circle(r, r, r), [0, 0, r * 2, r * 2], ['#8d8474', '#4b443a', '#f7efdc'], `400 {} ${MAO}`);
  const mask = brush.createRadialGradient(r, r, r * .84, r, r, r); mask.addColorStop(0, '#000'); mask.addColorStop(1, 'rgb(0 0 0 / 0)');
  brush.globalCompositeOperation = 'destination-in'; brush.fillStyle = mask; brush.fillRect(0, 0, r * 2, r * 2);
  pen.drawImage(canvas, x - r, y - r);
  const ring: Dot[] = Array.from({ length: 40 }, (_, i) => { const t = i / 39, a = 2.05 + t * 6.02, q = r * (1.1 + .035 * Math.sin(a * 1.6)); return [x + Math.cos(a) * q, y + Math.sin(a) * q, r * (.2 - .115 * t + .05 * Math.sin(t * 9))]; });
  stroke(pen, ring, { ink: .95, dry: .62, seed: 31, rough: 1.2 });
  spatter(pen, x - r * .96, y + r * .96, r * .3, 12, { ink: .55, size: 2.4, seed: 6 });
}

function draw(facts: CardFacts) {
  const { title, speaker, rank, about, summary, line: warm, note, sharer, face, link } = facts, red = '#b3271e';
  const many = [...title].length, R = note ? 176 : 226, size = note ? (many > 9 ? 64 : 84) : many <= 5 ? 144 : many <= 7 ? 106 : many <= 9 ? 90 : many <= 14 ? 88 : 72, room = many <= 9 ? 9 : Math.ceil(many / 2);
  const tall = size * 1.08 * Math.ceil(many / Math.ceil(many / room)), head = Math.max(tall + 122, R * 2 + 300);
  const body = note ? fit(note.text, { font: `400 {} ${KAI}`, leading: 1.7 }, [52, 47, 42, 38, 34], IN, { want: 8, max: 40 }) : fit(summary, { font: `400 {} ${KAI}`, leading: 1.72 }, [38, 37], IN);
  const words = !note && fit(warm, { font: `400 {} ${MAO}`, leading: 1.42, gap: .04 }, summary ? [66, 60, 54] : [88, 78, 68], IN - 20, { want: 2, max: 3, balance: true });
  const text = Boolean(note || summary), lanes = Math.ceil(many / room), px = (W - PAD - size * (1 + (lanes - 1) * 1.25) - 40) / 2 + 24;
  // 照片和名字在直排標題旁邊上下置中
  const middle = (y: number, h: number) => y + R + (h - R * 2 - 210) / 2 + 8;
  return poster({
    top: 104, bottom: 92, min: 1620,
    parts: [
      { name: 'head', height: head, draw(pen, y, h) {
        const { height } = column(pen, title, W - PAD, y, `400 {} ${MAO}`, size, BLACK, { room, gap: .08 });
        seal(pen, '繁星回聲', W - PAD - size / 2 - 47, y + height + 34, 94, red);
        const m = middle(y, h);
        portrait(pen, facts, px, m, R);
        const under = m + R * 1.1 + 76;
        say(pen, speaker, px, under, `400 {} ${MAO}`, 60, BLACK, { width: px * 2 - 130, align: 'center', gap: .04 });
        say(pen, [rank, ...about].filter(Boolean).join('　'), px, under + 62, `400 {} ${KAI}`, 32, SOFT, { width: px * 2 - 120, align: 'center' });
      } },
      text && { name: 'body', height: body.height + (note ? 86 : 0), gap: 54, draw(pen, y) {
        // 信箋的朱絲欄
        for (let i = 0; i <= body.lines.length; i += 1) line(pen, 'rgb(179 39 30 / .2)', 1.6, [PAD - 8, y + i * body.step], [W - PAD + 8, y + i * body.step]);
        put(pen, body, PAD, y, BLACK, { justify: IN });
        if (note) { say(pen, `${note.name} 的聽後心得`, PAD, y + body.height + 52, `400 {} ${MAO}`, 40, red, { width: 640 }); say(pen, note.date, W - PAD, y + body.height + 54, `400 {} ${KAI}`, 32, SOFT, { align: 'right' }); }
      } },
      words && { name: 'warm', height: words.height, gap: 70, grow: 1, draw(pen, y) { put(pen, words, W / 2, y, BLACK, { align: 'center' }); } },
      { name: 'foot', height: 200, gap: 190, grow: .6, draw(pen, y) {
        const m = y + 100, size = 128;
        signed(pen, { face, sharer }, { x: PAD, m, size, width: link ? IN - 234 : IN, name: `400 {} ${MAO}`, small: `400 {} ${KAI}`, ink: BLACK, soft: '#4c4338', blank: [red, red, '#fbf3e2'], big: 60 });
        pen.strokeStyle = red; pen.lineWidth = 3; pen.stroke(circle(PAD + size / 2, m, size / 2 + 7));
        if (!link) return;
        qr(pen, link, W - PAD - 194, m - 97, 194, { dark: BLACK, light: '#fbf5e6', radius: 6 });
        pen.strokeStyle = red; pen.lineWidth = 4; pen.stroke(round(W - PAD - 201, m - 104, 208, 208, 8));
      } }
    ],
    back(pen, height, at) {
      paper(pen, height);
      // 左上角一枝紅梅，鏡像畫，讓出右邊給標題
      pen.save(); pen.translate(W, 0); pen.scale(-1, 1); pen.globalAlpha = .9; PLANTS.plum(pen, W, 900, Math.min(25, (middle(at.head.y, at.head.height) + R * 1.1) / 28)); pen.restore();
      const y = at.foot.y;
      mountain(pen, y + 10, 210, 17, .24, .8, 90); mountain(pen, y + 26, 150, 41, .4, 1.2, 90); mountain(pen, y + 44, 92, 77, .6, 1.7, 70);
      grain(pen, height, .07, .1);
    },
    front(pen, height) {
      pen.strokeStyle = alpha(INK, .5); pen.lineWidth = 2; pen.strokeRect(34, 34, W - 68, height - 68);
      pen.strokeStyle = alpha(red, .5); pen.lineWidth = 1.5; pen.strokeRect(43, 43, W - 86, height - 86);
    }
  });
}
export default { fonts: ['40px "Ink Brush"', '40px "Ink Kai"'], draw } satisfies CardLook;
