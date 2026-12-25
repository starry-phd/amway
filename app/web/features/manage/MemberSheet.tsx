import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Trash2, UserCheck, UserX } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { formatBatteries } from '../../../shared/battery';
import { EDITABLE_FIELDS, FIELD_NAMES, type EditableField, type MemberChange, type MemberDetail, type Removal } from '../../../shared/manage';
import { CENTERS, RESIDENCES, ROLE_NAMES } from '../../../shared/options';
import { RANKS } from '../../../shared/ranks';
import { relativeTime } from '../../../shared/time';
import { api, url } from '../../core/api';
import { to } from '../../core/links';
import { useMe } from '../../core/query';
import { Avatar, Button, ButtonLink, ErrorNote, Field, Input, Select, Sheet, Spinner, Switch, cx, Tip } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { spent, useLearning } from '../history/learning';
import { NumerologyGrid } from '../me/NumerologyGrid';
import { TypedConfirm } from '../studio/TypedConfirm';
import { confirmTranscriber } from '../transcript/admin/Partners';
import { memberSaved, refreshManage, useMember } from './data';

const Part = ({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) => <section className="grid grid-cols-1 gap-3 border-t border-line pt-4"><header className="flex min-h-11 items-center gap-3"><h3 className="flex-1 text-lg font-bold">{title}</h3>{action}</header>{children}</section>;
const Fold = ({ title, children }: { title: string; children: ReactNode }) => (
  <details className="group rounded-2xl bg-sunken px-4"><summary className="flex min-h-12 cursor-pointer list-none items-center font-semibold [&::-webkit-details-marker]:hidden"><span className="flex-1">{title}</span><ChevronDown className="size-5 text-muted transition group-open:rotate-180" aria-hidden /></summary><div className="pb-3">{children}</div></details>
);
const Figures = ({ items }: { items: [string, ReactNode][] }) => <dl className="grid grid-cols-3 gap-2 text-center">{items.map(([label, value]) => <div key={label} className="rounded-2xl bg-sunken px-1 py-3"><dt className="text-sm text-muted">{label}</dt><dd className="font-bold tabular-nums sm:text-lg">{value}</dd></div>)}</dl>;

function LearningPart({ id }: { id: string }) {
  const { data } = useLearning(id);
  if (!data) return null;
  if (!data.entries.length) return <Part title="學習"><p className="text-muted">還沒有聽過錄音。</p></Part>;
  const { completed, seconds, streak } = data.summary;
  return (
    <Part title="學習" action={<ButtonLink href={`${to.card}?member=${encodeURIComponent(id)}`} size="sm" variant="soft" className="min-h-11!">看學習卡</ButtonLink>}>
      <Figures items={[['聽完', `${completed} 場`], ['收聽', spent(seconds)], ['連續', `${streak} 天`]]} />
    </Part>
  );
}

type Save = (change: MemberChange, done: string) => Promise<void>;
function ProfileForm({ member, save }: { member: MemberDetail; save: Save }) {
  const before: Record<EditableField, string> = { name: member.person.name, amwayId: member.amwayId, phone: member.phone, residence: member.residence, center: member.center, birthday: member.birthday };
  const [form, setForm] = useState(before);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(before), [member]);
  const changes = Object.fromEntries(Object.entries(form).filter(([key, value]) => value !== before[key as EditableField]));
  const set = (key: EditableField) => ({ value: form[key], onChange: (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value }) });
  const text = (key: EditableField, extra: object = {}) => <Field label={EDITABLE_FIELDS[key]}>{props => <Input {...props} {...extra} {...set(key)} />}</Field>;
  const choice = (key: EditableField, list: readonly string[]) => <Field label={EDITABLE_FIELDS[key]}>{props => <Select {...props} {...set(key)}><option value="">沒有填</option>{[...new Set([...list, ...(before[key] ? [before[key]] : [])])].map(name => <option key={name}>{name}</option>)}</Select>}</Field>;
  return (
    <form className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={async event => { event.preventDefault(); setBusy(true); await save({ profile: changes }, '會員資料存好了'); setBusy(false); }}>
      {text('name', { required: true, maxLength: 50 })}
      {text('amwayId', { inputMode: 'numeric', pattern: '\\d*' })}
      {text('phone', { type: 'tel', maxLength: 30 })}
      {text('birthday', { type: 'date' })}
      {choice('residence', RESIDENCES)}
      {choice('center', CENTERS)}
      {Object.keys(changes).length > 0 && <div className="flex gap-3 sm:col-span-2"><Button block variant="outline" onClick={() => setForm(before)}>還原</Button><Button block type="submit" busy={busy}>儲存資料</Button></div>}
    </form>
  );
}

function RemoveMember({ member, onClose, onDone }: { member: MemberDetail; onClose: () => void; onDone: () => void }) {
  const path = url`/api/manage/members/${member.person.id}`;
  const { data, error } = useQuery({ queryKey: ['removal', member.person.id], queryFn: () => api.get<Removal>(`${path}/removal`), gcTime: 0 });
  const list = (items: Removal['deletes']) => <ul className="mt-1 grid gap-0.5">{items.map(({ label, count }) => <li key={label} className="flex justify-between gap-4"><span>{label}</span><b className="tabular-nums">{count}</b></li>)}</ul>;
  return (
    <TypedConfirm title={`刪除${member.person.name}？`} onClose={onClose} onDone={onDone} onConfirm={word => api.delete(path, { confirm: word })}>
      {error ? <ErrorNote error={error} /> : !data ? <Spinner /> : <div className="grid gap-3">
        <div className="rounded-2xl bg-sunken px-4 py-3"><p className="font-bold text-bad">會永久刪除</p>{list(data.deletes)}</div>
        <div className="rounded-2xl bg-sunken px-4 py-3"><p className="font-bold">會留下來<Tip about="會留下來的資料">會員資料和電池是所有繁星 App 共用的，會留著。他之後再登入，會是全新的會員。只是暫時不讓他使用的話，請改用「停用」。</Tip></p>{list(data.keeps)}</div>
      </div>}
    </TypedConfirm>
  );
}

function Access({ member, mine, save }: { member: MemberDetail; mine: boolean; save: Save }) {
  const { person, role, rankApproved, claimedRank } = member;
  const now = rankApproved ? person.rank : claimedRank;
  const [rank, setRank] = useState(now);
  useEffect(() => setRank(now), [now]);
  const setRole = async (next: 'member' | 'auditor') => {
    const body = role === 'owner' ? '他會失去所有後台權限。要再設回超級管理員，得請開發者處理。' : next === 'auditor' ? '他可以審核會員的獎銜，也看得到會員名單（不含電話和 Email）。' : '他不能再進後台。';
    if (await confirm({ title: `把${person.name}改成${ROLE_NAMES[next]}？`, body, confirm: '更改', danger: role === 'owner' })) await save({ role: next }, '角色改好了');
  };
  return (
    <Part title="權限">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="核定獎銜" note={rankApproved ? '' : `申請的是${claimedRank}，還沒審核`}>{props => (
          <span className="flex gap-2 *:first:flex-1">
            <Select {...props} value={rank} onChange={event => setRank(event.target.value)}>{[...new Set([...RANKS, now])].map(name => <option key={name}>{name}</option>)}</Select>
            {(!rankApproved || rank !== now) && <Button onClick={() => void save({ rank }, '獎銜核定好了')}>核定</Button>}
          </span>)}
        </Field>
        <Field label="角色" hint={mine ? '不能改自己的角色' : ''}>{props => (
          <Select {...props} value={role} disabled={mine} onChange={event => void setRole(event.target.value as 'member' | 'auditor')}>
            {role === 'owner' && <option value="owner">{ROLE_NAMES.owner}</option>}<option value="member">{ROLE_NAMES.member}</option><option value="auditor">{ROLE_NAMES.auditor}</option>
          </Select>)}
        </Field>
      </div>
      {role !== 'owner' && <Switch label="可以上傳錄音" checked={member.canUpload} onChange={canUpload => void save({ canUpload }, canUpload ? '可以上傳了' : '關閉上傳了')} />}
      {role !== 'owner' && <Switch label="可以看和修改逐字稿" checked={member.canEditTranscripts} onChange={async on => { if (await confirmTranscriber(person.name, on)) await save({ canEditTranscripts: on }, on ? '開放了，也通知他了' : '關閉了'); }} />}
    </Part>
  );
}

function Detail({ member, onRemoved }: { member: MemberDetail; onRemoved: () => void }) {
  const { person, role, blocked } = member;
  const mine = useMe()?.id === person.id;
  const [removing, setRemoving] = useState(false);
  const save: Save = async (change, done) => {
    try { memberSaved(await api.put<MemberDetail>(url`/api/manage/members/${person.id}`, change)); toast.ok(done); } catch (error) { toast.error(error); }
  };
  const block = async () => {
    if (blocked || await confirm({ title: `停用${person.name}？`, body: '他會馬上被登出，也不能再登入。資料都會保留，隨時可以恢復。', confirm: '停用', danger: true })) await save({ blocked: !blocked }, blocked ? '恢復了' : '停用了');
  };
  const about = [['推薦人', member.sponsor], ['上手白金', member.platinumUpline], ['上手鑽石', member.diamondUpline], ['加入原因', member.joinReason], ['留下來的原因', member.stayReason], ['座右銘', member.motto]].filter(([, value]) => value);
  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex items-center gap-4">
        <Avatar person={person} size={72} />
        <div className="min-w-0 flex-1">
          <p className="text-xl font-bold">{person.name}{blocked && <span className="ml-2 text-base text-bad">已停用</span>}</p><p className="break-all text-muted">{member.email}</p>
          <p className="text-sm text-muted">{[member.joined && `${member.joined} 加入`, member.lastActive && `${member.lastActive} 來過`].filter(Boolean).join('・')}</p>
        </div>
      </div>
      <Access member={member} mine={mine} save={save} />
      <LearningPart id={person.id} />
      <Part title="電池">
        <Figures items={[['現有', formatBatteries(member.batteries)], ['拿到', formatBatteries(member.earned)], ['用掉', formatBatteries(member.spent)]]} />
        {member.battery.length > 0 && <Fold title="最近的紀錄"><ul className="divide-y divide-line">{member.battery.map(line => (
          <li key={line.id} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1">{line.title}<span className="block text-sm text-muted">{relativeTime(line.at)}</span></span><b className={cx('tabular-nums', line.amount > 0 && 'text-good')}>{line.amount > 0 ? '+' : ''}{formatBatteries(line.amount)}</b></li>
        ))}</ul></Fold>}
      </Part>
      <Part title="基本資料">
        {member.missing.length > 0 && <p className="text-muted">還沒填：{member.missing.join('、')}</p>}
        <ProfileForm member={member} save={save} />
        {about.length > 0 && <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">{about.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted">{label}</dt><dd className="min-w-0 break-words font-medium">{value}</dd></div>)}</dl>}
        <NumerologyGrid birthday={member.birthday} />
        {member.history.length > 0 && <Fold title="修改紀錄"><ul className="divide-y divide-line">{member.history.map((item, i) => (
          <li key={i} className="py-2"><b className="font-semibold">{FIELD_NAMES[item.field] || item.field}</b><span className="ml-2 break-words">{item.before || '空白'} → {item.after || '空白'}</span><span className="block text-sm text-muted">{relativeTime(item.at)}</span></li>
        ))}</ul></Fold>}
      </Part>
      {!mine && <div className="grid grid-cols-2 gap-3 border-t border-line pt-5">
        <Button variant="outline" icon={blocked ? UserCheck : UserX} onClick={() => void block()}>{blocked ? '恢復使用' : '停用'}</Button>
        {role !== 'owner' && <Button variant="ghost" icon={Trash2} className="text-bad!" onClick={() => setRemoving(true)}>刪除會員</Button>}
      </div>}
      {removing && <RemoveMember member={member} onClose={() => setRemoving(false)} onDone={onRemoved} />}
    </div>
  );
}

/** 一位會員的完整資料；只有超級管理員打得開。 */
export function MemberSheet({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const { data, error, refetch } = useMember(id);
  return (
    <Sheet open onClose={onClose} title={name} wide>
      {error ? <ErrorNote error={error} onRetry={refetch} /> : !data ? <Spinner /> : <Detail member={data} onRemoved={() => { onClose(); toast.ok('刪除了'); void refreshManage(); }} />}
    </Sheet>
  );
}
