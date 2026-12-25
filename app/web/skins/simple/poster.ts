import { fade, fit, line, picture, poster, put, qr, say, signed, W, type CardFacts, type CardLook } from '../../features/share/card/poster';

/** 至尊簡約的圖卡：像一本好雜誌的內頁。大照片、很重的標題、大量留白，只用一個顏色。 */
const SANS = '"PingFang TC","Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",system-ui,sans-serif';
const PAD = 88, IN = W - PAD * 2, INK = '#111111', GRAY = '#6b6b6b', RULE = '#dedede';

/** 第一個字放大成三行高，像雜誌的內文。前三行要讓出位置。 */
const CAP = 3, CAP_ROOM = 178, TEXT = { font: `400 {} ${SANS}`, leading: 1.76 };
function dropped(text: string) {
  const [first = '', ...rest] = [...text], beside = fit(rest.join(''), TEXT, [35], IN - CAP_ROOM), used = beside.lines.slice(0, CAP).join('').length;
  const under = beside.lines.length > CAP ? fit(rest.join('').slice(used), TEXT, [35], IN) : null, head = { ...beside, lines: beside.lines.slice(0, CAP) };
  return { ...beside, first, head, under, height: beside.step * (Math.max(CAP, head.lines.length) + (under?.lines.length || 0)) };
}

function draw({ title, speaker, rank, about, summary, line: warm, note, sharer, photo, face, link, brand }: CardFacts) {
  const tall = note ? 620 : summary ? 760 : 900;
  const name = fit(title, { font: `900 {} ${SANS}`, leading: 1.14, gap: -.01 }, note ? [92, 80, 68] : [146, 128, 112, 96, 82], IN, { want: 2, max: 3, balance: true, single: note ? 68 : 112 });
  const body = note ? fit(note.text, { font: `600 {} ${SANS}`, leading: 1.66 }, [50, 46, 42, 38, 34], IN, { want: 8, max: 40 }) : null, essay = !note && summary ? dropped(summary) : null;
  const words = !note && fit(warm, { font: `700 {} ${SANS}`, leading: 1.44, gap: .01 }, summary ? [54, 50, 46] : [84, 74, 66], IN - 56, { want: 2, max: 3, balance: true });
  return poster({
    top: 0, bottom: 76, min: 1620,
    parts: [
      { name: 'photo', height: tall, draw(pen, y, h) {
        picture(pen, photo, speaker, (() => { const all = new Path2D(); all.rect(0, y, W, h); return all; })(), [0, y, W, h], ['#e9e9e9', '#d4d4d4', '#9a9a9a']);
        pen.fillStyle = fade(pen, [0, 0], [0, 190], [0, 'rgb(0 0 0 / .5)'], [1, 'rgb(0 0 0 / 0)']); pen.fillRect(0, 0, W, 190);
        say(pen, '繁星回聲', PAD, 74, `800 {} ${SANS}`, 38, '#ffffff', { gap: .08 });
        say(pen, about.join('　'), W - PAD, 74, `600 {} ${SANS}`, 30, '#ffffff', { align: 'right', width: 560 });
      } },
      { name: 'title', height: name.height, gap: 66, draw(pen, y) { put(pen, name, PAD - 4, y, INK); } },
      { name: 'by', height: 50, gap: 22, draw(pen, y) {
        const wide = say(pen, speaker, PAD, y + 25, `700 {} ${SANS}`, 40, brand, { width: rank ? 560 : IN });
        say(pen, rank, PAD + wide + 26, y + 26, `500 {} ${SANS}`, 32, GRAY, { width: IN - wide - 26 });
      } },
      note && body && { name: 'body', height: body.height + 90, gap: 54, draw(pen, y) {
        put(pen, body, PAD, y, INK, { justify: IN }); say(pen, `${note.name} 的聽後心得`, PAD, y + body.height + 62, `600 {} ${SANS}`, 32, GRAY, { width: 640 }); say(pen, note.date, W - PAD, y + body.height + 62, `500 {} ${SANS}`, 30, GRAY, { align: 'right' });
      } },
      essay && { name: 'body', height: essay.height + 40, gap: 54, draw(pen, y) {
        line(pen, RULE, 2, [PAD, y + 4], [W - PAD, y + 4]);
        const { first, head, under, step } = essay;
        put(pen, fit(first, { font: `900 {} ${SANS}`, leading: 1 }, [160], 400), PAD - 8, y + 40 + (step * CAP - 160) / 2, brand);
        // 前三行後面還有字的話，三行都要對齊
        put(pen, under ? { ...head, lines: [...head.lines, ''] } : head, PAD + CAP_ROOM, y + 40, '#2b2b2b', { justify: IN - CAP_ROOM });
        if (under) put(pen, under, PAD, y + 40 + step * CAP, '#2b2b2b', { justify: IN });
      } },
      words && { name: 'warm', height: words.height + 34, gap: summary ? 78 : 70, grow: 1, draw(pen, y, h) {
        pen.fillStyle = brand; pen.fillRect(PAD, y, 12, h);
        put(pen, words, PAD + 48, y + 17, INK);
      } },
      { name: 'foot', height: 208, gap: 76, grow: .5, draw(pen, y) {
        line(pen, INK, 4, [PAD, y - 6], [W - PAD, y - 6]);
        signed(pen, { face, sharer }, { x: PAD, m: y + 118, size: 116, width: IN - (link ? 230 : 0), name: `800 {} ${SANS}`, small: `500 {} ${SANS}`, ink: INK, soft: GRAY, blank: [brand, brand, '#ffffff'] });
        if (link) qr(pen, link, W - PAD - 172, y + 32, 190, { dark: INK, radius: 0 });
      } }
    ],
    back(pen, height) { pen.fillStyle = '#ffffff'; pen.fillRect(0, 0, W, height); }
  });
}
export default { fonts: [], draw } satisfies CardLook;
