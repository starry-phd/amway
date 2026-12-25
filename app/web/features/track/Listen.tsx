import { Pause, Play, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import { resumePoint } from '../../../shared/listening';
import { clock } from '../../../shared/time';
import type { TrackDetail } from '../../../shared/types';
import { Habits, Skip, Speeds, useControls } from '../../player/Controls';
import { play, player, seek, toggle } from '../../player/engine';
import { SeekBar } from '../../player/SeekBar';
import { Button } from '../../ui';

/** 播放的全部功能都在這裡，不再另外開一個播放器視窗。children 放在播放大按鈕旁邊。 */
export function Listen({ track, children }: { track: TrackDetail; children?: ReactNode }) {
  const state = player.use(value => value);
  const current = state.track?.id === track.id;
  const position = current ? state.position : track.listen?.completed ? 0 : track.listen?.position || 0;
  const duration = current && state.duration || track.duration;
  const box = useControls(track.id);
  const status = current ? state.status : 'idle';
  // 播放器裡的位置可能剛被拖過，比上次的紀錄準
  const start = current ? position : resumePoint(track);
  const label = status === 'playing' ? '暫停' : status === 'loading' ? '讀取中' : status === 'error' ? '再試一次' : status === 'paused' ? '繼續播放'
    : start ? `從 ${clock(start)} 繼續聽` : track.listen?.completed ? '再聽一次' : '開始播放';
  return (
    <div ref={box} className="grid grid-cols-1 gap-3">
      {/* 兩個按鈕的字各一行放得下就並排，放不下就各佔一排 */}
      <div className="flex flex-wrap gap-2 [&>*]:flex-[1_1_max-content]"><Button size="lg" icon={status === 'playing' ? Pause : status === 'error' ? RotateCcw : Play} busy={status === 'loading'} className="gap-2! break-keep px-3! text-xl [&_svg]:fill-current"
        onClick={() => current ? toggle() : void play(track)}>{label}</Button>{children}</div>
      {current && state.error && <p role="status" className={status === 'error' ? 'text-center text-bad' : 'text-center text-muted'}>{state.error}</p>}
      <SeekBar position={position} duration={duration} onSeek={at => current ? seek(at) : void play(track, at)} />
      <div className="listen-keys flex items-center justify-around">{[-30, -10, 10, 30].map(seconds => <Skip key={seconds} seconds={seconds} disabled={!current} />)}</div>
      <Speeds />
      <Habits />
    </div>
  );
}
