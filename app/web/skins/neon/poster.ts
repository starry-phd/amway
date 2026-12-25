import { circle, column, fade, fit, glow, grain, line, picture, poster, put, qr, round, say, shade, signed, sparkle, W, type CardFacts, type CardLook, type Words } from '../../features/share/card/poster';
import { alpha, dice, mix, starPath, type Pen } from '../kit/art';
import { lanternPath, NEON } from './art';

/** 霓虹夜市的圖卡：下過雨的夜晚，燈籠一整排，兩側立招牌，照片和標題都是點亮的霓虹燈管。 */
const ROUND = '"Echo Round","jf-openhuninn-2.0","PingFang TC","Microsoft JhengHei",sans-serif';
const PAD = 92, IN = W - PAD * 2, PALE = '#e9dcff';

/** 一根燈管：外圈光暈、有顏色的管子、中間發白的燈絲。 */
function tube(pen: Pen, path: Path2D, color: string, width: number, power = 1) {
  pen.save(); pen.lineCap = pen.lineJoin = 'round';
  shade(pen, color, 70 * power, 0, () => { pen.strokeStyle = alpha(color, .75); pen.lineWidth = width * 1.1; pen.stroke(path); });
  shade(pen, color, 22 * power, 0, () => { pen.strokeStyle = color; pen.lineWidth = width; pen.stroke(path); });
  pen.strokeStyle = mix(color, '#ffffff', .82); pen.lineWidth = width * .42; pen.stroke(path);
  pen.restore();
}
/** 發光的字：兩層光暈，字本身接近白色。 */
function lit(pen: Pen, words: Words, x: number, y: number, color: string, power = 1) {
  for (const [blur, a] of [[84, .85], [34, .9], [12, 1]] as const) shade(pen, alpha(color, a), blur * power, 0, () => put(pen, words, x, y, color, { align: 'center' }));
  put(pen, words, x, y, fade(pen, [0, y], [0, y + words.height], [0, '#ffffff'], [1, mix(color, '#ffffff', .78)]), { align: 'center' });
}
function lantern(pen: Pen, x: number, y: number, size: number, text: string) {
  pen.save(); pen.globalCompositeOperation = 'screen'; glow(pen, x, y + 26 * size, 92 * size, '#ff5a2e', .6); pen.restore();
  pen.save(); pen.translate(x, y); pen.scale(size, size);
  const paper = pen.createRadialGradient(0, 26, 2, 0, 25, 27); paper.addColorStop(0, '#ffe9a0'); paper.addColorStop(.45, '#ff7440'); paper.addColorStop(1, '#c81820');
  line(pen, '#6b46b8', 1.6, [0, -4], [0, 8]); pen.fillStyle = paper; pen.fill(new Path2D(lanternPath.body));
  pen.strokeStyle = 'rgb(141 15 22 / .45)'; pen.lineWidth = 1; pen.stroke(new Path2D(lanternPath.ribs));
  pen.fillStyle = '#ffcf5a'; pen.fillRect(-9, 6, 18, 4); pen.fillRect(-9, 40, 18, 4); for (const [a, b] of [[-4, 55], [0, 59], [4, 55]]) line(pen, '#ffcf5a', 1.5, [a, 44], [a, b]);
  pen.font = `400 17px ${ROUND}`; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillStyle = '#7c0d12'; pen.fillText(text, 0, 26);
  pen.restore();
}
/** 樓房剪影，窗戶亮著。 */
function city(pen: Pen, floor: number, brand: string) {
  const roll = dice(17), panes = ['#ffd76a', '#ff7ac8', '#67e8ff', mix(brand, '#ffffff', .4)];
  for (const [tall, color, light] of [[760, '#2a0f58', .24], [520, '#1b0840', .42]] as const) for (let x = -20; x < W;) {
    const w = 74 + roll() * 96, middle = Math.abs(x + w / 2 - W / 2) / (W / 2), h = tall * (.4 + .6 * middle ** 1.2) * (.72 + roll() * .34), y = floor - h;
    pen.fillStyle = fade(pen, [0, y], [0, floor], [0, color], [.65, alpha(color, .75)], [1, alpha(color, 0)]); pen.fillRect(x, y, w, h);
    if (roll() < .4) pen.fillRect(x + w * .4, y - 40, 4, 40);
    for (let row = y + 20; row < floor - 60; row += 30) for (let col = x + 12; col < x + w - 16; col += 22) if (roll() < .3) { pen.fillStyle = alpha(panes[Math.floor(roll() * 4)], light * (.4 + roll() * .9) * Math.min(1, (floor - row) / 300)); pen.fillRect(col, row, 10, 14); }
    x += w + 3;
  }
}
/** 立招牌。 */
function sign(pen: Pen, x: number, y: number, text: string, color: string, inner: string) {
  const w = 92, h = [...text].length * 70 + 44;
  line(pen, '#4b2a86', 6, [x < W / 2 ? -10 : W + 10, y + 34], [x, y + 34]); line(pen, '#4b2a86', 6, [x < W / 2 ? -10 : W + 10, y + h - 34], [x, y + h - 34]);
  const shape = round(x - w / 2, y, w, h, 20);
  pen.fillStyle = '#12052c'; pen.fill(shape); tube(pen, shape, color, 6);
  for (const [blur, paint] of [[30, inner], [10, inner], [0, mix(inner, '#ffffff', .75)]] as const) shade(pen, inner, blur, 0, () => column(pen, text, x + 27, y + 24, `400 {} ${ROUND}`, 54, paint, { gap: .3 }));
}

function draw(facts: CardFacts) {
  const { title, speaker, rank, about, summary, line: warm, note, sharer, photo, face, link, brand } = facts, size = note ? 330 : 452;
  const name = fit(title, { font: `400 {} ${ROUND}`, leading: 1.28, gap: .03 }, note ? [72, 64, 56] : [126, 110, 96, 84, 70], IN + 20, { want: 2, max: 3, balance: true, single: note ? 56 : 96 });
  const body = note ? fit(note.text, { font: `400 {} ${ROUND}`, leading: 1.7 }, [48, 44, 40, 36, 33], IN - 80, { want: 8, max: 40 }) : fit(summary, { font: `400 {} ${ROUND}`, leading: 1.72 }, [36, 35], IN - 80);
  const words = !note && fit(warm, { font: `400 {} ${ROUND}`, leading: 1.5, gap: .05 }, summary ? [54, 49, 44] : [76, 68, 60], IN, { want: 2, max: 3, balance: true }), text = Boolean(note || summary);
  return poster({
    top: 226, bottom: 84, min: 1660,
    parts: [
      { name: 'photo', height: size, draw(pen, y) {
        const x = (W - size) / 2, out = 34;
        shade(pen, 'rgb(0 0 0 / .6)', 50, 20, () => { pen.fillStyle = '#12052c'; pen.fill(round(x - out, y - out, size + out * 2, size + out * 2, 96)); });
        tube(pen, round(x - out, y - out, size + out * 2, size + out * 2, 96), NEON.pink, 9, 1.2);
        picture(pen, photo, speaker, round(x, y, size, size, 66), [x, y, size, size], ['#ff4fae', '#3a1180', '#ffffff'], `400 {} ${ROUND}`);
        tube(pen, round(x - 8, y - 8, size + 16, size + 16, 73), NEON.cyan, 6);
        tube(pen, starPath(x + size + 22, y - 16, 44, .5), NEON.gold, 7);
        tube(pen, starPath(x - 26, y + size + 4, 27, .5), NEON.green, 5);
      } },
      { name: 'title', height: name.height, gap: 78, grow: .4, draw(pen, y) { lit(pen, name, W / 2, y, NEON.pink); } },
      { name: 'by', height: 104, gap: 18, draw(pen, y) {
        say(pen, speaker, W / 2, y + 28, `400 {} ${ROUND}`, 46, '#ffe27a', { width: IN, align: 'center' });
        say(pen, [rank, ...about].filter(Boolean).join('　'), W / 2, y + 86, `400 {} ${ROUND}`, 31, PALE, { width: IN, align: 'center' });
      } },
      text && { name: 'panel', height: body.height + (note ? 184 : 92), gap: 48, draw(pen, y, h) {
        const shape = round(PAD - 14, y, IN + 28, h, 34);
        pen.fillStyle = 'rgb(16 5 42 / .84)'; pen.fill(shape); tube(pen, shape, NEON.cyan, 5, .8);
        put(pen, body, PAD + 40, y + 46, '#f7f1ff', { justify: IN - 80 });
        if (note) { say(pen, `${note.name} 的聽後心得`, PAD + 40, y + h - 72, `400 {} ${ROUND}`, 34, '#ffe27a', { width: 560 }); say(pen, note.date, W - PAD - 40, y + h - 72, `400 {} ${ROUND}`, 29, PALE, { align: 'right' }); }
      } },
      words && { name: 'warm', height: words.height, gap: text ? 70 : 84, grow: 1, draw(pen, y) { lit(pen, words, W / 2, y, '#ffb52e', .7); } },
      { name: 'foot', height: 236, gap: 78, grow: .8, draw(pen, y, h) {
        // 燈箱：自己會亮，字是深色的，最好讀
        const shape = round(64, y, W - 128, h, 40), m = y + h / 2;
        shade(pen, 'rgb(255 190 90 / .9)', 80, 0, () => { pen.fillStyle = '#ffe9b0'; pen.fill(shape); });
        const light = pen.createRadialGradient(W / 2, m, 40, W / 2, m, 560); light.addColorStop(0, '#fffdf2'); light.addColorStop(.6, '#fff0c4'); light.addColorStop(1, '#ffd98c'); pen.fillStyle = light; pen.fill(shape);
        pen.strokeStyle = '#3a1470'; pen.lineWidth = 10; pen.stroke(shape); pen.strokeStyle = 'rgb(255 255 255 / .85)'; pen.lineWidth = 2; pen.stroke(round(74, y + 10, W - 148, h - 20, 31));
        signed(pen, { face, sharer }, { x: 108, m, size: 130, width: W - 216 - (link ? 226 : 0), name: `400 {} ${ROUND}`, small: `400 {} ${ROUND}`, ink: '#2b0d58', soft: '#6b4797', blank: ['#ff4fae', '#7a2be0', '#ffffff'], big: 50 });
        if (link) qr(pen, link, W - 64 - 22 - 192, m - 96, 192, { dark: '#24094d', radius: 22 });
      } }
    ],
    back(pen, height, at) {
      const floor = at.title.y + 60, ground = at.foot.y + 60;
      pen.fillStyle = fade(pen, [0, 0], [0, height], [0, '#0f0328'], [.3, '#2c0b58'], [.5, '#3a0f62'], [.8, '#1c0740'], [1, '#0c0222']); pen.fillRect(0, 0, W, height);
      pen.save(); pen.globalCompositeOperation = 'screen';
      for (const [x, y, r, color, a] of [[W / 2, at.photo.y + size / 2, 640, '#ff3f9e', .42], [60, floor, 520, '#29a8ff', .3], [W - 40, floor + 80, 560, '#b04bff', .38], [W / 2, ground, 700, '#ff6a3c', .24]] as const) glow(pen, x, y, r, color, a);
      pen.restore();
      city(pen, floor, brand);
      // 濕掉的地面：燈光往下拉長的倒影
      const roll = dice(33);
      pen.save(); pen.globalCompositeOperation = 'screen';
      for (let i = 0; i < 70; i += 1) { const x = roll() * W, w = 5 + roll() * 30, y = ground + roll() * 90, h = 60 + roll() * (height - ground), color = Object.values(NEON)[i % 5]; pen.fillStyle = fade(pen, [0, y], [0, y + h], [0, alpha(color, 0)], [.3, alpha(color, .05 + roll() * .16)], [1, alpha(color, 0)]); pen.fillRect(x, y, w, h); }
      pen.restore();
      // 兩串燈籠
      const hang = (x: number) => 26 + Math.sin(x / W * Math.PI) * 64;
      pen.strokeStyle = '#6b46b8'; pen.lineWidth = 4; pen.beginPath(); for (let x = -10; x <= W + 10; x += 10) pen.lineTo(x, hang(x)); pen.stroke();
      [...'繁星回聲'].forEach((char, i) => { const x = W * (.17 + i * .22); lantern(pen, x, hang(x), 1.72, char); });
      for (let x = 40; x < W; x += 59.4) if (Math.abs((x / W - .17) / .22 - Math.round((x / W - .17) / .22)) > .16) { pen.save(); pen.globalCompositeOperation = 'screen'; glow(pen, x, hang(x) + 9, 26, '#ffd76a', .8); pen.restore(); pen.fillStyle = '#fff6d0'; pen.fill(circle(x, hang(x) + 9, 6)); }
      if (!note) { sign(pen, 122, at.photo.y + 60, '用心聽', NEON.violet, NEON.green); sign(pen, W - 122, at.photo.y + 130, '好故事', NEON.gold, NEON.cyan); }
      sparkle(pen, 90, at.photo.y + size - 10, 15, '#ffffff'); sparkle(pen, W - 100, at.photo.y + 62, 18, '#ffffff');
    },
    front(pen, height) { grain(pen, height, .09, .05); }
  });
}
export default { fonts: ['400 40px "Echo Round"'], words: '用心聽好故事', draw } satisfies CardLook;
