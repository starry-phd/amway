import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { clock } from '../../shared/time';

const STEPS: Record<string, number> = { ArrowLeft: -10, ArrowDown: -10, ArrowRight: 10, ArrowUp: 10, PageDown: -60, PageUp: 60, Home: -Infinity, End: Infinity };

/** 播放進度。手指按著往左右拖就會移動，不必剛好按到圓點，輕碰也不會跳走；滑鼠則是點哪裡到哪裡。 */
export function SeekBar({ position, duration, onSeek }: { position: number; duration: number; onSeek: (position: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const drag = useRef<{ x: number; from: number } | null>(null);
  const shown = draft ?? position;
  const clamp = (value: number) => Math.min(duration, Math.max(0, value));

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (!duration || event.button) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const from = event.pointerType === 'mouse' ? clamp((event.clientX - left) / width * duration) : position;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, from };
    setDraft(from);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) setDraft(clamp(drag.current.from + (event.clientX - drag.current.x) / event.currentTarget.clientWidth * duration));
  };
  const up = () => {
    if (drag.current && draft !== null && Math.abs(draft - position) >= 1) onSeek(draft);
    drag.current = null;
    setDraft(null);
  };
  const cancel = () => { drag.current = null; setDraft(null); };
  const key = (event: KeyboardEvent) => {
    const step = STEPS[event.key];
    if (step === undefined) return;
    event.preventDefault();
    onSeek(clamp(position + step));
  };

  const percent = duration ? shown / duration * 100 : 0;
  return (
    <div>
      <div role="slider" tabIndex={0} aria-label="播放進度" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(shown)} aria-valuetext={`${clock(shown)}，全長 ${clock(duration)}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onKeyDown={key}
        className="group relative flex h-11 cursor-pointer touch-none select-none items-center">
        <span className="relative h-2 w-full rounded-full bg-line"><span className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${percent}%` }} /></span>
        <span style={{ left: `${percent}%` }} className={`absolute size-6 -translate-x-1/2 rounded-full border-4 border-surface bg-brand shadow-md ring-1 ring-line transition-transform ${draft === null ? 'group-hover:scale-110' : 'scale-125'}`} />
        {draft !== null && <span style={{ left: `${Math.min(92, Math.max(8, percent))}%` }} className="absolute -top-7 -translate-x-1/2 rounded-full bg-ink px-3 py-0.5 font-bold tabular-nums text-page">{clock(shown)}</span>}
      </div>
      <div className="-mt-1 flex justify-between font-semibold tabular-nums text-muted" aria-hidden><span>{clock(shown)}</span><span>{clock(duration)}</span></div>
    </div>
  );
}
