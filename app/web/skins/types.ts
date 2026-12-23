import type { ComponentType, ReactNode } from 'react';
import type { AroundNavHandler } from 'wouter';
import type { Track } from '../../shared/types';
import type { Row } from '../features/rankings/boards';

/**
 * 可以替換的零件。每個零件在原本的檔案裡都有平面版當底（part('名稱', 平面版)），
 * 新的一款只要做想換的那幾個，沒做的會自動用平面版。
 */
export type SkinParts = {
  /** 整個外框：上方列、底部選單、迷你播放器、背景。 */
  Frame: { children: ReactNode; onLucky: () => void };
  /** 首頁清單上方：繼續收聽、精選。 */
  HomeLead: { tracks: Track[] };
  /** 清單上的一張錄音卡。 */
  TrackCard: { track: Track; menu?: ReactNode; eager?: boolean };
  /** 錄音頁與播放器裡的大張照片。 */
  Artwork: { track: Track; place: 'page' | 'player' };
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

/** 一款介面。四個欄位都可以不寫，什麼都沒寫就是平面版。 */
export type SkinModule = {
  parts?: { [Name in keyof SkinParts]?: ComponentType<SkinParts[Name]> };
  /** 套用時執行一次（掛背景、接聲音），回傳的函式在換成別款時執行。 */
  mount?: () => () => void;
  /** 使用者剛選了這一款：歡迎他的那一下。 */
  welcome?: () => void;
  /** 換頁時要做的事，例如轉場動畫。 */
  aroundNav?: AroundNavHandler;
  /** 瀏覽器外框與載入前的底色。 */
  paint?: { light: string; dark: string };
  /** 使用者沒有自己選過深淺色時，這一款要用深色還是淺色；不寫就照手機設定。 */
  dark?: boolean;
};

/** 給選擇畫面與設定頁看的資料。 */
export type SkinInfo = {
  id: string;
  name: string;
  slogan: string;
  /** 名稱旁的小標，例如「全新」。 */
  tag?: string;
  /** 這一款用得到的設定；沒有的不會出現在設定頁。 */
  options?: { sound?: boolean; haptics?: boolean; motion?: boolean };
  Preview: ComponentType;
  load: () => Promise<{ default: SkinModule }>;
};
