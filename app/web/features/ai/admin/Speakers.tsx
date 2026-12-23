import { useQuery } from '@tanstack/react-query';
import { Mic, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'wouter';
import { BIOGRAPHY_USD, type BiographyState, type SpeakerAdminData, type SpeakerProfileRow, type SpeakerSummary } from '../../../../shared/ai';
import { relativeTime } from '../../../../shared/time';
import { api } from '../../../core/api';
import { to } from '../../../core/links';
import { queryClient } from '../../../core/query';
import { Button, Card, cx, Empty, ErrorNote, Field, Input, Spinner, Textarea } from '../../../ui';
import { confirm, toast } from '../../../ui/feedback';
import { SearchBox } from '../../shared/SearchBox';

const KEY = ['manage-speaker-bios'];
const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
const STATES: Record<BiographyState, string> = { pending: '等待整理', processing: '整理中', ready: '已完成', failed: '失敗', waiting_sources: '沒有公開的逐字稿', review_required: '等多人故事分析完' };

function Settings({ settings }: { settings: SpeakerSummary }) {
  const [draft, setDraft] = useState({ ...settings, maxChars: String(settings.maxChars) });
  const [busy, setBusy] = useState(false);
  const next: SpeakerSummary = { ...draft, maxChars: Number(draft.maxChars || NaN) };
  const save = async () => {
    setBusy(true);
    try { await api.put('/api/manage/speaker-bios', next); toast.ok('已儲存，之後整理的介紹會照這個方向'); await refresh(); } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  return (
    <Card title="介紹怎麼寫">
      <div className="grid grid-cols-1 gap-4">
        <Field label="方向">{props => <Textarea {...props} rows={3} maxLength={1200} value={draft.direction} onChange={event => setDraft({ ...draft, direction: event.target.value })} />}</Field>
        <Field label="優先提到的關鍵字">{props => <Textarea {...props} rows={2} maxLength={800} value={draft.keywords} onChange={event => setDraft({ ...draft, keywords: event.target.value })} />}</Field>
        <Field label="最多幾個字">{props => <Input {...props} type="number" inputMode="numeric" min={50} max={3000} value={draft.maxChars} onChange={event => setDraft({ ...draft, maxChars: event.target.value })} />}</Field>
        <Button busy={busy} disabled={JSON.stringify(next) === JSON.stringify(settings)} onClick={save}>儲存</Button>
      </div>
    </Card>
  );
}

function Row({ speaker, available }: { speaker: SpeakerProfileRow; available: boolean }) {
  const [busy, setBusy] = useState(false);
  const { name, state } = speaker;
  const rewrite = async () => {
    if (!await confirm({ title: `重寫${name}的介紹？`, confirm: '同意付費，重寫', body: `最高 US$${BIOGRAPHY_USD.toFixed(2)}。寫好前，大家看到的還是現在這一份。` })) return;
    setBusy(true);
    try { await api.post('/api/manage/speaker-bios/rewrite', { name, pay: true }); toast.ok('已經排進去了，會在背景重寫'); } catch (error) { toast.error(error); } finally { setBusy(false); void refresh(); }
  };
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <div className="min-w-0 flex-1 basis-44">
        <p className="truncate text-lg font-bold"><Link href={to.speaker(name)} className="hover:text-brand-ink">{name}</Link><span className="ml-2 text-base font-normal text-muted">{speaker.recordings} 場</span></p>
        <p className={cx('font-semibold', state === 'failed' ? 'text-bad' : state === 'ready' ? 'text-good' : 'text-muted')}>{STATES[state]}{speaker.updatedAt > 0 && <span className="font-normal text-muted"> · {relativeTime(speaker.updatedAt)}</span>}</p>
        {speaker.error && <p className="break-words text-sm text-muted">{speaker.error}</p>}
      </div>
      {(state === 'ready' || state === 'failed') && <Button size="sm" variant="outline" icon={RefreshCw} busy={busy} disabled={!available} onClick={rewrite}>重寫（需付費）</Button>}
    </li>
  );
}

export function Speakers() {
  const [word, setWord] = useState('');
  const { data, error, refetch } = useQuery({ queryKey: KEY, queryFn: () => api.get<SpeakerAdminData>('/api/manage/speaker-bios') });
  if (!data) return error ? <ErrorNote error={error} onRetry={refetch} /> : <Spinner />;
  const shown = data.speakers.filter(speaker => speaker.name.toLowerCase().includes(word.toLowerCase()));
  return (
    <>
      {!data.available && <p className="rounded-2xl bg-tint px-4 py-3 font-semibold text-brand-ink">AI 服務目前無法使用，寫好的介紹不受影響。</p>}
      <Settings key={JSON.stringify(data.settings)} settings={data.settings} />
      <Card title="所有講師">
        <SearchBox value={word} onSearch={setWord} label="找講師" />
        {shown.length ? <ul className="mt-2 divide-y divide-line">{shown.map(speaker => <Row key={speaker.name} speaker={speaker} available={data.available} />)}</ul> : <Empty icon={Mic} title="找不到這位講師" />}
      </Card>
    </>
  );
}
