import { LogIn, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatBatteries } from '../../../shared/battery';
import { QA_OFF, type QaStatus } from '../../../shared/ai';
import type { TrackDetail } from '../../../shared/types';
import { askLogin } from '../../core/login';
import { useMe } from '../../core/query';
import { Button, Chip, Cover, ScrollRow } from '../../ui';
import { hours } from '../speakers/speakers';
import { starters, useBoard } from './data';
import { AskTip } from './Turn';
import { useAskable, type Asking } from './useAsk';

/** 講師的照片加上 AI 標記。 */
export const AskFace = ({ photo, busy, className = 'size-16!' }: { photo: Parameters<typeof Cover>[0]['track']; busy?: boolean; className?: string }) =>
  <span className="ask-face" data-busy={busy || undefined}><Cover track={photo} eager className={className} /><span className="ask-badge">AI</span></span>;

/** 錄音頁最上面的「問 AI 講師」：這款 App 的主打，和播放放在一起（擁有者 2026-12-25 指定）。 */
export function AskButton({ track, onClick }: { track: TrackDetail; onClick: () => void }) {
  const speaker = useAskable(track.speakers, track).names[0] || '';
  const { data } = useBoard({ speaker, trackId: track.id }, Boolean(speaker));
  if (!speaker || data?.status.reason === QA_OFF && !data.entries.length) return null;
  return <Button size="lg" variant="outline" icon={Sparkles} className="ask-call gap-2! break-keep px-3! text-xl" onClick={onClick}>問 AI 講師</Button>;
}

/** 框上面的標題：左邊頭像，右邊兩行字。 */
export const Head = ({ face, title, children }: { face: ReactNode; title: ReactNode; children: ReactNode }) => (
  <header className="ask-head mb-4 flex items-center gap-4">{face}<div className="min-w-0 flex-1"><h2 className="text-xl font-extrabold leading-snug">{title}</h2><p className="text-muted">{children}</p></div></header>
);
export const AskHead = ({ asking: { place, talks, sending }, photo }: { asking: Asking; photo: Parameters<typeof Cover>[0]['track'] }) => (
  <Head face={<AskFace photo={photo} busy={Boolean(sending)} />} title={<>問 AI {place.speaker}<AskTip name={place.speaker} /></>}>
    {talks.length ? `讀完 ${talks.length} 場演講（${hours(talks.reduce((sum, talk) => sum + talk.seconds, 0))}）才回答` : '讀完演講才回答'}
  </Head>
);

/** 現在不能問的原因，放在框裡代替輸入的地方。 */
export function Closed({ status }: { status: QaStatus }) {
  const me = useMe();
  return (
    <div className="flex flex-wrap items-center gap-3 px-3 py-3">
      <p className="min-w-0 flex-1 basis-48 font-semibold">{status.reason}</p>
      {!me && <Button icon={LogIn} onClick={() => askLogin('登入會員，就可以問 AI 講師。')}>登入</Button>}
    </div>
  );
}

/** 只問這一場，還是讀完全部演講。 */
export const Scope = ({ asking: { here, scope, setScope } }: { asking: Asking }) => here && (
  <span role="group" aria-label="根據哪些演講回答" className="flex flex-wrap gap-1.5">{([['all', '全部演講'], ['current', '只問這一場']] as const).map(([value, label]) => <Chip key={value} active={scope === value} className="min-h-11" onClick={() => setScope(value)}>{label}</Chip>)}</span>
);

/** 框下面：可以直接點的問題、今天還能問幾題。 */
export function Hints({ asking, text, onPick }: { asking: Asking; text: string; onPick: (line: string) => void }) {
  const { status, track, me, more, asked, here, setScope } = asking;
  if (!status?.open) return null;
  const notes = [
    !status.unlimited && `今天還能問 ${status.left} 題`, status.cost > 0 && `每題 ${formatBatteries(status.cost)} 顆電池`,
    more > 0 && (me ? `再解鎖 ${more} 場演講，回答會更完整` : `登入會員，可以多讀 ${more} 場`)
  ].filter(Boolean);
  return (
    <>
      {!text && !asked && <ScrollRow role="group" label="可以這樣問" className="mt-3" row="gap-2">
        {starters(track?.keywords || [], Boolean(track?.hasTranscript)).map(line => <Chip key={line} className="min-h-11 text-base!" onClick={() => { if (line.startsWith('這場演講') && here) setScope('current'); onPick(line); }}>{line}</Chip>)}
      </ScrollRow>}
      {notes.length > 0 && <p className="mt-3 text-sm text-muted">{notes.join('。')}</p>}
    </>
  );
}
