import { alpha, clamp, dice, lerp, mix, sprite, starPoints, type Pen } from '../kit/art';
import { createStage, fullCanvas, type View } from '../kit/stage';
import { lanternPath, NEON } from './art';

/** 換頁就像沿著夜市往前走：每一區在街上的不同位置。 */
const PLACES: Record<View['area'], number> = { home: 0, track: 260, rankings: 560, people: 900, me: 1240, quiet: 1500 };
const COLORS = Object.values(NEON), STREET = 1200;

const tube = (pen: Pen, line: Path2D, color: string, w: number, lit: boolean) => {
  pen.lineCap = pen.lineJoin = 'round';
  if (lit) for (const [k, a] of [[5, .1], [2.8, .2]] as const) { pen.globalAlpha = a; pen.strokeStyle = color; pen.lineWidth = w * k; pen.stroke(line); }
  pen.globalAlpha = 1; pen.strokeStyle = color; pen.lineWidth = w; pen.stroke(line);
  if (lit) { pen.strokeStyle = 'rgba(255,255,255,.85)'; pen.lineWidth = w * .38; pen.stroke(line); }
};
/** 直立招牌裡的圖：星星、音符、珍奶、麥克風、箭頭。 */
const GLYPHS = [
  () => { const line = new Path2D(); starPoints(0, 0, 13, .5).forEach(([x, y], i) => i ? line.lineTo(x, y) : line.moveTo(x, y)); line.closePath(); return line; },
  () => new Path2D('M-5 9a4 3.4 0 1 1-1-3.500V-10L8-13V6a4 3.4 0 1 1-1-3.5'),
  () => new Path2D('M-9-6H9L6 13H-6ZM-11-6H11M2-6 6-15M-3 8h.1M3 8h.1M0 4h.1'),
  () => new Path2D('M0-13a5 5 0 0 1 5 5v7a5 5 0 0 1-10 0v-7a5 5 0 0 1 5-5ZM-9-2a9 9 0 0 0 18 0M0 7v6M-5 13H5'),
  () => new Path2D('M0-12V12M-8 4 0 12 8 4')
];

/** 夜市的街：天空、樓房、招牌、濕掉的地面和倒影，前面一串燈籠。 */
export const { mount, paintFor, arrive } = createStage('ne-street', box => {
  const { pen, size } = fullCanvas(box, 1.25);
  const roll = dice(23), puffs = Array.from({ length: 7 }, () => ({ x: roll(), t: roll(), z: .5 + roll() * .5 }));
  const signs = Array.from({ length: 9 }, (_, i) => ({ x: i * STREET / 9 + 20 + roll() * 60, y: .2 + roll() * .4, color: COLORS[i % COLORS.length], glyph: i % GLYPHS.length, beat: 2 + roll() * 5, off: roll() * 9, on: null as HTMLCanvasElement | null }));
  const rings: { x: number; y: number; age: number; color: string }[] = [], drops: { x: number; y: number; age: number }[] = [];
  let city: HTMLCanvasElement, lamp: HTMLCanvasElement, glow: HTMLCanvasElement, steam: HTMLCanvasElement, tall = 300, pan = -1, swing = 0, swingV = 0, lastScroll = 0, nextDrop = 0, beat = 0, head = 66, look = 0;
  return {
    set({ w, h, dark, brand }) {
      size(w, h);
      tall = Math.min(h * .52, 460);
      const build = dice(7), wall = dark ? ['#241048', '#170a33'] : ['#ecd6ee', '#dcbfe4'], panes = dark ? ['#ffd76a', '#ff7ac8', '#67e8ff', mix(brand, '#ffffff', .4)] : ['#fff6d8', '#ffffff', '#c9f1ff', '#ffe1ee'];
      // 一整條街只畫一次，左右接得起來
      city = sprite(STREET, tall, p => {
        for (const layer of [0, 1]) for (let x = 0; x < STREET - 8;) {
          const wide = 34 + build() * 46, high = tall * (layer ? .22 + build() * .4 : .45 + build() * .52), last = Math.min(wide, STREET - x), top = tall - high;
          p.fillStyle = wall[layer]; p.fillRect(x, top, last, high);
          if (build() < .4) p.fillRect(x + last * .4, top - 12, 2, 12); else if (build() < .5) { p.beginPath(); p.roundRect(x + last * .25, top - 9, last * .4, 10, 3); p.fill(); }
          for (let row = top + 9; row < tall - 8; row += 14) for (let col = x + 6; col < x + last - 8; col += 10) if (build() < (layer ? .26 : .2)) { p.globalAlpha = dark ? .2 + build() * .3 : .75; p.fillStyle = panes[Math.floor(build() * 4)]; p.fillRect(col, row, 4.5, 6.5); }
          p.globalAlpha = 1; x += wide + (layer ? 0 : 2);
        }
      }, 1);
      for (const sign of signs) sign.on = sprite(64, 108, p => {
        p.translate(32, 54);
        p.fillStyle = dark ? '#0e0526' : '#fff7fb'; p.beginPath(); p.roundRect(-19, -46, 38, 92, 9); p.fill();
        tube(p, (() => { const line = new Path2D(); line.roundRect(-19, -46, 38, 92, 9); return line; })(), dark ? sign.color : mix(sign.color, '#7a3a8a', .2), 2.6, dark);
        const glyph = GLYPHS[sign.glyph]();
        for (const y of [-23, 21]) { p.save(); p.translate(0, y); tube(p, glyph, dark ? COLORS[(sign.glyph + 2) % 5] : mix(COLORS[(sign.glyph + 2) % 5], '#7a3a8a', .25), 2.4, dark); p.restore(); }
      }, 1);
      lamp = sprite(120, 120, p => {
        p.translate(60, 14);
        if (dark) { const light = p.createRadialGradient(0, 25, 4, 0, 25, 52); light.addColorStop(0, 'rgba(255,110,60,.55)'); light.addColorStop(1, 'rgba(255,60,60,0)'); p.fillStyle = light; p.fillRect(-60, -30, 120, 120); }
        p.strokeStyle = dark ? '#4b2a86' : '#a98bb5'; p.lineWidth = 2; p.beginPath(); p.moveTo(0, 0); p.lineTo(0, 8); p.stroke();
        const paper = p.createRadialGradient(0, 26, 2, 0, 25, 26); paper.addColorStop(0, '#ffe08a'); paper.addColorStop(.5, '#ff6a3c'); paper.addColorStop(1, '#cf1a22'); p.fillStyle = paper; p.fill(new Path2D(lanternPath.body));
        p.strokeStyle = 'rgba(141,15,22,.5)'; p.lineWidth = 1.4; p.stroke(new Path2D(lanternPath.ribs));
        p.fillStyle = '#f2b632'; p.fillRect(-9, 6, 18, 4); p.fillRect(-9, 40, 18, 4); p.strokeStyle = '#f2b632'; p.lineWidth = 1.8; p.beginPath(); for (const [x, y] of [[-4, 54], [0, 58], [4, 54]]) { p.moveTo(x, 44); p.lineTo(x, y); } p.stroke();
      }, 1.5);
      glow = sprite(200, 200, p => { const light = p.createRadialGradient(100, 100, 0, 100, 100, 100); light.addColorStop(0, alpha(dark ? mix(brand, '#ff3fa4', .5) : '#ffffff', dark ? .5 : .8)); light.addColorStop(1, alpha(brand, 0)); p.fillStyle = light; p.fillRect(0, 0, 200, 200); }, 1);
      steam = sprite(120, 120, p => { const fog = p.createRadialGradient(60, 60, 0, 60, 60, 60); fog.addColorStop(0, dark ? 'rgba(255,220,245,.2)' : 'rgba(255,255,255,.75)'); fog.addColorStop(1, 'rgba(255,255,255,0)'); p.fillStyle = fog; p.fillRect(0, 0, 120, 120); }, 1);
    },
    touch(x, y) { rings.push({ x, y, age: 0, color: COLORS[beat++ % COLORS.length] }); swingV += (x / innerWidth - .5) * 1.6 + (Math.random() - .5); if (rings.length > 6) rings.shift(); },
    draw({ w, h, dark, area, x, scroll, playing }, time, step) {
      pen.clearRect(0, 0, w, h);
      const goal = PLACES[area]; pan = pan < 0 || !step ? goal : lerp(pan, goal, Math.min(1, step * 2.6));
      const ground = h * .74, shift = ((pan + x * 14 + STREET * 4) % STREET), rise = Math.min(26, scroll * 9);
      // 城市上空的光
      pen.globalAlpha = dark ? .8 + .2 * Math.sin(time * .7) : 1; pen.drawImage(glow, w * .5 - w * .7, ground - tall * 1.15, w * 1.4, tall * 1.5); pen.globalAlpha = 1;
      const street = (paint: (left: number) => void) => { for (let left = -shift; left < w; left += STREET) paint(left); };
      street(left => pen.drawImage(city, left, ground - tall + rise));
      for (const sign of signs) {
        const pulse = Math.sin(time * sign.beat + sign.off), broken = sign.glyph === 3 && Math.sin(time * .5 + sign.off) > .86 && Math.sin(time * 47) > 0;
        const bright = dark ? broken ? .25 : .72 + .2 * pulse * (playing ? 1 : .4) : .85;
        // 走到中間那一欄的時候變淡，才不會跟前面的字打架
        street(left => { const at = left + sign.x; if (at < -70 || at > w + 10) return; pen.globalAlpha = bright * lerp(.22, 1, clamp((Math.abs(at + 29 - w / 2) / Math.min(w / 2, 460) - .62) * 3.4)); pen.drawImage(sign.on!, at, ground - tall * (1 - sign.y) + rise, 58, 98); });
      }
      pen.globalAlpha = 1;
      // 濕掉的地面：把街景倒過來，一條一條左右晃
      const deep = h - ground, floor = pen.createLinearGradient(0, ground, 0, h);
      floor.addColorStop(0, dark ? '#1a0b38' : '#f6dfe9'); floor.addColorStop(1, dark ? '#0a041d' : '#fdeee6'); pen.fillStyle = floor; pen.fillRect(0, ground, w, deep + 1);
      const rows = Math.ceil(deep / 7);
      for (let i = 0; i < rows; i += 1) { const far = i / rows, sway = Math.sin(i * .9 + time * 1.7) * (1.5 + far * 7), from = city.height * (1 - far * .86) - 6; pen.globalAlpha = (dark ? .6 : .4) * (1 - far) ** 1.3; street(left => pen.drawImage(city, 0, Math.max(0, from), STREET, 6, left + sway, ground + i * 7, STREET, 7.5)); }
      if (dark) for (const sign of signs) street(left => { const at = left + sign.x + 29; if (at < -40 || at > w + 40) return; const beam = pen.createLinearGradient(0, ground, 0, h); beam.addColorStop(0, alpha(sign.color, 0)); beam.addColorStop(.18, alpha(sign.color, .16)); beam.addColorStop(1, alpha(sign.color, 0)); pen.globalAlpha = .7 + .3 * Math.sin(time * 2.2 + sign.off); pen.fillStyle = beam; const lean = Math.sin(time * 1.3 + sign.off) * 3; for (const wide of [26, 17, 8]) pen.fillRect(at - wide / 2 + lean, ground + 4, wide, deep); });
      // 屋簷滴下來的水
      if (step && time > nextDrop) { nextDrop = time + .35 + Math.random() * .9; drops.push({ x: Math.random() * w, y: ground + deep * (.1 + Math.random() * .8), age: 0 }); }
      pen.strokeStyle = dark ? '#8fe9ff' : '#b98fd0'; pen.lineWidth = 1.2;
      for (let i = drops.length - 1; i >= 0; i -= 1) { const drop = drops[i]; drop.age += step; const k = drop.age / 1.1; if (k >= 1) { drops.splice(i, 1); continue; } pen.globalAlpha = (1 - k) * .5; pen.beginPath(); pen.ellipse(drop.x, drop.y, 4 + k * 26, 1.4 + k * 7, 0, 0, 7); pen.stroke(); }
      // 攤位的熱氣
      for (const puff of puffs) { const t = (puff.t + time * .05 * puff.z) % 1, r = (60 + t * 130) * puff.z; pen.globalAlpha = Math.sin(t * Math.PI) * .8; pen.drawImage(steam, puff.x * w - r + Math.sin(time * .6 + puff.t * 9) * 18, ground + 20 - t * h * .42 - r, r * 2, r * 2); }
      pen.globalAlpha = 1;
      // 一串燈籠：捲動、點擊、傾斜都會讓它們晃
      if (step) { swingV += (scroll - lastScroll) * 3.4 + (x * .16 - swing * 9 - swingV * 1.5) * step; swing = clamp(swing + swingV * step, -.5, .5); lastScroll = scroll; }
      if (time > look || !step) { look = time + 2; head = document.querySelector<HTMLElement>('.shell-top')?.offsetHeight || 66; }
      const count = Math.max(4, Math.round(w / 105)), top = head - scroll * h * .55, sag = 16 + Math.min(20, w / 60);
      if (top > -90) {
        const wire = (k: number) => top + Math.sin(((k * Math.max(1, Math.round(w / 520))) % 1) * Math.PI) * sag;
        pen.strokeStyle = dark ? '#5d3c94' : '#b79bc4'; pen.lineWidth = 1.6; pen.beginPath(); for (let i = 0; i <= 40; i += 1) pen.lineTo(i / 40 * w, wire(i / 40)); pen.stroke();
        for (let i = 0; i < count; i += 1) { const k = (i + .5) / count, s = .66; pen.save(); pen.translate(k * w, wire(k) - 1); pen.rotate(swing * (.8 + (i % 3) * .2) + Math.sin(time * 1.3 + i * 1.9) * .05); pen.scale(s, s); pen.globalAlpha = dark ? .9 + .1 * Math.sin(time * (playing ? 6 : 2) + i) : 1; pen.drawImage(lamp, -60, -14, 120, 120); pen.restore(); }
      }
      // 手指點的地方亮一圈燈管
      for (let i = rings.length - 1; i >= 0; i -= 1) {
        const ring = rings[i]; ring.age += step; const k = ring.age / .7; if (k >= 1) { rings.splice(i, 1); continue; }
        const r = 14 + (1 - (1 - k) ** 3) * 74;
        for (const [wide, a] of [[13, .16], [6, .34], [2.4, 1]] as const) { pen.globalAlpha = a * (1 - k); pen.strokeStyle = ring.color; pen.lineWidth = wide; pen.beginPath(); pen.arc(ring.x, ring.y, r, 0, 7); pen.stroke(); }
      }
      pen.globalAlpha = 1;
    }
  };
});
