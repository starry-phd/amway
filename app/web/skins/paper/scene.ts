import { alpha, clamp, dice, easeOut, lerp, mix, part, sprite, starPath, type Pen } from '../kit/art';
import { createStage, fullCanvas, type View } from '../kit/stage';
import { CLOUD, FLAME, grain, LAMP, PINE, RIBS, ridge } from './art';

/** 每一區看到的山谷：地平線多高、月亮在哪、幾盞天燈、有沒有火車和村子、天色多深。 */
type Look = { seed: number; base: number; moon: [x: number, y: number, r: number]; lamps: number; train?: boolean; town?: boolean; deep: number };
const LOOKS: Record<View['area'], Look> = {
  home: { seed: 5, base: .6, moon: [.76, .2, .15], lamps: 9, train: true, town: true, deep: .12 },
  track: { seed: 19, base: .74, moon: [.5, .3, .3], lamps: 8, deep: .4 },
  rankings: { seed: 27, base: .7, moon: [.5, .24, .2], lamps: 13, town: true, deep: .42 },
  people: { seed: 41, base: .72, moon: [.88, .24, .12], lamps: 7, train: true, town: true, deep: .44 },
  me: { seed: 53, base: .68, moon: [.9, .2, .12], lamps: 7, train: true, deep: .42 },
  quiet: { seed: 66, base: .82, moon: [.9, .17, .1], lamps: 5, deep: .46 }
};
const NIGHT = ['#a8437a', '#71366f', '#43346b', '#1f4a62'], DAY = ['#f3b3a4', '#dba8c0', '#a9b9cf', '#8cc0b6'];
const SHADE = 'rgba(34,10,44,.5)', DAWN = 'rgba(120,60,70,.34)';
const lampPath = new Path2D(LAMP), dim = new Path2D(RIBS[0]), lit = new Path2D(RIBS[1]), flame = new Path2D(FLAME), cloudPath = new Path2D(CLOUD), pinePath = new Path2D(PINE);

const lift = (pen: Pen, s: number, color: string, y = 5, blur = 12) => { pen.shadowColor = color; pen.shadowBlur = blur * s; pen.shadowOffsetY = y * s; };
const flat = (pen: Pen) => { pen.shadowColor = 'transparent'; };
const fiber = (pen: Pen, w: number, h: number) => { pen.fillStyle = pen.createPattern(grain(), 'repeat')!; pen.fillRect(0, 0, w, h); };

/** 一盞天燈，包含周圍的光暈。 */
const lampSprite = (s: number, dark: boolean) => sprite(180, 210, pen => {
  pen.translate(90, 100);
  const halo = pen.createRadialGradient(0, 24, 10, 0, 24, 88); halo.addColorStop(0, `rgba(255,190,84,${dark ? .75 : .55})`); halo.addColorStop(1, 'rgba(255,150,60,0)');
  pen.fillStyle = halo; pen.fillRect(-90, -90, 180, 200);
  const fire = pen.createLinearGradient(0, -74, 0, 72); fire.addColorStop(0, '#e8542f'); fire.addColorStop(.55, '#ff9a3d'); fire.addColorStop(1, '#fff0a8');
  lift(pen, s, 'rgba(60,12,40,.4)', 5, 8); pen.fillStyle = fire; pen.fill(lampPath); flat(pen);
  pen.fillStyle = 'rgba(160,36,20,.28)'; pen.fill(dim); pen.fillStyle = 'rgba(255,255,255,.18)'; pen.fill(lit);
  pen.save(); pen.clip(lampPath); pen.translate(-80, -80); fiber(pen, 180, 180); pen.restore();
  pen.fillStyle = '#7c2a18'; pen.fillRect(-38, 70, 76, 4); pen.fillStyle = '#fffbe2'; pen.fill(flame);
}, s);

function town(pen: Pen, s: number, w: number, top: number, roll: () => number, dark: boolean) {
  const count = Math.round(clamp(w / 130, 3, 10));
  for (let i = 0; i < count * 2; i += 1) {
    const x = (i + .3 + roll() * .4) / (count * 2) * w, size = .5 + roll() * .5;
    pen.save(); pen.translate(x, top + 20 + roll() * 14); pen.scale(size, size);
    lift(pen, s, dark ? SHADE : DAWN, 3, 6);
    if (i % 3 !== 1) { pen.fillStyle = (dark ? ['#1f7a6d', '#2f9a7f', '#176357'] : ['#4f9e8c', '#6cb8a0', '#3f8a7c'])[i % 3]; pen.fill(pinePath); }
    else { pen.fillStyle = '#ffe9c9'; pen.fillRect(-24, -28, 48, 50); pen.fillStyle = i % 2 ? '#e8542f' : '#d13b5c'; pen.beginPath(); pen.moveTo(-32, -26); pen.lineTo(0, -52); pen.lineTo(32, -26); pen.fill(); flat(pen); pen.fillStyle = dark ? '#ffcf57' : '#7fb0c4'; pen.fillRect(-15, -19, 12, 13); pen.fillRect(5, -19, 12, 13); }
    pen.restore();
  }
}
const trainSprite = (s: number, dark: boolean) => sprite(212, 54, pen => {
  pen.translate(8, 8);
  for (let i = 0; i < 3; i += 1) {
    lift(pen, s, dark ? SHADE : DAWN, 4, 6); pen.fillStyle = i ? '#ffe9c9' : '#ffd05a'; pen.beginPath(); pen.roundRect(i * 66, 0, 62, 31, 5); pen.fill(); flat(pen);
    pen.fillStyle = '#e8542f'; pen.fillRect(i * 66, 20, 62, 11);
    for (const x of [7, 25, 43]) { pen.fillStyle = dark ? '#fff3a8' : '#5d8fa6'; pen.fillRect(i * 66 + x, 5, 13, 12); }
    pen.fillStyle = '#33203c'; for (const x of [14, 48]) { pen.beginPath(); pen.arc(i * 66 + x, 33, 5, 0, 7); pen.fill(); }
  }
}, s);

/** 紙雕山谷：四層山各自是一張紙，捲動和手指會讓它們錯開。點哪裡，就從哪裡放一盞天燈。 */
export const { mount, paintFor, arrive } = createStage('pa-valley', box => {
  box.innerHTML = '<i class="pa-sky"></i>';
  const { pen, size } = fullCanvas(box, 1.5);
  box.insertAdjacentHTML('beforeend', '<i class="pa-deep"></i>');
  const deep = box.lastElementChild as HTMLElement;
  type Hill = { art: HTMLCanvasElement; w: number; h: number; y: number; pad: number };
  type Lamp = { x: number; y: number; z: number; turn: number; push: number; life?: number };
  let hills: Hill[] = [], moon: HTMLCanvasElement, cloud: HTMLCanvasElement, lamp: HTMLCanvasElement, train: HTMLCanvasElement, rail: HTMLCanvasElement, look = LOOKS.home, lamps: Lamp[] = [], freed: Lamp[] = [], stars: { x: number; y: number; r: number; turn: number }[] = [];
  let born = -9, now = 0, moonSize = 0, shown = -1;
  const twinkle = starPath(0, 0, 1, .34, 4);

  return {
    set({ w, h, dark, brand, area }) {
      const s = size(w, h), roll = dice(LOOKS[area].seed);
      look = LOOKS[area]; born = now; shown = -1;
      const tint = dark ? NIGHT : DAY, shade = dark ? SHADE : DAWN, step = clamp(w / 7, 54, 130), pad = 46;
      const colors = [mix(tint[0], brand, dark ? .3 : .16), mix(tint[1], brand, .1), tint[2], tint[3]];
      hills = colors.map((color, i) => {
        const high = h * (.1 - i * .017), top = high * 1.3 + 56, y = h * (look.base + i * .088) - top, tall = h - y + 150, wide = w + pad * 2;
        const art = sprite(wide, tall, p => {
          const path = new Path2D(ridge(look.seed + i * 7, wide, top, high, step * (1 - i * .1), tall + 20));
          if (i === 3 && look.town) town(p, s, wide, top, roll, dark);
          lift(p, s, shade, -5, 14); p.fillStyle = color; p.fill(path); flat(p);
          p.save(); p.clip(path); p.strokeStyle = `rgba(255,255,255,${dark ? .3 : .55})`; p.lineWidth = 3; p.stroke(path);
          const down = p.createLinearGradient(0, top - high, 0, tall); down.addColorStop(0, alpha(dark ? '#120a2c' : '#fff3df', 0)); down.addColorStop(1, alpha(dark ? '#120a2c' : '#fff3df', dark ? .5 : .4)); p.fillStyle = down; p.fillRect(0, 0, wide, tall);
          fiber(p, wide, tall); p.restore();
        }, s);
        return { art, w: wide, h: tall, y, pad };
      });
      moonSize = Math.min(w, h * .7) * look.moon[2];
      const disc = moonSize + 40;
      moon = sprite(disc * 2, disc * 2, p => {
        const halo = p.createRadialGradient(disc, disc, moonSize * .8, disc, disc, disc); halo.addColorStop(0, dark ? 'rgba(255,226,160,.5)' : 'rgba(255,246,214,.9)'); halo.addColorStop(1, 'rgba(255,220,160,0)'); p.fillStyle = halo; p.fillRect(0, 0, disc * 2, disc * 2);
        lift(p, s, shade, 5, 10); p.fillStyle = dark ? '#ffe6b0' : '#fffaf0'; p.beginPath(); p.arc(disc, disc, moonSize, 0, 7); p.fill(); flat(p); p.save(); p.clip();
        p.fillStyle = dark ? 'rgba(236,176,110,.28)' : 'rgba(255,190,150,.3)'; for (const [x, y, r] of [[-.3, -.2, .24], [.3, .25, .32], [.2, -.45, .13], [-.35, .45, .16]]) { p.beginPath(); p.arc(disc + x * moonSize, disc + y * moonSize, r * moonSize, 0, 7); p.fill(); }
        fiber(p, disc * 2, disc * 2); p.restore();
      }, s);
      cloud = sprite(150, 84, p => { p.translate(76, 54); lift(p, s, shade, 5, 7); p.fillStyle = dark ? '#ffd9cf' : '#fffaf2'; p.fill(cloudPath); flat(p); p.clip(cloudPath); p.translate(-76, -54); fiber(p, 150, 84); }, s);
      lamp = lampSprite(s, dark); train = trainSprite(s, dark);
      rail = sprite(w + pad * 2, 60, p => { lift(p, s, shade, 3, 5); p.fillStyle = dark ? '#2b1a3a' : '#7d5a74'; p.fillRect(0, 4, w + pad * 2, 6); for (let x = 10; x < w + pad * 2; x += 74) p.fillRect(x, 6, 7, 60); }, s);
      lamps = Array.from({ length: Math.round(look.lamps * clamp(w / 520, 1, 2)) }, (_, i) => ({ x: (i * .755 + roll() * .08) % 1, y: (i * .57 + .1 + roll() * .08) % 1, z: .3 + roll() * .7, turn: roll() * 9, push: 0 })).sort((a, b) => a.z - b.z);
      stars = dark ? Array.from({ length: Math.round(clamp(w * h / 14000, 16, 60)) }, () => ({ x: roll(), y: roll() * .6, r: 1.2 + roll() * 2.6, turn: roll() * 9 })) : [];
    },
    touch(x, y) {
      freed = [...freed.slice(-7), { x, y, z: .5 + Math.random() * .3, turn: Math.random() * 9, push: 0, life: 0 }];
      const { innerWidth: w, innerHeight: h } = window;
      for (const one of lamps) { const dx = one.x * w - x, far = Math.hypot(dx, (one.y * 1.3 - .2) * h - y); if (far < 220) one.push += Math.sign(dx || 1) * (1 - far / 220) * 1.4; }
    },
    draw({ w, h, dark, scroll, x, y, playing }, time, step) {
      now = time;
      const dusk = clamp(look.deep + scroll * .75, 0, 1);
      if (Math.abs(dusk - shown) > .004) { shown = dusk; deep.style.opacity = dusk.toFixed(3); }
      pen.clearRect(0, 0, w, h);
      const age = time - born, slide = Math.min(scroll, 2.6);
      for (const star of stars) { pen.save(); pen.translate(star.x * w + x * 3, star.y * h); const r = star.r * (.6 + .4 * Math.sin(time * 1.6 + star.turn)); pen.scale(r, r); pen.globalAlpha = .5 + .4 * Math.sin(time * 1.6 + star.turn); pen.fillStyle = '#fff3c9'; pen.fill(twinkle); pen.restore(); }
      const disc = moonSize + 40;
      pen.drawImage(moon, look.moon[0] * w - disc - x * 5, look.moon[1] * h - disc - y * 4 + (1 - easeOut(part(age, 0, 1.2))) * 60 - slide * 26, disc * 2, disc * 2);
      const drift = (i: number, high: number, scale: number, speed: number) => { const span = w + 220, px = ((i * .37 + .1) * span + time * speed) % span - 150; pen.globalAlpha = look === LOOKS.home ? 1 : .5; pen.drawImage(cloud, px - x * 9 * scale, high * h - slide * 34 * scale, 150 * scale, 84 * scale); pen.globalAlpha = 1; };
      const hang = ({ x: at, y: high, z, turn, push }: Lamp, fade = 1) => {
        const wide = 26 + z * 40, px = at * w + Math.sin(time * .5 + turn) * 14 * z + push * 40 + x * 16 * z, py = high * h - slide * 60 * z;
        pen.save(); pen.translate(px, py); pen.rotate(Math.sin(time * .6 + turn) * .09 + push * .16); pen.globalAlpha = fade * (.86 + .14 * Math.sin(time * (playing ? 5 : 2.2) + turn * 3));
        pen.drawImage(lamp, -wide * .9, -wide, wide * 1.8, wide * 2.1); pen.restore();
      };
      drift(0, .3, 1, 5); if (look === LOOKS.home) drift(1, .44, .72, 3.4);
      for (const one of lamps) { one.y -= step * (playing ? .016 : .009) * (.5 + one.z); if (one.y < -.18) { one.y = look.base + .22; one.x = (one.x + .37) % 1; } one.push *= Math.exp(-step * .9); }
      lamps.filter(one => one.z < .62).forEach(one => hang(one, clamp((look.base + .2 - one.y) * 5)));
      hills.forEach((hill, i) => {
        if (i === 1) drift(2, look.base - .02, .86, 6.5);
        if (i === 2) {
          lamps.filter(one => one.z >= .62).forEach(one => hang(one, clamp((look.base + .2 - one.y) * 5)));
          if (look.train) {
            const span = w + 760, road = hills[2].y + (h * (.1 - 2 * .017)) * .55 + 40 - slide * 26 + (1 - easeOut(part(age, .1, 1))) * 120, px = (time * (playing ? 74 : 46) + 300) % span - 240;
            pen.drawImage(rail, -46 - x * 14, road + 25, w + 92, 60); pen.drawImage(train, px - x * 14, road - 18 + Math.sin(time * 14) * .5, 212, 54);
          }
        }
        const rise = (1 - easeOut(part(age, i * .08, .75 + i * .1))) * (130 + i * 30);
        pen.drawImage(hill.art, -hill.pad - x * (5 + i * 7), hill.y + rise - slide * (10 + i * 15) - y * (i + 1) * 2, hill.w, hill.h);
      });
      // 手指放出去的天燈，飛到最上面才不見
      freed = freed.filter(one => (one.life! += step) < 7);
      for (const one of freed) { const age = one.life!, up = age * 40 + age * age * 16; hang({ ...one, x: one.x / w, y: (one.y - 30 - up) / h + slide * 60 * one.z / h, z: one.z * lerp(.5, 1, easeOut(part(age, 0, .5))) }, Math.min(1, age * 5) * part(7 - age, 0, 1.5)); }
      if (dark) for (let i = 0; i < 14; i += 1) { const fx = ((i * .618 + Math.sin(time * .13 + i) * .06) % 1) * w, fy = h * (look.base + .16 + (i * .37 % 1) * .24) + Math.sin(time * .6 + i * 2) * 12 - slide * 40; pen.globalAlpha = Math.max(0, Math.sin(time * 1.1 + i * 1.7)) * .85; pen.fillStyle = '#ffe88a'; pen.beginPath(); pen.arc(fx, fy, 1.9, 0, 7); pen.fill(); }
      pen.globalAlpha = 1;
    }
  };
});
