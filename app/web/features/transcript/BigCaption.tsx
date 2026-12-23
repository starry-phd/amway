import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { useEffect } from 'react';
import type { Sentence } from '../../../shared/transcripts';
import type { TrackDetail } from '../../../shared/types';
import { play, player, skip, toggle } from '../../player/engine';
import { cx, IconButton, Sheet } from '../../ui';

/** 開著大字幕時螢幕不要自己變暗；不支援的手機就照平常。 */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, ended = false;
    const request = () => { if (!document.hidden) navigator.wakeLock.request('screen').then(value => { if (ended) void value.release(); else lock = value; }, () => undefined); };
    request();
    document.addEventListener('visibilitychange', request); // 切到別的 App 會自動失效，回來要重新申請
    return () => { ended = true; document.removeEventListener('visibilitychange', request); void lock?.release(); };
  }, [on]);
}

/** 放大字幕：一次只看一句，字很大，不用跟著找。 */
export function BigCaption({ track, sentences, active, open, onClose }: { track: TrackDetail; sentences: Sentence[]; active: number; open: boolean; onClose: () => void }) {
  const playing = player.use(state => state.track?.id === track.id && (state.status === 'playing' || state.status === 'loading'));
  useWakeLock(open && playing);
  const line = (offset: number) => sentences[active + offset]?.text || '';
  return (
    <Sheet open={open} onClose={onClose} title="大字幕" wide footer={
      <div className="flex flex-1 items-center justify-center gap-6">
        <IconButton label="倒退 15 秒" icon={RotateCcw} disabled={active < 0} className="size-14" onClick={() => skip(-15)} />
        <button type="button" aria-label={playing ? '暫停' : '播放'} onClick={() => active < 0 ? void play(track) : toggle()} className="grid size-18 place-items-center rounded-full bg-brand text-white shadow-float transition active:scale-95">
          {playing ? <Pause className="size-9" fill="currentColor" aria-hidden /> : <Play className="ml-1 size-9" fill="currentColor" aria-hidden />}
        </button>
        <IconButton label="快轉 15 秒" icon={RotateCw} disabled={active < 0} className="size-14" onClick={() => skip(15)} />
      </div>}>
      <div aria-live="off" className="grid min-h-[52dvh] content-center gap-8 text-center sm:min-h-[45dvh]">
        <p className="text-xl leading-relaxed text-muted">{line(-1)}</p>
        <p key={active} className={cx('animate-fade text-balance break-words font-extrabold leading-snug', line(0).length > 20 ? 'text-3xl sm:text-5xl' : 'text-4xl sm:text-6xl')}>{line(0) || '按播放，字幕會跟著出現'}</p>
        <p className="text-xl leading-relaxed text-muted">{line(1)}</p>
      </div>
    </Sheet>
  );
}
