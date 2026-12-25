import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import { answerCostUsd, canBeFree, DAILY_USD_MAX, FREE_LIMIT, FREE_MODEL, FREE_POINTS, QUESTION_MAX, routeFor, type QaAdminData, type QaConfig, type QaPreview, type QaRecord, type QaRules, type ModelWatch, type Route, type Today } from '../../../../shared/ai';
import { clock, relativeTime } from '../../../../shared/time';
import { api } from '../../../core/api';
import { to } from '../../../core/links';
import { queryClient, useTracks } from '../../../core/query';
import { Button, Card, ButtonLink, cx, ErrorNote, Field, Input, Select, Spinner, Switch, Textarea, Tip } from '../../../ui';
import { confirm, toast } from '../../../ui/feedback';
import { StickyBar } from '../../me/StickyBar';
import { groupSpeakers } from '../../speakers/speakers';

const KEY = ['manage-qa'];
const usd = (amount: number) => `US$${amount.toFixed(2)}`;

/** 打開花錢時先填的一天上限（美元）。 */
const FIRST_CAP = .5;
/** 數字欄位打到一半可能是空的，所以編輯時都用文字。 */
type Draft = Omit<QaConfig, 'dailyUsd' | 'globalDaily' | 'rules'> & { paying: boolean; dailyUsd: string; globalDaily: string; rules: Omit<QaRules, 'emojiMin'> & { emojiMin: string } };
const toDraft = (config: QaConfig): Draft => ({
  ...config, paying: config.dailyUsd > 0, dailyUsd: String(config.dailyUsd || FIRST_CAP), globalDaily: String(config.globalDaily), rules: { ...config.rules, emojiMin: String(config.rules.emojiMin) }
});
const number = (text: string) => Number(text || NaN);
const toConfig = ({ paying, ...draft }: Draft): QaConfig => ({
  ...draft, dailyUsd: paying ? number(draft.dailyUsd) : 0, globalDaily: number(draft.globalDaily), rules: { ...draft.rules, emojiMin: number(draft.rules.emojiMin) }
});

const DIRECTIONS: ['roleDirections' | 'styleDirections' | 'qualityDirections', string][] = [['roleDirections', '用什麼身分說話'], ['styleDirections', '語氣和風格'], ['qualityDirections', '格式和品質']];

/** 用畫面上還沒儲存的設定試問一題，不會公開。 */
function Preview({ config, route, left }: { config: QaConfig; route: Route | null; left: number }) {
  const { data: tracks = [] } = useTracks();
  const speakers = groupSpeakers(tracks.filter(track => track.hasTranscript)).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  const [speaker, setSpeaker] = useState('');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<QaPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const pay = Boolean(route && !route.free);
    if (pay && !await confirm({ title: '試問這一題？', confirm: '同意付費，試問', body: `AI 回答一題最高 ${usd(answerCostUsd(route!.model))}，算在一天的上限裡。` })) return;
    setBusy(true);
    try {
      const preview = await api.post<QaPreview>('/api/manage/qa/preview', { speaker, question, model: config.model, rules: config.rules, pay });
      setResult(preview);
      queryClient.setQueryData<QaAdminData>(KEY, data => data && { ...data, previewsLeft: preview.previewsLeft, today: preview.today });
    } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  return (
    <Card title="試問">
      <div className="grid grid-cols-1 gap-4">
        <Field label="問哪一位講師">{props => <Select {...props} value={speaker} onChange={event => setSpeaker(event.target.value)}><option value="">請選擇</option>{speakers.map(({ name, tracks: own }) => <option key={name} value={name}>{name}（{own.length} 場）</option>)}</Select>}</Field>
        <Field label="問題" hint="用上面的設定回答，不會公開。" note={`今天還能試 ${left} 次`}>{props => <Textarea {...props} rows={2} maxLength={QUESTION_MAX} value={question} onChange={event => setQuestion(event.target.value)} />}</Field>
        <Button variant="soft" busy={busy} disabled={!speaker || question.trim().length < 2 || !left || !route} onClick={run}>{!route ? '今天的額度用完了' : route.free ? '試問' : '試問（需付費）'}</Button>
        {result && <div className="rounded-2xl bg-sunken p-4">
          <p className="whitespace-pre-line break-words text-lg">{result.answer || 'AI 這次沒有回答出來'}</p>
          {result.citations.map(item => <p key={`${item.trackId}:${item.start}`} className="mt-2 text-sm text-muted">{clock(item.start)} · {item.title}「{item.text}」</p>)}
          {result.issues.length > 0 && <p className="mt-2 text-sm text-bad">還沒做到：{result.issues.join('、')}</p>}
          {result.model && <p className="mt-2 break-all text-sm text-muted">{result.model}{result.repaired && ' · 修改過一次'}</p>}
        </div>}
      </div>
    </Card>
  );
}

/** 每週檢查模型的結果：有事才佔位置，沒事只留一行日期。 */
function Watch({ checkedAt, notes }: ModelWatch) {
  return (
    <div className="-mt-2 grid grid-cols-1 gap-2">
      {notes.map(note => <p key={note} className="rounded-2xl bg-tint px-4 py-3 text-brand-ink">{note}</p>)}
      <p className="text-sm text-muted">每週自動檢查新版和下架{checkedAt > 0 && `，上次 ${new Date(checkedAt).toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' })}${notes.length ? '' : '，都正常'}`}<Tip about="每週自動檢查">每週查一次 Cloudflare 的模型清單，不花錢。有新的 GLM 輕量版，或正在用的模型要下架、變價，會在「通知」告訴你。不會自動更換。</Tip></p>
    </div>
  );
}

/** 花多少錢、還剩多少免費額度。 */
function Spending({ draft, today, set }: { draft: Draft; today: Today; set: (change: Partial<Draft>) => void }) {
  const { points } = today;
  const share = Math.min(100, Math.round((points ?? 0) / FREE_POINTS * 100));
  return (
    <Card title="費用">
      <div className="grid grid-cols-1 gap-4">
        <Switch label="可以花錢" hint="關著就是 0 元：只用 Cloudflare 每天送的免費額度回答，用完就停，早上 8 點重新計算。打開以後，花到你設的上限就停，改用免費額度。" note={draft.paying ? '花到上限就停' : '0 元，只用免費額度'} checked={draft.paying} onChange={paying => set({ paying })} />
        {draft.paying && <Field label="一天最多花多少錢（美元）" note={`今天花了 US$${today.usd.toFixed(3)}`}>{props => <Input {...props} type="number" inputMode="decimal" min={.02} max={DAILY_USD_MAX} step={.1} value={draft.dailyUsd} onChange={event => set({ dailyUsd: event.target.value })} />}</Field>}
        <div>
          <p className="flex flex-wrap items-center justify-between gap-x-3"><span className="font-semibold">今天的免費額度<Tip about="免費額度">整個 Cloudflare 帳號的 AI 一起用，錄音轉文字也算在裡面。問答會在 {FREE_LIMIT.toLocaleString()} 點以前停下來，不會超過。</Tip></span><span className="tabular-nums">{points === null ? '暫時查不到' : `${Math.round(points).toLocaleString()}／${FREE_POINTS.toLocaleString()} 點`}</span></p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={points === null ? '暫時查不到用量' : `用了 ${share}%`}><div className="h-full rounded-full bg-brand" style={{ width: `${share}%` }} /></div>
        </div>
      </div>
    </Card>
  );
}

const STATUS = { pending: '回答中', done: '已回答', failed: '沒有成功' } as const;
/** 一則提問：先露出問題的第一行，點了在原地展開完整的問題和回答。 */
function Asked({ record }: { record: QaRecord }) {
  const [open, setOpen] = useState(false);
  const { asker, status, at, speaker, title, question, answer, answeredAs, error } = record;
  const head = <>
    <span className="flex gap-3"><b className="min-w-0 flex-1 truncate">{asker}</b><span className={cx('font-semibold', status === 'failed' ? 'text-bad' : status === 'done' ? 'text-good' : 'text-brand-ink')}>{STATUS[status]}</span>{question && <ChevronDown className={cx('size-6 shrink-0 text-muted transition', open && 'rotate-180')} aria-hidden />}</span>
    <span className="block truncate text-muted">{relativeTime(at)} · {speaker ? `問${speaker}` : title}</span>
    {!open && <span className={cx('block truncate', !question && 'text-muted')}>{question || '問題和回答都刪除了'}</span>}
  </>;
  if (!question) return <li className="py-3">{head}</li>;
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="block w-full py-3 text-left">{head}</button>
      {open && <div className="grid grid-cols-1 gap-3 pb-4">
        <div className="rounded-2xl bg-tint px-4 py-3"><p className="text-sm font-semibold text-brand-ink">問題</p><p className="whitespace-pre-line break-words">{question}</p></div>
        {answer && <div className="rounded-2xl bg-sunken px-4 py-3"><p className="text-sm font-semibold text-muted">AI 模擬{answeredAs}的回答</p><p className="whitespace-pre-line break-words">{answer}</p></div>}
        {error && <p className="break-words text-sm text-muted">{error}</p>}
      </div>}
    </li>
  );
}
function Records({ records }: { records: QaRecord[] }) {
  const [limit, setLimit] = useState(8);
  if (!records.length) return null;
  return (
    <Card title="最近的提問">
      <ul className="divide-y divide-line">{records.slice(0, limit).map(record => <Asked key={record.id} record={record} />)}</ul>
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
  const daily = next.dailyUsd, now = config.dailyUsd;
  // 沒有打開花錢時，ChatGPT 不能用，由免費的模型回答
  const answering = draft.paying || canBeFree(draft.model) ? draft.model : FREE_MODEL;
  const apply = async (method: 'put' | 'post', path: string, body: object, message: string) => {
    setBusy(true);
    try { queryClient.setQueryData(KEY, await api[method]<QaAdminData>(path, body)); toast.ok(message); void queryClient.invalidateQueries({ queryKey: ['qa'] }); } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  const save = async () => {
    const pay = daily > now;
    if (pay && !await confirm({ title: now ? '調高一天的上限？' : '打開花錢？', confirm: '同意付費，儲存', body: `一天最多花 ${usd(daily)}，花到就停（現在是 ${now ? usd(now) : '0 元'}）。` })) return;
    await apply('put', '/api/manage/qa', { ...next, pay }, '設定已儲存');
  };
  const restore = async (id: string, max: number) => {
    const pay = max > now;
    if (await confirm({ title: '還原這個版本？', confirm: pay ? '同意付費，還原' : '還原', body: `${pay ? `一天最多會花 ${usd(max)}（現在是 ${now ? usd(now) : '0 元'}）。` : ''}現在的設定會留在歷史版本，隨時可以再換回來。` })) await apply('post', '/api/manage/qa/restore', { id, pay }, '已還原');
  };
  return (
    <>
      {!data.available && <p className="rounded-2xl bg-tint px-4 py-3 font-semibold text-brand-ink">AI 服務目前無法使用，會員暫時不能提問。</p>}
      <Card title="問答">
        <div className="grid grid-cols-1 gap-4">
          <Switch label="開放會員提問" note={`今天已經問了 ${data.usedToday} 題`} checked={draft.enabled} onChange={enabled => set({ enabled })} />
          <Field label="回答的模型" hint={data.models.find(model => model.id === answering)?.strength}>{props => <Select {...props} value={answering} onChange={event => set({ model: event.target.value })}>{data.models.map(model => <option key={model.id} value={model.id} disabled={!canBeFree(model.id) && !(data.openAiReady && draft.paying)}>{model.label}{!canBeFree(model.id) && '（要花錢）'}</option>)}</Select>}</Field>
          <Watch {...data.watch} />
          <Field label="全站每天最多幾題">{props => <Input {...props} type="number" inputMode="numeric" min={1} max={100} value={draft.globalDaily} onChange={event => set({ globalDaily: event.target.value })} />}</Field>
          <ButtonLink variant="outline" href={to.manageAt('ask')}>各獎銜每天幾次、幾顆電池</ButtonLink>
        </div>
      </Card>
      <Spending draft={draft} today={data.today} set={set} />
      <Card title="怎麼回答">
        <div className="grid grid-cols-1 gap-4">
          {DIRECTIONS.map(([key, label]) => <Field key={key} label={label}>{props => <Textarea {...props} rows={4} maxLength={2400} value={draft.rules[key]} onChange={event => setRules({ [key]: event.target.value })} />}</Field>)}
          <Switch label="自動檢查格式" hint="沒做到就請 AI 修改一次" checked={draft.rules.qualityEnabled} onChange={qualityEnabled => setRules({ qualityEnabled })} />
          {draft.rules.qualityEnabled && <Field label="至少幾個表情符號">{props => <Input {...props} type="number" inputMode="numeric" min={0} max={8} value={draft.rules.emojiMin} onChange={event => setRules({ emojiMin: event.target.value })} />}</Field>}
        </div>
      </Card>
      {changed && <StickyBar><span className="min-w-0 flex-1 font-semibold">還沒儲存</span><Button variant="ghost" onClick={() => setDraft(toDraft(config))}>取消</Button><Button busy={busy} onClick={save}>儲存</Button></StickyBar>}
      <Preview config={next} left={data.previewsLeft} route={routeFor({ model: draft.model, dailyUsd: now }, data.today, model => canBeFree(model) || data.openAiReady)} />
      <Records records={data.records} />
      {data.history.length > 0 && <Card title="以前的設定">
        <ul className="divide-y divide-line">{data.history.map(({ id, at, dailyUsd }) => (
          <li key={id} className="flex min-h-16 items-center gap-3 py-2">
            <p className="min-w-0 flex-1">{new Date(at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', dateStyle: 'medium', timeStyle: 'short' })} 換掉的<span className="block text-sm text-muted">{dailyUsd ? `一天最多花 ${usd(dailyUsd)}` : '不花錢'}</span></p>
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
