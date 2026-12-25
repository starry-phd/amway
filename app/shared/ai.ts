import { RANKS } from './ranks';
import type { Person } from './types';

/** AI 問答、講師介紹、多人故事歸屬的資料型別。費用單位都是顆電池。 */

/** 問 AI 的範圍。all 是這位講師的所有演講（提問的人聽得到的都算）；current 只看目前這一場。 */
export type QaScope = 'current' | 'all';
/** 回答根據的演講片段，點了可以從那一句開始聽。 */
export type Citation = { trackId: string; title: string; start: number; text: string };
export type QaEntry = {
  id: string; question: string; at: number;
  asker: Person; mine: boolean; canDelete: boolean;
  /** 接著哪一個問題問的；不是追問就是 null。 */
  follows: string | null;
  status: 'pending' | 'done' | 'failed';
  /** 沒有成功的原因。 */
  error: string;
  answer: { id: string; speaker: string; text: string; at: number; citations: Citation[]; likes: number; liked: boolean } | null;
};
export type QaStatus = {
  /** 現在能不能問；不能的話 reason 說明原因。 */
  open: boolean; reason: string; unlimited: boolean;
  /** 今天還能問幾題、每一題要幾顆電池。 */
  left: number; cost: number;
  /** 超級管理員提問不計次、不扣電池；打開花錢時，這是這一題的最高金額（美元）。其他人和免費的時候是 0。 */
  usd: number;
};
/** 一位講師的「問 AI」留言板。entries 是大家問過的（新的在前），加上自己還沒好和沒成功的。 */
export type QaBoard = {
  speaker: string;
  /** AI 會讀的演講：提問的人聽得到、而且有逐字稿的。 */
  talks: { id: string; title: string; seconds: number }[];
  /** 有逐字稿，但這個人還聽不到的場數。 */
  more: number;
  status: QaStatus; entries: QaEntry[];
};
export type QaAnswered = { entry: QaEntry; status: QaStatus };
export const QUESTION_MAX = 600;
/** 問答整個關掉時的說明；沒有人問過的話，網頁看到它就不顯示這一塊。 */
export const QA_OFF = '問答功能目前無法使用';

export type BiographyState = 'pending' | 'processing' | 'ready' | 'failed' | 'waiting_sources' | 'review_required';
export type SpeakerBioView = { state: BiographyState; biography: string; updatedAt: number };

/** 每個模型的官方價格（美元／每百萬 token）：讀進去、寫出來。2026-12-24 查的；ChatGPT 的讀取用含快取寫入的較高價。 */
const PRICES: Record<string, [read: number, write: number]> = {
  'gpt-6-luna': [.125, .5], '@cf/zai-org/glm-4.7-flash': [.0605, .4], '@cf/google/gemma-4-26b-a4b-it': [.1, .3], '@cf/qwen/qwen3.8-27b': [.45, 3.2], '@cf/openai/gpt-oss-20b': [.2, .3]
};
export const callUsd = (model: string, read: number, write: number) => { const [reading, writing] = PRICES[model] ?? [.5, 3.5]; return (read * reading + write * writing) / 1e6; };

/** 每天的免費額度：整個 Cloudflare 帳號共用一萬點，台灣早上八點重新計算；超過的每千點 US$0.011。 */
export const FREE_POINTS = 10_000;
export const toPoints = (usd: number) => usd / .011 * 1000;
export const pointsUsd = (points: number) => points * .011 / 1000;
/** 問答用到這裡就停，留一點給還沒回報的用量。 */
export const FREE_LIMIT = FREE_POINTS - 1000;
/** Cloudflare 的模型才有免費額度；ChatGPT 每一題都要花錢。 */
export const canBeFree = (model: string) => model.startsWith('@cf/');
export const FREE_MODEL = '@cf/zai-org/glm-4.7-flash';

/** 沒有回答時改用的模型，只換一次。 */
export const backupOf = (model: string) => model === FREE_MODEL ? '@cf/google/gemma-4-26b-a4b-it' : FREE_MODEL;
/** 一次最多給 AI 讀多少字的演講。六萬字大約是三個小時，放得下就整份讀完；備用的和其他模型只讀最相關的部分。 */
export const readingChars = (model: string, backup = false) => !backup && (model === FREE_MODEL || !canBeFree(model)) ? 60_000 : 9000;
/** 每一次呼叫最多寫多少 token：回答、備用模型回答、修改格式。 */
export const WRITING = { answer: 1800, backup: 1200, repair: 1400 };
/** 演講以外的字（指令、對話、問題、已確認的經歷、場次標題）加起來的上限。 */
export const OTHER_CHARS = 22_000;
/** 問一題最多三次呼叫：選定的模型、備用模型、修改格式（只送草稿，不重讀演講）。每個中文字實測約 0.9 個 token，這裡算 1.1。 */
export const mostUsd = (model: string) => {
  const call = (id: string, chars: number, write: number) => callUsd(id, chars * 1.1, write);
  const backup = backupOf(model);
  return call(model, readingChars(model) * 1.05 + OTHER_CHARS, WRITING.answer) + call(backup, readingChars(backup, true) * 1.05 + OTHER_CHARS, WRITING.backup)
    + Math.max(...[model, backup].map(id => call(id, OTHER_CHARS, WRITING.repair)));
};
/** 花錢問一題的最高金額（美元），進位到分；給確認視窗用。 */
export const answerCostUsd = (model: string) => Math.ceil(mostUsd(model) * 100) / 100;

/** 今天用了多少。points 是整個帳號用掉的免費額度，查不到就是 null；usd 是問答花掉的錢。 */
export type Today = { points: number | null; usd: number };
export type Route = { model: string; free: boolean };
/** 沒有打開花錢（dailyUsd 是 0）就只走免費的。打開後，ChatGPT 花到上限會改用免費的；Cloudflare 的模型先用免費額度，用完才花錢。 */
export const routes = ({ model, dailyUsd }: Pick<QaConfig, 'model' | 'dailyUsd'>): Route[] => {
  const free = { model: canBeFree(model) ? model : FREE_MODEL, free: true }, paid = { model, free: false };
  return !(dailyUsd > 0) ? [free] : canBeFree(model) ? [free, paid] : [paid, free];
};
/** 下一題會走哪一條；null 是今天的額度都用完了。 */
export const routeFor = (config: Pick<QaConfig, 'model' | 'dailyUsd'>, { points, usd }: Today, ready: (model: string) => boolean = () => true): Route | null =>
  routes(config).find(({ model, free }) => ready(model) && (free ? points !== null && points + toPoints(mostUsd(model)) <= FREE_LIMIT : usd + answerCostUsd(model) <= config.dailyUsd + 1e-9)) ?? null;
/** 一天的上限最高可以設多少，避免多打一個零。 */
export const DAILY_USD_MAX = 10;
export const BIOGRAPHY_USD = .01;
/** 故事歸屬每批最多 25 句或 5400 字，相鄰兩批合起來一定超過其中一個上限；多算一批是中斷後接續。 */
export const storyCostUsd = (segments: number, chars: number) => Math.ceil((Math.ceil(segments / 25) + Math.ceil((chars + segments * 20) / 2700) + 1) * .3) / 100;

// ── 後台 ────────────────────────────────────────────────────────────────────

export type QaRules = { roleDirections: string; styleDirections: string; qualityDirections: string; qualityEnabled: boolean; emojiMin: number };
export type QaPolicy = { /** 每天能問幾題；0 是不能問。 */ daily: number; /** 每一題要幾顆電池。 */ cost: number };
/** 沒有登入的人在次數表裡的名稱。訪客沒有電池，只看次數。 */
export const GUEST = '訪客';
/** 次數表的每一列：訪客，再來是每一種獎銜，由低到高。 */
export const LIMIT_ROWS: readonly string[] = [GUEST, ...RANKS];
export type QaLimits = Record<string, QaPolicy>;
/** 沒有另外設定的，每人每天 1 題、不用電池（擁有者 2026-12-25 指定）。 */
export const DEFAULT_LIMIT: QaPolicy = { daily: 1, cost: 0 };
/** dailyUsd：問答一天最多花多少錢（美元），花到就停。預設 0，只用免費額度。 */
export type QaConfig = { enabled: boolean; model: string; dailyUsd: number; globalDaily: number; limits: QaLimits; rules: QaRules };
export type QaModel = { id: string; label: string; strength: string };
export type QaRecord = {
  id: string; at: number; asker: string; /** 問哪一位講師；舊的紀錄沒有。 */ speaker: string; title: string; status: 'pending' | 'done' | 'failed'; error: string;
  /** 問題被刪除了就是空的。 */ question: string; answer: string; /** AI 用誰的身分回答 */ answeredAs: string;
};
/** 每週檢查模型清單的結果。notes 是要注意的事，空的就是都正常；checkedAt 是最後一次查到的時間。 */
export type ModelWatch = { checkedAt: number; notes: string[] };
export type QaAdminData = {
  config: QaConfig; models: QaModel[]; usedToday: number; today: Today; watch: ModelWatch; previewsLeft: number;
  available: boolean; openAiReady: boolean; history: { id: string; at: number; dailyUsd: number }[]; records: QaRecord[];
};
export type QaPreview = { answer: string; citations: Citation[]; model: string; repaired: boolean; issues: string[]; previewsLeft: number; today: Today };

export type SpeakerSummary = { keywords: string; direction: string; maxChars: number };
export type SpeakerProfileRow = { name: string; recordings: number; state: BiographyState; updatedAt: number; error: string };
export type SpeakerAdminData = { speakers: SpeakerProfileRow[]; settings: SpeakerSummary; available: boolean };

export type StoryState = 'idle' | 'running' | 'approved' | 'stale' | 'failed';
export type StoryTrack = { trackId: string; title: string; speakers: string[]; state: StoryState; done: number; error: string; ready: boolean; usd: number };
export const UNKNOWN_OWNER = 'unknown';
export const SHARED_OWNER = 'shared';
export type StoryClaim = { id: string; segmentId: string; owner: string; narrator: string; kind: 'personal' | 'retold' | 'shared' | 'unknown'; summary: string; evidence: string; start: number; end: number };
export type StoryDetail = StoryTrack & { total: number; claims: (StoryClaim & { edited: boolean })[] };
