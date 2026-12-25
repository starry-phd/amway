import { circle, fade, fit, grain, line, picture, poster, put, qr, round, say, shade, signed, W, type CardFacts, type CardLook } from '../../features/share/card/poster';
import { dice, type Pen } from '../kit/art';

/** 黑膠時光的圖卡：七〇年代的唱片封套。四道復古色帶繞著一張黑膠，講師是唱片中間的圓標；摘要是 A 面，溫暖的話是 B 面。 */
const SONG = '"Echo Song","Noto Serif TC","Songti TC","PMingLiU",serif';
const PAD = 92, IN = W - PAD * 2, BROWN = '#3a2012', SOFT = '#8a6440', BANDS = ['#c9402a', '#e87f2c', '#efb441', '#1f8a80'];

function sleeve(pen: Pen, height: number, x: number, y: number, r: number) {
  pen.fillStyle = fade(pen, [0, 0], [W, height], [0, '#faeed3'], [.6, '#f6e4c0'], [1, '#efd6a8']); pen.fillRect(0, 0, W, height);
  // 色帶：從左邊平平地過來，繞過唱片底下，往右上角彎上去
  const wide = 36, bend = 330;
  BANDS.forEach((color, i) => {
    const off = i * wide, low = y + r * .62 + off, right = W - 150 + off;
    pen.strokeStyle = color; pen.lineWidth = wide + .8; pen.lineCap = 'butt';
    pen.beginPath(); pen.moveTo(-20, low); pen.lineTo(right - bend - off, low); pen.arc(right - bend - off, low - bend - off, bend + off, Math.PI / 2, 0, true); pen.lineTo(right, -20); pen.stroke();
  });
  // 封套放久了，唱片壓出來的一圈痕跡
  pen.strokeStyle = 'rgb(120 72 30 / .05)'; pen.lineWidth = 16; pen.stroke(circle(W / 2, height - 560, 470));
  pen.strokeStyle = 'rgb(255 255 255 / .18)'; pen.lineWidth = 5; pen.stroke(circle(W / 2, height - 560, 482));
}
function record(pen: Pen, { photo, speaker }: CardFacts, x: number, y: number, r: number, label: number) {
  shade(pen, 'rgb(50 22 6 / .55)', 60, 28, () => { pen.fillStyle = '#17110e'; pen.fill(circle(x, y, r)); }, 10);
  pen.save(); pen.clip(circle(x, y, r));
  const roll = dice(6);
  for (let g = label + 14; g < r - 8; g += 3.2) { pen.strokeStyle = `rgb(255 240 220 / ${.035 + roll() * .07})`; pen.lineWidth = 1; pen.stroke(circle(x, y, g)); }
  for (const t of [.36, .68]) { pen.strokeStyle = 'rgb(0 0 0 / .75)'; pen.lineWidth = 7; pen.stroke(circle(x, y, label + (r - label) * t)); }
  // 溝紋反光：兩道對稱的扇形
  for (const [a, w, power] of [[-.72, .32, .3], [-.44, .12, .22], [2.42, .32, .3], [2.7, .12, .22]]) for (let k = 0; k < 14; k += 1) { const spread = w * (1 - k / 14); pen.fillStyle = `rgb(255 236 208 / ${power / 14})`; pen.beginPath(); pen.moveTo(x, y); pen.arc(x, y, r, a - spread, a + spread); pen.fill(); }
  pen.restore();
  pen.strokeStyle = 'rgb(255 240 220 / .22)'; pen.lineWidth = 2.5; pen.stroke(circle(x, y, r - 3));
  pen.fillStyle = BANDS[1]; pen.fill(circle(x, y, label + 15)); pen.fillStyle = '#fbeed2'; pen.fill(circle(x, y, label + 7));
  picture(pen, photo, speaker, circle(x, y, label), [x - label, y - label, label * 2, label * 2], [BANDS[1], BANDS[0], '#fff1d4'], `900 {} ${SONG}`);
}
/** 唱臂：從右上角過來，唱針放在最外圈。 */
function arm(pen: Pen, x: number, y: number, tipX: number, tipY: number) {
  const metal = (from: number, to: number) => fade(pen, [from, 0], [to, 0], [0, '#8d8276'], [.4, '#ffffff'], [.6, '#d9d0c2'], [1, '#6f665c']);
  shade(pen, 'rgb(40 18 6 / .5)', 22, 16, () => {
    pen.strokeStyle = metal(tipX, x); pen.lineWidth = 15; pen.beginPath(); pen.moveTo(x, y); pen.bezierCurveTo(x + 6, y + (tipY - y) * .5, tipX + 74, tipY - 130, tipX + 20, tipY - 34); pen.stroke();
    pen.save(); pen.translate(tipX, tipY); pen.rotate(.52); pen.fillStyle = '#2a1a12'; pen.fill(round(-17, -58, 34, 78, 8)); pen.fillStyle = BANDS[2]; pen.fillRect(-17, -22, 34, 8); pen.restore();
    pen.fillStyle = '#cfc4b4'; pen.fill(circle(x, y, 50));
  });
  const dome = pen.createRadialGradient(x - 14, y - 16, 4, x, y, 50); dome.addColorStop(0, '#ffffff'); dome.addColorStop(.5, '#d6ccbd'); dome.addColorStop(1, '#8c8174'); pen.fillStyle = dome; pen.fill(circle(x, y, 47));
  pen.fillStyle = '#3a2012'; pen.fill(circle(x, y, 15)); pen.fillStyle = '#e9dfcf'; pen.fill(circle(x - 2, y - 2, 6));
}
/** 「A 面」「B 面」的小標。 */
function side(pen: Pen, y: number, letter: string, text: string, color: string) {
  pen.fillStyle = color; pen.fill(circle(PAD + 27, y, 27)); pen.fillStyle = '#fbeed2'; pen.fill(circle(PAD + 27, y, 5));
  const wide = say(pen, `${letter} 面`, PAD + 70, y, `900 {} ${SONG}`, 34, color), next = say(pen, text, PAD + 92 + wide, y, `900 {} ${SONG}`, 30, SOFT);
  line(pen, 'rgb(138 100 64 / .5)', 2, [PAD + 116 + wide + next, y], [W - PAD, y]);
}

function draw(facts: CardFacts) {
  const { title, speaker, rank, about, summary, line: warm, note, sharer, face, link } = facts, R = note ? 240 : 318, label = note ? 146 : 198;
  const name = fit(title, { font: `900 {} ${SONG}`, leading: 1.22, gap: .03 }, note ? [76, 68, 58] : [126, 112, 98, 86, 72], IN, { want: 2, max: 3, balance: true, single: note ? 60 : 98 });
  const body = note ? fit(note.text, { font: `900 {} ${SONG}`, leading: 1.68 }, [48, 44, 40, 36, 33], IN, { want: 8, max: 40 }) : fit(summary, { font: `900 {} ${SONG}`, leading: 1.72 }, [36, 35], IN);
  const words = !note && fit(warm, { font: `900 {} ${SONG}`, leading: 1.44, gap: .04 }, summary ? [56, 51, 46] : [80, 72, 62], IN, { want: 2, max: 3, balance: true }), text = Boolean(note || summary);
  return poster({
    top: 160, bottom: 0, min: 1660,
    parts: [
      { name: 'disc', height: R * 2, draw(pen, y) {
        const x = W / 2 - 60;
        record(pen, facts, x, y + R, R, label);
        arm(pen, W - 128, y + 10, x + Math.cos(-.1) * (R - 34) + 8, y + R + Math.sin(.42) * (R - 34));
      } },
      { name: 'title', height: name.height, gap: note ? 56 : 70, draw(pen, y) { put(pen, name, PAD + 6, y + 6, BANDS[2]); put(pen, name, PAD, y, BROWN); } },
      { name: 'by', height: 104, gap: 14, draw(pen, y) {
        say(pen, speaker, PAD, y + 28, `900 {} ${SONG}`, 46, BANDS[0], { width: IN, gap: .02 });
        say(pen, [rank, ...about].filter(Boolean).join('　'), PAD, y + 84, `900 {} ${SONG}`, 31, SOFT, { width: IN });
      } },
      text && { name: 'body', height: body.height + 76, gap: 44, draw(pen, y) {
        side(pen, y + 27, 'A', note ? `${note.name} 的聽後心得　${note.date}` : '這一場在說什麼', BANDS[3]);
        put(pen, body, PAD, y + 76, BROWN, { justify: IN });
      } },
      words && { name: 'warm', height: words.height + 82, gap: 52, grow: 1, draw(pen, y) { side(pen, y + 27, summary ? 'B' : 'A', '送你一段話', BANDS[0]); put(pen, words, PAD, y + 82, BROWN); } },
      { name: 'foot', height: 292, gap: 62, grow: .5, draw(pen, y, h) {
        BANDS.forEach((color, i) => { pen.fillStyle = color; pen.fillRect(0, y + i * 12, W, 12.6); });
        pen.fillStyle = '#2c170c'; pen.fillRect(0, y + 48, W, h - 48);
        const m = y + 48 + (h - 48) / 2;
        signed(pen, { face, sharer }, { x: PAD, m, size: 132, width: IN - (link ? 232 : 0), name: `900 {} ${SONG}`, small: `900 {} ${SONG}`, ink: '#fdeccb', soft: '#d8b288', blank: [BANDS[1], BANDS[0], '#fff1d4'], big: 48 });
        pen.strokeStyle = BANDS[2]; pen.lineWidth = 4; pen.stroke(circle(PAD + 66, m, 73));
        if (link) qr(pen, link, W - PAD - 200, m - 100, 200, { dark: '#2c170c', light: '#fdf1d8', radius: 12 });
      } }
    ],
    back(pen, height, at) {
      sleeve(pen, height, W / 2 - 60, at.disc.y + R, R);
      say(pen, '繁星回聲', PAD, 92, `900 {} ${SONG}`, 48, BROWN, { gap: .12 });
      say(pen, '好聲音　慢慢聽', PAD + 262, 95, `900 {} ${SONG}`, 27, SOFT, { gap: .06 });
    },
    front(pen, height) { grain(pen, height, .1, .08); }
  });
}
export default { fonts: ['900 40px "Echo Song"'], words: 'AB面這一場在說什麼送你一段話好聲音慢慢聽', draw } satisfies CardLook;
