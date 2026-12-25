import { ArrowUpToLine, ExternalLink, Plus, Trash2, X } from 'lucide-react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { plain } from '../../../shared/catalog';
import { taiwanDay } from '../../../shared/time';
import type { LinkItem } from '../../../shared/types';
import { Button, Chip, IconButton, Input, Select } from '../../ui';

/** 打字加入一個一個的名字：按 Enter、打頓號或點建議都可以。離開欄位時，打到一半的字也會加進去。 */
export function NameInput({ id, values, onChange, max, placeholder, suggestions, lead, invalid }: {
  id?: string; values: string[]; onChange: (values: string[]) => void; max: number; placeholder: string; suggestions: string[]; /** 第一位是主講人，可以把別人移到最前面。 */ lead?: boolean; invalid?: boolean;
}) {
  const [text, setText] = useState('');
  const add = (raw: string) => {
    const names = raw.split(/[,，、;；\n]/).map(name => name.trim()).filter(Boolean);
    if (names.length) onChange([...new Set([...values, ...names])].slice(0, max));
    setText('');
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return; // 注音選字的 Enter 不算
    if (event.key === 'Enter') { event.preventDefault(); add(text); }
    if (event.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1));
  };
  const matches = text.trim() ? suggestions.filter(name => !values.includes(name) && plain(name).includes(plain(text))).slice(0, 8) : [];
  return (
    <div className="grid gap-2">
      {values.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {values.map((name, i) => (
            <li key={name} className="inline-flex min-h-11 items-center gap-0.5 rounded-full bg-tint pl-4 font-semibold text-brand-ink">
              {name}
              {lead && i > 0 && <IconButton label={`把${name}移到最前面`} icon={ArrowUpToLine} className="-mr-1" onClick={() => onChange([name, ...values.filter(item => item !== name)])} />}
              <IconButton label={`移除${name}`} icon={X} onClick={() => onChange(values.filter(item => item !== name))} />
            </li>
          ))}
        </ul>
      )}
      {values.length < max && (
        <Input id={id} aria-invalid={invalid} value={text} placeholder={placeholder} autoComplete="off" enterKeyHint="done" onKeyDown={keys} onBlur={() => add(text)}
          onChange={event => /[,，、;；]/.test(event.target.value) && !(event.nativeEvent as InputEvent).isComposing ? add(event.target.value) : setText(event.target.value)} />
      )}
      {matches.length > 0 && (
        // 按下去時先不要讓輸入框失去焦點，否則打到一半的字會先被加進去
        <div className="flex flex-wrap gap-2" onPointerDown={event => event.preventDefault()}>
          {matches.map(name => <Chip key={name} icon={Plus} className="min-h-11" onClick={() => add(name)}>{name}</Chip>)}
        </div>
      )}
    </div>
  );
}

const THIS_YEAR = Number(taiwanDay().slice(0, 4));
const numbers = (from: number, count: number, step = 1) => Array.from({ length: count }, (_, i) => from + i * step);
/** 年、月、日分開選：老錄音常常只記得年份。 */
export function DateInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [year = '', month = '', day = ''] = value.split('-');
  // 年份清掉時，月和日也跟著清掉
  const set = (next: string[]) => onChange(next.slice(0, [...next, ''].indexOf('')).map(part => part.padStart(2, '0')).join('-'));
  const oldest = Math.min(1990, Number(year) || 1990);
  const part = (label: string, current: string, list: number[], disabled: boolean, change: (value: string) => void): ReactNode => (
    <Select aria-label={label} value={current && String(Number(current))} disabled={disabled} onChange={event => change(event.target.value)}>
      <option value="">{label}</option>{list.map(item => <option key={item} value={item}>{item}</option>)}
    </Select>
  );
  return (
    <div className="@container">
      {/* 窄手機把字放大時「年」自己一行，不然選好的數字會看不到 */}
      <div className="grid grid-cols-[1.3fr_1fr_1fr] gap-2 @max-[15.5rem]:grid-cols-2 @max-[15.5rem]:[&>:first-child]:col-span-2" role="group" aria-label="演講日期">
        {part('年', year, numbers(THIS_YEAR, THIS_YEAR - oldest + 1, -1), false, next => set([next, month, day]))}
        {part('月', month, numbers(1, 12), !year, next => set([year, next, day]))}
        {part('日', day, numbers(1, new Date(Date.UTC(Number(year) || 2024, Number(month) || 1, 0)).getUTCDate()), !month, next => set([year, month, next]))}
      </div>
    </div>
  );
}

/** 影片、簡報、檔案與社群連結：一列一個，名稱可以不填。 */
export function LinkInput<T extends LinkItem>({ label, values, onChange, blank, choose }: { label: string; values: T[]; onChange: (values: T[]) => void; blank: T; /** 名稱欄位換成別的（社群連結要選平台）。 */ choose?: (item: T, change: (item: T) => void) => ReactNode }) {
  const change = (at: number, item: T) => onChange(values.map((old, i) => i === at ? item : old));
  return (
    <div className="grid grid-cols-1 gap-2" role="group" aria-label={label}>
      <div className="flex items-center gap-3"><span className="flex-1 font-semibold">{label}</span><Button size="sm" variant="soft" icon={Plus} className="min-h-11!" onClick={() => onChange([...values, blank])}>新增</Button></div>
      {values.map((item, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-2xl border border-line p-3 sm:grid-cols-[11rem_1fr_auto]">
          {choose ? choose(item, next => change(i, next)) : <Input aria-label="名稱" placeholder="名稱（可不填）" value={item.name} maxLength={80} onChange={event => change(i, { ...item, name: event.target.value })} />}
          <IconButton label="刪除這個連結" icon={Trash2} className="sm:order-3" onClick={() => onChange(values.filter((_, at) => at !== i))} />
          <span className="relative col-span-2 sm:col-span-1">
            <Input aria-label="網址" type="url" inputMode="url" placeholder="貼上網址" value={item.url} className="pr-12" onChange={event => change(i, { ...item, url: event.target.value.trim() })} />
            {/^https?:\/\//.test(item.url) && <a href={item.url} target="_blank" rel="noreferrer noopener" aria-label="打開看看" className="absolute right-1 top-0.5 grid size-11 place-items-center text-brand-ink"><ExternalLink className="size-5" aria-hidden /></a>}
          </span>
        </div>
      ))}
    </div>
  );
}
