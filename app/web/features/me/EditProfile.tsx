import { Sparkles, UsersRound } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation } from 'wouter';
import { SPOUSE_CONFIRM, type MyProfile, type ProfileField, type ProfileSaved } from '../../../shared/members';
import type { Me } from '../../../shared/types';
import { taiwanDay } from '../../../shared/time';
import { api, RequestError } from '../../core/api';
import { to } from '../../core/links';
import { useMe } from '../../core/query';
import { Button, ButtonLink, Card, ErrorNote, Field, Input, Page, Select, Spinner, Textarea } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { useRules } from '../battery/data';
import { AvatarEditor } from './AvatarEditor';
import { MembersOnly } from './MembersOnly';
import { NumerologyGrid } from './NumerologyGrid';
import { StickyBar } from './StickyBar';
import { afterProfileSaved, useProfile } from './profile';

export default function EditProfile() {
  const me = useMe();
  const profile = useProfile();
  return (
    <Page title="基本資料">
      <MembersOnly reason="登入後就能填寫基本資料">
        {me && profile.data ? <Form key={me.id} me={me} profile={profile.data} /> : profile.error ? <ErrorNote error={profile.error} onRetry={profile.refetch} /> : <Spinner />}
      </MembersOnly>
    </Page>
  );
}

function Form({ me, profile }: { me: Me; profile: MyProfile }) {
  const [, navigate] = useLocation();
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const rules = useRules().data;
  const values = { ...profile.values, ...edited };
  const changes = Object.fromEntries(Object.entries(edited).filter(([key, value]) => value !== profile.values[key]));
  const set = (key: string, value: string) => setEdited(current => ({ ...current, [key]: value }));
  const locked = profile.editsLeft === 0;

  const save = async () => {
    if ('rank' in changes && me.role !== 'owner' && !await confirm({ title: '送出新的獎銜審核？', confirm: '送出審核', body: `獎銜會改成「${changes.rank || '無'}」。審核通過之前，需要獎銜的錄音會先聽不到。` })) return;
    setBusy(true);
    try {
      const saved = await api.put<ProfileSaved>('/api/me/profile', { values: changes });
      await afterProfileSaved(saved, 'rank' in changes && saved.rankPending ? '存好了，獎銜會由管理員審核' : '基本資料存好了');
      navigate(to.me);
    } catch (error) {
      if (error instanceof RequestError && error.code === SPOUSE_CONFIRM) await inviteSpouse();
      else toast.error(error);
    } finally { setBusy(false); }
  };
  const inviteSpouse = async () => {
    const { amwayId, ...rest } = changes;
    if (!await confirm({ title: '你們是夫妻共同經營嗎？', confirm: '是，送出邀請', cancel: '不是', body: `編號 ${amwayId} 已經有會員使用。送出邀請後，要由對方在自己的帳號確認，你們才會共用這個編號。` })) return;
    try {
      await api.post('/api/team/spouse', { dealerId: amwayId });
      const saved = Object.keys(rest).length ? await api.put<ProfileSaved>('/api/me/profile', { values: rest }) : { reward: 0 };
      await afterProfileSaved(saved, '邀請送出了，等對方確認');
      navigate(to.team);
    } catch (error) { toast.error(error); }
  };

  return (
    <form className="grid grid-cols-1 gap-4" onSubmit={event => { event.preventDefault(); void save(); }}>
      <Card><AvatarEditor me={me} profile={profile} /></Card>
      {me.missingProfile.length > 0 && Boolean(rules?.profile) && (
        <p className="flex gap-3 rounded-2xl bg-tint px-4 py-3 text-brand-ink"><Sparkles className="mt-0.5 size-5 shrink-0" aria-hidden /><span><b>還差 {me.missingProfile.length} 項就能拿到 {rules!.profile} 顆電池：</b>{me.missingProfile.join('、')}</span></p>
      )}
      <Card>
        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
          {profile.fields.map(field => <ProfileInput key={field.key} field={field} value={values[field.key] || ''} onChange={value => set(field.key, value)} dealerLocked={profile.dealerLocked} disabled={locked} />)}
        </div>
      </Card>
      {values.birthday && <Card title="生日命數"><NumerologyGrid birthday={values.birthday} /></Card>}
      {(locked || Object.keys(changes).length > 0) && <StickyBar>
        <span className="min-w-0 flex-1 text-sm text-muted">{locked ? '這個月已經改了 5 次，下個月可以再改' : profile.editsLeft === null ? '' : `這個月還能改 ${profile.editsLeft} 次`}</span>
        <Button type="submit" busy={busy} disabled={locked}>儲存</Button>
      </StickyBar>}
    </form>
  );
}

function ProfileInput({ field, value, onChange, dealerLocked, disabled }: { field: ProfileField; value: string; onChange: (value: string) => void; dealerLocked: boolean; disabled: boolean }) {
  const { key, label, type, options, placeholder, required, maxLength } = field;
  const relation = type === 'relation' && key !== 'sponsor';
  const names = useQuery({ queryKey: ['upline-names'], queryFn: () => api.get<Record<'platinum' | 'diamond', string[]>>('/api/team/upline-names'), enabled: relation });
  const shared = { value, required, placeholder, maxLength: maxLength ?? undefined, disabled };

  if (key === 'amwayId' && dealerLocked) {
    return <Field label={label}>{props => <div className="flex gap-2"><Input {...props} value={value} disabled className="min-w-0 flex-1" /><ButtonLink href={to.team} variant="soft" icon={UsersRound}>共同經營</ButtonLink></div>}</Field>;
  }
  return (
    <div className={type === 'textarea' ? 'sm:col-span-2' : undefined}>
      <Field label={label} required={required}>
        {props => type === 'select' ? (
          <Select {...props} required={required} disabled={disabled} value={value} onChange={event => onChange(event.target.value)}>
            <option value="">{placeholder || '請選擇'}</option>
            {/* 以前存的選項已經從選單移除時，仍然要顯示得出來 */}
            {value && !options.includes(value) && <option value={value}>{value}</option>}
            {options.map(option => <option key={option} value={option}>{option}</option>)}
          </Select>
        ) : type === 'textarea' ? (
          <>
            <Textarea {...props} {...shared} rows={3} onChange={event => onChange(event.target.value)} />
            {key === 'motto' && <RandomMotto onPick={onChange} disabled={disabled} />}
          </>
        ) : (
          <>
            <Input {...props} {...shared} type={type === 'relation' ? 'text' : type} inputMode={key === 'amwayId' ? 'numeric' : undefined} autoComplete={key === 'phone' ? 'tel' : key === 'name' ? 'nickname' : 'off'}
              {...type === 'date' ? { min: '1900-01-01', max: taiwanDay(), maxLength: undefined } : {}} list={relation ? `${key}-names` : undefined} onChange={event => onChange(event.target.value)} />
            {relation && <datalist id={`${key}-names`}>{names.data?.[key === 'diamondUpline' ? 'diamond' : 'platinum'].map(name => <option key={name} value={name} />)}</datalist>}
          </>
        )}
      </Field>
    </div>
  );
}

function RandomMotto({ onPick, disabled }: { onPick: (motto: string) => void; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    setBusy(true);
    try { onPick((await api.get<{ motto: string }>('/api/me/motto')).motto); } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  return <div><Button size="sm" variant="soft" icon={Sparkles} busy={busy} disabled={disabled} onClick={pick}>幫我選一句</Button></div>;
}
