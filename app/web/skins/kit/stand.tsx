import type { ComponentType } from 'react';
import { Link } from 'wouter';
import { placeOf, type Row } from '../../features/rankings/boards';
import { Avatar, Cover, cx } from '../../ui';
import type { SkinParts } from '../types';
import './stand.css';

const WAIT = [.3, .65, 0];
/** 前三名的頒獎台：第二、第一、第三。同分就同名次、一樣高。Block 是台座，Over 是頭上的東西（星星、皇冠……）。 */
export function createStand({ look, Block, Over }: { look: string; Block?: ComponentType<{ place: number }>; Over?: ComponentType<{ place: number }> }) {
  return function Podium({ rows }: SkinParts['Podium']) {
    const top = rows.slice(0, 3);
    return (
      <div className={cx('stand', look)} aria-hidden>
        {[top[1], top[0], top[2]].map((row, i) => {
          const place = placeOf(rows, row), look = cx('stand-one', `stand-${place}`), style = { '--wait': `${WAIT[i]}s`, '--place': place } as React.CSSProperties, inside = <One row={row} place={place} Block={Block} Over={Over} />;
          return row.href ? <Link key={row.id} href={row.href} tabIndex={-1} className={look} style={style}>{inside}</Link> : <div key={row.id} className={look} style={style}>{inside}</div>;
        })}
      </div>
    );
  };
}
const One = ({ row, place, Block, Over }: { row: Row; place: number; Block?: ComponentType<{ place: number }>; Over?: ComponentType<{ place: number }> }) => (
  <>
    <span className="stand-face">{Over && <Over place={place} />}<span className="stand-photo">{row.person ? <Avatar person={row.person} size={96} /> : row.photo && <Cover track={row.photo} eager className="size-full" />}</span></span>
    <b className="stand-name">{row.name}</b><small className="stand-value">{row.label}</small>
    <span className="stand-block">{Block ? <Block place={place} /> : <b>{place}</b>}</span>
  </>
);
