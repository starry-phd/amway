import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { answerCostUsd, qaDailyUsd, QUESTION_MAX, type QaAdminData, type QaConfig, type QaPolicy, type QaPreview, type QaRecord, type QaRules } from '../../../../shared/ai';
import { relativeTime } from '../../../../shared/time';
import { api } from '../../../core/api';
import { queryClient, useTracks } from '../../../core/query';
import { Button, Card, cx, ErrorNote, Field, Input, Select, Spinner, Switch, Textarea } from '../../../ui';
import { confirm, toast } from '../../../ui/feedback';
import { StickyBar } from '../../me/StickyBar';

const KEY = ['manage-qa'];
const usd = (amount: number) => `US$${amount.toFixed(2)}`;

/** 數字欄位打到一半可能是空的，所以編輯時都用文字。 */
type Draft = Omit<QaConfig, 'globalDaily' | 'policies' | 'rules'> & { globalDaily: string; policies: Record<keyof QaPolicy, string>[]; rules: Omit<QaRules, 'emojiMin'> & { emojiMin: string } };
const toDraft = (config: QaConfig): Draft => ({
  ...config, globalDaily: String(config.globalDaily), rules: { ...config.rules, emojiMin: String(config.rules.emojiMin) },
  policies: config.policies.map(({ daily, free, cost }) => ({ daily: String(daily), free: String(free), cost: String(cost) }))
});
const number = (text: string) => Number(text || NaN);
const toConfig = (draft: Draft): QaConfig => ({
  ...draft, globalDaily: number(draft.globalDaily), rules: { ...draft.rules, emojiMin: number(draft.rules.emojiMin) },
  policies: draft.policies.map(({ daily, free, cost }) => ({ daily: number(daily), free: number(free), cost: number(cost) }))
});

const POLICY_FIELDS: [keyof QaPolicy, string, number][] = [['daily', '每天幾題', 1], ['free', '免費幾題', 1], ['cost', '之後幾顆', .1]];
const DIRECTIONS: ['roleDirections' | 'styleDirections' | 'qualityDirections', string][] = [['roleDirections', '用什麼身分說話'], ['styleDirections', '語氣和風格'], ['qualityDirections', '格式和品質']];

/** 用畫面上還沒儲存的設定試問一題，不會公開。 */
function Preview({ config, left }: { config: QaConfig; left: number }) {
  const { data: tracks = [] } = useTracks();
  const [trackId, setTrackId] = useState('');
  const [chosen, setChosen] = useState('');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<QaPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const speakers = tracks.find(track => track.id === trackId)?.speakers || [];
  const speaker = speakers.includes(chosen) ? chosen : speakers[0] || '';
  const run = async () => {
    if (!await confirm({ title: '試問這一題？', confirm: '同意付費，試問', body: `AI 回答一題最高 ${usd(answerCostUsd(config.model))}。` })) return;
    setBusy(true);
    try {
      const preview = await api.post<QaPreview>('/api/manage/qa/preview', { trackId, question, speaker, model: config.model, rules: config.rules, pay: true });
      setResult(preview);
      queryClient.setQueryData<QaAdminData>(KEY, data => data && { ...data, previewsLeft: preview.previewsLeft });
    } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  return (
    <Card title="試問">
      <div className="grid grid-cols-1 gap-4">
        <Field label="錄音">{props => <Select {...props} value={trackId} onChange={event => setTrackId(event.target.value)}><option value="">請選擇</option>{tracks.map(track => <option key={track.id} value={track.id}>{track.speakers.join('、')}｜{track.title}</option>)}</Select>}</Field>
        {speakers.length > 1 && <Field label="由誰回答">{props => <Select {...props} value={speaker} onChange={event => setChosen(event.target.value)}>{speakers.map(name => <option key={name}>{name}</option>)}</Select>}</Field>}
        <Field label="問題" hint="用上面的設定回答，不會公開。" note={`今天還能試 ${left} 次`}>{props => <Textarea {...props} rows={2} maxLength={QUESTION_MAX} value={question} onChange={event => setQuestion(event.target.value)} />}</Field>
        <Button variant="soft" busy={busy} disabled={!trackId || question.trim().length < 2 || !left} onClick={run}>試問（需付費）</Button>
        {result && <div className="rounded-2xl bg-sunken p-4">
          <p className="whitespace-pre-line break-words text-lg">{result.answer || 'AI 這次沒有回答出來'}</p>
          {result.issues.length > 0 && <p className="mt-2 text-sm text-bad">還沒做到：{result.issues.join('、')}</p>}
          {result.model && <p className="mt-2 break-all text-sm text-muted">{result.model}{result.repaired && ' · 修改過一次'}</p>}
        </div>}
      </div>
    </Card>
  );
}

const STATUS = { pending: '回答中', done: '已回答', failed: '沒有成功' } as const;
function Records({ records }: { records: QaRecord[] }) {
  const [limit, setLimit] = useState(8);
  if (!records.length) return null;
  return (
    <Card title="最近的提問">
      <ul className="divide-y divide-line">{records.slice(0, limit).map(record => (
        <li key={record.id} className="py-3">
          <p className="flex gap-3"><b className="min-w-0 flex-1 truncate">{record.asker}</b><span className={cx('font-semibold', record.status === 'failed' ? 'text-bad' : record.status === 'done' ? 'text-good' : 'text-brand-ink')}>{STATUS[record.status]}</span></p>
          <p className="truncate text-muted">{relativeTime(record.at)} · {record.title}</p>
          {record.error && <p className="break-words text-sm text-muted">{record.error}</p>}
        </li>
      ))}</ul>
      {records.length > limit && <Button variant="soft" size="sm" block className="mt-2" onClick={() => setLimit(records.length)}>看更多</Button>}
    </Card>
  );
}

function Settings({ data }: { data: QaAdminData }) {
  const { config } = data;
  const [draft, setDraft] = useState(() => toDraft(config));
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(toDraft(config)), [config]);
  const set = (change: Partial<Draft>) => setDraft(current => ({ ...current, ...change }));
  const setRules = (change: Partial<Draft['rules']>) => set({ rules: { ...draft.rules, ...change } });
  const next = toConfig(draft);
  const changed = JSON.stringify(draft) !== JSON.stringify(toDraft(config));
  const daily = qaDailyUsd(next), now = qaDailyUsd(config);
  const apply = async (method: 'put' | 'post', path: string, body: object, message: string) => {
    setBusy(true);
    try { queryClient.setQueryData(KEY, await api[method]<QaAdminData>(path, body)); toast.ok(message); void queryClient.invalidateQueries({ queryKey: ['qa'] }); } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  const save = async () => {
    const pay = daily > now;
    if (pay && !await confirm({ title: '每天的 AI 費用會變多', confirm: '同意付費，儲存', body: `全站每天最多 ${next.globalDaily} 題，一天最高 ${usd(daily)}（現在是 ${usd(now)}）。` })) return;
    await apply('put', '/api/manage/qa', { ...next, pay }, '設定已儲存');
  };
  const restore = async (id: string, max: number) => {
    const pay = max > now;
    if (await confirm({ title: '還原這個版本？', confirm: pay ? '同意付費，還原' : '還原', body: `${pay ? `一天的 AI 費用最高會變成 ${usd(max)}（現在是 ${usd(now)}）。` : ''}現在的設定會留在歷史版本，隨時可以再換回來。` })) await apply('post', '/api/manage/qa/restore', { id, pay }, '已還原');
  };
  return (
    <>
      {!data.available && <p className="rounded-2xl bg-tint px-4 py-3 font-semibold text-brand-ink">AI 服務目前無法使用，會員暫時不能提問。</p>}
      <Card title="問答">
        <div className="grid grid-cols-1 gap-4">
          <Switch label="開放會員提問" note={`今天已經問了 ${data.usedToday} 題`} checked={draft.enabled} onChange={enabled => set({ enabled })} />
          <Field label="回答的模型" hint={data.models.find(model => model.id === draft.model)?.strength}>{props => <Select {...props} value={draft.model} onChange={event => set({ model: event.target.value })}>{data.models.map(model => <option key={model.id} value={model.id} disabled={!model.id.startsWith('@cf/') && !data.openAiReady}>{model.label}</option>)}</Select>}</Field>
          <Field label="全站每天最多幾題" note={daily > 0 ? `一天的 AI 費用最高 ${usd(daily)}` : undefined}>{props => <Input {...props} type="number" inputMode="numeric" min={1} max={100} value={draft.globalDaily} onChange={event => set({ globalDaily: event.target.value })} />}</Field>
        </div>
      </Card>
      <Card title="每個人的次數">
        <ul className="grid grid-cols-1 gap-5">{data.tiers.map((tier, i) => (
          <li key={tier} role="group" aria-label={tier}>
            <p className="mb-1.5 font-semibold">{tier}</p>
            <div className="grid grid-cols-3 gap-2">{POLICY_FIELDS.map(([key, label, step]) => (
              <label key={key} className="grid gap-1 text-sm text-muted">{label}
                <Input type="number" inputMode="decimal" min={0} step={step} className="text-base" value={draft.policies[i][key]} onChange={event => set({ policies: draft.policies.map((policy, at) => at === i ? { ...policy, [key]: event.target.value } : policy) })} />
              </label>
            ))}</div>
          </li>
        ))}</ul>
      </Card>
      <Card title="怎麼回答">
        <div className="grid grid-cols-1 gap-4">
          {DIRECTIONS.map(([key, label]) => <Field key={key} label={label}>{props => <Textarea {...props} rows={4} maxLength={2400} value={draft.rules[key]} onChange={event => setRules({ [key]: event.target.value })} />}</Field>)}
          <Switch label="自動檢查格式" hint="沒做到就請 AI 修改一次" checked={draft.rules.qualityEnabled} onChange={qualityEnabled => setRules({ qualityEnabled })} />
          {draft.rules.qualityEnabled && <Field label="至少幾個表情符號">{props => <Input {...props} type="number" inputMode="numeric" min={0} max={8} value={draft.rules.emojiMin} onChange={event => setRules({ emojiMin: event.target.value })} />}</Field>}
        </div>
      </Card>
      {changed && <StickyBar><span className="min-w-0 flex-1 font-semibold">還沒儲存</span><Button variant="ghost" onClick={() => setDraft(toDraft(config))}>取消</Button><Button busy={busy} onClick={save}>儲存</Button></StickyBar>}
      <Preview config={next} left={data.previewsLeft} />
      <Records records={data.records} />
      {data.history.length > 0 && <Card title="以前的設定">
        <ul className="divide-y divide-line">{data.history.map(({ id, at, dailyUsd }) => (
          <li key={id} className="flex min-h-16 items-center gap-3 py-2">
            <p className="min-w-0 flex-1">{new Date(at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', dateStyle: 'medium', timeStyle: 'short' })} 換掉的<span className="block text-sm text-muted">{dailyUsd ? `一天最高 ${usd(dailyUsd)}` : '沒有開放提問'}</span></p>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => restore(id, dailyUsd)}>{dailyUsd > now ? '還原（需付費）' : '還原'}</Button>
          </li>
        ))}</ul>
      </Card>}
    </>
  );
}

export function Qa() {
  const { data, error, refetch } = useQuery({ queryKey: KEY, queryFn: () => api.get<QaAdminData>('/api/manage/qa') });
  return data ? <Settings data={data} /> : error ? <ErrorNote error={error} onRetry={refetch} /> : <Spinner />;
}
