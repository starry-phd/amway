import { Dices, Send } from 'lucide-react';
import { useRef, useState } from 'react';
import { COMMENT_MAX, GUEST_NAME_MAX } from '../../../shared/discussion';
import type { Track } from '../../../shared/types';
import { useMe } from '../../core/query';
import { saved } from '../../core/store';
import { Button, cx, Input, ScrollRow, Textarea } from '../../ui';
import { toast } from '../../ui/feedback';
import { post, useMentions } from './data';
import { guestName, randomName, saveGuestName } from './guest';

/** 游標前面正在打的 @名字。 */
const typing = (text: string, caret: number) => text.slice(0, caret).match(/[@＠]([^\s@＠]{0,20})$/);

/** 文字框：打 @ 會列出可以提到的人。新留言、回覆、修改共用。 */
export function CommentBox({ label, value, onChange, names, submit, submitLabel, onCancel, autoFocus, valid = true }: {
  label: string; value: string; onChange: (value: string) => void; names: string[]; submit: () => Promise<unknown>; submitLabel: string; onCancel?: () => void; autoFocus?: boolean; valid?: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [busy, setBusy] = useState(false);
  const query = typing(value, caret);
  const members = useMentions(Boolean(query));
  const matches = query ? [...new Set([...names, ...members.map(person => person.name)])].filter(name => name.toLowerCase().includes(query[1].toLowerCase())).slice(0, 12) : [];
  function choose(name: string) {
    const start = caret - query![1].length;
    const next = `${value.slice(0, start)}${name} ${value.slice(caret)}`;
    onChange(next);
    // 等 React 把新文字放進去，再把游標移到名字後面
    requestAnimationFrame(() => { const at = start + name.length + 1; box.current?.focus(); box.current?.setSelectionRange(at, at); setCaret(at); });
  }
  async function send() {
    setBusy(true);
    try { await submit(); } catch (error) { toast.error(error); } finally { setBusy(false); }
  }
  return (
    <form className="grid grid-cols-1 gap-2" onSubmit={event => { event.preventDefault(); void send(); }}>
      <Textarea ref={box} aria-label={label} placeholder={label} rows={onCancel ? 2 : 3} maxLength={COMMENT_MAX} value={value} autoFocus={autoFocus} className={cx('field-sizing-content max-h-80', !onCancel && 'min-h-28')}
        onChange={event => { onChange(event.target.value); setCaret(event.target.selectionStart); }} onSelect={event => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && value.trim() && valid && !busy) { event.preventDefault(); void send(); } }} />
      {matches.length > 0 && <ScrollRow role="group" label="要提到誰" row="gap-2">
        {matches.map(name => <button key={name} type="button" onPointerDown={event => event.preventDefault()} onClick={() => choose(name)} className="min-h-11 shrink-0 rounded-full bg-tint px-4 font-semibold text-brand-ink">@{name}</button>)}
      </ScrollRow>}
      <div className="flex items-center justify-end gap-2">
        {value.length > COMMENT_MAX - 200 && <span className="mr-auto text-sm text-muted tabular-nums">還可以寫 {COMMENT_MAX - value.length} 字</span>}
        {onCancel && <Button variant="ghost" onClick={onCancel}>取消</Button>}
        <Button type="submit" icon={Send} busy={busy} disabled={!value.trim() || !valid}>{submitLabel}</Button>
      </div>
    </form>
  );
}

/** 寫新的心得或回覆。還沒送出的內容會留著，不小心離開也不會不見。 */
export function Composer({ track, names, replyTo, onDone }: { track: Track; names: string[]; replyTo?: { id: string; name: string }; onDone?: () => void }) {
  const me = useMe();
  const draftKey = `echo_draft:${track.id}:${replyTo?.id || ''}`;
  const [text, setText] = useState(() => saved.get(draftKey, ''));
  const [name, setName] = useState(guestName);
  const write = (value: string) => { setText(value); if (value) saved.set(draftKey, value); else localStorage.removeItem(draftKey); };
  const rename = (value: string) => { setName(value); saveGuestName(value.trim()); };
  async function submit() {
    await post(track, text.trim(), replyTo?.id || null, me ? undefined : name.trim());
    write('');
    onDone?.();
  }
  return (
    <div className="grid grid-cols-1 gap-2">
      {!me && <div className="flex flex-wrap items-center gap-2">
        <span className="shrink-0 font-semibold">暱稱</span>
        <Input aria-label="你的暱稱" className="min-w-20 flex-1" value={name} maxLength={GUEST_NAME_MAX} autoComplete="nickname" onChange={event => rename(event.target.value)} />
        <Button variant="soft" icon={Dices} className="shrink-0" onClick={() => rename(randomName())}>換一個</Button>
      </div>}
      <CommentBox label={replyTo ? `回覆 ${replyTo.name}` : '寫下你的心得'} value={text} onChange={write} names={names} submit={submit} submitLabel={replyTo ? '送出回覆' : '送出心得'} valid={Boolean(me || name.trim())} onCancel={onDone} autoFocus={Boolean(replyTo)} />
    </div>
  );
}
