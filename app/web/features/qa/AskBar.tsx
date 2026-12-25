import { ChevronRight, Sparkles } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'wouter';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { Cover } from '../../ui';
import { groupSpeakers } from '../speakers/speakers';
import './ask.css';

/** 首頁最上面的「問 AI 講師」：這款 App 的主打功能，一打開就看得到（擁有者 2026-12-25 指定）。 */
export function AskBar({ tracks }: { tracks: Track[] }) {
  const speakers = useMemo(() => groupSpeakers(tracks.filter(track => track.hasTranscript)), [tracks]);
  if (!speakers.length) return null;
  return (
    <div className="ask-wide mb-4"><Link href={to.ask} className="card ask-bar transition active:scale-[.99]">
      <span className="ask-faces" aria-hidden>{speakers.slice(0, 3).map(speaker => <Cover key={speaker.name} track={{ ...speaker.photo, speakers: [speaker.name] }} eager className="rounded-full!" />)}</span>
      <span className="min-w-0 flex-1"><b className="flex items-center gap-1.5 whitespace-nowrap text-lg font-extrabold leading-snug"><Sparkles className="size-5 shrink-0 text-star" aria-hidden />問 AI 講師</b><span className="block break-keep text-sm font-medium text-muted">{speakers.length} 位講師，隨時回答你</span></span>
      <ChevronRight className="size-6 shrink-0 text-brand-ink" aria-hidden />
    </Link></div>
  );
}
