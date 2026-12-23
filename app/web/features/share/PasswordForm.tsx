import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { keys, queryClient } from '../../core/query';
import { saveGrant } from '../../core/grants';
import { Button, Input } from '../../ui';

export type Opened = { trackId: string; grant: string };

/** 記住通行證，錄音的權限重新向伺服器確認一次。 */
export async function acceptGrant({ trackId, grant }: Opened) {
  saveGrant(trackId, grant);
  await queryClient.invalidateQueries({ queryKey: keys.track(trackId) });
}

/** 私密錄音的密碼。open 負責送出並在成功後換頁；失敗的原因顯示在欄位下方。 */
export function PasswordForm({ open, problem = '' }: { open: (password: string) => Promise<unknown>; problem?: string }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(problem);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    setError('');
    try { await open(password); } catch (reason) { setError((reason as Error).message); setPassword(''); } finally { setBusy(false); }
  }
  return (
    <form className="grid w-full max-w-sm grid-cols-1 gap-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <Input aria-label="分享密碼" placeholder="分享密碼（4 到 12 個數字）" inputMode="numeric" autoComplete="off" maxLength={12} value={password} aria-invalid={Boolean(error) || undefined} aria-describedby="share-problem"
        className="text-center text-xl font-bold tracking-widest placeholder:text-base placeholder:font-normal placeholder:tracking-normal" onChange={event => setPassword(event.target.value.replace(/\D/g, ''))} />
      <p id="share-problem" role="alert" className="text-center text-bad empty:hidden">{error}</p>
      <Button type="submit" size="lg" block icon={KeyRound} busy={busy} disabled={password.length < 4}>打開錄音</Button>
    </form>
  );
}
