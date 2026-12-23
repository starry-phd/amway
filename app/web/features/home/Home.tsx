import { useTracks } from '../../core/query';
import { ErrorNote, Page, Skeleton } from '../../ui';
import { TrackCard, TrackGrid } from '../shared/TrackCard';

export default function Home() {
  const { data, error, refetch } = useTracks();
  return (
    <Page title="繁星回聲" hideTitle wide>
      {error ? <ErrorNote error={error} onRetry={refetch} /> : <TrackGrid>{data ? data.map((track, i) => <TrackCard key={track.id} track={track} eager={i < 6} />) : Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-36" />)}</TrackGrid>}
    </Page>
  );
}
