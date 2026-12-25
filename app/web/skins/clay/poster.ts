import { circle, fade, fit, glow, picture, poster, put, qr, say, shade, signed, W, type CardFacts, type CardLook, type Words } from '../../features/share/card/poster';
import type { Pen } from '../kit/art';
import { stack, type Layer } from './clay';
import { bar, CLAY, piece, rope } from './shapes';

/** 黏土樂園的圖卡：手捏的彩虹、雲、山坡和小花，講師戴著耳機站在中間，標題的每一個字都是黏土。 */
const ROUND = '"Echo Round","jf-openhuninn-2.0","PingFang TC","Microsoft JhengHei",sans-serif';
const PAD = 100, IN = W - PAD * 2, PLUM = '#4a2a45', SOFT = '#80567a';

/** 一塊捏好的東西，直接貼到圖上；(x, y) 是中心。 */
const place = (pen: Pen, name: string, x: number, y: number, scale: number, turn = 0) => { const image = piece(name, scale); pen.save(); pen.translate(x, y); pen.rotate(turn); shade(pen, 'rgb(74 26 74 / .32)', 22, 14, () => pen.drawImage(image, -image.width / 2, -image.height / 2)); pen.restore(); };
/** 一大塊黏土板。 */
function board(pen: Pen, x: number, y: number, w: number, h: number, color: string, r = 58) {
  const image = stack(w, h, [{ draw: brush => bar(brush, 3, 3, w - 6, h - 6, r, color), round: 24, rough: .9, drop: 0 }], 1);
  shade(pen, 'rgb(74 26 74 / .36)', 38, 22, () => pen.drawImage(image, x, y));
}
/** 黏土字：先捏一層奶油色的底，再把字捏上去。 */
function letters(pen: Pen, words: Words, x: number, y: number, color: string) {
  const edge = words.size * .2, w = Math.ceil(words.width + edge * 4), h = Math.ceil(words.height + edge * 3), back = (brush: Pen) => { brush.lineJoin = 'round'; brush.lineCap = 'round'; brush.strokeStyle = CLAY.cream; brush.lineWidth = edge * 1.8; };
  const type = (each?: (brush: Pen) => (char: string, a: number, b: number) => void) => (brush: Pen) => put(brush, words, w / 2, edge * 1.5, color, { align: 'center', each: each?.(brush) });
  const layers: Layer[] = [
    { draw: type(brush => (char, a, b) => { back(brush); brush.strokeText(char, a, b); }), round: 11, rough: .7, drop: 0 },
    { draw: type(brush => (char, a, b) => { brush.strokeStyle = color; brush.lineWidth = words.size * .045; brush.lineJoin = 'round'; brush.strokeText(char, a, b); brush.fillText(char, a, b); }), round: 6, rough: .3, drop: .4 }
  ];
  const image = stack(w, h, layers, 1);
  shade(pen, 'rgb(74 26 74 / .38)', 24, 14, () => pen.drawImage(image, x - w / 2, y - edge * 1.5));
}

function draw(facts: CardFacts) {
  const { title, speaker, rank, about, summary, line: warm, note, sharer, photo, face, link, brand } = facts, R = note ? 168 : 208;
  const name = fit(title, { font: `400 {} ${ROUND}`, leading: 1.3, gap: .06 }, note ? [72, 64, 54] : [122, 108, 94, 82, 68], IN + 20, { want: 2, max: 3, balance: true, single: note ? 54 : 94 });
  const body = note ? fit(note.text, { font: `400 {} ${ROUND}`, leading: 1.68 }, [48, 44, 40, 36, 33], IN - 40, { want: 8, max: 40 }) : fit(summary, { font: `400 {} ${ROUND}`, leading: 1.7 }, [36, 35], IN - 40);
  const words = !note && fit(warm, { font: `400 {} ${ROUND}`, leading: 1.46, gap: .04 }, summary ? [54, 49, 44] : [74, 66, 58], IN - 50, { want: 2, max: 3, balance: true }), text = Boolean(note || summary);
  return poster({
    top: 78, bottom: 74, min: 1680,
    parts: [
      { name: 'head', height: 60, draw(pen, y) { place(pen, 'star', PAD - 4, y + 28, 1.5); say(pen, '繁星回聲', PAD + 52, y + 30, `400 {} ${ROUND}`, 44, PLUM, { gap: .06 }); } },
      { name: 'photo', height: R * 2, gap: note ? 72 : 96, draw(pen, y) {
        const x = W / 2, m = y + R, k = R * 2 / 92, size = R * 2 + 66;
        const ring = stack(size, size, [{ draw: brush => { brush.fillStyle = CLAY.white; const hole = circle(size / 2, size / 2, size / 2 - 4); hole.addPath(circle(size / 2, size / 2, R - 4)); brush.fill(hole, 'evenodd'); }, round: 16, rough: .7, drop: 0 }], 1);
        shade(pen, 'rgb(74 26 74 / .4)', 44, 26, () => { pen.fillStyle = CLAY.white; pen.fill(circle(x, m, R + 28)); });
        picture(pen, photo, speaker, circle(x, m, R), [x - R, y, R * 2, R * 2], ['#ffb45e', '#f2606a', '#fffdf9'], `400 {} ${ROUND}`);
        pen.drawImage(ring, x - size / 2, m - size / 2);
        // 耳機戴在白框外面，不會蓋到臉
        const phones = stack(200, 200, [
          { draw: brush => rope(brush, 'M47 104C42 26 158 26 153 104', 11, brand), round: 6, rough: .3, drop: 0 },
          { draw: brush => { bar(brush, 32, 86, 24, 48, 12, brand); bar(brush, 144, 86, 24, 48, 12, brand); }, round: 9, rough: .35, drop: .4 }
        ], k * 1.14);
        shade(pen, 'rgb(74 26 74 / .4)', 26, 18, () => pen.drawImage(phones, x - phones.width / 2, m - phones.height * .53));
      } },
      { name: 'title', height: name.height, gap: 84, grow: .4, draw(pen, y) { letters(pen, name, W / 2, y, brand); } },
      { name: 'by', height: 104, gap: 24, draw(pen, y) {
        say(pen, speaker, W / 2, y + 28, `400 {} ${ROUND}`, 46, PLUM, { width: IN, align: 'center' });
        say(pen, [rank, ...about].filter(Boolean).join('　'), W / 2, y + 86, `400 {} ${ROUND}`, 31, SOFT, { width: IN, align: 'center' });
      } },
      text && { name: 'panel', height: body.height + (note ? 186 : 104), gap: 40, draw(pen, y, h) {
        board(pen, PAD - 36, y, IN + 72, h, CLAY.white);
        put(pen, body, PAD + 20, y + 52, PLUM, { justify: IN - 40 });
        if (note) { say(pen, `${note.name} 的聽後心得`, PAD + 20, y + h - 76, `400 {} ${ROUND}`, 34, brand, { width: 560 }); say(pen, note.date, W - PAD - 20, y + h - 76, `400 {} ${ROUND}`, 29, SOFT, { align: 'right' }); }
      } },
      words && { name: 'warm', height: words.height, gap: text ? 74 : 84, grow: 1, draw(pen, y) { put(pen, words, W / 2, y, PLUM, { align: 'center' }); } },
      { name: 'foot', height: 236, gap: 216, grow: .7, draw(pen, y, h) {
        board(pen, 58, y, W - 116, h, CLAY.yellow, 66);
        const m = y + h / 2;
        shade(pen, 'rgb(120 70 0 / .4)', 12, 6, () => { pen.fillStyle = CLAY.white; pen.fill(circle(100 + 64, m, 72)); });
        signed(pen, { face, sharer }, { x: 100, m, size: 128, width: W - 200 - (link ? 222 : 0), name: `400 {} ${ROUND}`, small: `400 {} ${ROUND}`, ink: PLUM, soft: '#7a4f1c', blank: [CLAY.red, CLAY.purple, '#ffffff'], big: 50 });
        if (link) shade(pen, 'rgb(120 70 0 / .4)', 14, 8, () => qr(pen, link, W - 58 - 30 - 184, m - 92, 184, { dark: PLUM, light: '#fffdf9', radius: 30 }));
      } }
    ],
    back(pen, height, at) {
      const m = at.photo.y + R, land = at.foot.y - 96;
      pen.fillStyle = fade(pen, [0, 0], [0, height], [0, '#7fd0fb'], [.4, '#b9e8ff'], [.68, '#fdeedd'], [.84, '#ffdcc8'], [1, '#ffd0c0']); pen.fillRect(0, 0, W, height);
      glow(pen, W - 150, 150, 420, '#fff3b8', .8);
      place(pen, 'sun', W - 132, 142, 1.75);
      const arc = piece('rainbow', note ? 2.5 : 3.05); shade(pen, 'rgb(74 26 74 / .25)', 26, 14, () => pen.drawImage(arc, W / 2 - arc.width / 2, m - arc.height + R * .8));
      for (const [x, y, s] of [[116, m + R * .74, 1.85], [W - 118, m + R * .82, 1.7], [92, m - R * 1.02, 1.05], [W - 86, m - R * .5, .95]]) place(pen, 'cloud', x, y, s);
      if (!note) place(pen, 'balloon', 128, m - R * .1, 1.15, -.06);
      // 山坡是一整條黏土，花草站在上面
      const deep = Math.ceil(height - land + 90), ground = stack(W + 80, deep, [
        { draw: brush => { brush.fillStyle = '#8fd069'; brush.beginPath(); brush.moveTo(-20, deep + 40); brush.lineTo(-20, 130); brush.bezierCurveTo(220, 20, 420, 150, 640, 90); brush.bezierCurveTo(820, 40, 980, 40, W + 100, 130); brush.lineTo(W + 100, deep + 40); brush.fill(); }, round: 20, rough: 1.1, drop: 0 },
        { draw: brush => { brush.fillStyle = '#b4e487'; brush.beginPath(); brush.moveTo(-20, deep + 40); brush.lineTo(-20, 200); brush.bezierCurveTo(180, 250, 420, 130, 640, 190); brush.bezierCurveTo(860, 240, 1000, 160, W + 100, 200); brush.lineTo(W + 100, deep + 40); brush.fill(); }, round: 20, rough: 1.1, drop: .3 }
      ], 1);
      shade(pen, 'rgb(74 26 74 / .25)', 30, -6, () => pen.drawImage(ground, -40, land - 70));
      for (const [shape, x, y, s, turn] of [['house', 226, -40, 1.12, 0], ['pine', 82, -34, 1.05, 0], ['tree', 372, -14, .92, 0], ['mushroom', 700, 30, .8, .05], ['flower', 520, 44, .72, -.08], ['flower', 604, 34, .62, .08], ['pine', 858, -44, .95, 0], ['tree', 986, -30, 1.1, 0]] as const) place(pen, shape, x, land + y, s, turn);
    }
  });
}
export default { fonts: ['400 40px "Echo Round"'], draw } satisfies CardLook;
