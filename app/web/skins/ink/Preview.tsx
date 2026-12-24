import { useEffect, useRef } from 'react';
import { PLANTS } from './paint/plants';
import { spatter, stroke, wash, wobble, type Pen } from './paint/brush';
import { coiled, createDragon, DAY } from './summon/dragon';
import './preview.css';

const W = 300, H = 420;
/** 水墨款的小預覽：宣紙、遠山、老松，和一條剛畫好的龍。 */
export default function Preview() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const pen = canvas.current!.getContext('2d')!; pen.setTransform(2, 0, 0, 2, 0, 0); paint(pen); }, []);
  return <span className="ip"><span className="ip-sun" /><canvas ref={canvas} width={W * 2} height={H * 2} /><span className="ip-drop" /><span className="ip-drop" /></span>;
}

function paint(pen: Pen) {
  for (const [base, high, seed, ink] of [[.66, .16, 3, .2], [.78, .15, 8, .4], [.9, .1, 21, .85]] as const) {
    const e = wobble(seed), y = (x: number) => H * (base - high * Math.max(0, .45 + .5 * e(x / 62) + .16 * e(x / 19 + 40))), fade = pen.createLinearGradient(0, H * (base - high), 0, H * (base + .14));
    fade.addColorStop(0, `rgba(38,44,44,${ink})`); fade.addColorStop(1, 'rgba(38,44,44,0)'); pen.fillStyle = fade;
    pen.beginPath(); pen.moveTo(0, H); for (let x = 0; x <= W; x += 3) pen.lineTo(x, y(x)); pen.lineTo(W, H); pen.fill();
  }
  pen.save(); pen.translate(W * .28, -8); pen.scale(.72, .72); PLANTS.pine(pen, W, H, 11); pen.restore();
  createDragon(DAY).draw(pen, { joints: coiled(W * .47, H * .42, 36), facing: .02, upright: 1, size: 36, time: 1, drawn: 1, eye: 1, glow: .25, lively: .4 }, .5);
  stroke(pen, [[14, H - 24, 34], [W * .4, H - 25, 38], [W * .75, H - 23, 36], [W - 8, H - 25, 26]], { color: '#14100d', ink: 1, dry: .6, seed: 5 });
  wash(pen, 46, H - 25, 12, { color: '#b5342a', ink: 1, seed: 6 }); wash(pen, W / 2, H - 32, 20, { color: '#f7efdc', ink: 1, seed: 8, rim: 0 }); wash(pen, W / 2, H - 32, 8, { color: '#b5342a', ink: 1, seed: 9 });
  spatter(pen, W * .2, H * .2, 60, 14, { ink: .5, size: .7, seed: 3 });
}
