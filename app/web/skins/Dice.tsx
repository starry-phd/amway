/** 每一面的點，位置是百分比。對面加起來是七，和真的骰子一樣。 */
const L = 27, M = 50, R = 73;
const FACES: [turn: string, dots: [number, number][]][] = [
  ['rotateY(0deg)', [[M, M]]], ['rotateY(180deg)', [[L, L], [R, L], [L, M], [R, M], [L, R], [R, R]]],
  ['rotateY(90deg)', [[L, L], [R, R]]], ['rotateY(-90deg)', [[L, L], [R, L], [M, M], [L, R], [R, R]]],
  ['rotateX(90deg)', [[L, R], [M, M], [R, L]]], ['rotateX(-90deg)', [[L, L], [R, L], [L, R], [R, R]]]
];
const paint = (dots: [number, number][]) => dots.map(([x, y]) => `radial-gradient(circle at ${x}% ${y}%, ${dots.length === 1 ? 'var(--red) 15%, #0000 16.5%' : 'var(--dot) 9%, #0000 10.5%'})`).join();

/** 「隨機」的小預覽：每一款介面的顏色在轉，一顆骰子一直滾。 */
export const Dice = () => (
  <span aria-hidden className="skin-preview skin-dice">
    <span className="skin-dice-hop"><span className="skin-dice-cube">
      {FACES.map(([turn, dots]) => <i key={turn} style={{ transform: `${turn} translateZ(var(--half))`, backgroundImage: paint(dots) }} />)}
      {FACES.map(([turn]) => <b key={turn} style={{ transform: `${turn} translateZ(calc(var(--half) * .97))` }} />)}
    </span></span>
  </span>
);
