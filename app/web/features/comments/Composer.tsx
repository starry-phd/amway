import { Dices, Send } from 'lucide-react';
import { useState } from 'react';
import { COMMENT_MAX, GUEST_NAME_MAX } from '../../../shared/discussion';
import type { Track } from '../../../shared/types';
import { useMe } from '../../core/query';
import { saved } from '../../core/store';
import { Button, Input } from '../../ui';
import { toast } from '../../ui/feedback';
import { Box } from '../talk/Box';
import { post } from './data';
import { guestName, randomName, saveGuestName } from './guest';

/** 還沒送出的內容會留著，不小心離開也不會不見。 */
export function useDraft(trackId: string, replyTo = ''): [text: string, write: (text: string) => void] {
  const key = `echo_draft:${trackId}:${replyTo}`;
  const [text, setText] = useState(() => saved.get(key, ''));
  return [text, value => { setText(value); if (value) saved.set(key, value); else localStorage.removeItem(key); }];
}

/** 訪客留言用的暱稱。會員用自己的名字，name 是 undefined。 */
export function useNickname() {
  const me = useMe();
  const [name, setName] = useState(guestName);
  const rename = (value: string) => { setName(value); saveGuestName(value.trim()); };
  const field = !me && <div className="flex flex-wrap items-center gap-2 px-1">
    <span className="shrink-0 font-semibold">暱稱</span>
    <Input aria-label="你的暱稱" className="min-w-20 flex-1" value={name} maxLength={GUEST_NAME_MAX} autoComplete="nickname" onChange={event => rename(event.target.value)} />
    <Button variant="soft" icon={Dices} className="shrink-0" onClick={() => rename(randomName())}>換一個</Button>
  </div>;
  return { field, name: me ? undefined : name.trim(), valid: Boolean(me || name.trim()) };
}

/** 送出途中轉圈圈，失敗就說明原因。 */
export function useSubmit(submit: () => Promise<unknown>): [busy: boolean, run: () => void] {
  const [busy, setBusy] = useState(false);
  return [busy, async () => {
    setBusy(true);
    try { await submit(); } catch (error) { toast.error(error); } finally { setBusy(false); }
  }];
}

/** 回覆和修改用的框。 */
export function CommentBox({ label, value, onChange, names, submit, submitLabel, onCancel, valid = true, top }: {
  label: string; value: string; onChange: (value: string) => void; names: string[]; submit: () => Promise<unknown>; submitLabel: string; onCancel?: () => void; valid?: boolean; top?: React.ReactNode;
}) {
  const [busy, run] = useSubmit(submit);
  return <Box autoFocus label={label} value={value} onChange={onChange} names={names} max={COMMENT_MAX} onSend={run} busy={busy} top={top} send={{ icon: Send, label: submitLabel, ready: Boolean(value.trim()) && valid }}>
    {onCancel && <Button variant="ghost" onClick={onCancel}>取消</Button>}
  </Box>;
}

export function Reply({ track, names, to, onDone }: { track: Track; names: string[]; to: { id: string; name: string }; onDone: () => void }) {
  const [text, write] = useDraft(track.id, to.id);
  const { field, name, valid } = useNickname();
  const submit = async () => { await post(track, text.trim(), to.id, name); write(''); onDone(); };
  return <CommentBox label={`回覆 ${to.name}`} value={text} onChange={write} names={names} submit={submit} submitLabel="送出回覆" onCancel={onDone} valid={valid} top={field} />;
}
