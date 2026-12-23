import { useQuery } from '@tanstack/react-query';
import { AtSign, BatteryCharging, Bell, CheckCheck, ChevronRight, FileText, Headphones, Heart, LogIn, Medal, MessageCircle, UserRoundCheck, Users, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import type { Newcomer, NoticeItem, NoticeKind, NotificationFeed } from '../../../shared/discussion';
import { DAY, relativeTime } from '../../../shared/time';
import { api } from '../../core/api';
import { to } from '../../core/links';
import { askLogin } from '../../core/login';
import { keys, queryClient, refreshSession, useSession } from '../../core/query';
import { saved } from '../../core/store';
import { Avatar, Button, ButtonLink, Cover, cx, Empty, ErrorNote, Page, Skeleton, Tabs } from '../../ui';

const ICONS: Record<NoticeKind, LucideIcon> = { reply: MessageCircle, mention: AtSign, like: Heart, battery: BatteryCharging, rank: Medal, transcript: FileText, other: Bell };
type Tab = 'mine' | 'tracks' | 'people';
const SEEN = 'echo_seen_tracks';

const ROW = 'relative flex min-h-16 items-center gap-3.5 px-4 py-3 text-left transition hover:bg-tint';
const Dot = () => <span className="size-2.5 shrink-0 rounded-full bg-brand" role="img" aria-label="未讀" />;

function Notice({ item, fresh }: { item: NoticeItem; fresh: boolean }) {
  const Icon = ICONS[item.kind];
  const body = <>
    <span className="relative shrink-0 self-start">
      {item.person ? <Avatar person={item.person} size={48} /> : <span className="grid size-12 place-items-center rounded-full bg-tint text-brand-ink"><Icon className="size-6" aria-hidden /></span>}
      {item.person && <span aria-hidden className="absolute -bottom-1 -right-1 grid size-6 place-items-center rounded-full bg-brand text-white ring-2 ring-surface"><Icon className="size-3.5" /></span>}
    </span>
    <span className="min-w-0 flex-1"><b className="block break-words leading-snug">{item.title}</b>{item.message && <span className="line-clamp-2 break-words text-muted">{item.message}</span>}<span className="text-sm text-muted">{relativeTime(item.at)}</span></span>
    {fresh && <Dot />}
    {item.link && <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />}
  </>;
  const look = cx(ROW, fresh && 'bg-tint/60');
  return item.link.startsWith('/') ? <Link href={item.link} className={look}>{body}</Link> : <div className={look}>{body}</div>;
}

const LIST = 'card divide-y divide-line overflow-hidden';
const Loading = () => <div className="grid grid-cols-1 gap-3">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-20" />)}</div>;

/** 要看過所有會員才排得出來，所以點到這個分頁才讀，而且十分鐘內不重讀。 */
function Newcomers() {
  const { data, error, refetch } = useQuery({ queryKey: ['newcomers'], staleTime: 10 * 60_000, queryFn: () => api.get<{ newcomers: Newcomer[] }>('/api/notifications/newcomers').then(result => result.newcomers) });
  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty icon={Users} title="還沒有新夥伴" />;
  return (
    <ul className={LIST}>{data.map(({ person, joined }) => (
      <li key={person.id} className={cx(ROW, 'hover:bg-transparent')}>
        <Avatar person={person} size={48} />
        <span className="min-w-0 flex-1"><b className="block truncate">{person.name}</b><span className="text-sm text-muted">{[person.rank !== '無' && person.rank, joined && `${joined.replaceAll('-', '/')} 加入`].filter(Boolean).join('・')}</span></span>
      </li>
    ))}</ul>
  );
}

function Feed({ feed }: { feed: NotificationFeed }) {
  const [tab, setTab] = useState<Tab>('mine');
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [seen] = useState(() => saved.get(SEEN, Date.now() - 7 * DAY));
  const newTracks = feed.tracks.filter(track => track.at > seen).length;
  useEffect(() => {
    // 打開這一頁就算讀過了；這次停留期間仍標出哪些是新的
    const unread = feed.items.filter(item => item.unread).map(item => item.id);
    if (!unread.length) return;
    setFresh(current => new Set([...current, ...unread]));
    void api.post('/api/notifications/read').then(() => {
      queryClient.setQueryData<NotificationFeed>(keys.notifications, data => data && { ...data, items: data.items.map(item => ({ ...item, unread: false })) });
      void refreshSession();
    }, () => undefined);
  }, [feed]);
  useEffect(() => { if (tab === 'tracks' && feed.tracks[0]) saved.set(SEEN, feed.tracks[0].at); }, [tab, feed]);
  const count = (label: string, amount: number) => <>{label}{amount > 0 && <span className="ml-1.5 inline-grid min-w-6 place-items-center rounded-full bg-brand px-1.5 text-sm text-white tabular-nums">{amount}</span>}</>;

  return (
    <div className="grid grid-cols-1 gap-4">
      {feed.pendingAudits > 0 && <Link href={to.manageAt('members')} className="card flex items-center gap-3.5 border-brand/50 bg-tint p-4">
        <UserRoundCheck className="size-7 shrink-0 text-brand-ink" aria-hidden /><b className="min-w-0 flex-1">{feed.pendingAudits} 位夥伴的獎銜等你審核</b><ChevronRight className="size-5 text-muted" aria-hidden />
      </Link>}
      <Tabs label="通知分類" value={tab} onChange={setTab} options={[{ value: 'mine', label: count('我的', fresh.size) }, { value: 'tracks', label: count('新錄音', tab === 'tracks' ? 0 : newTracks) }, { value: 'people', label: '新夥伴' }]} />
      {tab === 'mine' && (feed.items.length ? <>
        {fresh.size > 0 && <Button variant="soft" size="sm" icon={CheckCheck} className="min-h-11! justify-self-end" onClick={() => setFresh(new Set())}>全部標成已讀</Button>}
        <ul className={LIST}>{feed.items.map(item => <li key={item.id}><Notice item={item} fresh={fresh.has(item.id)} /></li>)}</ul>
      </> : <Empty icon={Bell} title="還沒有通知" action={<ButtonLink href={to.home}>去聽一場錄音</ButtonLink>}>有人回覆、提到你，或喜歡你的心得時，會出現在這裡。</Empty>)}
      {tab === 'tracks' && (feed.tracks.length ? <ul className={LIST}>{feed.tracks.map(track => (
        <li key={track.id}><Link href={to.track(track.id)} className={ROW}>
          <Cover track={{ ...track, speakers: [track.speakers] }} className="w-16! shrink-0 rounded-xl" />
          <span className="min-w-0 flex-1"><b className="line-clamp-2 leading-snug">{track.title}</b><span className="block truncate text-brand-ink">{track.speakers}</span><span className="text-sm text-muted">{relativeTime(track.at)}上架</span></span>
          {track.at > seen && <Dot />}<ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
        </Link></li>))}</ul> : <Empty icon={Headphones} title="最近三個月沒有新錄音" />)}
      {tab === 'people' && <Newcomers />}
    </div>
  );
}

export default function Notifications() {
  const session = useSession();
  const me = session.data?.me;
  const { data, error, refetch } = useQuery({ queryKey: keys.notifications, queryFn: () => api.get<NotificationFeed>('/api/notifications'), enabled: Boolean(me), staleTime: 0 });
  return (
    <Page title="通知">
      {session.data && !me ? <Empty icon={Bell} title="登入後才有通知" action={<Button icon={LogIn} onClick={() => askLogin('登入後，有人回覆你的心得就會通知你。')}>登入</Button>}>有人回覆、提到你，或喜歡你的心得時會告訴你。</Empty>
        : error && !data ? <ErrorNote error={error} onRetry={refetch} />
        : !data ? <Loading />
        : <Feed feed={data} />}
    </Page>
  );
}
