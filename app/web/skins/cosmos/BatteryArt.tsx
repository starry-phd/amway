import type { SkinParts } from '../types';

/** 裝著能量的玻璃槽：電池愈多，液面愈高，會晃動、會冒泡。用對數，十顆和一千顆都看得出差別。 */
export function BatteryArt({ amount }: SkinParts['BatteryArt']) {
  const level = Math.min(.94, .12 + Math.log10(Math.max(1, amount)) * .24);
  return (
    <span className="cell" aria-hidden style={{ '--level': `${level * 100}%` } as React.CSSProperties}>
      <span className="cell-cap" />
      <span className="cell-glass"><span className="cell-fluid"><i /><i /></span>{[0, 1, 2, 3, 4, 5].map(i => <u key={i} style={{ left: `${14 + i * 13}%`, animationDelay: `${i * -.7}s`, animationDuration: `${2.6 + i % 3 * .8}s` }} />)}<span className="cell-shine" /></span>
      <span className="cell-cap cell-base" />
    </span>
  );
}
