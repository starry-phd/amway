import type { ComponentType, ReactNode } from 'react';
import type { AroundNavHandler } from 'wouter';
import type { Track } from '../../shared/types';
import type { Row } from '../features/rankings/boards';
import type { CardLook } from '../features/share/card/poster';

/** 每一款都要做齊的零件。頁面用 part('名稱') 放一個位置，畫面由目前這款介面提供。 */
export type SkinParts = {
  /** 整個外框：底部選單、迷你播放器、背景。 */
  Frame: { children: ReactNode; onLucky: () => void };
  /** 首頁清單上方的推薦。要放哪幾場已經挑好了（features/home/featured.ts），少的時候只有一場，也要能放。 */
  HomeLead: { tracks: Track[] };
  /** 清單上的一張錄音卡。 */
  TrackCard: { track: Track; eager?: boolean };
  /** 錄音頁與播放器裡的大張照片。 */
  Artwork: { track: Track };
  /** 召喚繁星（抽卡）。規則與扣電池都在 features/lucky/summon.ts，這裡只管畫面。 */
  Lucky: { open: boolean; onClose: () => void };
  /** 獎銜的獎章。zoom：可以點開放大看。 */
  RankBadge: { rank: string; size?: number; className?: string; zoom?: boolean };
  /** 排行榜前三名。 */
  Podium: { rows: Row[] };
  /** 皇冠大使頁最上面的圖。 */
  CrownArt: object;
  /** 我的電池頁的大電池。 */
  BatteryArt: { amount: number };
};

/** 一款介面。 */
export type SkinModule = {
  parts: { [Name in keyof SkinParts]: ComponentType<SkinParts[Name]> };
  /** 錄音圖卡：分享出去的那張圖，用這一款的風格畫。按了「圖卡」才下載。 */
  poster: () => Promise<{ default: CardLook }>;
  /** 套用時執行一次（掛背景、接聲音），回傳的函式在換成別款時執行。 */
  mount: () => () => void;
  /** 使用者剛選了這一款：歡迎他的那一下。 */
  welcome: () => void;
  /** 換頁時要做的事，例如轉場動畫。 */
  aroundNav: AroundNavHandler;
  /** 瀏覽器外框與載入前的底色。 */
  paint: { light: string; dark: string };
  /** 使用者沒有自己選過深淺色時，這一款要用深色還是淺色。 */
  dark: boolean;
};

/** 給選擇畫面與設定頁看的資料。 */
export type SkinInfo = {
  id: string;
  name: string;
  slogan: string;
  Preview: ComponentType;
  load: () => Promise<{ default: SkinModule }>;
};
