import { alpha, clamp, dice, lerp, mix, sprite } from '../kit/art';
import { createStage, fullCanvas, type View } from '../kit/stage';

/** 牆上那幾條大色帶轉彎的地方：圓心在畫面的哪裡（寬、高的比例）、最裡面那條的半徑（佔寬或高的比例）。 */
const BENDS: Record<View['area'], [x: number, y: number, r: number]> = { home: [.9, .56, .2], track: [.5, .42, .5], rankings: [.2, .3, .26], people: [1.02, .3, .34], me: [.62, .72, .3], quiet: [1.1, .84, .3] };
const INKS = ['#e0692a', '#e3a72f', '#1f8a80', '#7c2f4b'];

/** 老唱片行的牆：七〇年代的大色帶，換頁時會彎到別的地方去。播放時像喇叭一樣鼓動、飄出音符；手指一碰，漾開一圈圈溝槽。 */
export const { mount, paintFor, arrive } = createStage('vi-room', box => {
  const { pen, size } = fullCanvas(box, 1.25), roll = dice(5);
  const bend = { x: .9, y: .56, r: .2, live: false }, rings: { x: number; y: number; at: number }[] = [];
  const bits = Array.from({ length: 34 }, (_, i) => ({ x: roll(), y: roll(), z: .3 + roll() * .7, turn: roll() * 9, note: i < 12 }));
  let notes: HTMLCanvasElement[] = [], loud = 0, now = 0, bands: string[] = [];
  return {
    set({ w, h, dark, brand }) {
      size(w, h);
      const page = dark ? '#150d08' : '#f0e2c4';
      bands = [brand, ...INKS.slice(1)].map(color => mix(page, color, dark ? .28 : .25));
      notes = ['M8 25A6 4.6 0 1 1 5 21L5 4 22 1V20A6 4.6 0 1 1 19 16V7L8 9Z', 'M9 25A6 4.6 0 1 1 6 21V2C12 4 17 6 15 14 14 10 11 9 9 9Z'].map((path, i) => sprite(32, 32, p => { p.translate(4, 3); p.fillStyle = dark ? ['#ffb765', '#6fd8c8'][i] : ['#c94a14', '#1f6f6a'][i]; p.fill(new Path2D(path)); }));
    },
    touch(x, y) { rings.push({ x, y, at: now }); if (rings.length > 4) rings.shift(); },
    draw({ w, h, dark, area, x, y, scroll, playing }, time, step) {
      now = time;
      pen.clearRect(0, 0, w, h);
      const goal = BENDS[area], pace = step && bend.live ? Math.min(1, step * 2.6) : 1, wide = Math.min(w * 1.25, h);
      bend.live = true;
      bend.x = lerp(bend.x, goal[0], pace); bend.y = lerp(bend.y, goal[1], pace); bend.r = lerp(bend.r, goal[2], pace);
      loud = lerp(loud, playing ? 1 : 0, step ? Math.min(1, step * 2) : 1);
      const cx = bend.x * w + x * 10, cy = bend.y * h + y * 8 - scroll * h * .07, band = clamp(wide * .062, 22, 58);
      bands.forEach((color, i) => {
        const beat = loud * Math.sin(time * 7 - i * .9) * (.5 + .5 * Math.sin(time * 2.3)), r = bend.r * wide + i * (band + 7) + beat * 3;
        pen.strokeStyle = color; pen.lineWidth = band + beat * 4;
        pen.beginPath(); pen.moveTo(cx - r, -60); pen.lineTo(cx - r, cy); pen.arc(cx, cy, r, Math.PI, Math.PI / 2, true); pen.lineTo(w + 60, cy + r); pen.stroke();
      });
      // 沒在播是光裡的灰塵，播放時多了音符
      for (const bit of bits) {
        const along = ((bit.y - time * (bit.note ? .035 : .008) * bit.z - scroll * .2 * bit.z) % 1 + 1) % 1, px = (bit.x + Math.sin(time * .5 + bit.turn) * .03) * w, py = along * (h + 80) - 40;
        const seen = Math.sin(along * Math.PI) * (bit.note ? loud * .75 : .5);
        if (seen < .02) continue;
        pen.globalAlpha = seen;
        if (bit.note) { const long = 18 + bit.z * 16; pen.save(); pen.translate(px, py); pen.rotate(Math.sin(time * 1.4 + bit.turn) * .3); pen.drawImage(notes[bit.turn > 4.5 ? 1 : 0], -long / 2, -long / 2, long, long); pen.restore(); }
        else { pen.fillStyle = dark ? '#ffd9a0' : '#a8743a'; pen.beginPath(); pen.arc(px, py, bit.z * 1.6, 0, 7); pen.fill(); }
      }
      pen.globalAlpha = 1;
      for (const ring of rings) {
        const age = (time - ring.at) / .9;
        if (age > 1 || !step) continue;
        for (let i = 0; i < 6; i += 1) { const r = age ** .6 * 130 - i * 11; if (r <= 2) continue; pen.strokeStyle = alpha(i % 3 ? (dark ? '#f7e8cb' : '#3a2113') : INKS[i % 2 ? 1 : 0], (1 - age) * .5); pen.lineWidth = i % 3 ? 1.2 : 3; pen.beginPath(); pen.arc(ring.x, ring.y, r, 0, 7); pen.stroke(); }
      }
    }
  };
});
