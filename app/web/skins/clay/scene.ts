import { canvasOf, clamp, dice, lerp, spring, type Pen } from '../kit/art';
import { createStage, fullCanvas, type View } from '../kit/stage';
import { knead } from './clay';
import { disc, later, piece, pieceSoon, sizeOf } from './shapes';
import { lively } from '../kit/prefs';

type Prop = { shape: string; x: number; /** 站在第幾層山丘 */ on: 0 | 1 | 2; tall: number; sway?: number };
/** 每一區擺的東西；x 是畫面寬的比例，tall 是高度（px）。 */
const PLACES: Record<View['area'], { horizon: number; props: Prop[] }> = {
  home: { horizon: .5, props: [{ shape: 'tree', x: .1, on: 0, tall: 92, sway: 1 }, { shape: 'pine', x: .24, on: 0, tall: 66, sway: .6 }, { shape: 'house', x: .8, on: 0, tall: 78 }, { shape: 'tree', x: .94, on: 1, tall: 106, sway: 1 }, { shape: 'flower', x: .05, on: 2, tall: 52, sway: 2 }, { shape: 'flower', x: .955, on: 2, tall: 44, sway: 2 }] },
  track: { horizon: .3, props: [{ shape: 'rainbow', x: .5, on: 0, tall: 150 }, { shape: 'pine', x: .06, on: 1, tall: 90, sway: .6 }, { shape: 'tree', x: .93, on: 1, tall: 96, sway: 1 }, { shape: 'mushroom', x: .04, on: 2, tall: 44 }] },
  rankings: { horizon: .34, props: [{ shape: 'trophy', x: .87, on: 0, tall: 84 }, { shape: 'tree', x: .1, on: 0, tall: 80, sway: 1 }, { shape: 'flower', x: .95, on: 2, tall: 48, sway: 2 }, { shape: 'pine', x: .03, on: 1, tall: 92, sway: .6 }] },
  people: { horizon: .3, props: [{ shape: 'house', x: .84, on: 0, tall: 86 }, { shape: 'house', x: .64, on: 0, tall: 60 }, { shape: 'tree', x: .12, on: 1, tall: 92, sway: 1 }, { shape: 'flower', x: .04, on: 2, tall: 50, sway: 2 }, { shape: 'flower', x: .96, on: 2, tall: 44, sway: 2 }] },
  me: { horizon: .32, props: [{ shape: 'mushroom', x: .1, on: 1, tall: 74 }, { shape: 'mushroom', x: .19, on: 1, tall: 46 }, { shape: 'house', x: .84, on: 0, tall: 96 }, { shape: 'flower', x: .95, on: 2, tall: 50, sway: 2 }] },
  quiet: { horizon: .38, props: [{ shape: 'pine', x: .06, on: 0, tall: 84, sway: .6 }, { shape: 'pine', x: .15, on: 0, tall: 60, sway: .6 }, { shape: 'tree', x: .92, on: 1, tall: 90, sway: 1 }] }
};
const HILLS = { day: ['#8fd27d', '#abdf80', '#c4ea8e'], night: ['#2c5a68', '#2a5560', '#264d57'] };
/** 山丘的輪廓：t 是左右的位置 0–1，回傳往下多少（0–1）。 */
const RIDGE = [(t: number) => .5 + .34 * Math.sin(t * 5.6 + 2.5) + .1 * Math.sin(t * 12), (t: number) => .5 - .38 * Math.sin(t * 4.3 + .5), (t: number) => .42 + .36 * Math.cos(t * 3.5 + .5)];

/** 黏土做的小世界：雲在飄、樹在搖，捲動時遠近分開走。點哪裡，哪裡就凹一下，旁邊的東西跟著彈。 */
export const { mount, paintFor, arrive } = createStage('cl-world', box => {
  const { pen, size } = fullCanvas(box, 1.5), roll = dice(17);
  const clouds = Array.from({ length: 4 }, (_, i) => ({ x: (i + roll() * .6) / 4, y: .1 + roll() * .24, tall: 34 + roll() * 34, pace: .004 + roll() * .006, kick: 9 }));
  // 左上角是標題的位置，星星不放那裡
  const stars = Array.from({ length: 13 }, (_, i) => { const y = .12 + roll() * .8; return { x: y < .5 ? .52 + roll() * .46 : roll(), y, r: 4 + i % 4 * 1.3, turn: roll() * 7 }; });
  let hills: (HTMLCanvasElement | undefined)[] = [], flat = ['', '', ''], moved = 0, came = -9, area: View['area'] | undefined, now = 0, key = '';
  const poke = { x: 0, y: 0, at: -9 };
  const tall = [120, 104, 92];
  /** 會動的時候一個一個燒，燒好就出現；要求靜止的手機只畫一次，所以一次燒完。 */
  const clay = (shape: string) => lively() ? pieceSoon(shape, 1.5) : piece(shape, 1.5);
  const put = (target: Pen, shape: string, x: number, y: number, high: number, lean = 0, flatten = 0) => {
    const image = clay(shape), [w, h] = sizeOf(shape), k = high / h;
    if (!image) return;
    target.save(); target.translate(x, y); target.transform(1, 0, lean, 1, 0, 0); target.scale(1 + flatten * .5, 1 - flatten);
    target.drawImage(image, -w * k / 2, -high, w * k, high); target.restore();
  };
  return {
    set({ w, h, dark, area: next }) {
      size(w, h);
      if (area !== next) { area = next; came = now; }
      box.classList.toggle('cl-night', dark);
      const want = `${w}${dark}`;
      if (want === key) return;
      key = want; flat = HILLS[dark ? 'night' : 'day'];
      const wide = Math.min(w + 60, 1100);
      hills = [];
      // 底邊畫到畫布外面，下半截才不會有邊；最下面用同一個顏色接下去
      RIDGE.forEach((ridge, i) => { const bake = () => {
        if (want !== key) return;
        const hill = knead(wide, tall[i] + 60, p => { p.fillStyle = flat[i]; p.beginPath(); p.moveTo(-40, 400); for (let x = -40; x <= wide + 40; x += 12) p.lineTo(x, 8 + ridge(x / wide) * (tall[i] - 20)); p.lineTo(wide + 40, 400); p.fill(); }, { round: 13, rough: 1.1, deep: .8, scale: 1, seed: i + 2 });
        const [canvas, p] = canvasOf(hill.width, tall[i] + 34), fade = p.createLinearGradient(0, tall[i] - 6, 0, tall[i] + 30);
        p.drawImage(hill, 0, 0); fade.addColorStop(0, `${flat[i]}00`); fade.addColorStop(1, flat[i]); p.fillStyle = fade; p.fillRect(0, tall[i] - 6, hill.width, 60);
        hills[i] = canvas;
      }; if (lively()) later(bake); else bake(); });
    },
    touch(x, y) { poke.x = x; poke.y = y; poke.at = now; for (const cloud of clouds) if (Math.abs(cloud.x * innerWidth - x) < 90 && Math.abs(cloud.y * innerHeight - y) < 70) cloud.kick = 0; },
    draw({ w, h, dark, area: here, x, y, scroll, playing }, time, step) {
      now = time;
      const { horizon, props } = PLACES[here], grow = spring(clamp((time - came) / 1.1)), roomy = clamp(w / 620, 1, 1.7);
      moved = step ? lerp(moved, scroll, Math.min(1, step * 9)) : scroll;
      pen.clearRect(0, 0, w, h);
      const small = dark && clay('star'), sun = clay(dark ? 'moon' : 'sun');
      if (small) for (const star of stars) { const k = star.r * (1 + .22 * Math.sin(time * 1.3 + star.turn)); pen.globalAlpha = .4 + .3 * Math.sin(time * .9 + star.turn); pen.drawImage(small, star.x * w - k, star.y * h * horizon - k - moved * 26, k * 2, k * 2); }
      pen.globalAlpha = 1;
      const ox = w * .8 + x * 8, oy = Math.max(74, h * .1) - moved * 46 + y * 6, os = 64 * roomy;
      pen.save(); pen.translate(ox, oy); pen.rotate(dark ? Math.sin(time * .3) * .1 : time * .08); if (sun) pen.drawImage(sun, -os / 2, -os / 2, os, os); pen.restore();
      for (const cloud of clouds) {
        cloud.x += cloud.pace * step * (playing ? 1.6 : 1); if (cloud.x > 1.25) cloud.x = -.3;
        cloud.kick += step * 2; const puff = cloud.kick < 1 ? Math.sin(cloud.kick * 9) * (1 - cloud.kick) * .3 : 0, k = cloud.tall * roomy;
        pen.globalAlpha = dark ? .5 : .96;
        put(pen, 'cloud', cloud.x * w + x * cloud.tall * .2, cloud.y * h + k + Math.sin(time * .5 + cloud.x * 9) * 5 - moved * cloud.tall * 1.2, k, 0, puff);
      }
      pen.globalAlpha = 1;
      pen.globalAlpha = dark ? .38 : 1; // 晚上淡一點，標題捲過去才看得清楚
      if (here === 'rankings' || here === 'home') put(pen, 'balloon', w * (here === 'home' ? .1 : .5) + Math.sin(time * .22) * w * .05, h * .28 + Math.sin(time * .6) * 9 - moved * 90, 92 * roomy, Math.sin(time * .8) * .04);
      pen.globalAlpha = 1;
      const base = Math.max(h * .16, h * horizon - moved * h * .2), beat = playing ? Math.abs(Math.sin(time * 3.6)) * .05 : 0;
      for (let i = 0; i < 3; i += 1) {
        const top = base + i * 58 * roomy + (1 - grow) * 60 * (i + 1) * .5 - moved * i * 22, high = tall[i] * roomy, shift = x * (i + 1) * -5;
        for (const prop of props) if (prop.on === i) {
          const px = prop.x * w + shift, py = top + (8 + RIDGE[i](clamp((prop.x * w + 30) / (w + 60))) * (tall[i] - 20)) * roomy + 12, far = Math.hypot(px - poke.x, py - prop.tall / 2 - poke.y), since = time - poke.at, jolt = since < 1.4 && far < 150 ? Math.sin(since * 15) * Math.exp(-since * 3.4) * (1 - far / 150) : 0;
          put(pen, prop.shape, px, py, prop.tall * roomy * Math.max(.05, grow), Math.sin(time * 1.1 + prop.x * 9) * .03 * (prop.sway || 0) + jolt * .3, jolt * .12 + beat);
        }
        const hill = hills[i];
        if (hill) pen.drawImage(hill, -30 + shift, top, w + 60, high + 34 * roomy);
        pen.fillStyle = flat[i]; pen.fillRect(0, top + high + 34 * roomy - 1, w, h);
      }
      // 手指按出來的凹洞，慢慢彈回來
      const since = time - poke.at;
      if (since < .9) { const deep = Math.exp(-since * 4.5) * Math.cos(since * 14) * .5 + .5 * (1 - since / .9), r = 26; pen.globalAlpha = clamp(deep) * .3; disc(pen, poke.x, poke.y, r, '#4a1a4a'); pen.globalAlpha = clamp(deep) * .55; pen.strokeStyle = '#fff'; pen.lineWidth = 4; pen.beginPath(); pen.arc(poke.x, poke.y, r + 1, .5, 2.4); pen.stroke(); pen.globalAlpha = 1; }
    }
  };
});
