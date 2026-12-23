import { CircleAlert, CircleCheck, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { queryClient, keys } from '../core/query';
import { createStore } from '../core/store';
import { cue } from '../skins/cue';
import type { SessionInfo } from '../../shared/types';
import { Button, Sheet, cx } from './index';

type Toast = { id: number; kind: 'ok' | 'error' | 'reward'; message: ReactNode; action?: { label: string; run: () => void }; ms: number };
type Question = { title: string; body?: ReactNode; confirm: string; cancel?: string; danger?: boolean; answer: (yes: boolean) => void };
const feedback = createStore<{ toasts: Toast[]; question: Question | null }>({ toasts: [], question: null });
let next = 1;

const dismiss = (id: number) => feedback.set(state => ({ toasts: state.toasts.filter(toast => toast.id !== id) }));
function show(kind: Toast['kind'], message: ReactNode, action?: Toast['action']) {
  const seconds = queryClient.getQueryData<SessionInfo>(keys.session)?.settings.toastSeconds || 2;
  const toast: Toast = { id: next++, kind, message, action, ms: Math.max(kind === 'error' || action ? 5000 : 2200, seconds * 1000) };
  feedback.set(state => ({ toasts: [...state.toasts.slice(-2), toast] }));
  cue(kind);
  setTimeout(() => dismiss(toast.id), toast.ms);
}

export const toast = {
  ok: (message: ReactNode, action?: Toast['action']) => show('ok', message, action),
  error: (error: unknown) => { if ((error as Error)?.name !== 'AbortError') show('error', typeof error === 'string' ? error : (error as Error)?.message || '操作沒有成功，請再試一次'); },
  /** 拿到電池時的提示。 */
  reward: (message: ReactNode) => show('reward', message)
};

/** 重要操作前先問：`if (await confirm({ title: '刪除這則留言？', confirm: '刪除', danger: true })) …` */
export function confirm(question: Omit<Question, 'answer'>): Promise<boolean> {
  feedback.get().question?.answer(false);
  return new Promise(resolve => feedback.set({ question: { ...question, answer: yes => { feedback.set({ question: null }); resolve(yes); } } }));
}

const ICONS = { ok: CircleCheck, error: CircleAlert, reward: Sparkles };

export function FeedbackHost() {
  const toasts = feedback.use(state => state.toasts);
  const question = feedback.use(state => state.question);
  const [shown, setShown] = useState<Question | null>(null);
  useEffect(() => { if (question) setShown(question); }, [question]);
  // 視窗（dialog）會蓋住整個畫面；提示用 popover 重新疊到最上層，開著視窗時才看得到
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => { if (toasts.length) { host.current?.hidePopover?.(); host.current?.showPopover?.(); } }, [toasts.length]);
  return (
    <>
      <div ref={host} popover="manual" aria-live="polite" className={cx(toasts.length ? 'grid' : 'hidden', 'pointer-events-none fixed inset-x-0 top-auto m-0 h-auto w-full justify-items-center gap-2 overflow-visible border-0 bg-transparent px-4 py-0 text-inherit bottom-[calc(var(--bar)+5.5rem)]')}>
        {toasts.map(({ id, kind, message, action, ms }) => {
          const Icon = ICONS[kind];
          return (
            <div key={id} role={kind === 'error' ? 'alert' : 'status'} className={cx(`ui-toast ui-toast-${kind} pointer-events-auto relative flex max-w-md animate-rise items-center gap-3 overflow-hidden rounded-2xl py-3 pl-4 pr-2 font-medium shadow-float`, kind === 'reward' ? 'bg-brand text-white' : 'bg-[#1b2233] text-white')}>
              <Icon className={cx('size-6 shrink-0', kind === 'error' ? 'text-[#ff9d96]' : kind === 'reward' ? 'text-[#ffe08a]' : 'text-[#7fe0b3]')} aria-hidden />
              <span className="min-w-0 flex-1 whitespace-pre-line">{message}</span>
              {action && <button type="button" className="min-h-11 rounded-full px-3 font-bold underline underline-offset-4" onClick={() => { dismiss(id); action.run(); }}>{action.label}</button>}
              <button type="button" aria-label="關閉提示" className="grid size-11 place-items-center rounded-full" onClick={() => dismiss(id)}><X className="size-5" aria-hidden /></button>
              <span aria-hidden style={{ animationDuration: `${ms}ms` }} className="absolute inset-x-0 bottom-0 h-1 origin-left animate-[toast-bar_linear_forwards] bg-white/35" />
            </div>
          );
        })}
      </div>
      <Sheet open={Boolean(question)} onClose={() => question?.answer(false)} title={shown?.title || ''}
        footer={shown && <><Button block variant="outline" className="break-keep" onClick={() => shown.answer(false)}>{shown.cancel || '取消'}</Button><Button block variant={shown.danger ? 'danger' : 'primary'} className="break-keep" onClick={() => shown.answer(true)}>{shown.confirm}</Button></>}>
        <div className="whitespace-pre-line text-muted">{shown?.body || '這個動作會立刻生效。'}</div>
      </Sheet>
    </>
  );
}
