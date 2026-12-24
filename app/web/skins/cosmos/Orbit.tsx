import { player } from '../../player/engine';
import { Cover, cx } from '../../ui';
import type { SkinParts } from '../types';
import { gemStyle } from '../kit/gems';

/** 講師照片像一顆星球浮在中間，兩道光環真的從前面繞到後面；播放時轉得更快、更亮。 */
export function Orbit({ track, place }: SkinParts['Artwork']) {
  const playing = player.use(state => state.track?.id === track.id && state.status === 'playing');
  return (
    <div className={cx('orbit tilt', `orbit-${place}`, playing && 'orbit-on')} style={gemStyle(track.speakerRank)}>
      <span className="orbit-aura" aria-hidden />
      <div className="orbit-world">
        <span className="orbit-ring" aria-hidden><i /><i /></span>
        <span className="orbit-ring" aria-hidden><i /></span>
        <div className="orbit-photo">
          {[1, 2, 3].map(layer => <span key={layer} className="orbit-edge" style={{ '--layer': layer } as React.CSSProperties} aria-hidden />)}
          <Cover track={track} full eager />
          <span className="star-foil" aria-hidden />
        </div>
      </div>
    </div>
  );
}
