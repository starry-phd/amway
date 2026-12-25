import { X, Star, LoaderCircle, CircleAlert, BatteryCharging, ChevronDown, type LucideIcon } from 'lucide-react';
import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link } from 'wouter';
import type { Person } from '../../shared/types';
import { formatBatteries } from '../../shared/battery';
import { cue } from '../skins/cue';
import { ScrollRow } from './ScrollRow';
import { Tip } from './Tip';

export { ScrollRow, Tip };

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

// ── 按鈕 ────────────────────────────────────────────────────────────────────

const VARIANTS = {
  primary: 'bg-brand text-white shadow-[0_8px_20px_-10px_var(--glow)] hover:bg-[color-mix(in_oklab,var(--brand)_88%,black)]',
  soft: 'bg-tint text-brand-ink hover:brightness-[.97] dark:hover:brightness-110',
  outline: 'border border-line bg-surface text-ink hover:border-brand',
  ghost: 'text-ink hover:bg-tint',
  danger: 'bg-bad text-white dark:text-[#2a0906] hover:brightness-95'
} as const;
const SIZES = { sm: 'min-h-10 px-3.5 text-sm gap-1.5', md: 'min-h-12 px-5 gap-2', lg: 'min-h-14 px-7 text-lg gap-2.5' } as const;

type ButtonLook = { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES; icon?: LucideIcon; busy?: boolean; block?: boolean };
const buttonClass = ({ variant = 'primary', size = 'md', block }: ButtonLook, extra?: string) => cx(
  `ui-btn ui-btn-${variant} inline-flex items-center justify-center rounded-full font-semibold text-center break-keep wrap-break-word transition duration-150 active:scale-[.97] disabled:opacity-50 disabled:pointer-events-none`,
  VARIANTS[variant], SIZES[size], block && 'w-full', extra
);

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & ButtonLook>(function Button(
  { variant, size, icon: Icon, busy, block, className, children, disabled, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={buttonClass({ variant, size, block }, className)} {...rest}>
      {busy ? <LoaderCircle className="size-[1.2em] animate-spin" aria-hidden /> : Icon && <Icon className="size-[1.2em] shrink-0" aria-hidden />}
      {children}
    </button>
  );
});

export function ButtonLink({ href, variant, size, icon: Icon, block, className, children }: ButtonLook & { href: string; className?: string; children: ReactNode }) {
  return <Link href={href} className={buttonClass({ variant, size, block }, className)}>{Icon && <Icon className="size-[1.2em] shrink-0" aria-hidden />}{children}</Link>;
}

/** 只有圖示的按鈕，一定要有 label（給螢幕報讀與長按提示）。 */
export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; icon: LucideIcon; active?: boolean; filled?: boolean }>(function IconButton(
  { label, icon: Icon, active, filled, className, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} aria-label={label} title={label} aria-pressed={active} className={cx(
      'ui-icon-btn inline-grid size-11 shrink-0 place-items-center rounded-full transition duration-150 active:scale-90 disabled:opacity-40',
      active ? 'text-brand-ink bg-tint' : 'text-muted hover:bg-tint hover:text-brand-ink', className)} {...rest}>
      <Icon className="size-[1.35rem]" fill={filled ? 'currentColor' : 'none'} aria-hidden />
    </button>
  );
});

// ── 版面 ────────────────────────────────────────────────────────────────────

/** 每一頁的外框。title 會同步成瀏覽器分頁標題；subtitle 是現況（幾場、幾位），hint 是說明，收在驚嘆號裡。 */
export function Page({ title, subtitle, hint, actions, children, wide, hideTitle }: { title: string; subtitle?: ReactNode; hint?: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean; hideTitle?: boolean }) {
  useEffect(() => { document.title = title === '繁星回聲' ? title : `${title}｜繁星回聲`; }, [title]);
  return (
    <main id="main" className={cx('ui-page mx-auto w-full px-4 pb-10 pt-4 sm:px-6 animate-fade', wide ? 'max-w-7xl' : 'max-w-3xl')}>
      <div className={cx('mb-5 flex flex-wrap items-center gap-x-4 gap-y-3', hideTitle && 'sr-only')}>
        <div className="min-w-min max-w-full flex-1"><h1 className="text-2xl font-bold wrap-break-word [word-break:keep-all]">{title}{hint && <Tip about={title}>{hint}</Tip>}</h1>{subtitle && <p className="text-muted">{subtitle}</p>}</div>
        {actions}
      </div>
      {children}
    </main>
  );
}

export function Card({ children, className, title, hint, actions }: { children: ReactNode; className?: string; title?: ReactNode; /** 說明，收在驚嘆號裡 */ hint?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cx('card p-4 sm:p-5', className)}>
      {(title || actions) && <header className="mb-3 flex items-center gap-3"><h2 className="min-w-0 flex-1 text-lg font-bold">{title}{hint && <Tip about={typeof title === 'string' ? title : '這一塊'}>{hint}</Tip>}</h2>{actions}</header>}
      {children}
    </section>
  );
}

export function Chip({ children, active, onClick, href, icon: Icon, className }: { children: ReactNode; active?: boolean; onClick?: () => void; href?: string; icon?: LucideIcon; className?: string }) {
  const look = cx('ui-chip inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition', active ? 'bg-brand text-white' : 'bg-tint text-brand-ink', className);
  const content = <>{Icon && <Icon className="size-4" aria-hidden />}{children}</>;
  if (href) return <Link href={href} className={look}>{content}</Link>;
  return onClick ? <button type="button" aria-pressed={active} onClick={onClick} className={look}>{content}</button> : <span className={cx(look, 'ui-label min-h-7 px-2.5 text-xs')}>{content}</span>;
}

/** 正在播放的跳動音柱。高度用 className 給。 */
export const PlayingBars = ({ className }: { className?: string }) => <span aria-hidden className={cx('playing-bars', className)}><i /><i /><i /><i /></span>;

/** 同一頁的分頁切換；選項多時可以左右滑。 */
export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (value: T) => void; options: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <ScrollRow role="tablist" label={label} className="ui-tabs overflow-clip rounded-full border border-line bg-sunken" row="gap-1 p-1">
      {options.map(option => (
        <button key={option.value} type="button" role="tab" aria-selected={value === option.value} onClick={() => { cue('select'); onChange(option.value); }}
          className={cx('min-h-10 flex-1 whitespace-nowrap rounded-full px-4 font-semibold transition', value === option.value ? 'bg-surface text-brand-ink shadow-card' : 'text-muted')}>{option.label}</button>
      ))}
    </ScrollRow>
  );
}

// ── 表單 ────────────────────────────────────────────────────────────────────

const INPUT = 'ui-input w-full min-h-12 rounded-2xl border border-line bg-surface px-4 text-ink placeholder:text-muted/80 transition focus:border-brand focus:outline-none focus:ring-4 focus:ring-[var(--glow)] aria-[invalid=true]:border-bad disabled:opacity-60';

/** 表單的一格。hint 是說明，收在驚嘆號裡；note 是現在就要看到的（剩幾次、金額），直接寫在下面。 */
export function Field({ label, hint, note: always, error, required, children }: { label: ReactNode; hint?: ReactNode; note?: ReactNode; error?: string; required?: boolean; children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId();
  const note = error || always;
  return (
    <div className="grid gap-1.5">
      <span className="flex items-center"><label htmlFor={id} className="font-semibold">{label}{required && <span className="ml-1 text-bad" aria-hidden>*</span>}</label>{hint && <Tip about={typeof label === 'string' ? label : '這一格'}>{hint}</Tip>}</span>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? `${id}-note` : undefined })}
      {note && <p id={`${id}-note`} className={cx('text-sm', error ? 'text-bad' : 'text-muted')}>{note}</p>}
    </div>
  );
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) { return <input ref={ref} className={cx(INPUT, className)} {...rest} />; });
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, rows = 4, ...rest }, ref) { return <textarea ref={ref} rows={rows} className={cx(INPUT, 'py-3 leading-relaxed', className)} {...rest} />; });
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <span className="relative block"><select className={cx(INPUT, 'appearance-none pr-11', className)} {...rest}>{children}</select><ChevronDown className="pointer-events-none absolute right-4 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden /></span>;
}
export function Switch({ checked, onChange, label, hint, note, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label: string; /** 說明，收在驚嘆號裡 */ hint?: ReactNode; /** 直接寫出來的現況或金額 */ note?: ReactNode; disabled?: boolean }) {
  // 一定要指名是哪一個開關：沒指名時，瀏覽器會把整列的點擊送給裡面第一個可以按的東西，也就是「!」
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-h-12 items-center gap-3">
      <span className="min-w-0 flex-1"><span className="block font-semibold">{label}{hint && <Tip about={label}>{hint}</Tip>}</span>{note && <span className="block text-sm text-muted">{note}</span>}</span>
      <input id={id} type="checkbox" role="switch" aria-label={label} className="peer sr-only" checked={checked} disabled={disabled} onChange={event => { cue(event.target.checked ? 'toggle-on' : 'toggle-off'); onChange(event.target.checked); }} />
      <span aria-hidden className="ui-switch relative h-8 w-14 shrink-0 rounded-full bg-line transition peer-checked:bg-brand peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand peer-disabled:opacity-50 after:absolute after:left-1 after:top-1 after:size-6 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-6" />
    </label>
  );
}

// ── 圖像 ────────────────────────────────────────────────────────────────────

export function Avatar({ person, size = 44, className }: { person: Pick<Person, 'name' | 'avatar'>; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [person.avatar]);
  const box = { width: size, height: size };
  return person.avatar && !broken
    ? <img src={person.avatar} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} style={box} className={cx('shrink-0 rounded-full bg-tint object-cover', className)} />
    : <span aria-hidden style={{ ...box, fontSize: size * .42 }} className={cx('grid shrink-0 place-items-center rounded-full bg-tint font-bold text-brand-ink', className)}>{[...person.name][0] || '星'}</span>;
}

/** 講師照片。清單用縮圖，詳細頁用 full。 */
export function Cover({ track, full, className, eager }: { track: { cover: string; thumb: string; speakers: string[] }; full?: boolean; className?: string; eager?: boolean }) {
  const [broken, setBroken] = useState(false);
  const src = full ? track.cover : track.thumb;
  useEffect(() => setBroken(false), [src]);
  return src && !broken
    ? <img src={src} alt={track.speakers.join('、')} loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setBroken(true)} className={cx('aspect-square w-full bg-tint object-cover', className)} />
    : <span className={cx('grid aspect-square w-full place-items-center bg-gradient-to-br from-[color-mix(in_oklab,var(--brand)_60%,#101532)] to-[#101532] text-3xl font-bold text-white', className)}>{[...(track.speakers[0] || '星')][0]}</span>;
}

/** 評分。給 onRate 就能點，沒有就只顯示。 */
export function Stars({ value, count, onRate, mine = 0, size = 20 }: { value: number; count?: number; onRate?: (score: number) => void; mine?: number; size?: number }) {
  const shown = onRate && mine ? mine : value;
  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-x-2">
      <span className="inline-flex" role={onRate ? 'radiogroup' : 'img'} aria-label={count ? `平均 ${value} 分，${count} 人評分` : '還沒有人評分'}>
        {[1, 2, 3, 4, 5].map(score => {
          const icon = <Star style={{ width: size, height: size }} className={shown >= score - .25 ? 'text-star' : 'text-line'} fill={shown >= score - .25 ? 'currentColor' : 'none'} strokeWidth={1.8} aria-hidden />;
          return onRate ? <button key={score} type="button" role="radio" aria-checked={mine === score} aria-label={`${score} 顆星`} onClick={() => onRate(score)} className="grid min-h-11 min-w-9 place-items-center transition active:scale-90">{icon}</button> : <span key={score}>{icon}</span>;
        })}
      </span>
      {count !== undefined && <span className="whitespace-nowrap text-sm text-muted tabular-nums">{count ? <><b className="text-ink">{value.toFixed(1)}</b>（{count}）</> : '尚無評分'}</span>}
    </span>
  );
}

export function Batteries({ amount, className, signed }: { amount: number; className?: string; signed?: boolean }) {
  return <span className={cx('inline-flex items-center gap-1 font-semibold tabular-nums', className)}><BatteryCharging className="size-[1.15em]" aria-hidden />{signed && amount > 0 ? '+' : ''}{formatBatteries(amount)}<span className="sr-only"> 顆電池</span></span>;
}

// ── 狀態 ────────────────────────────────────────────────────────────────────

export const Spinner = ({ label = '載入中' }: { label?: string }) => <div role="status" className="grid place-items-center gap-3 py-16 text-muted"><LoaderCircle className="size-8 animate-spin text-brand" aria-hidden /><span>{label}…</span></div>;
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cx('animate-pulse rounded-2xl bg-tint', className)} />;

/** 沒有資料時：說明現在的狀況，並給下一步。 */
export function Empty({ icon: Icon, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="grid justify-items-center gap-2 px-6 py-14 text-center">{Icon && <span className="mb-1 grid size-16 place-items-center rounded-full bg-tint text-brand-ink"><Icon className="size-8" aria-hidden /></span>}<p className="text-lg font-bold">{title}</p>{children && <p className="max-w-sm text-muted">{children}</p>}{action && <div className="mt-3">{action}</div>}</div>;
}
export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return <div role="alert" className="card flex flex-wrap items-center gap-3 p-4 text-bad"><CircleAlert className="size-6 shrink-0" aria-hidden /><p className="min-w-0 flex-1">{(error as Error)?.message || '讀取失敗'}</p>{onRetry && <Button size="sm" variant="outline" onClick={onRetry}>再試一次</Button>}</div>;
}

// ── 原地確認 ────────────────────────────────────────────────────────────────

/**
 * 刪除、送電池這類不能復原的事：按下去就在原地再問一次，不跳視窗，前台才不會視窗上面又疊視窗。
 * 什麼時候出現由外面決定；按 Esc 等於 no。
 */
export function ConfirmHere({ children, yes, no = '留著', danger, busy, onYes, onNo, className }: { /** 問什麼、會怎麼樣，一句話說完 */ children: ReactNode; yes: string; no?: string; danger?: boolean; busy?: boolean; onYes: () => void; onNo: () => void; className?: string }) {
  const id = useId(), box = useRef<HTMLDivElement>(null), since = useRef(0);
  const [from] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    since.current = performance.now();
    box.current!.focus({ preventScroll: true });
    box.current!.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // 收起來以後回到原本按的那顆按鈕；使用者已經點到別的地方就不搶
    return () => { if (from?.isConnected && document.activeElement === document.body) from.focus({ preventScroll: true }); };
  }, []);
  return (
    <div ref={box} role="group" aria-labelledby={id} tabIndex={-1} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onNo(); } }}
      className={cx('ui-confirm grid animate-rise scroll-mt-4 scroll-mb-[calc(var(--bar)+6.5rem)] gap-3 rounded-2xl p-3.5 outline-none', danger ? 'bg-bad/10' : 'bg-tint', className)}>
      <p id={id} className="font-semibold">{children}</p>
      <div className="flex gap-2 [&>.ui-btn]:flex-1 [&>.ui-btn]:px-3!">
        <Button variant="outline" disabled={busy} onClick={onNo}>{no}</Button>
        {/* 確認的按鈕剛好出現在手指下面，連點兩下不可以就這樣送出去 */}
        <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={() => { if (performance.now() - since.current > 400) onYes(); }}>{yes}</Button>
      </div>
    </div>
  );
}

// ── 視窗 ────────────────────────────────────────────────────────────────────

let sheets = Date.now();
/** 手機從下方滑出、桌機在中間。按返回鍵、Esc 或旁邊空白處都會關閉。 */
export function Sheet({ open, onClose, title, hint, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; /** 說明，收在驚嘆號裡 */ hint?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    dialog.showModal();
    cue('open');
    dialog.querySelector('h2')?.focus();
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const marker = { ...history.state, sheet: ++sheets };
    history.pushState(marker, '');
    let popped = false;
    // 視窗上再疊視窗時，返回只關最上面那一層
    const onPop = () => { if (history.state?.sheet === marker.sheet) return; popped = true; close.current(); };
    addEventListener('popstate', onPop);
    return () => {
      removeEventListener('popstate', onPop);
      document.documentElement.style.overflow = overflow;
      dialog.close();
      cue('close');
      if (!popped && history.state?.sheet === marker.sheet) history.back();
    };
  }, [open]);
  if (!open) return null;
  return (
    <dialog ref={ref} aria-label={typeof title === 'string' ? title : undefined} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className={cx('ui-sheet fixed inset-x-0 bottom-0 top-auto m-0 mx-auto max-h-[92dvh] w-full max-w-none flex-col overflow-hidden rounded-t-[1.75rem] border-0 bg-surface p-0 text-ink shadow-float open:flex animate-[sheet_.32s_var(--ease-out)_both] sm:inset-0 sm:m-auto sm:h-fit sm:rounded-[1.75rem] sm:animate-rise', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
      <header className="flex items-center gap-3 border-b border-line py-2 pl-5 pr-2"><h2 tabIndex={-1} className="min-w-0 flex-1 text-lg font-bold outline-none">{title}{hint && <Tip about={typeof title === 'string' ? title : '這個視窗'}>{hint}</Tip>}</h2><IconButton label="關閉" icon={X} onClick={onClose} /></header>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-5">{children}</div>
      {footer && <footer className="flex flex-wrap gap-3 border-t border-line px-5 [&>.ui-btn]:px-3! [&>.ui-btn.w-full]:flex-1 pb-[calc(env(safe-area-inset-bottom)+.9rem)] pt-3">{footer}</footer>}
    </dialog>
  );
}
