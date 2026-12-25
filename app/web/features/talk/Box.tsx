import type { LucideIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Button, ScrollRow } from '../../ui';
import { useMentions } from '../comments/data';

/** 游標前面正在打的 @名字。 */
const typing = (text: string, caret: number) => text.slice(0, caret).match(/[@＠]([^\s@＠]{0,20})$/);

/** 打字的框：問 AI、寫心得、回覆、修改都用這一個。打多少字就長多高。 */
export function Box({ value, onChange, onSend, label, placeholder = label, max, send, busy, enter, names, autoFocus, box, top, closed, children }: {
  value: string; onChange: (text: string) => void; onSend: () => void; label: string; placeholder?: string; max: number;
  send: { icon: LucideIcon; label: string; /** 內容夠不夠送出 */ ready: boolean }; busy: boolean;
  /** 電腦按 Enter 就送出、Shift＋Enter 換行；沒有給的話是 Ctrl＋Enter 送出。 */ enter?: boolean;
  /** 給了就能用 @ 提到人；這些名字排前面。 */ names?: string[];
  autoFocus?: boolean; box?: Ref<HTMLTextAreaElement>; /** 框裡最上面 */ top?: ReactNode; /** 現在不能寫：說明原因，取代輸入的地方 */ closed?: ReactNode; /** 送出鈕左邊的選項 */ children?: ReactNode;
}) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState(0);
  useLayoutEffect(() => {
    const area = own.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  }, [value, closed]);
  const query = names ? typing(value, caret) : null;
  const members = useMentions(Boolean(query));
  const matches = query ? [...new Set([...names!, ...members.map(person => person.name)])].filter(name => name.toLowerCase().includes(query[1].toLowerCase())).slice(0, 12) : [];
  function choose(name: string) {
    const start = caret - query![1].length;
    onChange(`${value.slice(0, start)}${name} ${value.slice(caret)}`);
    // 等 React 把新文字放進去，再把游標移到名字後面
    requestAnimationFrame(() => { const at = start + name.length + 1; own.current?.focus(); own.current?.setSelectionRange(at, at); setCaret(at); });
  }
  const left = max - value.length, ready = send.ready && left >= 0 && !busy, tight = left < Math.min(200, max / 3);
  const wantsSend = (event: React.KeyboardEvent) => event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229
    && (event.ctrlKey || event.metaKey || Boolean(enter) && !event.shiftKey && matchMedia('(pointer: fine)').matches);
  return (
    <form className="ask-box" onSubmit={event => { event.preventDefault(); if (ready) onSend(); }}>
      {top}
      {closed || <>
        <textarea ref={area => { own.current = area; if (typeof box === 'function') box(area); else if (box) box.current = area; }} aria-label={label} rows={1} maxLength={Math.max(max, value.length)} autoFocus={autoFocus} placeholder={placeholder} value={value}
          onChange={event => { onChange(event.target.value); setCaret(event.target.selectionStart); }} onSelect={event => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={event => { if (wantsSend(event)) { event.preventDefault(); if (ready) onSend(); } }} />
        {matches.length > 0 && <ScrollRow role="group" label="要提到誰" row="gap-2">
          {matches.map(name => <button key={name} type="button" onPointerDown={event => event.preventDefault()} onClick={() => choose(name)} className="min-h-11 shrink-0 rounded-full bg-tint px-4 font-semibold text-brand-ink">@{name}</button>)}
        </ScrollRow>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {(children || tight) && <div className="mr-auto flex min-w-0 flex-wrap items-center gap-2">{children}{tight && <span className={left < 0 ? 'text-sm font-semibold text-bad' : 'text-sm text-muted tabular-nums'}>{left < 0 ? `多了 ${-left} 個字` : `還可以寫 ${left} 字`}</span>}</div>}
          <Button type="submit" icon={send.icon} busy={busy} disabled={!send.ready || left < 0}>{send.label}</Button>
        </div>
      </>}
    </form>
  );
}
