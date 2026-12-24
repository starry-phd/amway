import { Bookmark, ChevronRight, Heart, LoaderCircle, MoonStar, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import type { Track } from '../../shared/types';
import { to } from '../core/links';
import { keys, queryClient, useTracks } from '../core/query';
import { toggleFavorite, toggleLike } from '../features/shared/actions';
import { afterSheet } from '../features/shared/urlState';
import { Sheet, Switch, Tip, cx } from '../ui';
import { Artwork } from './Artwork';
import { expand, neighbour, playNeighbour, player, RATES, setAutoNext, setRate, setSleep, skip, toggle } from './engine';
import { OFFLINE_HELP, useOffline } from './SaveOffline';
import { SeekBar } from './SeekBar';

/** 播放器記的是開始播放當下的資料；按讚、收藏要看最新的。 */
function useLatest(track: Track): Track {
  const listed = useTracks().data?.find(item => item.id === track.id);
  return listed ?? queryClient.getQueryData<Track>(keys.track(track.id)) ?? track;
}

function Skip({ seconds }: { seconds: number }) {
  const Icon = seconds < 0 ? RotateCcw : RotateCw;
  return (
    <button type="button" aria-label={`${seconds < 0 ? '倒退' : '前進'} ${Math.abs(seconds)} 秒`} onClick={() => skip(seconds)} className="relative grid size-[min(3.5rem,15vw)] place-items-center rounded-full text-ink transition hover:bg-tint active:scale-90">
      <Icon className="size-[78%]" strokeWidth={1.4} aria-hidden /><span className="absolute translate-y-px text-[min(.875rem,4vw)] font-bold tabular-nums" aria-hidden>{Math.abs(seconds)}</span>
    </button>
  );
}

const Option = ({ active, onClick, children, label }: { active: boolean; onClick: () => void; children: ReactNode; label?: string }) => (
  <button type="button" aria-pressed={active} aria-label={label} onClick={onClick} className={cx('min-h-11 min-w-0 flex-1 whitespace-nowrap rounded-full px-1 font-semibold tabular-nums transition', active ? 'bg-brand text-white' : 'bg-tint text-brand-ink')}>{children}</button>
);

function Sleep() {
  const sleep = player.use(state => state.sleep);
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    if (typeof sleep !== 'number') return;
    const timer = setInterval(() => tick(n => n + 1), 10_000);
    return () => clearInterval(timer);
  }, [sleep]);
  const choose = (value: number | 'end' | null) => { setSleep(value); setOpen(false); };
  const state = sleep === 'end' ? '播完這場就停' : sleep ? `${Math.max(1, Math.ceil((sleep - Date.now()) / 60_000))} 分鐘後停` : '';
  return (
    <div className="grid gap-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-12 items-center gap-3 text-left font-semibold"><MoonStar className="size-6 text-brand-ink" aria-hidden /><span className="flex-1">睡眠計時</span><span className={state ? 'text-brand-ink' : 'font-normal text-muted'}>{state || '沒有設定'}</span><ChevronRight className={cx('size-5 text-muted transition', open && 'rotate-90')} aria-hidden /></button>
      {open && <div className="flex flex-wrap gap-2">
        {[15, 30, 60].map(minutes => <Option key={minutes} active={false} onClick={() => choose(minutes)}>{minutes} 分</Option>)}
        <Option active={sleep === 'end'} onClick={() => choose('end')}><span className="px-3">播完這場</span></Option>
        {sleep && <Option active={false} onClick={() => choose(null)}><span className="px-3">取消計時</span></Option>}
      </div>}
    </div>
  );
}

function Now({ track: started }: { track: Track }) {
  const track = useLatest(started);
  const { status, error, rate, autoNext } = player.use(state => state);
  const [previous, next] = [neighbour(-1), neighbour(1)];
  const playing = status === 'playing';
  const [, go] = useLocation();
  const page = to.track(track.id);
  const offline = useOffline(track);
  const action = 'inline-flex min-h-12 items-center justify-center gap-[.4em] whitespace-nowrap rounded-full bg-tint px-[.85em] font-semibold text-brand-ink transition active:scale-95';
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-[15rem_1fr] sm:gap-x-8">
      <div className="grid content-start justify-items-center gap-4 text-center">
        <span className="relative w-full max-w-56 sm:max-w-none">
          <Artwork track={track} place="player" />
        </span>
        <div className="w-full">
          <Link href={page} onClick={event => { event.preventDefault(); expand(false); afterSheet(() => go(page)); }} className="inline-flex min-h-11 items-center gap-1 text-xl font-bold leading-snug"><span className="line-clamp-2 text-balance">{track.title}</span><ChevronRight className="size-5 shrink-0 text-muted" aria-hidden /></Link>
          <p className="font-medium text-brand-ink">{track.speakers.join('、')}{track.speakerRank && <span className="ml-1.5 text-sm text-muted">{track.speakerRank}</span>}</p>
        </div>
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <SeekBar />
        {error && <p role="status" className={cx('text-center font-medium', status === 'error' ? 'text-bad' : 'text-muted')}>{error}</p>}
        <div className="flex items-center justify-between sm:justify-center sm:gap-3">
          <Skip seconds={-30} /><Skip seconds={-10} />
          <button type="button" onClick={toggle} aria-label={playing || status === 'loading' ? '暫停' : '播放'} className="play-orb grid size-[min(5rem,21vw)] place-items-center rounded-full bg-brand text-white shadow-[0_14px_30px_-12px_var(--glow)] transition active:scale-95">
            {status === 'loading' ? <LoaderCircle className="size-9 animate-spin" aria-hidden /> : playing ? <Pause className="size-9" fill="currentColor" aria-hidden /> : <Play className="size-9 translate-x-0.5" fill="currentColor" aria-hidden />}
          </button>
          <Skip seconds={10} /><Skip seconds={30} />
        </div>
        <div className="flex gap-1.5 text-[min(1rem,3.7vw)]" role="group" aria-label="播放速度">
          {RATES.map(value => <Option key={value} active={rate === value} label={`${value} 倍速`} onClick={() => setRate(value)}>{value}x</Option>)}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {([[previous, -1, '上一場', SkipBack], [next, 1, '下一場', SkipForward]] as const).map(([target, step, label, Icon]) => (
            <button key={label} type="button" disabled={!target} onClick={() => playNeighbour(step)} className={cx('flex min-h-14 min-w-0 items-center gap-2.5 rounded-2xl border border-line px-3 text-left transition hover:border-brand active:scale-[.98] disabled:opacity-40', step > 0 && 'flex-row-reverse text-right')}>
              <Icon className="size-6 shrink-0 text-brand-ink" fill="currentColor" aria-hidden /><span className="min-w-0 flex-1"><b className="block text-sm">{label}</b><span className="block truncate text-sm text-muted">{target?.title || '沒有了'}</span></span>
            </button>
          ))}
        </div>
        {/* 三顆放同一列：字級放大或手機比較窄時，字跟著縮，不換行 */}
        <div className="flex gap-2 text-[min(1rem,3.9vw)] [&_svg]:size-[1.25em]">
          <button type="button" aria-pressed={track.liked} aria-label={`按讚，目前 ${track.likes}`} onClick={() => void toggleLike(track)} className={action}><Heart fill={track.liked ? 'currentColor' : 'none'} aria-hidden />{track.likes}</button>
          <button type="button" aria-pressed={track.favorited} onClick={() => void toggleFavorite(track)} className={action}><Bookmark fill={track.favorited ? 'currentColor' : 'none'} aria-hidden />{track.favorited ? '已收藏' : '收藏'}</button>
          {offline && <span className="relative inline-flex min-w-0 items-center">
            <button type="button" aria-label={offline.label} onClick={offline.run} className={cx(action, 'pr-[2.3em]!')}><offline.icon aria-hidden /><span className="tabular-nums">{offline.text}</span></button>
            <Tip about="離線播放" className="absolute! right-[.8em]">{OFFLINE_HELP}</Tip>
          </span>}
        </div>
        <div className="border-t border-line pt-2">
          <Sleep />
          <Switch label="播完自動播下一場" checked={autoNext} onChange={setAutoNext} />
        </div>
      </div>
    </div>
  );
}

export function PlayerSheet() {
  const track = player.use(state => state.track);
  const expanded = player.use(state => state.expanded);
  return <Sheet open={expanded && Boolean(track)} onClose={() => expand(false)} title="正在播放" wide>{track && <Now track={track} />}</Sheet>;
}
