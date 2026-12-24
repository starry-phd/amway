import { useQuery } from '@tanstack/react-query';
import { LogIn, SearchX, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Category } from '../../../shared/catalog';
import type { Track } from '../../../shared/types';
import { api } from '../../core/api';
import { askLogin } from '../../core/login';
import { useMe, useSession, useTracks } from '../../core/query';
import { Button, Chip, Empty, ErrorNote, Page, ScrollRow, Select, Skeleton } from '../../ui';
import { usePlaylist } from '../../player/engine';
import { Credit } from '../credit/Credit';
import { Lucky } from '../lucky/Lucky';
import { isHiddenBy, useHiddenSpeakers } from '../shared/hidden';
import { SearchBox } from '../shared/SearchBox';
import { TrackCard, TrackGrid } from '../shared/TrackCard';
import { afterSheet, useQueryParams } from '../shared/urlState';
import { ProfileReminder } from '../team/ProfileReminder';
import { Continue } from './Continue';
import { FilterSheet } from './FilterSheet';
import { activeFilters, matches, readFilters, searchTracks, SORTS, writeFilters, type Filters } from './filters';
import { HiddenSpeakers } from './HiddenSpeakers';

function GuestBanner({ tracks }: { tracks: Track[] }) {
  return (
    <section className="card mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 bg-gradient-to-br from-tint to-surface p-4 sm:p-5">
      <p className="min-w-56 flex-1 text-lg">訪客可以聽 <b className="text-brand-ink">{tracks.filter(track => track.access === 'play').length}</b> 場，全站共有 <b className="text-brand-ink">{tracks.length}</b> 場</p>
      <Button icon={LogIn} className="max-sm:w-full" onClick={() => askLogin('免費註冊，就能聽更多錄音、收藏喜歡的講師，換手機也接著聽。')}>註冊會員，解鎖更多</Button>
    </section>
  );
}

export default function Home() {
  const { data, error, refetch } = useTracks();
  const hidden = useHiddenSpeakers();
  const session = useSession();
  const me = useMe();
  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api.get<{ categories: Category[] }>('/api/categories').then(result => result.categories), staleTime: 10 * 60_000 });
  const [params, setParams] = useQueryParams();
  const filters = useMemo(() => readFilters(params), [params]);
  const [filtering, setFiltering] = useState(false);
  const [lucky, setLucky] = useState(false);
  const update = (change: Partial<Filters>) => setParams(writeFilters({ ...filters, ...change }));

  // 等隱藏名單和登入狀態都到了再畫，不然不想看的錄音會先閃一下
  const ready = data && !hidden.isPending && !session.isPending;
  const guest = !me;
  const [visible, locked] = useMemo(() => {
    const listed = (data || []).filter(track => !isHiddenBy(hidden.data || [])(track));
    const onHome = (track: Track) => !guest || track.access === 'play' || track.guestVisible;
    return [listed.filter(onHome), listed.filter(track => !onHome(track))];
  }, [data, hidden.data, guest]);
  const found = useMemo(() => searchTracks(visible, filters), [visible, filters]);
  usePlaylist(found);
  const active = activeFilters(filters);
  const searching = Boolean(filters.q || filters.cat || active.length);
  // 照後台排的順序；還沒建檔的分類排在後面，沒有錄音的不列
  const names = useMemo(() => {
    const used = new Set(visible.flatMap(track => track.categories));
    const known = (categories.data || []).map(({ name }) => name);
    return [...known.filter(name => used.has(name)), ...[...used].filter(name => !known.includes(name))];
  }, [categories.data, visible]);

  return (
    <Page title="繁星回聲" hideTitle wide>
      <ProfileReminder />
      {ready && guest && <GuestBanner tracks={data} />}
      <div className="mb-3 flex items-center gap-2">
        <SearchBox value={filters.q} onSearch={q => update({ q })} label="搜尋錄音或講師" />
        <Button variant={active.length ? 'primary' : 'outline'} icon={SlidersHorizontal} className="px-4!" disabled={!ready} onClick={() => setFiltering(true)}>篩選{active.length > 0 && <span className="tabular-nums">{active.length}</span>}</Button>
        <Button variant="soft" icon={Sparkles} className="max-lg:hidden" onClick={() => setLucky(true)}>召喚繁星</Button>
      </div>
      <ScrollRow role="navigation" label="分類" className="-mx-4 mb-4 sm:-mx-6" row="min-h-11 gap-2 px-4 sm:px-6">
        {categories.isFetched && names.length > 0 && ['', ...names].map(name => <Chip key={name} active={filters.cat === name} className="min-h-11 px-4! text-base!" onClick={() => update({ cat: name })}>{name || '全部'}</Chip>)}
      </ScrollRow>
      {ready && !searching && <Continue tracks={visible} />}

      {error && !data ? <ErrorNote error={error} onRetry={refetch} /> : (
        <>
          <div className="mb-3 flex items-center gap-3">
            <h2 className="flex-1 text-xl font-bold" aria-live="polite">{!ready ? '錄音' : searching ? `找到 ${found.length} 場` : `全部 ${found.length} 場`}</h2>
            <Select aria-label="排序" className="min-h-11! rounded-full! font-semibold" value={filters.sort} onChange={event => update({ sort: event.target.value })}>{SORTS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</Select>
          </div>
          {active.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{active.map(({ label, clear }) => <Chip key={label} icon={X} className="min-h-11 max-w-full" onClick={() => update(clear)}><span className="sr-only">取消條件：</span><span className="truncate">{label}</span></Chip>)}</div>}
          {ready && !found.length
            ? <NothingFound more={guest ? locked.filter(track => matches(track, filters)).length : 0} onClear={() => setParams(new URLSearchParams())} />
            : <TrackGrid>{ready ? found.map((track, i) => <TrackCard key={track.id} track={track} eager={i < 6} />) : Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-40" />)}</TrackGrid>}
          {ready && <HiddenSpeakers speakers={hidden.data || []} tracks={data} />}
        </>
      )}
      {ready && <Credit />}
      {filtering && <FilterSheet tracks={visible} filters={filters} member={!guest} onClose={next => { setFiltering(false); afterSheet(() => update(next)); }} />}
      <Lucky open={lucky} onClose={() => setLucky(false)} />
    </Page>
  );
}

function NothingFound({ more, onClear }: { more: number; onClear: () => void }) {
  return more
    ? <Empty icon={SearchX} title={`登入後可以看到 ${more} 場符合的錄音`} action={<Button icon={LogIn} onClick={() => askLogin()}>登入會員</Button>}>訪客能聽的錄音裡沒有符合的。</Empty>
    : <Empty icon={SearchX} title="沒有符合的錄音" action={<Button variant="soft" onClick={onClear}>清除搜尋條件</Button>}>換個字，或少選幾個條件試試。</Empty>;
}
