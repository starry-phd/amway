import { FileText, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { LANGUAGES, transcribeCostUsd, type LanguageHint, type TranscriptAdminData, type TranscriptHit, type TranscriptRow } from '../../../../shared/transcripts';
import { clock, relativeTime } from '../../../../shared/time';
import { api, url } from '../../../core/api';
import { useTracks } from '../../../core/query';
import { play } from '../../../player/engine';
import { Button, Chip, cx, Empty, Field, ScrollRow, Select, Sheet } from '../../../ui';
import { toast } from '../../../ui/feedback';
import { SearchBox } from '../../shared/SearchBox';
import { isActive, refresh } from './data';
import { FullText } from './FullText';

const STATUS = { waiting: '還沒轉錄', pending: '等待轉錄', queued: '即將開始', processing: '轉錄中', ready: '已完成', failed: '失敗' } as const;
const FILTERS: [string, string, (row: TranscriptRow) => boolean][] = [
  ['all', '全部', () => true], ['waiting', '還沒轉錄', row => row.status === 'waiting'], ['working', '處理中', row => row.status === 'pending' || isActive(row.status)], ['ready', '已完成', row => row.status === 'ready'], ['failed', '失敗', row => row.status === 'failed']
];

/** 重新轉錄的確認：金額、語言都在這裡，按下同意才會付費。 */
function Redo({ row, onClose }: { row: TranscriptRow; onClose: () => void }) {
  const [language, setLanguage] = useState<LanguageHint>(row.language);
  const [busy, setBusy] = useState(false);
  const usd = transcribeCostUsd(row.duration);
  const submit = async () => {
    setBusy(true);
    try {
      await api.post('/api/manage/transcripts/queue', { trackIds: [row.trackId], language, usd, pay: true });
      toast.ok('已經排進去了，完成後會自動換成新的內容');
      onClose();
    } catch (error) { toast.error(error); } finally { setBusy(false); void refresh(); }
  };
  return (
    <Sheet open onClose={onClose} title={row.hasDraft ? '重新轉錄這場？' : '轉錄這場？'} footer={<><Button block variant="outline" onClick={onClose}>取消</Button><Button block busy={busy} onClick={submit}>同意付費，開始轉錄</Button></>}>
      <div className="grid gap-4">
        <p className="text-lg font-semibold">{row.title}</p>
        <p>最高 <b className="text-xl">US${usd.toFixed(2)}</b>（{clock(row.duration)}，Cloudflare AI 語音辨識）</p>
        <Field label="主要說哪一種語言" hint="選對語言，辨識會更準">{props => <Select {...props} value={language} onChange={event => setLanguage(event.target.value as LanguageHint)}>{LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</Select>}</Field>
        {row.hasDraft && <p className="text-muted">完成前大家看到的還是現在這一份。會員修正過的句子會換成新的辨識結果。</p>}
      </div>
    </Sheet>
  );
}

function Row({ row, available, onOpen, onRedo }: { row: TranscriptRow; available: boolean; onOpen: () => void; onRedo: () => void }) {
  return (
    <li className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
      <div className="min-w-0">
        <p className="truncate text-lg font-bold">{row.title}</p>
        <p className="truncate text-muted">{row.speaker} · {clock(row.duration)}{row.words > 0 && ` · ${row.words.toLocaleString()} 字`}{row.language !== 'auto' && ` · ${LANGUAGES.find(([code]) => code === row.language)?.[1]}`}</p>
        <p className={cx('font-semibold', row.status === 'failed' ? 'text-bad' : row.status === 'ready' ? 'text-good' : 'text-brand-ink')}>{STATUS[row.status]}{row.updatedAt > 0 && <span className="font-normal text-muted"> · {relativeTime(row.updatedAt)}</span>}</p>
        {row.error && <p className="break-words text-sm text-muted">{row.error}</p>}
        {row.status === 'pending' && !row.error && <p className="text-sm text-muted">一次轉錄一場，每天最多 50 場</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {row.hasDraft && <Button size="sm" variant="soft" icon={FileText} onClick={onOpen}>看內容</Button>}
        {(row.status === 'waiting' || row.status === 'ready' || row.status === 'failed') && <Button size="sm" variant="outline" icon={RefreshCw} disabled={!available} onClick={onRedo}>{{ waiting: '轉錄（需付費）', failed: '重試（需付費）', ready: '重新轉錄（需付費）' }[row.status]}</Button>}
      </div>
    </li>
  );
}

export function Recordings({ data }: { data: TranscriptAdminData }) {
  const { data: tracks } = useTracks();
  const [filter, setFilter] = useState('all');
  const [word, setWord] = useState('');
  const [hits, setHits] = useState<TranscriptHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [opened, setOpened] = useState<TranscriptRow | null>(null);
  const [redo, setRedo] = useState<TranscriptRow | null>(null);
  const [limit, setLimit] = useState(30);
  const matches = data.rows.filter(row => !word || `${row.title}${row.speaker}`.toLowerCase().includes(word.toLowerCase()));
  const shown = matches.filter(FILTERS.find(([key]) => key === filter)![2]);
  const searchInside = async () => {
    setSearching(true);
    try { setHits((await api.get<{ hits: TranscriptHit[] }>(url`/api/manage/transcripts/search?q=${word}`)).hits); } catch (error) { toast.error(error); } finally { setSearching(false); }
  };
  const listen = (hit: TranscriptHit) => { const track = tracks?.find(item => item.id === hit.trackId); if (track) void play(track, hit.start); };
  return (
    <div className="grid grid-cols-1 gap-4">
      {!data.available && <p className="rounded-2xl bg-tint px-4 py-3 font-semibold text-brand-ink">轉錄服務目前無法使用，已完成的逐字稿不受影響。</p>}
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={word} onSearch={value => { setWord(value); setHits(null); setLimit(30); }} label="找標題或講師" />
        {word.length >= 2 && <Button variant="soft" icon={Search} busy={searching} onClick={searchInside}>找逐字稿裡的「{word.slice(0, 8)}」</Button>}
      </div>
      {hits ? (
        <section>
          <h3 className="mb-2 flex items-center gap-3 text-lg font-bold"><span className="flex-1">{hits.length === 100 ? '前 100' : hits.length} 句提到「{word}」</span><Button size="sm" variant="ghost" onClick={() => setHits(null)}>回到清單</Button></h3>
          {hits.length ? <ul className="card divide-y divide-line">{hits.map(hit => <li key={`${hit.trackId}:${hit.start}`}><button type="button" className="grid min-h-14 w-full gap-0.5 px-4 py-3 text-left hover:bg-tint/60" onClick={() => listen(hit)}>
            <span className="text-lg">{hit.text}</span><span className="text-sm text-muted">{clock(hit.start)} · {hit.title} · {hit.speaker}</span></button></li>)}</ul> : <Empty title="逐字稿裡沒有這個詞" />}
        </section>
      ) : <>
        <ScrollRow row="gap-2">{FILTERS.map(([key, name, test]) => <Chip key={key} active={filter === key} className="min-h-11" onClick={() => { setFilter(key); setLimit(30); }}>{name} {matches.filter(test).length}</Chip>)}</ScrollRow>
        {shown.length ? <ul className="grid grid-cols-1 gap-3">{shown.slice(0, limit).map(row => <Row key={row.trackId} row={row} available={data.available} onOpen={() => setOpened(row)} onRedo={() => setRedo(row)} />)}</ul> : <Empty icon={FileText} title="這裡沒有錄音" />}
        {shown.length > limit && <Button variant="soft" onClick={() => setLimit(limit + 50)}>看更多</Button>}
      </>}
      <FullText row={opened} onClose={() => setOpened(null)} />
      {redo && <Redo row={redo} onClose={() => setRedo(null)} />}
    </div>
  );
}
