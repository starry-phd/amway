import { alpha, clamp, dice, easeOut, lerp, sprite } from '../kit/art';
import { createStage, fullCanvas, type View } from '../kit/stage';

/** 每一區的燈光：兩盞聚光燈各照哪裡（畫面寬、高的比例），多亮。 */
const LIGHTS: Record<View['area'], [aim: [number, number], aim: [number, number], power: number]> = {
  home: [[.42, .42], [.6, .42], 1], track: [[.5, .4], [.5, .4], 1.25], rankings: [[.3, .36], [.72, .36], 1.2], people: [[.25, .6], [.8, .5], .9], me: [[.4, .3], [.75, .5], .9], quiet: [[.2, .8], [.85, .8], .6]
};

/** 劇院：牆、兩側的絨布幕、從上面打下來的聚光燈和光裡的灰塵。點哪裡，燈就照哪裡。 */
export const { mount, paintFor, arrive } = createStage('th-house', box => {
  box.innerHTML = '<i class="th-wall"></i>';
  const { pen, size } = fullCanvas(box, 1.25);
  box.insertAdjacentHTML('beforeend', '<i class="th-side"></i><i class="th-side th-side-right"></i>');
  const [left, right] = box.querySelectorAll<HTMLElement>('.th-side');
  const roll = dice(9), dust = Array.from({ length: 46 }, () => ({ x: roll(), y: roll(), z: .3 + roll() * .7, turn: roll() * 9 }));
  const lamps = [0, 1].map(i => ({ x: .5, y: .4, from: i ? .86 : .14 })), called = { x: 0, y: 0, until: 0 };
  let cone: HTMLCanvasElement, pool: HTMLCanvasElement, now = 0;
  return {
    set({ w, h, dark, brand }) {
      size(w, h);
      const light = dark ? '#ffe9b4' : '#fff6da', edge = dark ? '#ffcf7a' : '#ffe7a8';
      // 一束光：上面細、下面寬，邊緣柔和。畫一次，之後只要轉角度
      cone = sprite(260, 900, p => {
        for (let i = 0; i < 9; i += 1) { const k = 1 - i / 9; const fade = p.createLinearGradient(0, 0, 0, 900); fade.addColorStop(0, alpha(light, .1)); fade.addColorStop(.5, alpha(edge, .045)); fade.addColorStop(1, alpha(edge, 0)); p.fillStyle = fade; p.beginPath(); p.moveTo(130 - 9 * k, 0); p.lineTo(130 + 9 * k, 0); p.lineTo(130 + 126 * k, 900); p.lineTo(130 - 126 * k, 900); p.fill(); }
      }, 1);
      pool = sprite(320, 320, p => { const glow = p.createRadialGradient(160, 160, 0, 160, 160, 160); glow.addColorStop(0, alpha(light, .3)); glow.addColorStop(.45, alpha(edge, .12)); glow.addColorStop(1, alpha(brand, 0)); p.fillStyle = glow; p.fillRect(0, 0, 320, 320); }, 1);
    },
    touch(x, y) { called.x = x; called.y = y; called.until = now + 2.6; },
    draw({ w, h, dark, area, x, y, scroll, playing }, time, step) {
      now = time;
      pen.clearRect(0, 0, w, h);
      const [a, b, power] = LIGHTS[area], reach = Math.hypot(w, h) * 1.05, wide = clamp(w / 480, .9, 2.4);
      pen.globalCompositeOperation = dark ? 'lighter' : 'soft-light';
      lamps.forEach((lamp, i) => {
        const [ax, ay] = i ? b : a, mine = called.until > time;
        const goalX = mine ? called.x / w : ax + x * .16 + Math.sin(time * .31 + i * 2) * .05, goalY = mine ? called.y / h : ay + y * .1 + Math.cos(time * .23 + i) * .03;
        const pace = step ? Math.min(1, step * (mine ? 7 : 1.6)) : 1;
        lamp.x = lerp(lamp.x, goalX, pace); lamp.y = lerp(lamp.y, goalY, pace);
        const sx = lamp.from * w, tx = lamp.x * w, ty = lamp.y * h, bright = power * (.85 + .15 * Math.sin(time * (playing ? 5 : .9) + i * 1.7)) * (dark ? 1 : 1.5);
        pen.globalAlpha = clamp(bright);
        pen.save(); pen.translate(sx, -40); pen.rotate(Math.atan2(sx - tx, ty + 40)); pen.drawImage(cone, -130 * wide, 0, 260 * wide, reach); pen.restore();
        const r = 150 * wide; pen.drawImage(pool, tx - r, ty - r * .62, r * 2, r * 1.24);
      });
      pen.globalCompositeOperation = 'source-over';
      // 灰塵只有在光裡才看得到
      for (const bit of dust) {
        const px = ((bit.x + time * .006 * bit.z + Math.sin(time * .3 + bit.turn) * .02) % 1) * w, py = (((bit.y + time * .012 * bit.z - scroll * .16 * bit.z) % 1) + 1) % 1 * h;
        const lit = Math.max(...lamps.map(lamp => { const along = clamp((py + 40) / (h * 1.05)), middle = lerp(lamp.from * w, lerp(lamp.from * w, lamp.x * w, 1 / Math.max(.2, lamp.y)), along); return 1 - Math.abs(px - middle) / (30 + along * 130 * wide); }));
        if (lit <= 0) continue;
        pen.globalAlpha = easeOut(clamp(lit)) * bit.z * (.5 + .5 * Math.sin(time * 2 + bit.turn)) * (dark ? .8 : .6); pen.fillStyle = dark ? '#fff0c4' : '#b98a2c';
        pen.beginPath(); pen.arc(px, py, bit.z * 1.7, 0, 7); pen.fill();
      }
      pen.globalAlpha = 1;
      // 布幕跟著捲動輕輕擺
      const sway = Math.sin(time * .7) * .5 + Math.sin(scroll * 5) * .8;
      left.style.transform = `skewX(${sway.toFixed(2)}deg)`; right.style.transform = `scaleX(-1) skewX(${sway.toFixed(2)}deg)`;
    }
  };
});
