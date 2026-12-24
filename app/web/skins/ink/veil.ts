import { canvasOf, dice, wobble } from './paint/brush';

/**
 * 潑墨換頁：墨從手指按的地方潑出來蓋滿畫面，換好頁之後，墨又從同一個地方退開，新的一頁就在底下。
 * 畫在最上層的畫布，用完就收掉。
 */
const COVER = 300, CLEAR = 620;
type Blob = { x: number; y: number; r: number; at: number; turn: number; shape: number };
let shapes: Path2D[] = [];
/** 墨爪：邊緣有很多長短不一、往外竄的尖。fine 愈大爪子愈細愈密。 */
const outline = (seed: number, fine: number) => {
  const e = wobble(seed), path = new Path2D(), count = 90 * fine;
  for (let i = 0; i <= count; i += 1) {
    const a = i % count / count * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), claw = Math.max(0, e(i % count * .37 / 1.6 + 7)) ** 3;
    const r = .86 + .09 * e(c * 2.3 + 9) + .07 * e(s * 3.4 + 30) + .035 * e(c * 9 + s * 7 + 60) + claw * (fine > 1 ? .2 : .42);
    path.lineTo(c * r, s * r);
  }
  path.closePath();
  return path;
};

/** 墨色不是死黑：有濃有淡，有紙的紋路。 */
function texture(night: boolean) {
  const [canvas, pen] = canvasOf(320, 320), roll = dice(5);
  pen.fillStyle = night ? '#22304c' : '#2a2622'; pen.fillRect(0, 0, 320, 320);
  for (let i = 0; i < 90; i += 1) {
    const x = roll() * 320, y = roll() * 320, r = 24 + roll() * 90, light = roll() < .5;
    for (const dx of [-320, 0, 320]) for (const dy of [-320, 0, 320]) { if (x + dx + r < 0 || x + dx - r > 320 || y + dy + r < 0 || y + dy - r > 320) continue; const fade = pen.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r); const color = night ? (light ? '62,84,122' : '14,21,38') : light ? '92,86,78' : '14,12,10'; fade.addColorStop(0, `rgba(${color},.3)`); fade.addColorStop(1, `rgba(${color},0)`); pen.fillStyle = fade; pen.fillRect(x + dx - r, y + dy - r, r * 2, r * 2); }
  }
  if (night) { pen.fillStyle = '#d9bf7c'; for (let i = 0; i < 70; i += 1) { pen.globalAlpha = .25 + roll() * .6; pen.beginPath(); pen.arc(roll() * 320, roll() * 320, .4 + roll() ** 3 * 1.8, 0, 7); pen.fill(); } }
  return canvas;
}

function splash(x: number, y: number, seed: number, count: number): Blob[] {
  const roll = dice(seed), far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)), blobs: Blob[] = [{ x, y, r: far * 1.42, at: 0, turn: roll() * 6, shape: 0 }];
  const reach = (d: number) => 1 - (1 - Math.min(.99, d / far / 1.22)) ** (1 / 2.4); // 主要那片墨什麼時候會蓋到這裡
  for (let i = 0; i < count; i += 1) {
    const a = roll() * Math.PI * 2, d = far * (.12 + roll() * .9), drop = i % 3 > 0, r = far * (drop ? .012 + roll() ** 2 * .05 : .08 + roll() * .13);
    blobs.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, r, at: Math.max(0, Math.min(.8, reach(d) - (drop ? .3 : .14) - roll() * .1)), turn: roll() * 6, shape: 1 + i % 3 });
  }
  return blobs;
}
const grow = (t: number) => 1 - (1 - t) ** 2.4;

let running: { stop: () => void } | null = null;
/** middle 在墨蓋滿時執行（換頁）；一定會執行，動畫被瀏覽器暫停也一樣。 */
export function veil(x: number, y: number, night: boolean, middle: () => void) {
  running?.stop();
  if (!shapes.length) shapes = [outline(11, 5), outline(12, 1), outline(13, 1), outline(14, 1)];
  const [canvas, pen] = canvasOf(innerWidth, innerHeight); // 一點對一點就夠，墨不需要銳利
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100vw', height: '100%', margin: '0', padding: '0', border: '0', background: 'none', pointerEvents: 'none', overflow: 'hidden', zIndex: '60' });
  canvas.ariaHidden = 'true';
  document.body.append(canvas);
  const fill = pen.createPattern(texture(night), 'repeat')!, blobs = splash(x, y, Math.random() * 1e9 | 0, 72), holes = splash(x, y, Math.random() * 1e9 | 0, 44);
  let frame = 0, begin = performance.now(), swapped = false, over = false;
  const swap = () => { if (swapped) return; swapped = true; clearTimeout(late); middle(); begin = performance.now() + 60; }; // 等新的一頁排好再退開
  const stop = () => { if (over) return; over = true; swap(); cancelAnimationFrame(frame); canvas.remove(); if (running === mine) running = null; };
  const late = setTimeout(swap, COVER + 260);
  const put = (list: Blob[], t: number, grown: number, alpha: number) => { for (const { x: bx, y: by, r, at, turn, shape } of list) { const k = Math.min(1, Math.max(0, (t - at) / (1 - at))); if (!k) continue; const size = r * grow(k) * grown; pen.save(); pen.globalAlpha = alpha; pen.translate(bx, by); pen.rotate(turn); pen.scale(size, size); const path = shapes[shape]; pen.clip(path); pen.setTransform(1, 0, 0, 1, 0, 0); pen.fillRect(0, 0, innerWidth, innerHeight); pen.restore(); } };
  const draw = (now: number) => {
    if (over) return;
    frame = requestAnimationFrame(draw);
    const t = (now - begin) / (swapped ? CLEAR : COVER);
    pen.globalCompositeOperation = 'source-over'; pen.fillStyle = fill;
    if (!swapped) { pen.clearRect(0, 0, innerWidth, innerHeight); put(blobs, t, 1.035, .4); put(blobs, t, 1, 1); if (t >= 1) { pen.globalAlpha = 1; pen.fillRect(0, 0, innerWidth, innerHeight); swap(); } return; }
    if (t < 0) return;
    if (t >= 1) { stop(); return; }
    pen.globalAlpha = 1; pen.fillRect(0, 0, innerWidth, innerHeight); pen.globalCompositeOperation = 'destination-out'; pen.fillStyle = '#000';
    put(holes, t, 1.04, .45); put(holes, t, 1, 1);
  };
  const mine = running = { stop };
  frame = requestAnimationFrame(draw);
}
