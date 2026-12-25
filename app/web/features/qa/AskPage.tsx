import { MessageCircleQuestion } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'wouter';
import { to } from '../../core/links';
import { useTracks } from '../../core/query';
import { Button, Cover, Empty, ErrorNote, Page, Skeleton } from '../../ui';
import { SearchBox } from '../shared/SearchBox';
import { useQueryParams } from '../shared/urlState';
import { groupSpeakers, searchSpeakers } from '../speakers/speakers';
import './ask.css';

/** 選一位講師來問。只列有逐字稿的，點了到講師頁的留言板。 */
export default function AskPage() {
  const { data: tracks, error, refetch } = useTracks();
  const [params, setParams] = useQueryParams();
  const q = params.get('q') || '';
  // 只算有逐字稿的場次，AI 讀得多的講師排前面
  const speakers = useMemo(() => groupSpeakers((tracks || []).filter(track => track.hasTranscript)), [tracks]);
  const shown = useMemo(() => searchSpeakers(speakers, q, ''), [speakers, q]);
  const search = (value: string) => setParams(value ? new URLSearchParams({ q: value }) : new URLSearchParams());
  return (
    <Page title="問 AI 講師" subtitle="選一位講師，AI 讀完演講再回答你的問題" wide>
      <div className="mb-5"><SearchBox value={q} onSearch={search} label="找講師姓名或獎銜" /></div>
      {error && !tracks ? <ErrorNote error={error} onRetry={refetch} />
        : tracks && !shown.length ? <Empty icon={MessageCircleQuestion} title="找不到這位講師" action={q && <Button variant="soft" onClick={() => search('')}>看全部講師</Button>}>試試只打名字的其中一兩個字。</Empty>
        : <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(9.5rem,42%),1fr))] gap-3">
          {tracks ? shown.map((speaker, i) => (
            <li key={speaker.name} className="grid"><Link href={to.askSpeaker(speaker.name)} className="card grid content-start justify-items-center gap-1 p-4 text-center transition hover:border-brand/60 active:scale-[.98]">
              <span className="ask-face mb-1.5"><Cover track={{ ...speaker.photo, speakers: [speaker.name] }} eager={i < 6} className="size-20!" /><span className="ask-badge">AI</span></span>
              <b className="max-w-full wrap-anywhere text-lg leading-snug">{speaker.name}</b>
              <span className="text-sm font-medium text-brand-ink">{speaker.rank || '講師'}</span>
              <span className="text-sm text-muted">{speaker.tracks.length} 場演講</span>
            </Link></li>
          )) : Array.from({ length: 12 }, (_, i) => <li key={i}><Skeleton className="h-44" /></li>)}
        </ul>}
    </Page>
  );
}
