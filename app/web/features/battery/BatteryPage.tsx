import { AudioLines, BatteryCharging, ChevronRight, Gift, Heart, MessageCircle, MessagesSquare, Sparkles, Star, Tags, UserRoundPen, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'wouter';
import type { BatteryEntry, BatteryFilter, BatteryOverview, BatteryRules } from '../../../shared/batteryApi';
import { formatBatteries } from '../../../shared/battery';
import { relativeTime } from '../../../shared/time';
import { to } from '../../core/links';
import { Button, Card, Empty, ErrorNote, Page, Spinner, Tabs, cx } from '../../ui';
import { part } from '../../skins/runtime';
import { MembersOnly } from '../me/MembersOnly';
import { GiftSheet } from './GiftSheet';
import { useBatteries, useBatteryHistory, useRules } from './data';

export default function BatteryPage() {
  const batteries = useBatteries();
  const rules = useRules().data;
  const [giving, setGiving] = useState(false);
  return (
    <Page title="我的電池">
      <div className="grid grid-cols-1 gap-4">
        <MembersOnly reason="登入後就會有自己的電池">
          {batteries.data ? <Balance data={batteries.data} onGift={() => setGiving(true)} /> : batteries.error ? <ErrorNote error={batteries.error} onRetry={batteries.refetch} /> : <Spinner />}
          {batteries.data && <GiftSheet open={giving} onClose={() => setGiving(false)} batteries={batteries.data} />}
        </MembersOnly>
        {rules && <Earn rules={rules} multiplier={batteries.data?.multiplier || 1} />}
        {batteries.data && <History />}
      </div>
    </Page>
  );
}

const BatteryArt = part('BatteryArt', () => <BatteryCharging aria-hidden className="absolute -right-6 -top-6 size-40 text-white/10" />);

function Balance({ data, onGift }: { data: BatteryOverview; onGift: () => void }) {
  return (
    <section className="battery-hero relative overflow-clip rounded-[var(--radius-card)] bg-gradient-to-br from-[color-mix(in_oklab,var(--brand)_78%,#101532)] to-[#101532] p-6 text-white shadow-float">
      <BatteryArt amount={data.balance} />
      <p className="font-semibold text-white/80">目前有</p>
      <p className="flex items-baseline gap-2"><span className="text-5xl font-bold tabular-nums">{formatBatteries(data.balance)}</span><span className="text-xl">顆電池</span></p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {data.multiplier > 1 && <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white/15 px-4 font-semibold"><Star className="size-4 text-star" fill="currentColor" aria-hidden />互動獎勵 {data.multiplier} 倍</span>}
        {data.canGift && <button type="button" onClick={onGift} className="ml-auto inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-5 font-semibold text-[#101532] transition active:scale-95"><Gift className="size-5" aria-hidden />送電池</button>}
      </div>
    </section>
  );
}

/** 怎麼拿到電池。白金以上看到的是加倍後的數字。 */
function Earn({ rules, multiplier }: { rules: BatteryRules; multiplier: number }) {
  const boosted = (amount: number) => Math.round(amount * multiplier * 10) / 10;
  const ways = ([
    [MessageCircle, '聽完後分享心得', '照每場錄音標示的數量', null],
    [MessagesSquare, '回覆別人的心得', `心得和回覆，每場最多 ${formatBatteries(boosted(rules.commentCap))} 顆`, boosted(rules.reply)],
    [Star, '幫錄音評分', '每場一次', boosted(rules.rating)],
    [Heart, '按讚錄音', '每場一次', boosted(rules.like)],
    [Tags, '新增關鍵字', `每場最多 ${formatBatteries(boosted(rules.keywordCap))} 顆`, boosted(rules.keyword)],
    [Sparkles, '聽完召喚到的錄音', `當天聽完，一天最多 ${rules.luckyDaily} 次`, rules.luckyReward],
    [UserRoundPen, '填完基本資料', '一次', boosted(rules.profile)]
  ] as [LucideIcon, string, string, number | null][]).filter(([, , , amount]) => amount !== 0);
  return (
    <Card title="怎麼拿到電池">
      <ul className="grid gap-x-6 sm:grid-cols-2">
        {ways.map(([Icon, title, note, amount]) => (
          <li key={title} className="flex min-h-16 items-center gap-3 border-b border-line py-2">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-tint text-brand-ink"><Icon className="size-5" aria-hidden /></span>
            <span className="min-w-0 flex-1"><b className="block font-semibold">{title}</b><span className="block text-sm text-muted">{note}</span></span>
            {amount !== null && <span className="shrink-0 text-lg font-bold tabular-nums text-good">+{formatBatteries(amount)}</span>}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-muted">召喚繁星一次用 {formatBatteries(rules.luckyCost)} 顆；標示「解鎖」的錄音，解鎖一次就能一直聽。</p>
    </Card>
  );
}

const FILTERS: { value: BatteryFilter; label: string }[] = [{ value: 'all', label: '全部' }, { value: 'in', label: '收入' }, { value: 'out', label: '支出' }, { value: 'gift', label: '贈送' }];

function History() {
  const [type, setType] = useState<BatteryFilter>('all');
  const history = useBatteryHistory(type);
  const entries = history.data?.pages.flatMap(page => page.entries) || [];
  return (
    <Card title="收支紀錄">
      <Tabs label="收支分類" value={type} onChange={setType} options={FILTERS} />
      {history.error && !history.data ? <div className="mt-3"><ErrorNote error={history.error} onRetry={history.refetch} /></div> : history.isPending ? <Spinner /> : !entries.length ? <Empty icon={AudioLines} title="還沒有紀錄" /> : (
        <>
          <ul className="mt-2 divide-y divide-line">{entries.map(entry => <Entry key={entry.id} entry={entry} />)}</ul>
          {history.hasNextPage && <Button block variant="soft" className="mt-3" busy={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>看更早的紀錄</Button>}
        </>
      )}
    </Card>
  );
}

function Entry({ entry: { title, note, amount, balance, at, trackId } }: { entry: BatteryEntry }) {
  const content = (
    <>
      <span className="min-w-0 flex-1"><b className="block font-semibold">{title}</b>{note && <span className="line-clamp-2 text-sm text-muted">{note}</span>}<span className="block text-sm text-muted">{relativeTime(at)}</span></span>
      <span className="shrink-0 text-right tabular-nums"><b className={cx('block text-lg', amount > 0 && 'text-good')}>{amount > 0 ? '+' : ''}{formatBatteries(amount)}</b><span className="text-sm text-muted">剩 {formatBatteries(balance)}</span></span>
    </>
  );
  const look = 'flex min-h-16 items-center gap-3 py-2.5';
  return <li>{trackId ? <Link href={to.track(trackId)} className={cx(look, 'rounded-xl transition hover:bg-tint')}>{content}<ChevronRight className="-ml-1 size-5 shrink-0 text-muted" aria-hidden /></Link> : <div className={cx(look, 'pr-6')}>{content}</div>}</li>;
}
