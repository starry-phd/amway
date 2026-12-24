import { BatteryCharging, SendHorizontal } from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import { formatBatteries } from '../../../shared/battery';
import { QUESTION_MAX, type QaStatus } from '../../../shared/ai';
import { Button } from '../../ui';

/** 輸入問題的框：打多少字就長多高，按鈕上寫清楚這一題要不要電池。 */
export function AskBox({ value, onChange, onSend, status, label, placeholder, busy, autoFocus, box, children }: {
  value: string; onChange: (text: string) => void; onSend: () => void; status: QaStatus; label: string; placeholder: string; busy: boolean; autoFocus?: boolean; box?: Ref<HTMLTextAreaElement>;
  /** 送出鈕左邊的選項 */ children?: ReactNode;
}) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const area = own.current!;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  }, [value]);
  const { cost, usd } = status;
  return (
    <form className="ask-box" onSubmit={event => { event.preventDefault(); onSend(); }}>
      <textarea ref={area => { own.current = area; if (typeof box === 'function') box(area); else if (box) box.current = area; }} aria-label={label} rows={1} maxLength={QUESTION_MAX} autoFocus={autoFocus} placeholder={placeholder} value={value}
        onChange={event => onChange(event.target.value)}
        // 電腦按 Enter 送出、Shift＋Enter 換行；選字的 Enter 不算。手機的 Enter 就是換行
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229 && matchMedia('(pointer: fine)').matches) { event.preventDefault(); if (value.trim().length > 1 && !busy) onSend(); } }} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {children && <div className="mr-auto min-w-0">{children}</div>}
        <Button type="submit" icon={cost ? BatteryCharging : SendHorizontal} busy={busy} disabled={value.trim().length < 2}>{cost ? `用 ${formatBatteries(cost)} 顆電池問` : usd ? '送出（需付費）' : '送出'}</Button>
      </div>
    </form>
  );
}
