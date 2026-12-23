import type { HistoryEntry, Learning } from '../../../shared/listening';
import { DAY, taiwanDay, taiwanDayStart } from '../../../shared/time';
import { block, brand, font, GOLD, heightOf, loadImage, picture, sky, write, writeLine } from '../share/card/draw';
import { spent } from './learning';

/** 個人學習卡。result 是分享用的一張成果；full 把聽過的每一場列出來。 */
export type CardKind = 'result' | 'full';
const WIDTH = 1080;
const PAD = 84;
const INNER = WIDTH - PAD * 2;
const SOFT = '#b9c2e8';
/** 太長的圖手機存不了，最多列最近五十場。 */
export const FULL_LIMIT = 50;

type Pen = CanvasRenderingContext2D;
const slashes = (at: number) => at ? taiwanDay(at).replaceAll('-', '/') : '';

function panel(pen: Pen, y: number, height: number, x = PAD, width = INNER) {
  pen.fillStyle = 'rgb(255 255 255 / .09)';
  pen.strokeStyle = 'rgb(255 255 255 / .16)';
  pen.lineWidth = 2;
  pen.beginPath();
  pen.roundRect(x, y, width, height, 36);
  pen.fill();
  pen.stroke();
}

function centered(pen: Pen, text: string, x: number, y: number, size: number, color: string, weight = 700) {
  pen.textAlign = 'center';
  pen.font = font(size, weight);
  pen.fillStyle = color;
  pen.fillText(text, x, y);
  pen.textAlign = 'left';
}

function header(pen: Pen, { person, joinedOn }: Learning, face: HTMLImageElement | null) {
  brand(pen, 108);
  pen.textAlign = 'right';
  writeLine(pen, slashes(Date.now()), WIDTH - PAD, 108, 32, 300, SOFT, 500);
  pen.textAlign = 'left';
  picture(pen, face, person.name, PAD, 190, 176, 88);
  const days = joinedOn ? Math.floor((taiwanDayStart() - Date.parse(`${joinedOn}T00:00:00+08:00`)) / DAY) + 1 : 0;
  const rank = person.rank === '無' ? '' : person.rank;
  writeLine(pen, person.name, PAD + 212, 246, 64, INNER - 212, '#ffffff', 800);
  writeLine(pen, [rank, days > 0 && `加入第 ${days.toLocaleString()} 天`].filter(Boolean).join('　') || '繁星家人', PAD + 212, 316, 36, INNER - 212, GOLD, 600);
}

/** 聽完幾場是主角，旁邊是時數、連續天數與互動。 */
function numbers(pen: Pen, { summary }: Learning, y: number) {
  panel(pen, y, 300);
  pen.font = font(190, 800);
  pen.fillStyle = GOLD;
  pen.fillText(String(summary.completed), PAD + 52, y + 158);
  const width = pen.measureText(String(summary.completed)).width;
  writeLine(pen, '場', PAD + 72 + width, y + 200, 60, 80, '#ffffff', 800);
  writeLine(pen, '聽完的錄音', PAD + 56, y + 262, 32, 400, SOFT, 600);
  const x = PAD + 500;
  writeLine(pen, '總共聽了', x, y + 82, 32, 360, SOFT, 600);
  writeLine(pen, spent(summary.seconds), x, y + 146, 60, INNER - 540, '#ffffff', 800);
  writeLine(pen, summary.topCategories.length ? `最常聽 ${summary.topCategories.slice(0, 2).map(item => item.name).join('、')}` : '', x, y + 226, 32, INNER - 540, '#ffffff', 600);
  const tiles = [['連續收聽', `${summary.streak} 天`], ['寫下心得', `${summary.comments} 則`], ['分享錄音', `${summary.shares} 次`]];
  const tile = (INNER - 48) / 3;
  tiles.forEach(([label, value], i) => {
    const left = PAD + i * (tile + 24);
    panel(pen, y + 324, 168, left, tile);
    centered(pen, value, left + tile / 2, y + 388, 52, '#ffffff', 800);
    centered(pen, label, left + tile / 2, y + 448, 30, SOFT, 600);
  });
  return y + 324 + 168;
}

const rowText = (entry: HistoryEntry) => entry.completed ? `${slashes(entry.completedAt)} 聽完` : `聽了 ${spent(entry.heard)}`;

export async function drawLearningCard(learning: Learning, kind: CardKind, withComments: boolean): Promise<HTMLCanvasElement> {
  const { person, entries } = learning;
  const finished = entries.filter(entry => entry.completed).sort((a, b) => b.completedAt - a.completedAt);
  // 還沒聽完任何一場的新朋友，成果卡就放最近在聽的
  const chosen = kind === 'full' ? entries.slice(0, FULL_LIMIT) : (finished.length ? finished : entries).slice(0, 4);
  const [face, ...covers] = await Promise.all([loadImage(person.avatar), ...chosen.map(entry => loadImage(entry.thumb))]);
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d')!;
  const rows = chosen.map(entry => {
    const title = block(pen, entry.title, 38, INNER - 150, { max: kind === 'result' ? 1 : 2, leading: 1.35 });
    const comment = kind === 'full' && withComments && entry.comment ? block(pen, entry.comment, 30, INNER - 150, { weight: 500, leading: 1.55 }) : null;
    return { entry, title, comment, height: Math.max(116, heightOf(title) + 52 + (comment ? heightOf(comment) + 16 : 0)) + 36 };
  });
  const listTop = 420 + 324 + 168 + 88;
  const height = Math.max(1350, listTop + (rows.length ? 56 : 0) + rows.reduce((total, row) => total + row.height, 0) + 120);
  [canvas.width, canvas.height] = [WIDTH, height];
  pen.textBaseline = 'middle';
  sky(pen, height, PAD + 88, 278);
  header(pen, learning, face);
  numbers(pen, learning, 420);
  if (rows.length) writeLine(pen, kind === 'result' ? finished.length ? '最近聽完' : '最近在聽' : `聽過的錄音（${entries.length > FULL_LIMIT ? `最近 ${FULL_LIMIT}／` : ''}共 ${entries.length} 場）`, PAD, listTop, 38, INNER, GOLD, 800);
  let y = listTop + 56;
  rows.forEach(({ entry, title, comment, height: rowHeight }, i) => {
    picture(pen, covers[i], entry.speakers[0] || entry.title, PAD, y, 116, 26);
    const x = PAD + 150;
    write(pen, title, x, y, '#ffffff');
    const under = y + heightOf(title) + 26;
    writeLine(pen, [entry.speakers.join('、'), rowText(entry), kind === 'full' && entry.rating ? '★'.repeat(entry.rating) : ''].filter(Boolean).join('　'), x, under, 30, INNER - 150, SOFT, 500);
    if (comment) write(pen, comment, x, under + 34, '#e6e9f8', 500);
    y += rowHeight;
  });
  centered(pen, '聽講師的故事，留下你的回聲　echo.starry.phd', WIDTH / 2, height - 60, 28, SOFT, 500);
  return canvas;
}
