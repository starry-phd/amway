import { BadgeCheck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import type { RankRequest } from '../../../shared/manage';
import { RANKS } from '../../../shared/ranks';
import { api, RequestError, url } from '../../core/api';
import { useMe } from '../../core/query';
import { Avatar, Button, Empty, ErrorNote, Field, Select, Sheet, Spinner, Textarea } from '../../ui';
import { toast } from '../../ui/feedback';
import { refreshManage, useRankRequests } from './data';

function Request({ request, locked }: { request: RankRequest; locked: boolean }) {
  const { person, claimed, current, requestedAt, center, uplines } = request;
  const [rank, setRank] = useState(claimed);
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const decide = async (action: 'approve' | 'reject', body: object, done: (reward: number) => string) => {
    setBusy(true);
    try {
      const { reward } = await api.post<{ reward: number }>(url`/api/manage/ranks/${person.id}/${action}`, { claimed, ...body });
      toast.ok(done(reward));
      setReason(null);
      await refreshManage();
    } catch (error) {
      toast.error(error);
      if (error instanceof RequestError && error.code === 'STALE') void refreshManage();
    } finally { setBusy(false); }
  };
  return (
    <li className="card grid grid-cols-1 gap-4 p-4">
      <div className="flex items-center gap-3">
        <Avatar person={person} size={56} />
        <div className="min-w-0 flex-1"><p className="truncate text-lg font-bold">{person.name}</p><p className="text-sm text-muted">{[center, uplines && `上手 ${uplines}`, requestedAt].filter(Boolean).join('・')}</p></div>
      </div>
      <p className="rounded-2xl bg-sunken px-4 py-3">申請 <b className="text-lg text-brand-ink">{claimed}</b><span className="ml-3 text-muted">{current ? `目前是${current}` : '第一次申請'}</span></p>
      {locked ? <p className="text-muted">這是你自己的申請，要由其他審核員處理。</p> : (
        <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
          <div className="max-sm:col-span-2"><Field label="核定獎銜">{props => <Select {...props} value={rank} onChange={event => setRank(event.target.value)}>{[...new Set([...RANKS, claimed])].map(name => <option key={name}>{name}</option>)}</Select>}</Field></div>
          <Button variant="outline" icon={Undo2} disabled={busy} onClick={() => setReason('')}>退回</Button>
          <Button icon={BadgeCheck} busy={busy} onClick={() => void decide('approve', { rank }, reward => `${person.name}核定為${rank}${reward ? `，送出 ${reward} 顆電池` : ''}`)}>通過</Button>
        </div>
      )}
      <Sheet open={reason !== null} onClose={() => setReason(null)} title={`退回${person.name}的申請`} footer={<><Button block variant="outline" onClick={() => setReason(null)}>取消</Button><Button block busy={busy} disabled={!reason?.trim()} onClick={() => void decide('reject', { reason }, () => '已經退回並通知會員')}>退回</Button></>}>
        <Field label="告訴會員要修改什麼" hint={`獎銜會恢復成「${current || '無'}」，會員可以重新申請。`}>{props => <Textarea {...props} value={reason || ''} maxLength={200} onChange={event => setReason(event.target.value)} />}</Field>
      </Sheet>
    </li>
  );
}

export function Ranks() {
  const auditor = useMe()?.role === 'auditor';
  const { data, error, refetch } = useRankRequests();
  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <Spinner />;
  if (!data.length) return <Empty icon={BadgeCheck} title="都審核完了">有人申請新的獎銜時，會出現在這裡。</Empty>;
  return <ul className="grid grid-cols-1 gap-3">{data.map(request => <Request key={`${request.person.id}:${request.claimed}`} request={request} locked={auditor && request.mine} />)}</ul>;
}
