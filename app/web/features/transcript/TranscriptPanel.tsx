import { Captions, ChevronDown, Copy, Languages, PencilLine, Search, type LucideIcon } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { formatBatteries } from '../../../shared/battery';
import { sentenceAt, splitSentences, type Sentence, type TranscriptView } from '../../../shared/transcripts';
import type { TrackDetail } from '../../../shared/types';
import { useMe } from '../../core/query';
import { play, player } from '../../player/engine';
import { cx, ErrorNote, ScrollRow, Skeleton } from '../../ui';
import { toast } from '../../ui/feedback';
import { SearchBox } from '../shared/SearchBox';
import { BigCaption } from './BigCaption';
import { CorrectSheet } from './CorrectSheet';
import { useTranscript } from './data';
import { Lines } from './Lines';
import { TranslateSheet } from './TranslateSheet';

function Tool({ icon: Icon, active, onClick, children }: { icon: LucideIcon; active?: boolean; onClick: () => void; children: string }) {
  return <button type="button" aria-pressed={active} onClick={onClick} className={cx('inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 font-semibold transition active:scale-95', active ? 'bg-brand text-white' : 'bg-tint text-brand-ink')}><Icon className="size-5" aria-hidden />{children}</button>;
}

/** 按「搜尋」就直接打字，不用再點一次輸入框。 */
const focusInput = (box: HTMLElement | null) => box?.querySelector('input')?.focus();

type Panel = 'search' | 'correct' | null;
function Reader({ track, view }: { track: TrackDetail; view: Extract<TranscriptView, { state: 'open' }> }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [word, setWord] = useState('');
  const [sheet, setSheet] = useState<'caption' | 'translate' | null>(null);
  const [fixing, setFixing] = useState<Sentence | null>(null);
  const sentences = useMemo(() => splitSentences(view.segments), [view.segments]);
  const active = player.use(state => state.track?.id === track.id ? sentenceAt(sentences, state.position) : -1);
  const choose = (next: Panel) => { setPanel(panel === next ? null : next); setWord(''); };
  const correcting = panel === 'correct';
  const pick = useCallback((sentence: Sentence) => {
    if (correcting) { setFixing(sentence); return; }
    void play(track, sentence.start);
    setPanel(null);
    setWord('');
  }, [correcting, track]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${track.title}\n${track.speakers.join('、')}\n\n${view.segments.map(segment => segment.text).join('\n')}`); toast.ok('整份逐字稿已複製'); }
    catch { toast.error('這個瀏覽器不讓網頁複製，請換用 Chrome 或 Safari'); }
  };
  return (
    <>
      <ScrollRow className="mb-3" row="gap-2">
        <Tool icon={Captions} onClick={() => setSheet('caption')}>大字幕</Tool>
        <Tool icon={Search} active={panel === 'search'} onClick={() => choose('search')}>搜尋</Tool>
        <Tool icon={PencilLine} active={correcting} onClick={() => choose('correct')}>修正錯字</Tool>
        <Tool icon={Copy} onClick={() => void copy()}>複製</Tool>
        <Tool icon={Languages} onClick={() => setSheet('translate')}>翻譯</Tool>
      </ScrollRow>
      {panel === 'search' && <div ref={focusInput} className="mb-3"><SearchBox value={word} onSearch={setWord} label="找這場講過的話" /></div>}
      {correcting && <p className="mb-3 rounded-2xl bg-tint px-4 py-3 font-semibold text-brand-ink">點一下寫錯的那一句{view.correctionReward > 0 && `，改好可以拿到 ${formatBatteries(view.correctionReward)} 顆電池`}</p>}
      <Lines sentences={sentences} active={active} word={word} onPick={pick} />
      {view.renewing && <p className="mt-3 text-muted">這場正在重新轉錄，完成後會自動換成新的內容。</p>}
      <BigCaption track={track} sentences={sentences} active={active} open={sheet === 'caption'} onClose={() => setSheet(null)} />
      <TranslateSheet sentences={sentences} active={active} open={sheet === 'translate'} onClose={() => setSheet(null)} />
      <CorrectSheet track={track} segments={view.segments} sentence={fixing} reward={view.correctionReward} onClose={() => setFixing(null)} />
    </>
  );
}

/** 只有標題的一列，點了才展開。 */
function Fold({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="card">
      <h2><button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-14 w-full items-center gap-3 rounded-[inherit] px-5 text-left text-lg font-bold"><Captions className="size-6 text-brand-ink" aria-hidden /><span className="flex-1">逐字稿</span><ChevronDown className={cx('size-6 text-muted transition', open && 'rotate-180')} aria-hidden /></button></h2>
      {open && <div className="px-5 pb-5">{children}</div>}
    </section>
  );
}

/**
 * 逐字稿：同步字幕、點句子跳轉、搜尋、大字幕、修正錯字。
 * 整塊只有超級管理員和他指定的會員看得到（擁有者 2026-12-25 指定），伺服器也會擋。預設收起來，打開才去讀內容。
 */
export function TranscriptPanel({ track }: { track: TrackDetail }) {
  const [open, setOpen] = useState(false);
  const allowed = Boolean(useMe()?.canEditTranscripts) && track.access === 'play';
  // 還沒有逐字稿的只問一聲是不是正在製作
  const { data: view, error, refetch } = useTranscript(track.id, allowed && (open || !track.hasTranscript));
  if (!allowed || !track.hasTranscript && (!view || view.state === 'none')) return null;
  return (
    <Fold open={open} onToggle={() => setOpen(!open)}>
      {error && !view ? <ErrorNote error={error} onRetry={refetch} /> : !view ? <Skeleton className="h-40" />
        : view.state === 'open' ? <Reader track={track} view={view} />
        : <p className="text-muted">{view.state === 'working' ? '正在製作這場的逐字稿，做好就會出現在這裡。' : '這場還沒有逐字稿。'}</p>}
    </Fold>
  );
}
