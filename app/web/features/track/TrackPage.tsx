import { SearchX } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { RequestError } from '../../core/api';
import { to } from '../../core/links';
import { askLogin } from '../../core/login';
import { useMe, useTrack } from '../../core/query';
import { Button, ButtonLink, Card, cx, Empty, ErrorNote, Page, Skeleton } from '../../ui';
import { Keywords } from '../keywords/Keywords';
import { boardOf, useHash } from '../shared/hashTarget';
import { VipManager } from '../share/VipManager';
import { Talk, type Mode } from '../talk/Talk';
import { TranscriptPanel } from '../transcript/TranscriptPanel';
import { Hero } from './Hero';
import { About, Links } from './Side';

/**
 * 手機是單欄，桌機左邊是內容、右邊是資料。
 * 手機上兩欄的外框變成 contents，區塊改用 order 排，「相關連結」才不會被擠到長長的逐字稿後面。
 */
const COLUMN = 'contents lg:grid lg:min-w-0 lg:grid-cols-1 lg:gap-5';
const Slot = ({ order, children }: { order: string; children: ReactNode }) => <div className={cx('min-w-0 empty:hidden lg:order-none', order)}>{children}</div>;

const decode = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

export default function TrackPage({ params }: { params: { id: string } }) {
  const id = decode(params.id);
  const { data: track, error, refetch, isPlaceholderData } = useTrack(id);
  const me = useMe();
  // 預設是問 AI；從「有人回覆你的心得」這類通知進來時，直接打開心得
  const linked = boardOf(useHash());
  const [mode, setMode] = useState<Mode>(linked === 'comments' ? 'note' : 'ask');
  useEffect(() => setMode(linked === 'comments' ? 'note' : 'ask'), [linked, id]);
  const box = useRef<HTMLTextAreaElement>(null);
  /** 上面的按鈕：切到那一種，捲過去並點好輸入框。 */
  const talk = (next: Mode) => {
    setMode(next);
    requestAnimationFrame(() => { box.current?.focus({ preventScroll: true }); document.getElementById(next === 'ask' ? 'ask' : 'comments')?.scrollIntoView({ behavior: 'smooth' }); });
  };
  if (!track) return (
    <Page title="錄音" hideTitle wide>
      {(error as RequestError | null)?.status === 404
        ? <Empty icon={SearchX} title="找不到這場錄音" action={<div className="flex flex-wrap justify-center gap-2">{!me && <Button onClick={() => askLogin('有些錄音只有會員看得到，登入後再看一次。')}>登入再看一次</Button>}<ButtonLink variant={me ? 'primary' : 'outline'} href={to.home}>回到首頁</ButtonLink></div>}>
          {me ? '可能已經下架，或只開放給特定獎銜的夥伴。' : '可能已經下架，或只開放給會員。'}</Empty>
        : error ? <ErrorNote error={error} onRetry={refetch} /> : <div className="grid grid-cols-1 gap-5"><Skeleton className="h-[34rem] lg:h-96" /><Skeleton className="h-40" /></div>}
    </Page>
  );
  return (
    <Page title={track.title} hideTitle wide key={id}>
      <Hero track={track} onTalk={talk} />
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className={COLUMN}>
          <Slot order="order-1"><Talk track={track} mode={mode} onMode={setMode} box={box} /></Slot>
          <Slot order="order-3">{isPlaceholderData ? <Skeleton className="h-32" /> : track.description && <Card title="內容介紹"><p className="whitespace-pre-line break-words text-lg">{track.description}</p></Card>}</Slot>
          <Slot order="order-5"><TranscriptPanel track={track} /></Slot>
        </div>
        <div className={COLUMN}>
          <Slot order="order-2">{track.isVip && track.canEdit && <VipManager track={track} />}</Slot>
          <Slot order="order-4"><Links track={track} /></Slot>
          <Slot order="order-6"><Keywords track={track} /></Slot>
          <Slot order="order-7"><About track={track} /></Slot>
        </div>
      </div>
    </Page>
  );
}
