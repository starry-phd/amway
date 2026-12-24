import { useEffect, useRef } from 'react';
import { Link } from 'wouter';
import { theme } from '../../core/theme';
import { placeOf } from '../../features/rankings/boards';
import { Avatar, Cover, cx } from '../../ui';
import { calm } from '../kit/prefs';
import type { SkinParts } from '../types';
import { paintPeak } from './paint/peak';

const WORD = ['', '一', '二', '三'], TALL = [0, .98, .76, .58];

/** 三座山：第二名、第一名、第三名，照名次一座比一座高，用毛筆現場畫出來。同分就一樣高。 */
export function Podium({ rows }: SkinParts['Podium']) {
  const top = rows.slice(0, 3);
  return (
    <div className="ink-peaks" aria-hidden>
      {[top[1], top[0], top[2]].map((row, i) => {
        const place = placeOf(rows, row);
        const inside = (
          <>
            <span className="ink-peak-hill">
              <Hill tall={TALL[place]} seed={place * 7 + i} delay={[.35, 0, .6][i]} />
              <span className="ink-peak-face">{row.person ? <Avatar person={row.person} size={84} /> : row.photo && <Cover track={row.photo} eager className="size-full" />}</span>
              <b className="ink-peak-place">{WORD[place]}</b>
            </span>
            <b className="ink-peak-name">{row.name}</b><small className="ink-peak-value">{row.label}</small>
          </>
        );
        const look = cx('ink-peak', `ink-peak-${place}`), style = { '--tall': TALL[place], '--wait': `${[.35, 0, .6][i]}s` } as React.CSSProperties;
        return row.href ? <Link key={row.id} href={row.href} tabIndex={-1} className={look} style={style}>{inside}</Link> : <div key={row.id} className={look} style={style}>{inside}</div>;
      })}
    </div>
  );
}

function Hill({ tall, seed, delay }: { tall: number; seed: number; delay: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dark = theme.use(state => state.dark);
  useEffect(() => {
    const { current } = canvas, pen = current!.getContext('2d')!, begin = performance.now() + delay * 1000;
    let frame = 0;
    const draw = (now: number) => {
      const t = calm() ? 1 : Math.max(0, Math.min(1, (now - begin) / 1100));
      pen.clearRect(0, 0, current!.width, current!.height);
      paintPeak(pen, current!.width, current!.height, tall, seed, 1 - (1 - t) ** 2, dark ? '#dcc384' : '#1b1713');
      if (t < 1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [tall, seed, delay, dark]);
  return <canvas ref={canvas} width={300} height={360} />;
}
