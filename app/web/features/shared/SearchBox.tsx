import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cx, IconButton, Input } from '../../ui';

/** 邊打邊搜尋。注音、拼音還在選字時先不搜，不然結果會一直跳。 */
export function SearchBox({ value, onSearch, label }: { value: string; onSearch: (value: string) => void; label: string }) {
  const [text, setText] = useState(value);
  const sent = useRef(value);
  const timer = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (value !== sent.current) { sent.current = value; setText(value); } }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const send = (next: string, wait: number) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { sent.current = next.trim(); onSearch(sent.current); }, wait);
  };
  return (
    <form role="search" className="relative min-w-0 flex-1" onSubmit={event => { event.preventDefault(); send(text, 0); input.current?.blur(); }}>
      <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
      <Input ref={input} type="search" enterKeyHint="search" autoComplete="off" aria-label={label} placeholder={label} value={text}
        className={cx('rounded-full pl-11 [&::-webkit-search-cancel-button]:hidden', text ? 'pr-12' : 'pr-4')}
        onChange={event => { setText(event.target.value); if (!(event.nativeEvent as InputEvent).isComposing) send(event.target.value, 200); }}
        onCompositionEnd={event => send(event.currentTarget.value, 0)} />
      {text && <IconButton label="清除搜尋" icon={X} className="absolute right-0.5 top-0.5" onClick={() => { setText(''); send('', 0); input.current?.focus(); }} />}
    </form>
  );
}
