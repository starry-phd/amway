import { Crown, ExternalLink, Headphones, PenLine } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { to } from '../../core/links';
import { useMe, useTracks } from '../../core/query';
import { part } from '../../skins/runtime';
import { Avatar, Page } from '../../ui';

/** 照片代碼、姓名、名言。照片在 R2 的 Success_Crown/，故事頁在安麗官網，兩邊用同一個代碼。 */
const AMBASSADORS: [id: number, names: string[], quote: string][] = [
  [2, ['陳婉芬', '嵇龍生'], '成功不是你贏過多少人，而是你幫助過多少人。'],
  [3, ['傅後堅'], '每個人都應該給自己一個機會，一個可以改變一生的機會。'],
  [9, ['王儷凱'], '一個人的成就，絕不會超過他的夢想。'],
  [7, ['許旭昇', '謝淑芬'], '誠信是我們事業的核心，也是給夥伴最好的承諾。'],
  [1, ['雷宇鳴'], '成功不是將來才有的，而是從決定去做的那一刻起，持續累積而成。'],
  [5, ['鍾易宏'], '堅持，是通往成功的唯一捷徑。'],
  [4, ['楊嘉譁', '陳仕騏'], '追求卓越，成功自然就會跟隨你。'],
  [6, ['曾玉玲', '呂森林'], '在安麗，我們不只看到事業，更看到生命的無限可能。'],
  [8, ['游麗珠', '謝建宗'], '選擇大於努力，正確的選擇讓努力更有價值。'],
  [10, ['涂永松', '黃玉燕'], '把簡單的事情重覆做，就是專家；把重覆的事情用心做，就是贏家。'],
  [12, ['楊貫一', '鄭家華'], '知識可以改變命運，學習可以創造未來。'],
  [11, ['許明哲', '張瓅文'], '勇於嘗試，是邁向非凡人生的第一步。'],
  [13, ['施素真'], '做自己生命中的貴人，活出最亮麗的人生。']
];

/** 會緩緩流動的光環，顏色跟著目前的主題。 */
const Ring = ({ children }: { children: ReactNode }) => (
  <span className="relative grid size-24 shrink-0 place-items-center rounded-full p-1">
    <span aria-hidden className="absolute inset-0 animate-[spin_9s_linear_infinite] rounded-full shadow-[0_0_22px_var(--glow)] [background:conic-gradient(var(--brand),color-mix(in_oklab,var(--brand)_35%,white),var(--brand),color-mix(in_oklab,var(--brand)_60%,black),color-mix(in_oklab,var(--brand)_25%,white),var(--brand))]" />
    <span className="relative size-full overflow-hidden rounded-full border-2 border-surface bg-tint">{children}</span>
  </span>
);

const CrownArt = part('CrownArt', () => <Crown className="size-12 text-star" aria-hidden />);

export default function Crowns() {
  const me = useMe();
  const { data: tracks = [] } = useTracks();
  return (
    <Page title="臺灣皇冠大使" hideTitle wide>
      <header className="mb-6 grid justify-items-center gap-1 pt-4 text-center">
        <CrownArt />
        <h1 className="text-3xl font-extrabold text-brand-ink">臺灣皇冠大使</h1>
        {me && <p className="text-muted">下一位，就是{me.name}</p>}
      </header>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {me && (
          <Link href={to.editProfile} className="card flex items-center gap-4 border-brand/50 bg-tint p-4 transition hover:border-brand">
            <Ring><Avatar person={me} size={88} className="!size-full" /></Ring>
            <span className="min-w-0"><b className="block truncate text-xl">{me.name}</b><span className="mt-1 inline-flex items-center gap-1.5 text-brand-ink"><PenLine className="size-4" aria-hidden />寫下我的座右銘</span></span>
          </Link>
        )}
        {AMBASSADORS.map(([id, names, quote]) => {
          const speaker = names.find(name => tracks.some(track => track.speakers.includes(name)));
          const count = tracks.filter(track => names.some(name => track.speakers.includes(name))).length;
          return (
            <article key={id} className="card flex gap-4 p-4">
              <Ring><img src={`/media/crown/${String(id).padStart(2, '0')}.jpg`} alt="" width={88} height={88} loading="lazy" className="size-full object-cover" /></Ring>
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-bold">{names.join('、')}</h2>
                <blockquote className="mt-1">「{quote}」</blockquote>
                <p className="-ml-2 mt-1 flex flex-wrap font-semibold text-brand-ink">
                  {speaker && <Link href={to.speaker(speaker)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 hover:bg-tint"><Headphones className="size-5" aria-hidden />聽 {count} 場演講</Link>}
                  <a href={`https://www.amway.com.tw/wechat/aep/member/member${id}.html`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 hover:bg-tint"><ExternalLink className="size-5" aria-hidden />成功故事</a>
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </Page>
  );
}
