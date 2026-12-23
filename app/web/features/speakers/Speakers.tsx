import { Mic } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'wouter';
import { to } from '../../core/links';
import { useTracks } from '../../core/query';
import { Button, Cover, Empty, ErrorNote, Page, Skeleton, Tabs } from '../../ui';
import { SearchBox } from '../shared/SearchBox';
import { useQueryParams } from '../shared/urlState';
import { RankBadge } from './RankBadge';
import { groupSpeakers, searchSpeakers, SPEAKER_SORTS, type Speaker } from './speakers';

function SpeakerCard({ speaker, eager }: { speaker: Speaker; eager: boolean }) {
  return (
    <Link href={to.speaker(speaker.name)} className="card group flex flex-col overflow-hidden transition hover:border-brand/60">
      <span className="relative block">
        <Cover track={{ ...speaker.photo, speakers: [speaker.name] }} eager={eager} />
        <RankBadge rank={speaker.rank} size={44} className="absolute! bottom-1.5 right-1.5 drop-shadow-[0_2px_4px_rgb(0_0_0/.45)]" />
      </span>
      <span className="grid gap-0.5 p-3">
        <b className="truncate text-lg leading-snug">{speaker.name}</b>
        <span className="truncate text-sm font-medium text-brand-ink">{speaker.rank || '講師'}</span>
        <span className="text-sm text-muted">{speaker.tracks.length} 場錄音</span>
      </span>
    </Link>
  );
}

export default function Speakers() {
  const { data: tracks, error, refetch } = useTracks();
  const [params, setParams] = useQueryParams();
  const q = params.get('q') || '';
  const sort = params.get('sort') || '';
  const speakers = useMemo(() => groupSpeakers(tracks || []), [tracks]);
  const shown = useMemo(() => searchSpeakers(speakers, q, sort), [speakers, q, sort]);
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next);
  };
  return (
    <Page title="講師" subtitle={tracks && `${speakers.length} 位講師，${tracks.length} 場錄音`} wide>
      <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto]">
        <SearchBox value={q} onSearch={value => update('q', value)} label="找講師姓名或獎銜" />
        <Tabs value={sort} onChange={value => update('sort', value)} options={SPEAKER_SORTS} label="排序" />
      </div>
      {error && !tracks ? <ErrorNote error={error} onRetry={refetch} />
        : tracks && !shown.length ? <Empty icon={Mic} title="找不到這位講師" action={q && <Button variant="soft" onClick={() => update('q', '')}>看全部講師</Button>}>試試只打名字的其中一兩個字。</Empty>
        : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{tracks ? shown.map((speaker, i) => <SpeakerCard key={speaker.name} speaker={speaker} eager={i < 6} />) : Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="aspect-[3/4]" />)}</div>}
    </Page>
  );
}
