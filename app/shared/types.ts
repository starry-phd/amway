import type { Way } from './logins';
/** 伺服器與網頁之間往來的資料。伺服器只送這裡列出的欄位，不會夾帶別人的 Email、電話或裝置代碼。 */
import type { Role, TrackAccess } from './access';

export type Person = {
  id: string;
  name: string;
  /** 圖片網址；空字串代表沒有頭像。 */
  avatar: string;
  rank: string;
};

/** 蘋果裝置的桌面 App。只記這兩種，因為其他瀏覽器會自己告訴網頁「已經裝過了」。 */
export const HOME_APPS = ['iphone', 'ipad'] as const;
export type HomeApp = typeof HOME_APPS[number];

export type Me = Person & {
  email: string;
  role: Role;
  canUpload: boolean;
  /** 自己填的獎銜；審核中時和 rank 不同。 */
  claimedRank: string;
  rankStatus: 'approved' | 'pending';
  /** 會員基本資料還缺哪些欄位（中文名稱）。 */
  missingProfile: string[];
  batteries: number;
  unread: number;
  /** 這個帳號在哪些蘋果裝置上用過桌面的 App。 */
  homeApps: HomeApp[];
  /** 看得到逐字稿、可以一起修改：超級管理員，和他指定的會員。 */
  canEditTranscripts: boolean;
  /** 已經連結的登入方式。 */
  logins: Way[];
};

export type LinkItem = { name: string; url: string };
export type SocialLink = LinkItem & { platform: string };

export type Track = {
  id: string;
  title: string;
  /** 第一位是主講人，最多五位。 */
  speakers: string[];
  speakerRank: string;
  cover: string;
  thumb: string;
  categories: string[];
  keywords: string[];
  series: string;
  seriesOrder: string;
  /** YYYY-MM-DD，沒有填就是空字串。 */
  speechDate: string;
  uploadDate: string;
  duration: number;
  requiredRank: string;
  isVip: boolean;
  isHidden: boolean;
  /** 訪客首頁也列出來（聽的權限不變）。 */
  guestVisible: boolean;
  unlockCost: number;
  commentReward: number;
  access: TrackAccess;
  canEdit: boolean;
  rating: number;
  ratingCount: number;
  myRating: number;
  likes: number;
  liked: boolean;
  favorited: boolean;
  comments: number;
  plays: number;
  /** 有逐字稿：可以問 AI；文字只有超級管理員和指定的會員看得到。 */
  hasTranscript: boolean;
  /** 我聽到哪裡；沒聽過是 null。 */
  listen: Listen | null;
};

export type Listen = { position: number; progress: number; completed: boolean; lastAt: number };

export type TrackDetail = Track & {
  /** 關鍵字裡我可以刪掉的：自己加的；上傳者和超級管理員是全部。 */
  myKeywords: string[];
  description: string;
  videos: LinkItem[];
  slides: LinkItem[];
  files: LinkItem[];
  socials: SocialLink[];
  uploader: Person | null;
};

export type PlayTicket = { url: string; expiresAt: number };

/** 每個人都讀得到的站台設定。 */
export type SiteSettings = {
  luckyCost: number;
  luckyReward: number;
  toastSeconds: number;
  hintSeconds: number;
};

export type SessionInfo = { me: Me | null; settings: SiteSettings; googleClientId: string; /** 目前開放的登入方式 */ loginWays: Way[] };
export type ApiError = { error: string; code?: string };
