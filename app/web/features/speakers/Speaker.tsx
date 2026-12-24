import { Eye, EyeOff, Mic } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'wouter';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { useTracks } from '../../core/query';
import { usePlaylist } from '../../player/engine';
import { Button, ButtonLink, Card, Cover, Empty, ErrorNote, Page, Spinner, Stars } from '../../ui';
import { SpeakerBio } from '../ai/SpeakerBio';
import { hideSpeaker, isHiddenBy, showSpeaker, useHiddenSpeakers } from '../shared/hidden';
import { TrackCard, TrackGrid } from '../shared/TrackCard';
import { RankBadge } from './RankBadge';
import { groupSpeakers, type Speaker as SpeakerInfo } from './speakers';

const hours = (seconds: number) => seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} 分鐘` : `${(seconds / 3600).toFixed(1).replace('.0', '')} 小時`;
const decode = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

function Profile({ speaker }: { speaker: SpeakerInfo }) {
  const hidden = isHiddenBy(useHiddenSpeakers().data || [])({ speakers: [speaker.name] });
  return (
    <section className="card relative mb-6 grid grid-cols-1 overflow-clip sm:grid-cols-[18rem_1fr]">
      <Cover track={{ ...speaker.photo, speakers: [speaker.name] }} full eager className="max-h-96 sm:h-full sm:max-h-none" />
      <div className="grid content-center gap-3 p-5 sm:p-7">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1 sm:flex-none">
            <h1 className="text-3xl font-extrabold">{speaker.name}</h1>
            {speaker.rank && <p className="text-lg font-semibold text-brand-ink">{speaker.rank}</p>}
          </div>
          <RankBadge rank={speaker.rank} size={84} zoom />
        </div>
        <p className="text-lg">共 <b>{speaker.tracks.length}</b> 場錄音，<b>{hours(speaker.seconds)}</b></p>
        <Stars value={speaker.rating} count={speaker.ratingCount} size={24} />
        <Button size="sm" variant="outline" className="mt-1 justify-self-start" icon={hidden ? Eye : EyeOff} onClick={() => void (hidden ? showSpeaker : hideSpeaker)(speaker.name)}>{hidden ? `讓${speaker.name}回到首頁` : `首頁不要出現${speaker.name}`}</Button>
      </div>
    </section>
  );
}

function Partners({ speakers }: { speakers: SpeakerInfo[] }) {
  if (!speakers.length) return null;
  return (
    <Card title="一起演講的夥伴" className="mb-6">
      <ul className="flex flex-wrap gap-2">
        {speakers.map(({ name, rank, photo }) => (
          <li key={name}><Link href={to.speaker(name)} className="flex min-h-14 items-center gap-3 rounded-full bg-tint py-1.5 pl-1.5 pr-5 font-semibold text-brand-ink">
            <Cover track={{ ...photo, speakers: [name] }} className="size-11! rounded-full" /><span>{name}{rank && <span className="block text-sm font-medium text-muted">{rank}</span>}</span>
          </Link></li>
        ))}
      </ul>
    </Card>
  );
}

const NONE: Track[] = [];

export default function Speaker({ params }: { params: { name: string } }) {
  const name = decode(params.name);
  const { data: tracks, error, refetch } = useTracks();
  const speakers = useMemo(() => groupSpeakers(tracks || []), [tracks]);
  const speaker = speakers.find(item => item.name === name);
  usePlaylist(speaker?.tracks || NONE);
  return (
    <Page title={name} hideTitle wide>
      {error && !tracks ? <ErrorNote error={error} onRetry={refetch} />
        : !tracks ? <Spinner />
        : !speaker ? <Empty icon={Mic} title={`沒有${name}的錄音`} action={<ButtonLink href={to.speakers}>看全部講師</ButtonLink>}>可能已經改名，或你目前的獎銜還看不到。</Empty>
        : <>
          <Profile speaker={speaker} />
          <SpeakerBio name={name} />
          <Partners speakers={speakers.filter(item => speaker.partners.includes(item.name))} />
          <h2 className="mb-3 text-xl font-bold">{name}的錄音</h2>
          <TrackGrid>{speaker.tracks.map((track, i) => <TrackCard key={track.id} track={track} eager={i < 2} />)}</TrackGrid>
        </>}
    </Page>
  );
}
