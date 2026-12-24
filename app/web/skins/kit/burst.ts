import { lively } from './prefs';

/** 從某個點噴出立體的小東西：會翻轉、有遠近、會往下掉。畫在最上層，視窗開著也看得到，噴完就把畫布收掉。 */
export type BurstKind = 'heart' | 'star' | 'coin' | 'spark' | 'gem' | 'petal' | 'blot' | 'star5' | 'note' | 'confetti' | 'ball' | 'lantern';
type Bit = { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number; turn: number; roll: number; size: number; color: string; kind: BurstKind; life: number; age: number };

const PATHS: Record<BurstKind, Path2D> = {
  heart: new Path2D('M0 7C-9 0-8-7-4-7-1.5-7 0-5 0-3.500 0-5 1.500-7 4-7 8-7 9 0 0 7Z'),
  star: new Path2D('M0-8 2-2 8 0 2 2 0 8-2 2-8 0-2-2Z'),
  spark: new Path2D('M0-9 1-1 9 0 1 1 0 9-1 1-9 0-1-1Z'),
  coin: new Path2D('M-7 0A7 7 0 1 0 7 0 7 7 0 1 0-7 0Z'),
  petal: new Path2D('M0 8C-9 3-7-8 0-5 7-8 9 3 0 8Z'),
  blot: new Path2D('M-6-2C-7-7 0-8 3-6 8-6 8 0 6 3 5 8-1 8-3 6-8 6-7 1-6-2Z'),
  gem: new Path2D('M-7-3-4-7H4L7-3 0 8Z'),
  star5: new Path2D('M0-9 2.6-3 9-2.600 4.200 1.800 5.700 8.200 0 4.800-5.700 8.200-4.200 1.800-9-2.600-2.600-3Z'),
  note: new Path2D('M-2 5A3.500 2.700 0 1 1-4 2.600L-4-8 6-10V3A3.500 2.700 0 1 1 4 .6V-6L-2-4.800Z'),
  confetti: new Path2D('M-6-3H6V3H-6Z'),
  ball: new Path2D('M-6 0A6 6 0 1 0 6 0 6 6 0 1 0-6 0Z'),
  lantern: new Path2D('M-5-7Q0-10 5-7 8 1 4 8H-4Q-8 1-5-7Z')
};
/** 紙和墨沒有反光。 */
const FLAT = new Set<BurstKind>(['petal', 'blot', 'note', 'confetti', 'lantern']);
let canvas: HTMLCanvasElement | null = null;
let bits: Bit[] = [];
let frame = 0, last = 0;

export function burst({ x, y, kind, count = 18, colors, power = 1, up = .4 }: { x: number; y: number; kind: BurstKind; count?: number; colors: string[]; power?: number; /** 往上偏多少 */ up?: number }) {
  if (!lively()) return;
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2, tilt = Math.random() * Math.PI, speed = (180 + Math.random() * 420) * power;
    bits.push({
      x, y, z: 0, vx: Math.cos(angle) * Math.sin(tilt) * speed, vy: Math.sin(angle) * Math.sin(tilt) * speed - speed * up, vz: Math.cos(tilt) * speed,
      spin: (Math.random() - .5) * 14, turn: Math.random() * 6, roll: Math.random() * 6, size: .7 + Math.random() * .9, color: colors[i % colors.length], kind: !FLAT.has(kind) && Math.random() < .3 ? 'spark' : kind, life: .7 + Math.random() * .7, age: 0
    });
  }
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.popover = 'manual';
    canvas.ariaHidden = 'true';
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100dvh;margin:0;padding:0;border:0;background:none;pointer-events:none;overflow:hidden';
    document.body.append(canvas);
    const scale = Math.min(2, devicePixelRatio);
    canvas.width = innerWidth * scale; canvas.height = innerHeight * scale;
    canvas.getContext('2d')!.scale(scale, scale);
    canvas.showPopover?.();
    last = performance.now();
    frame = requestAnimationFrame(draw);
  }
}

function draw(now: number) {
  const pen = canvas!.getContext('2d')!, step = Math.min(.04, (now - last) / 1000);
  last = now;
  pen.clearRect(0, 0, innerWidth, innerHeight);
  bits = bits.filter(bit => (bit.age += step) < bit.life);
  for (const bit of bits) {
    const drag = .985;
    bit.vx *= drag; bit.vz *= drag; bit.vy = bit.vy * drag + 720 * step;
    bit.x += bit.vx * step; bit.y += bit.vy * step; bit.z += bit.vz * step; bit.turn += bit.spin * step; bit.roll += step * 2;
    const near = 620 / (620 - Math.min(420, bit.z)), left = 1 - bit.age / bit.life;
    pen.save();
    pen.globalAlpha = Math.min(1, left * 2.4);
    pen.translate(bit.x, bit.y);
    pen.rotate(bit.roll);
    pen.scale(Math.cos(bit.turn) * bit.size * near, bit.size * near); // 左右壓扁就像在空中翻轉
    pen.fillStyle = bit.color;
    pen.fill(PATHS[bit.kind]);
    if (!FLAT.has(bit.kind)) { pen.globalAlpha *= .55 * Math.abs(Math.cos(bit.turn)); pen.fillStyle = '#fff'; pen.scale(.45, .45); pen.translate(-3, -4); pen.fill(PATHS[bit.kind]); }
    pen.restore();
  }
  if (bits.length) frame = requestAnimationFrame(draw);
  else { cancelAnimationFrame(frame); canvas!.remove(); canvas = null; }
}
