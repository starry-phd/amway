import { useState, type ReactNode } from 'react';
import { DELETE_WORD } from '../../../shared/studio';
import { Button, Field, Input, Sheet } from '../../ui';
import { toast } from '../../ui/feedback';
import { afterSheet } from '../shared/urlState';

/** 救不回來的刪除：要自己打出「刪除」才按得下去，避免手滑。成功後先關視窗，再執行 onDone。 */
export function TypedConfirm({ title, children, onConfirm, onDone, onClose }: { title: string; children: ReactNode; onConfirm: (word: string) => Promise<unknown>; onDone?: () => void; onClose: () => void }) {
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (word.trim() !== DELETE_WORD) return;
    setBusy(true);
    try { await onConfirm(word.trim()); } catch (error) { setBusy(false); return toast.error(error); }
    if (onDone) afterSheet(onDone);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={title}
      footer={<><Button block variant="outline" onClick={onClose}>取消</Button><Button block variant="danger" busy={busy} disabled={word.trim() !== DELETE_WORD} onClick={() => void submit()}>永久刪除</Button></>}>
      <form className="grid gap-5" onSubmit={event => { event.preventDefault(); void submit(); }}>
        {children}
        <Field label={`輸入「${DELETE_WORD}」兩個字確認`}>{props => <Input {...props} autoComplete="off" value={word} onChange={event => setWord(event.target.value)} />}</Field>
      </form>
    </Sheet>
  );
}
