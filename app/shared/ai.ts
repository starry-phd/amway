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
  /** 今天還能免費問幾題、總共還能問幾題、下一題要幾顆電池。 */
  freeLeft: number; left: number; cost: number;
  /** 超級管理員提問不計次、不扣電池，但會產生 AI 費用：這一題的最高金額（美元）。其他人是 0。 */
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
  'gpt-6-luna': [.125, .5], '@cf/zai-org/glm-4.7-flash': [.0605, .4], '@cf/google/gemma-4-26b-a4b-it': [.1, .3], '@cf/qwen/qwen3.8-27b': [.45, 3.2]
};
/** 沒有回答時改用的模型，只換一次。 */
export const backupOf = (model: string) => model === '@cf/zai-org/glm-4.7-flash' ? '@cf/google/gemma-4-26b-a4b-it' : '@cf/zai-org/glm-4.7-flash';
/** 一次最多給 AI 讀多少字的演講：ChatGPT 大約是三個小時的演講，放得下就整份讀完；其他模型只讀最相關的部分。 */
export const readingChars = (model: string) => model.startsWith('@cf/') ? 9000 : 60_000;
/** 每一次呼叫最多寫多少 token：回答、備用模型回答、修改格式。 */
export const WRITING = { answer: 1800, backup: 1200, repair: 1400 };
/** 演講以外的字（指令、對話、問題、已確認的經歷、場次標題）加起來的上限。 */
export const OTHER_CHARS = 22_000;
/**
 * 會花錢的動作的最高金額（美元），給確認視窗用；照官方價格算，再進位到分。
 * 問一題最多三次呼叫：選定的模型、備用模型、修改格式（只送草稿，不重讀演講）。每個中文字實測約 0.9 個 token，這裡算 1.1。
 */
export const answerCostUsd = (model: string) => {
  const call = (id: string, chars: number, write: number) => { const [read, out] = PRICES[id] ?? [.5, 3.5]; return (chars * 1.1 * read + write * out) / 1e6; };
  const backup = backupOf(model), full = (id: string) => readingChars(id) * 1.05 + OTHER_CHARS;
  const most = call(model, full(model), WRITING.answer) + call(backup, full(backup), WRITING.backup) + Math.max(...[model, backup].map(id => call(id, OTHER_CHARS, WRITING.repair)));
  return Math.ceil(most * 100) / 100;
};
export const BIOGRAPHY_USD = .01;
/** 故事歸屬每批最多 25 句或 5400 字，相鄰兩批合起來一定超過其中一個上限；多算一批是中斷後接續。 */
export const storyCostUsd = (segments: number, chars: number) => Math.ceil((Math.ceil(segments / 25) + Math.ceil((chars + segments * 20) / 2700) + 1) * .3) / 100;
/** 開放提問後，全站一天最高的 AI 費用（美元）。 */
export const qaDailyUsd = (config: Pick<QaConfig, 'enabled' | 'model' | 'globalDaily'>) => config.enabled ? config.globalDaily * answerCostUsd(config.model) : 0;

// ── 後台 ────────────────────────────────────────────────────────────────────

export type QaRules = { roleDirections: string; styleDirections: string; qualityDirections: string; qualityEnabled: boolean; emojiMin: number };
export type QaPolicy = { daily: number; free: number; cost: number };
export type QaConfig = { enabled: boolean; model: string; globalDaily: number; policies: QaPolicy[]; rules: QaRules };
export type QaModel = { id: string; label: string; strength: string };
export type QaRecord = { id: string; at: number; asker: string; /** 問哪一位講師；舊的紀錄沒有。 */ speaker: string; title: string; status: 'pending' | 'done' | 'failed'; error: string };
export type QaAdminData = {
  config: QaConfig; models: QaModel[]; tiers: string[]; usedToday: number; previewsLeft: number;
  available: boolean; openAiReady: boolean; history: { id: string; at: number; dailyUsd: number }[]; records: QaRecord[];
};
export type QaPreview = { answer: string; citations: Citation[]; model: string; repaired: boolean; issues: string[]; previewsLeft: number };

export type SpeakerSummary = { keywords: string; direction: string; maxChars: number };
export type SpeakerProfileRow = { name: string; recordings: number; state: BiographyState; updatedAt: number; error: string };
export type SpeakerAdminData = { speakers: SpeakerProfileRow[]; settings: SpeakerSummary; available: boolean };

export type StoryState = 'idle' | 'running' | 'approved' | 'stale' | 'failed';
export type StoryTrack = { trackId: string; title: string; speakers: string[]; state: StoryState; done: number; error: string; ready: boolean; usd: number };
export const UNKNOWN_OWNER = 'unknown';
export const SHARED_OWNER = 'shared';
export type StoryClaim = { id: string; segmentId: string; owner: string; narrator: string; kind: 'personal' | 'retold' | 'shared' | 'unknown'; summary: string; evidence: string; start: number; end: number };
export type StoryDetail = StoryTrack & { total: number; claims: (StoryClaim & { edited: boolean })[] };
