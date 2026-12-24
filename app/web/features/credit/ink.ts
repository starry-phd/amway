import { canvasOf, dice, spatter, stroke, wash } from '../../skins/kit/brush';
import { coiled, createDragon, DAY, EYE, JOINTS, type Joint, type Pose } from '../../skins/kit/dragon';
import { clamp, ease, make, NAME, sheet, steer, TAU, trail, type Head, type Scene, type Spot, type Trail } from './common';
import { play } from './sounds';

/** 二、墨龍點睛：龍盤著，眼睛是空的。點下去才醒，衝出來繞整個畫面，再回來盤好。 */
function paper(w: number, h: number) {
  const [image, pen] = canvasOf(w, h), roll = dice(9); pen.fillStyle = '#f2e8d3'; pen.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h / 260; i += 1) { pen.globalAlpha = .05 + roll() * .07; pen.strokeStyle = roll() > .5 ? '#8c7447' : '#fffdf4'; pen.lineWidth = .7; const x = roll() * w, y = roll() * h, a = roll() * TAU, l = 4 + roll() * 12; pen.beginPath(); pen.moveTo(x, y); pen.quadraticCurveTo(x + Math.cos(a) * l * .5 + 2, y + Math.sin(a) * l * .5, x + Math.cos(a) * l, y + Math.sin(a) * l); pen.stroke(); }
  pen.globalAlpha = 1; const sun = Math.min(w, h) * .125, sx = w * .8, sy = h * .14, g0 = pen.createRadialGradient(sx - sun * .2, sy - sun * .3, 0, sx, sy, sun); g0.addColorStop(0, '#c8402b'); g0.addColorStop(.8, '#c23a28'); g0.addColorStop(1, '#b32f20'); pen.globalAlpha = .88; pen.fillStyle = g0; pen.beginPath(); pen.arc(sx, sy, sun, 0, 7); pen.fill(); pen.globalAlpha = 1; for (let i = 0; i < 26; i += 1) { pen.strokeStyle = '#f2e8d3'; pen.globalAlpha = .12 + roll() * .2; pen.lineWidth = .8 + roll() * 1.6; const y = sy + sun * (.2 + roll() * .8); pen.beginPath(); pen.moveTo(sx - sun * roll(), y); pen.lineTo(sx + sun * roll(), y + 2); pen.stroke(); } pen.globalAlpha = 1;
  for (let layer = 0; layer < 4; layer += 1) { const base = h * (.7 + layer * .085), tall = h * (.2 - layer * .028), seed = dice(31 + layer * 7), peaks = Array.from({ length: 7 }, () => .25 + seed() * .75), y = (x: number) => { const t = x / w * 6, i = Math.floor(t), f = ease(t - i); return base - tall * ((peaks[i] ?? .4) * (1 - f) + (peaks[i + 1] ?? .4) * f) - Math.sin(x * .045 + layer * 9) * 5 - Math.sin(x * .13 + layer) * 2; }; const shape = new Path2D(); shape.moveTo(0, h); for (let x = 0; x <= w; x += 3) shape.lineTo(x, y(x)); shape.lineTo(w, h); const g = pen.createLinearGradient(0, base - tall, 0, base + h * .07); g.addColorStop(0, `rgba(40,44,46,${.2 + layer * .12})`); g.addColorStop(1, 'rgba(242,232,211,0)'); pen.fillStyle = g; pen.fill(shape); }
  return image;
}
export default function ink(box: HTMLElement): Scene {
  const ground = sheet(box), name = make('div', 'credit-name', NAME), front = sheet(box); box.insertBefore(name, front.canvas); const ring = make('i', 'credit-eye'); box.append(ring);
  const dragon = createDragon(DAY); let w = 1, h = 1, size = 34, time = 0, mode: 'paint' | 'wait' | 'wake' | 'fly' = 'paint', since = 0, drawn = 0, eye = 0, glow = 0, head: Head, joints: Joint[] = [], path: Trail, touch: Spot & { near: number } | null = null, rings: (Spot & { age: number; far: number })[] = [];
  const coil = () => { joints = coiled(w / 2, h * (h > w ? .3 : .27), size); head = { x: joints[0].x, y: joints[0].y, a: .02, near: 1, up: 1, z: 1 }; path = trail(size, head); path.fill(joints.map(j => ({ ...j, z: 1 }))); dragon.calm(); };
  const pose = (): Pose => ({ joints, facing: head.a, upright: head.up, size, time, drawn, eye, glow, lively: mode === 'fly' ? 1 : .4 });
  const wake = () => { if (mode !== 'wait') return; mode = 'wake'; since = 0; play.pluck(98); play.pluck(147); };
  return {
    size(W, H) { w = W; h = H; ground.fit(w, h); front.fit(w, h); ground.pen.drawImage(paper(w, h), 0, 0, w, h); size = Math.min(w * .098, h * .052, 58); if (mode !== 'fly') coil(); },
    frame(step) {
      time += step; since += step;
      if (mode === 'paint') { drawn = clamp(since / 2.2); eye = 0; glow = 0; if (drawn >= 1 && since > 2.3) { mode = 'wait'; since = 0; } }
      if (mode === 'wake') { eye = clamp(since * 3.4); glow = clamp(since * 1.6); if (since > .85) { mode = 'fly'; since = 0; play.whoosh(); const at = joints[30]; rings.push({ x: at.x, y: at.y, age: 0, far: size * 7 }); } }
      if (mode === 'fly') {
        glow = Math.max(.25, glow - step * .5); const t = since, away = t > 9 && !touch; const goal: Spot & { near: number } = touch ?? (away ? { x: w * 1.7, y: -h * .4, near: .8 } : { x: w * (.5 + (w < h ? .2 : .4) * Math.sin(t * 1.35 + .7)), y: h * (.4 + .27 * Math.sin(t * 2.05 - .7)), near: .92 + .3 * Math.sin(t * 1.9 - .5) });
        steer(head, goal, step, Math.min(w * (w < h ? .85 : 1.12), h * .9, 760) * ease(clamp(t * 1.2 + .1)), touch || w < h ? 5 : 4); path.go(head); joints = path.joints(head, time, .1);
        const last = joints[JOINTS - 1]; if (away && (last.x > w + 60 || last.y < -60) && (head.x > w || head.y < 0)) { mode = 'paint'; since = 0; drawn = 0; coil(); }
      }
      const pen = front.pen; front.wipe(w, h);
      rings = rings.filter(r => (r.age += step) < 1.5); for (const r of rings) { const k = ease(clamp(r.age / 1.5)); pen.save(); pen.globalAlpha = (1 - k) * .4; const g = pen.createRadialGradient(r.x, r.y, 0, r.x, r.y, r.far * k + 1); g.addColorStop(0, '#2a262000'); g.addColorStop(.72, '#2a262055'); g.addColorStop(.94, '#2a2620'); g.addColorStop(1, '#2a262000'); pen.fillStyle = g; pen.beginPath(); pen.arc(r.x, r.y, r.far * k + 1, 0, 7); pen.fill(); pen.restore(); }
      dragon.draw(pen, pose(), step);
      if (mode === 'wake') { const at = dragon.onHead(pose(), EYE), k = clamp(since * 2.6); pen.save(); pen.globalAlpha = 1 - k * .2; pen.translate(at.x, at.y - (1 - ease(k)) * size * 3); pen.fillStyle = '#17130f'; pen.beginPath(); pen.moveTo(0, -size * .34); pen.quadraticCurveTo(size * .2, 0, 0, size * .12); pen.quadraticCurveTo(-size * .2, 0, 0, -size * .34); if (k < 1) pen.fill(); pen.restore(); }
      const at = dragon.onHead(pose(), EYE); ring.style.cssText = `left:${at.x}px;top:${at.y}px;width:${size * 1.25}px;opacity:${mode === 'wait' ? 1 : 0}`;
    },
    down(x, y) { if (mode === 'paint') { since = 9; drawn = 1; mode = 'wait'; } if (mode === 'wait') { wake(); return; } touch = { x, y, near: 1.25 }; rings.push({ x, y, age: 0, far: size * 3.4 }); play.pluck([196, 220, 262, 294, 330][Math.floor(Math.random() * 5)]); },
    move(x, y, on) { if (on && touch) touch = { x, y, near: 1.25 }; }, up() { touch = null; }
  };
}
