import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { resumePoint } from '../../../shared/listening';
import { clock } from '../../../shared/time';
import type { TrackDetail } from '../../../shared/types';
import { play, player, RATES, setRate, skip, toggle } from '../../player/engine';
import { Button, IconButton } from '../../ui';

/** 播放大按鈕、進度與速度。還沒開始播時顯示上次聽到的位置。 */
export function Listen({ track }: { track: TrackDetail }) {
  const state = player.use(value => value);
  const current = state.track?.id === track.id;
  const position = current ? state.position : track.listen?.completed ? 0 : track.listen?.position || 0;
  const duration = current && state.duration || track.duration;
  const [drag, setDrag] = useState<number | null>(null);
  const slider = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // React 的 onChange 每移動一格就觸發；瀏覽器原生的 change 是放開手才有，拖曳途中才不會一直重新讀取
    const commit = () => { const at = Number(slider.current!.value); setDrag(null); void play(track, at); };
    const input = slider.current!;
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, [track]);

  const status = current ? state.status : 'idle';
  const start = resumePoint(track);
  const label = status === 'playing' ? '暫停' : status === 'loading' ? '讀取中' : status === 'error' ? '再試一次' : status === 'paused' ? '繼續播放'
    : start ? `從 ${clock(start)} 繼續聽` : track.listen?.completed ? '再聽一次' : '開始播放';
  const shown = drag ?? position;
  return (
    <div className="grid grid-cols-1 gap-3">
      <Button size="lg" block icon={status === 'playing' ? Pause : status === 'error' ? RotateCcw : Play} busy={status === 'loading'} className="text-xl [&_svg]:fill-current"
        onClick={() => current && status !== 'idle' ? toggle() : void play(track)}>{label}</Button>
      {status === 'error' && <p role="alert" className="text-center text-bad">{state.error}</p>}
      <div>
        <input ref={slider} type="range" aria-label="播放位置" aria-valuetext={`${clock(shown)}，全長 ${clock(duration)}`} min={0} max={Math.max(1, Math.floor(duration))} step={1} value={Math.floor(shown)}
          onChange={event => setDrag(Number(event.target.value))} style={{ '--at': `${duration ? shown / duration * 100 : 0}%` } as React.CSSProperties} className="h-11 w-full accent-star" />
        <div className="-mt-1 flex justify-between text-sm font-semibold text-muted tabular-nums"><span>{clock(shown)}</span><span>{clock(duration)}</span></div>
        <div className="listen-keys -mt-4 flex items-center justify-center gap-1 text-sm font-semibold text-muted">
          <IconButton label="倒退 10 秒" icon={RotateCcw} disabled={status === 'idle'} onClick={() => skip(-10)} />
          <button type="button" aria-label={`播放速度 ${state.rate} 倍，點一下換下一種`} onClick={() => setRate(RATES[(RATES.indexOf(state.rate) + 1) % RATES.length])} className="min-h-11 rounded-full px-3 tabular-nums transition hover:bg-tint active:scale-95">{state.rate} 倍速</button>
          <IconButton label="快轉 10 秒" icon={RotateCw} disabled={status === 'idle'} onClick={() => skip(10)} />
        </div>
      </div>
    </div>
  );
}
