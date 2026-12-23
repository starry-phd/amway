import { useQuery } from '@tanstack/react-query';
import { BatteryCharging, Check, Copy, HeartHandshake, Pencil, Share2, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { UPLINE_LABELS, type Spouse, type Team as TeamData } from '../../../shared/members';
import type { Person } from '../../../shared/types';
import { api } from '../../core/api';
import { queryClient, useMe } from '../../core/query';
import { to } from '../../core/links';
import { Avatar, Button, ButtonLink, Card, Chip, Empty, ErrorNote, Field, Input, Page, Sheet, Spinner, cx } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { GiftSheet } from '../battery/GiftSheet';
import { useBatteries } from '../battery/data';
import { MembersOnly } from '../me/MembersOnly';
import { SearchBox } from '../shared/SearchBox';

export default function Team() {
  const me = useMe();
  const team = useQuery({ queryKey: ['team', me?.id], queryFn: () => api.get<TeamData>('/api/team'), enabled: Boolean(me), staleTime: 0 });
  return (
    <Page title="我的組織">
      <MembersOnly reason="登入後就能看到自己的組織">
        {team.data ? (
          <div className="grid grid-cols-1 gap-4">
            {/* 等我回覆的邀請放最上面，從通知點進來馬上看得到 */}
            <div className={team.data.spouse?.status === 'received' ? undefined : 'order-last'}><Partner spouse={team.data.spouse} dealerId={team.data.dealerId} /></div>
            {team.data.leader && <Leader leader={team.data.leader} />}
            <Uplines uplines={team.data.uplines} />
          </div>
        ) : team.error ? <ErrorNote error={team.error} onRetry={team.refetch} /> : <Spinner />}
      </MembersOnly>
    </Page>
  );
}

const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ['team'] }), queryClient.invalidateQueries({ queryKey: ['profile'] })]);
/** 按下去之後：顯示忙碌、成功就提示並重讀、失敗就說原因。 */
function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try { await work(); await refresh(); toast.ok(message); return true; } catch (error) { toast.error(error); return false; } finally { setBusy(false); }
  };
  return { busy, run };
}

const PersonRow = ({ person, children }: { person: Person; children?: React.ReactNode }) => (
  <div className="flex min-h-16 items-center gap-3">
    <Avatar person={person} /><div className="min-w-0 flex-1"><p className="truncate font-semibold">{person.name}</p>{person.rank !== '無' && <p className="text-sm text-muted">{person.rank}</p>}</div>{children}
  </div>
);

// ── 邀請與下線 ──────────────────────────────────────────────────────────────

function Leader({ leader }: { leader: NonNullable<TeamData['leader']> }) {
  const [copied, setCopied] = useState(false);
  const [q, setQ] = useState('');
  const [gift, setGift] = useState<Person | null>(null);
  const batteries = useBatteries().data;
  const found = leader.downlines.filter(({ person }) => person.name.toLowerCase().includes(q.toLowerCase()));
  const copy = () => navigator.clipboard.writeText(leader.inviteUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => toast.error('複製失敗，請長按連結自己複製'));
  const share = () => navigator.share({ title: '加入我的組織', text: '點開連結，加入我在繁星回聲的組織', url: leader.inviteUrl }).catch(error => { if (error.name !== 'AbortError') toast.error(error); });
  return (
    <>
      <Card title="邀請夥伴加入">
        <p className="mb-3 text-muted">夥伴點開連結並確認後，「{UPLINE_LABELS[leader.kind]}」就會設成你。</p>
        <p className="mb-3 truncate rounded-2xl bg-sunken px-4 py-3 text-sm">{leader.inviteUrl}</p>
        <div className="flex gap-2">
          <Button block icon={copied ? Check : Copy} variant={'share' in navigator ? 'outline' : 'primary'} onClick={copy}>{copied ? '複製好了' : '複製連結'}</Button>
          {'share' in navigator && <Button block icon={Share2} onClick={share}>分享</Button>}
        </div>
      </Card>
      <Card title={`我的下線 ${leader.downlines.length} 人`}>
        {leader.downlines.length > 8 && <div className="mb-2 flex"><SearchBox value={q} onSearch={setQ} label="用名字找夥伴" /></div>}
        {found.length ? (
          <ul className="divide-y divide-line">
            {found.map(({ person, kinds }) => (
              <li key={person.id}>
                <PersonRow person={person}>
                  {kinds.map(kind => <Chip key={kind} className="max-sm:hidden">{kind === 'diamond' ? '鑽石下線' : '白金下線'}</Chip>)}
                  {batteries?.canGift && <Button size="sm" variant="soft" icon={BatteryCharging} onClick={() => setGift(person)}>送電池</Button>}
                </PersonRow>
              </li>
            ))}
          </ul>
        ) : <Empty icon={UsersRound} title={q ? '沒有這個名字的夥伴' : '還沒有夥伴加入'} />}
      </Card>
      {batteries && <GiftSheet open={Boolean(gift)} person={gift} batteries={batteries} onClose={() => setGift(null)} />}
    </>
  );
}

function Uplines({ uplines }: { uplines: TeamData['uplines'] }) {
  return (
    <Card title="我的上手" actions={<ButtonLink href={to.editProfile} size="sm" variant="soft" icon={Pencil}>修改</ButtonLink>}>
      <dl className="grid gap-3 sm:grid-cols-3">
        {([['推薦人', uplines.sponsor], [UPLINE_LABELS.platinum, uplines.platinum], [UPLINE_LABELS.diamond, uplines.diamond]] as const).map(([label, name]) => (
          <div key={label} className="flex items-baseline gap-3 rounded-2xl bg-sunken px-4 py-3 sm:block"><dt className="w-20 shrink-0 text-sm text-muted">{label}</dt><dd className={cx('font-semibold', !name && 'text-muted')}>{name || '還沒填'}</dd></div>
        ))}
      </dl>
    </Card>
  );
}

// ── 夫妻共同經營 ────────────────────────────────────────────────────────────

function Partner({ spouse, dealerId }: { spouse: Spouse | null; dealerId: string }) {
  const { busy, run } = useAction();
  const [number, setNumber] = useState('');
  const [leaving, setLeaving] = useState(false);
  const answer = async (accept: boolean) => {
    if (accept && !await confirm({ title: `和${spouse?.person?.name || '對方'}共同經營？`, confirm: '確認共同經營', body: `你們會共用編號 ${dealerId}，也會一起看到組織裡的下線。` })) return;
    await run(() => api.put('/api/team/spouse', { accept }), accept ? '你們已經是共同經營者' : '已經拒絕這次的邀請');
  };
  return (
    <Card title="夫妻共同經營">
      {!spouse && (
        <form className="grid gap-3" onSubmit={async event => {
          event.preventDefault();
          if (await run(() => api.post('/api/team/spouse', { dealerId: number }), '邀請送出了，等對方確認')) setNumber('');
        }}>
          <p className="text-muted">夫妻共用同一個直銷商編號時，輸入另一半帳號裡的編號，由對方確認後就會連在一起。</p>
          <Field label="另一半的直銷商編號">{props => <div className="flex gap-2"><Input {...props} required inputMode="numeric" pattern="[0-9]+" maxLength={20} value={number} onChange={event => setNumber(event.target.value)} className="min-w-0 flex-1" /><Button type="submit" busy={busy} icon={HeartHandshake}>邀請</Button></div>}</Field>
        </form>
      )}
      {spouse?.status === 'sent' && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-52 flex-1">邀請送出了，等對方在自己的帳號確認。</p>
          <Button variant="outline" size="sm" busy={busy} onClick={() => run(() => api.delete('/api/team/spouse'), '邀請取消了')}>取消邀請</Button>
        </div>
      )}
      {spouse?.status === 'received' && (
        <div className="grid gap-3">
          {spouse.person && <PersonRow person={spouse.person} />}
          <p>想和你共同經營直銷商編號 <b className="tabular-nums">{dealerId}</b>。確認是你的另一半再同意。</p>
          <div className="flex gap-2"><Button block variant="outline" disabled={busy} onClick={() => answer(false)}>不是，拒絕</Button><Button block busy={busy} onClick={() => answer(true)}>同意</Button></div>
        </div>
      )}
      {spouse?.status === 'active' && (
        <>
          {spouse.person ? <PersonRow person={spouse.person}><Button size="sm" variant="ghost" onClick={() => setLeaving(true)}>解除</Button></PersonRow> : <Button size="sm" variant="ghost" onClick={() => setLeaving(true)}>解除共同經營</Button>}
          <p className="text-muted">共用編號 <b className="tabular-nums text-ink">{dealerId}</b></p>
          <Unlink open={leaving} name={spouse.person?.name || '對方'} dealerId={dealerId} busy={busy} onClose={() => setLeaving(false)}
            onConfirm={async (keep, newDealerId) => { if (await run(() => api.post('/api/team/spouse/unlink', { keep, newDealerId }), '已經解除共同經營')) setLeaving(false); }} />
        </>
      )}
    </Card>
  );
}

function Unlink({ open, name, dealerId, busy, onClose, onConfirm }: { open: boolean; name: string; dealerId: string; busy: boolean; onClose: () => void; onConfirm: (keep: 'me' | 'partner', newDealerId: string) => void }) {
  const [keep, setKeep] = useState<'me' | 'partner'>('partner');
  const [number, setNumber] = useState('');
  return (
    <Sheet open={open} onClose={onClose} title="解除共同經營"
      footer={<><Button block variant="outline" onClick={onClose}>取消</Button><Button block variant="danger" busy={busy} disabled={keep === 'partner' && !/^\d*$/.test(number)} onClick={() => onConfirm(keep, keep === 'partner' ? number : '')}>解除</Button></>}>
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-semibold">編號 {dealerId} 由誰保留？</legend>
        {([['partner', `${name}保留，我換新編號`], ['me', `我保留，${name}換新編號`]] as const).map(([value, label]) => (
          <label key={value} className={cx('flex min-h-14 items-center gap-3 rounded-2xl border px-4 font-semibold', keep === value ? 'border-brand bg-tint' : 'border-line')}><input type="radio" name="keep" className="size-5 accent-brand" checked={keep === value} onChange={() => setKeep(value)} />{label}</label>
        ))}
      </fieldset>
      <div className="mt-4">
        {keep === 'partner'
          ? <Field label="我的新編號" hint="還沒有就先空著，系統會給你一個 n 開頭的代號">{props => <Input {...props} inputMode="numeric" maxLength={20} value={number} onChange={event => setNumber(event.target.value)} />}</Field>
          : <p className="text-muted">{name}會收到通知，編號先換成 n 開頭的代號，之後可以自己修改。</p>}
      </div>
    </Sheet>
  );
}
