import { useQuery } from '@tanstack/react-query';
import { Copy, Dices, KeyRound, Settings2, Share2 } from 'lucide-react';
import { useState } from 'react';
import { VIP_DAYS, type VipShare } from '../../../shared/discussion';
import { relativeTime, taiwanDay } from '../../../shared/time';
import type { TrackDetail } from '../../../shared/types';
import { api, url } from '../../core/api';
import { queryClient } from '../../core/query';
import { Button, Card, ErrorNote, Field, Input, Select, Sheet, Skeleton } from '../../ui';
import { toast } from '../../ui/feedback';
import { copy, shareTrack } from './share';

const dayLabel = (at: number) => { const [year, month, day] = taiwanDay(at).split('-').map(Number); return `${year} 年 ${month} 月 ${day} 日`; };
const randomPassword = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');

/** 私密錄音的分享設定，只有上傳者和超級管理員看得到。 */
export function VipManager({ track }: { track: TrackDetail }) {
  const path = url`/api/tracks/${track.id}/vip`;
  const key = ['vip', track.id];
  const { data, error, refetch } = useQuery({ queryKey: key, queryFn: () => api.get<VipShare>(path) });
  const [editing, setEditing] = useState(false);
  const expired = Boolean(data?.expiresAt && data.expiresAt < Date.now());
  const text = data && `${track.speakers.join('、')}《${track.title}》\n${data.url}`;
  return (
    <Card title={<span className="flex items-center gap-2"><KeyRound className="size-5 text-brand-ink" aria-hidden />私密分享</span>}
      actions={data?.url && <Button size="sm" variant="soft" icon={Settings2} className="min-h-11!" onClick={() => setEditing(true)}>設定</Button>}>
      {error ? <ErrorNote error={error} onRetry={refetch} /> : !data ? <Skeleton className="h-28" /> : !data.url ? (
        <div className="grid grid-cols-1 gap-3"><p>這場錄音只有拿到連結和密碼的人才能聽。</p><Button block icon={KeyRound} onClick={() => setEditing(true)}>產生分享連結</Button></div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          <p className="break-all rounded-2xl bg-sunken px-4 py-3 font-medium">{data.url}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted">密碼</dt><dd className="font-bold tracking-wider tabular-nums">{data.password}</dd>
            <dt className="text-muted">期限</dt><dd className={expired ? 'font-bold text-bad' : 'font-semibold'}>{!data.expiresAt ? '永久有效' : expired ? `已在${relativeTime(data.expiresAt)}過期` : `到 ${dayLabel(data.expiresAt)}`}</dd>
          </dl>
          {expired ? <Button block onClick={() => setEditing(true)}>延長期限</Button> : (
            <div className="grid grid-cols-2 gap-2">
              <Button icon={Copy} onClick={() => void copy(text!, '已複製連結（已包含密碼）')}>複製連結</Button>
              <Button variant="outline" icon={Share2} onClick={() => void shareTrack(track)}>分享</Button>
            </div>)}
        </div>
      )}
      {editing && data && <Editor current={data} expired={expired} onClose={() => setEditing(false)} save={async body => {
        queryClient.setQueryData(key, await api.put<VipShare>(path, body));
        toast.ok('私密連結已更新');
      }} />}
    </Card>
  );
}

function Editor({ current, expired, save, onClose }: { current: VipShare; expired: boolean; save: (body: { password: string; days?: number }) => Promise<void>; onClose: () => void }) {
  const [password, setPassword] = useState(() => current.password || randomPassword());
  const keepable = Boolean(current.url) && !expired;
  const [days, setDays] = useState(keepable ? 'keep' : '7');
  const [busy, setBusy] = useState(false);
  const valid = /^\d{4,12}$/.test(password);
  const changed = current.password && password !== current.password;
  async function submit() {
    setBusy(true);
    try { await save({ password, days: days === 'keep' ? undefined : Number(days) }); onClose(); } catch (error) { toast.error(error); setBusy(false); }
  }
  return (
    <Sheet open onClose={onClose} title="私密分享設定" footer={<Button block busy={busy} disabled={!valid} onClick={() => void submit()}>{current.url ? '儲存' : '產生連結'}</Button>}>
      <div className="grid grid-cols-1 gap-5">
        <Field label="密碼" error={valid ? '' : '密碼要是 4 到 12 個數字'} hint={changed ? '換密碼後，之前發出去的連結會立刻失效。' : ''}>
          {props => <div className="flex gap-2">
            <Input {...props} inputMode="numeric" autoComplete="off" maxLength={12} value={password} className="text-xl font-bold tracking-widest" onChange={event => setPassword(event.target.value.replace(/\D/g, ''))} />
            <Button variant="soft" icon={Dices} className="shrink-0" onClick={() => setPassword(randomPassword())}>換一組</Button>
          </div>}
        </Field>
        <Field label="有效期限">
          {props => <Select {...props} value={days} onChange={event => setDays(event.target.value)}>
            {keepable && <option value="keep">{current.expiresAt ? `維持到 ${dayLabel(current.expiresAt)}` : '維持永久有效'}</option>}
            {VIP_DAYS.filter(value => value || !keepable || current.expiresAt).map(value => <option key={value} value={value}>{value ? `從現在起 ${value} 天` : '永久有效'}</option>)}
          </Select>}
        </Field>
      </div>
    </Sheet>
  );
}
