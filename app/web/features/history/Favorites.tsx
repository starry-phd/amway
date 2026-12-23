import { Bookmark } from 'lucide-react';
import { useMemo } from 'react';
import { to } from '../../core/links';
import { useMe, useTracks } from '../../core/query';
import { usePlaylist } from '../../player/engine';
import { ButtonLink, Empty, ErrorNote, Page, Skeleton } from '../../ui';
import { MembersOnly } from '../me/MembersOnly';
import { TrackCard, TrackGrid } from '../shared/TrackCard';

function Saved() {
  const { data, error, refetch } = useTracks();
  const tracks = useMemo(() => (data || []).filter(track => track.favorited), [data]);
  usePlaylist(tracks);
  return (
    <Page wide title="我的收藏" subtitle={tracks.length ? `${tracks.length} 場` : undefined}>
      {!data ? error ? <ErrorNote error={error} onRetry={() => void refetch()} /> : <TrackGrid>{[1, 2, 3].map(i => <Skeleton key={i} className="h-40" />)}</TrackGrid>
        : tracks.length ? <TrackGrid>{tracks.map((track, i) => <TrackCard key={track.id} track={track} eager={i < 6} />)}</TrackGrid>
        : <Empty icon={Bookmark} title="還沒有收藏" action={<ButtonLink href={to.home}>去找錄音</ButtonLink>}>在錄音右上角的選單按「加入收藏」，就會放在這裡。</Empty>}
    </Page>
  );
}

export default function Favorites() {
  return useMe() ? <Saved /> : <Page title="我的收藏"><MembersOnly reason="登入後就能收藏喜歡的錄音">{null}</MembersOnly></Page>;
}
