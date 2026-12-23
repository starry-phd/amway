import { useEffect, useRef } from 'react';
import { theme } from '../../core/theme';
import { player } from '../../player/engine';
import { Cover, cx } from '../../ui';
import type { SkinParts } from '../types';
import { ensoPath } from './masks';
import { stroke } from './paint/brush';
import { sealColor } from './stage';

/** 圓相：禪畫裡一筆畫成的圓。聽了多少，這一筆就畫到哪裡；播放時墨會一圈一圈漾開。 */
export function Enso({ track, place }: SkinParts['Artwork']) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dark = theme.use(state => state.dark), palette = theme.use(state => state.palette);
  const playing = player.use(state => state.track?.id === track.id && state.status === 'playing');
  const heard = player.use(state => { const at = state.track?.id === track.id ? state.position : track.listen?.position || 0; return track.duration ? Math.round(at / track.duration * 200) / 200 : 0; });
  useEffect(() => {
    const pen = canvas.current!.getContext('2d')!, size = canvas.current!.width, thick = size * .062;
    pen.clearRect(0, 0, size, size);
    stroke(pen, ensoPath(size, thick), { color: dark ? '#dcc384' : '#1b1713', ink: .3, dry: .7, seed: 14 });
    if (heard > .004) stroke(pen, ensoPath(size, thick).map(([x, y, w]) => [x, y, w * 1.08] as const), { color: sealColor(), ink: .95, dry: .34, seed: 21, to: Math.min(1, heard) });
  }, [heard, dark, palette]);
  return (
    <div className={cx('ink-circle', `ink-circle-${place}`, playing && 'ink-singing')}>
      <span className="ink-ripples" aria-hidden><i /><i /><i /></span>
      <span className="ink-moon"><Cover track={track} full eager /></span>
      <canvas ref={canvas} width={680} height={680} className="ink-round" aria-hidden />
    </div>
  );
}
