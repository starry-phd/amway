import { part } from '../skins/runtime';
import { Cover, cx } from '../ui';
import { player } from './engine';

/** 講師的大張照片：錄音頁外面有兩圈光環，播放器裡播放時會發光。 */
export const Artwork = part('Artwork', function FlatArtwork({ track, place }) {
  const playing = player.use(state => state.status === 'playing');
  return place === 'page'
    ? <>
        {[1.1, 2.2].map(size => <span key={size} aria-hidden style={{ inset: `-${size}rem` }} className="absolute rounded-[2.75rem] border border-white/10" />)}
        <Cover track={track} full eager className="relative rounded-3xl shadow-float" />
      </>
    : <>
        <span aria-hidden className={cx('absolute -inset-3 rounded-[2.2rem] bg-[var(--glow)] blur-xl transition duration-700', playing ? 'opacity-100' : 'opacity-40')} />
        <Cover track={track} full eager className="relative rounded-[1.75rem] shadow-float" />
      </>;
});
