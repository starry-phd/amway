import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CleanupRules, CleanupSettings, TranscriptPrices } from '../../../../shared/transcripts';
import { relativeTime } from '../../../../shared/time';
import { api } from '../../../core/api';
import { queryClient } from '../../../core/query';
import { Button, Card, ErrorNote, Field, IconButton, Input, Spinner, Switch, Textarea } from '../../../ui';
import { confirm, toast } from '../../../ui/feedback';
import { refresh } from './data';

function Prices({ prices }: { prices: TranscriptPrices }) {
  const [unlock, setUnlock] = useState(String(prices.unlockCost));
  const [reward, setReward] = useState(String(prices.correctionReward));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api.put('/api/manage/transcripts/prices', { unlockCost: Number(unlock || NaN), correctionReward: Number(reward || NaN) }); toast.ok('費用已更新'); await refresh(); } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  const number = { type: 'number', inputMode: 'decimal', min: 0, step: .1 } as const;
  return (
    <Card title="電池費用">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="看一場逐字稿（顆）">{props => <Input {...props} {...number} max={100} value={unlock} onChange={event => setUnlock(event.target.value)} />}</Field>
        <Field label="修正錯字的獎勵（顆）">{props => <Input {...props} {...number} max={10} value={reward} onChange={event => setReward(event.target.value)} />}</Field>
        <Button busy={busy} disabled={Number(unlock) === prices.unlockCost && Number(reward) === prices.correctionReward} onClick={save}>儲存</Button>
      </div>
    </Card>
  );
}

type WordKey = 'fillerWords' | 'keepWords' | 'conditionalWords';
type Draft = Omit<CleanupRules, WordKey> & Record<WordKey, string>;
const WORDS: [WordKey, string, string][] = [
  ['fillerWords', '一律刪掉的口頭禪', '例如：呃、嗯呃'], ['conditionalWords', '看語意決定的詞', 'AI 判斷是口頭禪才刪，例如：那個、就是'], ['keepWords', '一定要保留的詞', '例如：嗯、對、好']
];
const split = (text: string) => text.split(/[、，,\s]+/).filter(Boolean);
const toDraft = (rules: CleanupRules): Draft => ({ ...rules, fillerWords: rules.fillerWords.join('、'), keepWords: rules.keepWords.join('、'), conditionalWords: rules.conditionalWords.join('、') });
const toRules = (draft: Draft): CleanupRules => ({ ...draft, fillerWords: split(draft.fillerWords), keepWords: split(draft.keepWords), conditionalWords: split(draft.conditionalWords), replacements: draft.replacements.filter(item => item.from.trim() || item.to.trim()) });

function Preview({ rules }: { rules: CleanupRules }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const paid = rules.enabled && rules.semanticJudgment;
  const run = async () => {
    if (paid && !await confirm({ title: '用 AI 試試看？', confirm: '同意付費，試試看', body: '「看語意決定的詞」要請 Cloudflare AI 判斷，這一次最高 US$0.01。' })) return;
    setBusy(true);
    try { setResult((await api.post<{ text: string }>('/api/manage/transcripts/cleanup/preview', { text, rules, pay: paid })).text); } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-3 border-t border-line pt-4">
      <Field label="試試看效果">{props => <Textarea {...props} rows={3} maxLength={800} placeholder="貼上一段逐字稿" value={text} onChange={event => { setText(event.target.value); setResult(''); }} />}</Field>
      <Button variant="soft" busy={busy} disabled={!text.trim()} onClick={run}>{paid ? '試試看（需付費）' : '試試看'}</Button>
      {result && <p className="whitespace-pre-line break-words rounded-2xl bg-sunken px-4 py-3 text-lg">{result}</p>}
    </div>
  );
}

const KEY = ['manage-cleanup'];
function Cleanup({ settings }: { settings: CleanupSettings }) {
  const [draft, setDraft] = useState(() => toDraft(settings.rules));
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(toDraft(settings.rules)), [settings]);
  const set = (change: Partial<Draft>) => setDraft(current => ({ ...current, ...change }));
  const rules = toRules(draft);
  const changed = JSON.stringify(rules) !== JSON.stringify(toRules(toDraft(settings.rules)));
  const apply = async (request: () => Promise<CleanupSettings>, message: string) => {
    setBusy(true);
    try { queryClient.setQueryData(KEY, await request()); toast.ok(message); void queryClient.invalidateQueries({ queryKey: ['transcript'] }); } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  const restore = async (version: number) => {
    if (await confirm({ title: `還原到第 ${version} 版？`, confirm: '還原', body: '目前的規則會留在歷史版本，隨時可以再換回來。' })) await apply(() => api.post('/api/manage/transcripts/cleanup/restore', { version, current: settings.version }), '已還原');
  };
  const replace = (i: number, change: Partial<{ from: string; to: string }>) => set({ replacements: draft.replacements.map((item, at) => at === i ? { ...item, ...change } : item) });
  return (
    <>
      <Card title="常錯字">
        <p className="mb-3 text-muted">同音字、專有名詞常被聽錯。存好後，所有逐字稿立刻換成正確的字。</p>
        <ul className="grid grid-cols-1 gap-2">
          {draft.replacements.map((item, i) => (
            <li key={i} className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-1.5">
              <Input aria-label="聽錯的字" placeholder="聽錯的字" maxLength={20} value={item.from} onChange={event => replace(i, { from: event.target.value })} />
              <ArrowRight className="size-5 text-muted" aria-label="改成" />
              <Input aria-label="正確的字" placeholder="正確的字" maxLength={20} value={item.to} onChange={event => replace(i, { to: event.target.value })} />
              <IconButton label="刪除這一組" icon={Trash2} onClick={() => set({ replacements: draft.replacements.filter((_, at) => at !== i) })} />
            </li>
          ))}
        </ul>
        <Button variant="soft" size="sm" icon={Plus} className="mt-3" disabled={draft.replacements.length >= 100} onClick={() => set({ replacements: [...draft.replacements, { from: '', to: '' }] })}>新增一組</Button>
      </Card>
      <Card title="口頭禪清理">
        <div className="grid grid-cols-1 gap-4">
          <Switch label="自動清理口頭禪" hint="只影響之後新轉錄的錄音，原始內容都會留著" checked={draft.enabled} onChange={enabled => set({ enabled })} />
          {draft.enabled && <>
            <Switch label="刪掉口吃的重複字" checked={draft.removeStutters} onChange={removeStutters => set({ removeStutters })} />
            <Switch label="請 AI 看語意判斷" checked={draft.semanticJudgment} onChange={semanticJudgment => set({ semanticJudgment })} />
            {WORDS.filter(([key]) => key !== 'conditionalWords' || draft.semanticJudgment).map(([key, label, hint]) => <Field key={key} label={label} hint={hint}>{props => <Textarea {...props} rows={2} value={draft[key]} onChange={event => set({ [key]: event.target.value })} />}</Field>)}
          </>}
          <Preview rules={rules} />
        </div>
      </Card>
      <Button size="lg" block busy={busy} disabled={!changed} onClick={() => apply(() => api.put('/api/manage/transcripts/cleanup', { version: settings.version, rules }), '規則已儲存')}>{changed ? '儲存規則' : '規則沒有變更'}</Button>
      {settings.history.length > 1 && <Card title="歷史版本">
        <ul className="divide-y divide-line">{settings.history.map(({ version, at }) => <li key={version} className="flex min-h-14 items-center gap-3"><span className="flex-1">第 {version} 版 <span className="text-muted">{relativeTime(at)}</span></span>{version === settings.version ? <span className="px-3 font-semibold text-good">使用中</span> : <Button size="sm" variant="outline" disabled={busy} onClick={() => restore(version)}>還原</Button>}</li>)}</ul>
      </Card>}
    </>
  );
}

export function Rules({ prices }: { prices: TranscriptPrices }) {
  const { data, error, refetch } = useQuery({ queryKey: KEY, queryFn: () => api.get<CleanupSettings>('/api/manage/transcripts/cleanup') });
  return <div className="grid grid-cols-1 gap-4"><Prices key={JSON.stringify(prices)} prices={prices} />{error && !data ? <ErrorNote error={error} onRetry={refetch} /> : data ? <Cleanup settings={data} /> : <Spinner />}</div>;
}
