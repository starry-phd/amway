import { UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import type { MemberDetail, MemberRow } from '../../../../shared/manage';
import { api, url } from '../../../core/api';
import { Avatar, Button, Card, Empty, ErrorNote, IconButton, Spinner } from '../../../ui';
import { confirm, toast } from '../../../ui/feedback';
import { memberSaved, useMembers } from '../../manage/data';
import { SearchBox } from '../../shared/SearchBox';

export const confirmTranscriber = (name: string, on: boolean) => confirm(on
  ? { title: `讓${name}一起修改逐字稿？`, body: '他在聽得到的錄音會看到「逐字稿」，也可以修正錯字；改過的句子馬上生效，你可以在「修正審核」退回。\n他會收到一則通知。', confirm: '確認開放' }
  : { title: `不再讓${name}看逐字稿？`, body: '逐字稿會從他的畫面上消失；他改過的句子會保留。', confirm: '確認關閉' });

/** 指定哪些會員看得到逐字稿、可以一起修改（擁有者 2026-12-25 指定）。 */
export function Partners() {
  const { data, error, refetch } = useMembers();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  if (!data) return error ? <ErrorNote error={error} onRetry={refetch} /> : <Spinner />;
  const others = data.filter(row => row.role !== 'owner' && !row.blocked);
  const chosen = others.filter(row => row.canEditTranscripts);
  const found = q ? others.filter(row => !row.canEditTranscripts && row.person.name.toLowerCase().includes(q.toLowerCase())).slice(0, 20) : [];
  const change = async ({ person }: MemberRow, on: boolean) => {
    if (!await confirmTranscriber(person.name, on)) return;
    setBusy(person.id);
    try {
      memberSaved(await api.put<MemberDetail>(url`/api/manage/members/${person.id}`, { canEditTranscripts: on }));
      toast.ok(on ? `${person.name}可以一起修改了，也通知他了` : `${person.name}看不到逐字稿了`);
      setQ('');
    } catch (reason) { toast.error(reason); } finally { setBusy(''); }
  };
  const line = (row: MemberRow, on: boolean) => (
    <li key={row.person.id} className="flex min-h-16 items-center gap-3 py-2">
      <Avatar person={row.person} />
      <span className="min-w-0 flex-1"><b className="block truncate">{row.person.name}</b>{row.person.rank !== '無' && <span className="block text-sm text-muted">{row.person.rank}</span>}</span>
      {on ? <Button size="sm" variant="soft" icon={UserPlus} busy={busy === row.person.id} className="min-h-11!" onClick={() => void change(row, true)}>加入</Button>
        : <IconButton label={`移除${row.person.name}`} icon={X} disabled={busy === row.person.id} onClick={() => void change(row, false)} />}
    </li>
  );
  return (
    <div className="grid grid-cols-1 gap-4">
      <Card title={`一起修改的人${chosen.length ? ` ${chosen.length}` : ''}`} hint="逐字稿平常只有你看得到。加進來的會員，在他聽得到的錄音也會看到逐字稿，可以修正錯字。">
        {chosen.length ? <ul className="divide-y divide-line">{chosen.map(row => line(row, false))}</ul> : <p className="text-muted">目前只有你看得到逐字稿。</p>}
      </Card>
      <Card title="加入會員">
        <div className="flex"><SearchBox value={q} onSearch={setQ} label="用名字找會員" /></div>
        {q && (found.length ? <ul className="mt-2 divide-y divide-line">{found.map(row => line(row, true))}</ul> : <Empty title="沒有這個名字" />)}
      </Card>
    </div>
  );
}
