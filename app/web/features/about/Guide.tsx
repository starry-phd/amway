import { BatteryCharging, Bookmark, Check, Download, Heart, KeyRound, Lock, LogIn, MessageCircle, MoonStar, Play, RotateCcw, RotateCw, Search, Share2, SlidersHorizontal, Star, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { BatteryRules } from '../../../shared/batteryApi';
import { formatBatteries } from '../../../shared/battery';
import { to } from '../../core/links';
import { ButtonLink, Page, ScrollRow } from '../../ui';
import { SKINS } from '../../skins/registry';
import { SkinPreview } from '../../skins/SkinPreview';
import { useRules } from '../battery/data';
import '../../skins/chooser.css';

/** 插圖用和真正畫面一樣的樣子畫，但只是圖，不能按，也不念給螢幕閱讀器聽。窄手機把字放大時也要放得下，不能撐寬整頁。 */
const Picture = ({ children }: { children: ReactNode }) => <div aria-hidden className="grid min-h-44 grid-cols-1 content-center gap-3 rounded-2xl bg-tint p-[min(1rem,5vw)] font-semibold select-none">{children}</div>;
const Pill = ({ icon: Icon, children, on }: { icon?: LucideIcon; children?: ReactNode; on?: boolean }) => <span className={`inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 ${on ? 'bg-brand text-white' : 'border border-line bg-surface'}`}>{Icon && <Icon className="size-5" />}{children}</span>;

const FindPicture = () => (
  <Picture>
    <span className="flex gap-2"><span className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-surface px-3.5 font-normal text-muted"><Search className="size-5 shrink-0" /><span className="truncate">搜尋錄音或講師</span></span><Pill icon={SlidersHorizontal}>篩選</Pill></span>
    <span className="flex gap-2 overflow-hidden"><Pill on>全部</Pill><Pill>成功故事</Pill><Pill>產品見證</Pill></span>
  </Picture>
);

const PlayPicture = () => (
  <Picture>
    <span className="relative mx-2 h-2 rounded-full bg-line"><span className="absolute inset-y-0 left-0 w-2/5 rounded-full bg-brand" /><span className="absolute left-[40%] top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand ring-4 ring-surface" /></span>
    <span className="flex items-center justify-center gap-[min(1.5rem,4vw)]"><RotateCcw className="size-9 min-w-0" strokeWidth={1.5} /><span className="grid size-16 shrink-0 place-items-center rounded-full bg-brand text-white"><Play className="size-7 translate-x-0.5" fill="currentColor" /></span><RotateCw className="size-9 min-w-0" strokeWidth={1.5} /></span>
    <span className="flex flex-wrap justify-center gap-2"><Pill>1x</Pill><Pill on>1.5x</Pill><Pill icon={MoonStar}>30 分</Pill></span>
  </Picture>
);

const UnlockPicture = () => (
  <Picture>
    {([[LogIn, '登入後可聽', '免費註冊'], [Lock, '白金以上', '填獎銜、通過審核'], [BatteryCharging, '3 顆解鎖', '解鎖一次一直聽'], [KeyRound, '私密分享', '輸入對方給的密碼']] as const).map(([Icon, label, how]) => (
      <span key={label} className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="inline-flex min-h-9 w-32 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#10142a]/85 text-sm text-white"><Icon className="size-4" />{label}</span><span className="min-w-0 flex-1 basis-20 text-sm font-normal">{how}</span></span>
    ))}
  </Picture>
);

const BatteryPicture = ({ rules }: { rules?: BatteryRules }) => (
  <Picture>
    {([[Star, '幫錄音評分', rules?.rating], [Check, '填完基本資料', rules?.profile], [BatteryCharging, '聽完召喚到的錄音', rules?.luckyReward]] as const).map(([Icon, label, amount]) => (
      <span key={label} className="flex min-h-11 items-center gap-3 rounded-xl bg-surface px-3"><Icon className="size-5 shrink-0 text-brand-ink" /><span className="flex-1">{label}</span>{Boolean(amount) && <span className="text-good tabular-nums">+{formatBatteries(amount!)}</span>}</span>
    ))}
  </Picture>
);

const AskPicture = () => (
  <Picture>
    <span className="ml-auto rounded-3xl rounded-br-md bg-brand px-4 py-2 text-white">被拒絕怎麼辦？</span>
    <span className="mr-auto rounded-3xl rounded-tl-md bg-surface px-4 py-2 font-normal">我也被拒絕過，先別急著放棄…</span>
    <span className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-2.5"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand text-white"><Play className="ml-0.5 size-4" fill="currentColor" /></span><span className="min-w-0 truncate text-sm">「每一次拒絕都是練習」</span></span>
  </Picture>
);

const SharePicture = () => (
  <Picture>
    <span className="relative flex gap-3 rounded-2xl bg-surface p-3 shadow-float">
      <span className="size-20 shrink-0 rounded-xl bg-line" />
      <span className="grid min-w-0 flex-1 content-between"><span className="truncate pr-9">從零開始</span><span className="flex items-center gap-[min(1.1rem,3vw)] text-sm text-muted"><Heart className="size-5" /><MessageCircle className="size-5" /><span className="grid size-10 place-items-center rounded-full bg-tint text-brand-ink ring-2 ring-brand"><Share2 className="size-5" /></span></span></span>
      <Bookmark className="absolute right-3 top-3 size-6 text-brand" fill="currentColor" />
    </span>
  </Picture>
);

const OfflinePicture = () => (
  <Picture>
    <span className="mx-auto grid w-44 max-w-full grid-cols-1 gap-3 rounded-[1.75rem] border-4 border-ink/70 bg-surface p-3">
      <span className="mx-auto h-1.5 w-14 rounded-full bg-line" />
      <span className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-tint text-brand-ink"><Download className="size-5" />離線播放</span>
      <span className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-good text-white"><Check className="size-5" />已下載</span>
    </span>
  </Picture>
);

const SkinPicture = () => <Picture><span className="flex justify-center gap-2">{SKINS.slice(0, 3).map(item => <span key={item.id} className="grid w-24 gap-1.5 text-center text-sm"><SkinPreview info={item} />{item.name}</span>)}</span></Picture>;

/** 夾在一句話裡的圖示。 */
const INLINE = 'inline size-5 align-[-.2em]';

type Topic = { id: string; title: string; picture: ReactNode; steps: ReactNode[]; more?: ReactNode };

export default function Guide() {
  const rules = useRules().data;
  const topics: Topic[] = [
    { id: 'find', title: '找錄音', picture: <FindPicture />, steps: ['在首頁上方打講師名字或標題裡的字。', '點分類，或按「篩選」挑獎銜、關鍵字和長度。', <>不知道聽什麼？首頁每次都會隨機推薦幾場你還沒聽過的；也可以按「召喚繁星」抽一場{rules ? `，一次用 ${formatBatteries(rules.luckyCost)} 顆電池` : ''}。</>], more: <ButtonLink href={to.home} variant="soft">去首頁找</ButtonLink> },
    { id: 'play', title: '播放', picture: <PlayPicture />, steps: ['點封面上的播放鍵就開始，鎖上螢幕也會繼續播。', '調速度、前後跳、睡眠計時都在錄音頁，點畫面下方的播放列就會回到那裡。', '往下滑時播放列會自動收起來，右下角的照片和暫停鍵還在；往回滑或點照片就回來。', '聽到一半離開沒關係，下次會從停下來的地方接著播。'], more: <ButtonLink href={to.history} variant="soft">看收聽紀錄</ButtonLink> },
    { id: 'unlock', title: '解鎖錄音', picture: <UnlockPicture />, steps: ['封面下方會寫還差什麼：登入、獎銜、電池或密碼。', '點進錄音，照畫面上的按鈕做就能聽。', '要更新獎銜，到「我的」按「編輯資料」。'], more: <ButtonLink href={to.editProfile} variant="soft">更新我的獎銜</ButtonLink> },
    { id: 'battery', title: '賺電池', picture: <BatteryPicture rules={rules} />, steps: ['聽完錄音，寫下心得就有電池。', '評分、按讚、加關鍵字、回覆別人，也都有。', '真的聽滿八成、播到結尾才算聽完，直接拖到最後不算。'], more: <ButtonLink href={to.battery} variant="soft">看完整的電池規則</ButtonLink> },
    { id: 'ask', title: '問 AI 講師', picture: <AskPicture />, steps: ['在錄音頁按「問 AI 講師」，或從首頁最上面選一位講師，直接打上你的問題。', 'AI 讀完這位講師的演講再回答。下面附的出處，點一下就從那一句開始聽。', '想再問深一點，在回答下面接著問。大家的問答都看得到。'], more: <ButtonLink href={to.ask} variant="soft">選一位講師來問</ButtonLink> },
    { id: 'share', title: '收藏和分享', picture: <SharePicture />, steps: [<>在錄音卡片上按 <Bookmark className={INLINE} role="img" aria-label="收藏" /> 就收藏好了，再按一次取消。收藏的都在「我的」→「我的收藏」。</>, <>按 <Share2 className={INLINE} role="img" aria-label="分享" /> 傳到 LINE 或其他 App，對方點開就會到這場錄音。</>, '想做成圖片，到錄音頁按「圖卡」。'], more: <ButtonLink href={to.card} variant="soft">做我的學習卡</ButtonLink> },
    { id: 'offline', title: '沒有網路也能聽', picture: <OfflinePicture />, steps: ['有 Wi-Fi 的時候，在錄音頁按「離線播放」。', '沒有網路時，打開「收聽紀錄」的「離線播放」就能播。', '登出會自動清掉存下來的檔案。'], more: <ButtonLink href={to.install} variant="soft">把網站裝到桌面</ButtonLink> },
    { id: 'skin', title: '換介面', picture: <SkinPicture />, steps: ['打開「我的」，按「介面設定」。', `有 ${SKINS.length} 款，每一款的畫面、聲音和召喚繁星的玩法都不一樣。點一下馬上就會換，之後會記住。`, '音效、震動、省電模式也在同一頁。'], more: <ButtonLink href={to.settings} variant="soft">去介面設定</ButtonLink> }
  ];
  return (
    <Page title="使用教學">
      <ScrollRow role="navigation" label="教學主題" className="-mx-4 mb-5 sm:-mx-6" row="gap-2 px-4 sm:px-6">
        {topics.map(({ id, title }) => <button key={id} type="button" onClick={() => document.getElementById(id)!.scrollIntoView({ behavior: 'smooth' })} className="min-h-11 shrink-0 rounded-full bg-tint px-4 font-semibold text-brand-ink transition active:scale-95">{title}</button>)}
      </ScrollRow>
      <div className="grid grid-cols-1 gap-5">
        {topics.map(({ id, title, picture, steps, more }) => (
          <section key={id} id={id} className="card grid scroll-mt-24 grid-cols-1 gap-5 p-4 sm:grid-cols-2 sm:gap-7 sm:p-6">
            {picture}
            <div className="grid content-center gap-4">
              <h2 className="text-2xl font-extrabold">{title}</h2>
              <ol className="grid gap-3">{steps.map((step, i) => <li key={i} className="flex gap-3"><b className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-sm text-white" aria-hidden>{i + 1}</b><span className="min-w-0 flex-1">{step}</span></li>)}</ol>
              {more && <div>{more}</div>}
            </div>
          </section>
        ))}
      </div>
    </Page>
  );
}
