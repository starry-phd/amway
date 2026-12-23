import { Link } from 'wouter';
import { placeOf } from '../../features/rankings/boards';
import { Avatar, Cover, cx } from '../../ui';
import type { SkinParts } from '../types';

/** 頒獎台：第二名、第一名、第三名，從地面升起來。同分就站一樣高。 */
export function Podium({ rows }: SkinParts['Podium']) {
  const top = rows.slice(0, 3);
  return (
    <div className="podium" aria-hidden>
      {[top[1], top[0], top[2]].map((row, i) => {
        const place = placeOf(rows, row);
        const inside = (
          <>
            <span className="podium-face">{row.person ? <Avatar person={row.person} size={76} /> : row.photo && <Cover track={row.photo} eager className="size-full" />}</span>
            <b className="podium-name">{row.name}</b>
            <span className="podium-block"><i /><i /><i /><b>{place}</b><small>{row.label}</small></span>
          </>
        );
        const look = cx('podium-spot', `podium-${place}`), style = { animationDelay: `${[.25, .45, .1][i]}s` };
        return row.href ? <Link key={row.id} href={row.href} tabIndex={-1} className={look} style={style}>{inside}</Link> : <div key={row.id} className={look} style={style}>{inside}</div>;
      })}
    </div>
  );
}
