import { ChevronRight, MoonStar, RotateCcw, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createStore } from '../core/store';
import { cx, Switch } from '../ui';
import { player, RATES, setAutoNext, setRate, setSleep, skip } from './engine';

/**
 * 錄音頁上的播放控制看不看得到。看得到時，畫面下方就不再放一條播放列：
 * 一場錄音只有一層，全部功能都在錄音頁（擁有者 2026-12-25 指定）。
 */
export const controls = createStore({ /** 哪一場的控制在畫面上；沒有打開錄音頁就是空的。 */ id: '', seen: false });
export function useControls(id: string): RefObject<HTMLDivElement | null> {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 被底部選單蓋住的不算看得到
    const watch = new IntersectionObserver(([entry]) => controls.set({ id, seen: entry.isIntersecting }), { rootMargin: '0px 0px -80px' });
    watch.observe(box.current!);
    return () => { watch.disconnect(); controls.set({ id: '', seen: false }); };
  }, [id]);
  return box;
}

export function Skip({ seconds, disabled }: { seconds: number; disabled?: boolean }) {
  const Icon = seconds < 0 ? RotateCcw : RotateCw, many = Math.abs(seconds);
  return (
    <button type="button" disabled={disabled} aria-label={`${seconds < 0 ? '倒退' : '前進'} ${many} 秒`} onClick={() => skip(seconds)} className="relative grid size-[min(3.25rem,15vw)] place-items-center rounded-full text-ink transition hover:bg-tint active:scale-90 disabled:opacity-40">
      <Icon className="size-[78%]" strokeWidth={1.4} aria-hidden /><span className="absolute translate-y-px text-[min(.85rem,3.8vw)] font-bold tabular-nums" aria-hidden>{many}</span>
    </button>
  );
}

const Option = ({ active, onClick, children, label }: { active: boolean; onClick: () => void; children: ReactNode; label?: string }) => (
  <button type="button" aria-pressed={active} aria-label={label} onClick={onClick} className={cx('min-h-11 min-w-0 flex-1 whitespace-nowrap rounded-full px-1 font-semibold tabular-nums transition', active ? 'bg-brand text-white' : 'bg-tint text-brand-ink')}>{children}</button>
);

export function Speeds() {
  const rate = player.use(state => state.rate);
  return (
    // 放不下一排六個時就分成兩排，一排三個
    <div className="@container"><div className="grid grid-cols-3 gap-1.5 text-[min(1rem,3.7vw)] @min-[16rem]:grid-cols-6" role="group" aria-label="播放速度">
      {RATES.map(value => <Option key={value} active={rate === value} label={`${value} 倍速`} onClick={() => setRate(value)}>{value}x</Option>)}
    </div></div>
  );
}

/** 睡眠計時和播完接著播。 */
export function Habits() {
  const { sleep, autoNext } = player.use(state => state);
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
    <div className="border-t border-white/12 pt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-12 w-full items-center gap-3 text-left font-semibold"><MoonStar className="size-6 text-brand-ink" aria-hidden /><span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3"><span className="shrink-0">睡眠計時</span><span className={state ? 'text-brand-ink' : 'font-normal text-muted'}>{state || '沒有設定'}</span></span><ChevronRight className={cx('size-5 text-muted transition', open && 'rotate-90')} aria-hidden /></button>
      {open && <div className="my-2 flex flex-wrap gap-2">
        {[15, 30, 60].map(minutes => <Option key={minutes} active={false} onClick={() => choose(minutes)}>{minutes} 分</Option>)}
        <Option active={sleep === 'end'} onClick={() => choose('end')}><span className="px-3">播完這場</span></Option>
        {sleep && <Option active={false} onClick={() => choose(null)}><span className="px-3">取消計時</span></Option>}
      </div>}
      <Switch label="播完隨機播下一場" checked={autoNext} onChange={setAutoNext} />
    </div>
  );
}
