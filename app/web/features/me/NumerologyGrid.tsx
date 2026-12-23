import { numerology } from '../../../shared/numerology';
import { cx } from '../../ui';

const ROWS = [[1, 4, 7], [2, 5, 8], [3, 6, 9]];
/** 圈線顏色是這套命數圖的固定含義，不跟著主題變。 */
const RINGS = [
  { name: '先天數', stroke: 'stroke-ink', dot: 'border-ink' },
  { name: '生日數', stroke: 'stroke-star', dot: 'border-star' },
  { name: '星座數', stroke: 'stroke-violet-600 dark:stroke-violet-400', dot: 'border-violet-600 dark:border-violet-400' },
  { name: '天賦數', stroke: 'stroke-lime-600 dark:stroke-lime-400', dot: 'border-lime-600 dark:border-lime-400' },
  { name: '命數', stroke: 'stroke-bad', dot: 'border-bad' }
];

/** 命數九宮格：數字外圍每有一圈，就代表它在那一項出現一次。 */
export function NumerologyGrid({ birthday }: { birthday: string }) {
  const result = numerology(birthday);
  if (!result) return null;
  const { zodiac, talentNumber, lifeNumber, birthdayNumber, zodiacNumber, counts } = result;
  const talent = String(talentNumber).split('').map(Number);
  const times = (n: number) => [counts[n], Number(n === birthdayNumber), Number(n === zodiacNumber), talent.filter(digit => digit === n).length, Number(n === lifeNumber)];
  return (
    <div className="grid gap-5 sm:grid-cols-[1fr_15rem] sm:items-center">
      <dl className="grid grid-cols-3 gap-3 text-center sm:order-2 sm:grid-cols-1">
        {[['星座', zodiac], ['天賦數', talentNumber], ['命數', lifeNumber]].map(([label, value]) => (
          <div key={label} className="rounded-2xl bg-sunken px-2 py-3"><dt className="text-sm text-muted">{label}</dt><dd className="text-xl font-bold tabular-nums">{value}</dd></div>
        ))}
      </dl>
      <div>
        <div className="mx-auto grid max-w-72 grid-cols-3 gap-2">
          {ROWS.flat().map(n => {
            const each = times(n);
            const lines = each.flatMap((count, i) => Array.from({ length: count }, () => RINGS[i].stroke));
            return (
              <svg key={n} viewBox="0 0 100 100" role="img" aria-label={`${n}：${each.map((count, i) => count ? `${RINGS[i].name} ${count} 圈` : '').filter(Boolean).join('、') || '沒有'}`} className={cx('rounded-2xl bg-sunken', !lines.length && 'opacity-45')}>
                {lines.map((stroke, i) => <circle key={i} cx="50" cy="50" r={lines.length === 1 ? 27 : 20 + i * 24 / (lines.length - 1)} fill="none" strokeWidth={lines.length > 7 ? 1.6 : 2.6} className={stroke} />)}
                <text x="50" y="51" dominantBaseline="central" textAnchor="middle" fontSize="25" fontWeight="800" className={n === lifeNumber ? 'fill-bad' : 'fill-ink'}>{n}</text>
              </svg>
            );
          })}
        </div>
        <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-muted">
          {RINGS.map(({ name, dot }) => <li key={name} className="flex items-center gap-1.5"><span aria-hidden className={cx('size-3.5 rounded-full border-2', dot)} />{name}</li>)}
        </ul>
      </div>
    </div>
  );
}
