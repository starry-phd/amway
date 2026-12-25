import { BatteryCharging, Captions, ChevronDown, Copy, Languages, LogIn, PencilLine, Search, type LucideIcon } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { formatBatteries, toUnits } from '../../../shared/battery';
import { sentenceAt, splitSentences, type Sentence, type TranscriptView } from '../../../shared/transcripts';
import type { TrackDetail } from '../../../shared/types';
import { api, RequestError, url } from '../../core/api';
import { to } from '../../core/links';
import { askLogin } from '../../core/login';
import { useMe } from '../../core/query';
import { play, player } from '../../player/engine';
import { Button, ButtonLink, Card, cx, ErrorNote, ScrollRow, Skeleton, Tip } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { refreshBatteries } from '../battery/data';
import { SearchBox } from '../shared/SearchBox';
import { BigCaption } from './BigCaption';
import { CorrectSheet } from './CorrectSheet';
import { refreshTranscript, useTranscript } from './data';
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

function Locked({ track, view }: { track: TrackDetail; view: Extract<TranscriptView, { state: 'login' | 'locked' }> }) {
  const me = useMe();
  const [busy, setBusy] = useState(false);
  const cost = view.unlockCost;
  const short = me && toUnits(me.batteries) < toUnits(cost);
  const unlock = async () => {
    if (!me || !await confirm({ title: `用 ${formatBatteries(cost)} 顆電池解鎖逐字稿？`, confirm: '解鎖', body: `你有 ${formatBatteries(me.batteries)} 顆，解鎖後剩 ${formatBatteries(me.batteries - cost)} 顆。\n解鎖後可以一直看，不會再扣。` })) return;
    setBusy(true);
    try {
      await api.post(url`/api/transcripts/${track.id}/unlock`, { cost });
      await Promise.all([refreshTranscript(track.id), refreshBatteries()]);
      toast.reward('解鎖好了，播放時字幕會跟著走');
    } catch (error) {
      toast.error(error);
      if (error instanceof RequestError && error.code) await Promise.all([refreshTranscript(track.id), refreshBatteries()]);
    } finally { setBusy(false); }
  };
  return (
    <>
      <p className="mb-4 text-lg">整場共 {view.words.toLocaleString()} 字<Tip about="逐字稿">播放時字幕會跟著走，點任何一句就能從那裡聽，還能搜尋重點。</Tip></p>
      {view.state === 'login' ? <Button size="lg" block icon={LogIn} onClick={() => askLogin('登入後就能看這場的逐字稿。')}>登入看逐字稿</Button>
        : short ? <ButtonLink size="lg" block icon={BatteryCharging} href={to.battery}>還差 {formatBatteries(cost - me.batteries)} 顆，看怎麼拿到電池</ButtonLink>
        : <Button size="lg" block icon={BatteryCharging} busy={busy} onClick={unlock}>用 {formatBatteries(cost)} 顆電池解鎖</Button>}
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
 * 逐字稿：同步字幕、點句子跳轉、搜尋、大字幕、修正錯字。聽得到錄音的人才看得到這一塊。
 * 預設是收起來的（擁有者 2026-12-25 指定），打開才去讀內容。
 */
export function TranscriptPanel({ track }: { track: TrackDetail }) {
  const [open, setOpen] = useState(false);
  // 還沒有逐字稿的只問一聲是不是正在製作
  const { data: view, error, refetch } = useTranscript(track.id, track.access === 'play' && (open || !track.hasTranscript));
  if (track.access !== 'play' || !track.hasTranscript && (!view || view.state === 'none')) return null;
  return (
    <Fold open={open} onToggle={() => setOpen(!open)}>
      {error && !view ? <ErrorNote error={error} onRetry={refetch} /> : !view ? <Skeleton className="h-40" />
        : view.state === 'open' ? <Reader track={track} view={view} />
        : view.state === 'login' || view.state === 'locked' ? <Locked track={track} view={view} />
        : <p className="text-muted">{view.state === 'working' ? '正在製作這場的逐字稿，做好就會出現在這裡。' : '這場還沒有逐字稿。'}</p>}
    </Fold>
  );
}
