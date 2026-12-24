/** AI 問答、講師介紹、多人故事歸屬的資料型別。費用單位都是顆電池。 */

/** current 只看這場演講；all 看這位講師的所有演講（只用提問的人聽得到的錄音）。 */
export type QaScope = 'current' | 'all';
/** 回答引用的演講片段，點了可以跳到那個時間。 */
export type Citation = { trackId: string; title: string; start: number; text: string };
export type QaEntry = {
  id: string; question: string; at: number;
  status: 'pending' | 'done' | 'failed';
  /** 沒有成功的原因。 */
  error: string;
  answer: { id: string; speaker: string; text: string; at: number; citations: Citation[] } | null;
};
export type QaStatus = {
  /** 現在能不能問；不能的話 reason 說明原因。 */
  open: boolean; reason: string; unlimited: boolean;
  /** 今天還能免費問幾題、總共還能問幾題、下一題要幾顆電池。 */
  freeLeft: number; left: number; cost: number;
  /** 多人演講要選由誰回答；空陣列表示不用選。 */
  speakers: string[];
  /** 超級管理員提問不計次、不扣電池，但會產生 AI 費用：這一題的最高金額（美元）。其他人是 0。 */
  usd: number;
};
/** entries 只有自己問的；others 表示別人也問過，問答在心得區看。 */
export type QaView = { status: QaStatus; entries: QaEntry[]; others: boolean };
export type QaAnswered = { entry: QaEntry; status: QaStatus };
export const QUESTION_MAX = 600;

export type BiographyState = 'pending' | 'processing' | 'ready' | 'failed' | 'waiting_sources' | 'review_required';
export type SpeakerQuestion = { id: string; trackId: string; title: string; asker: string; question: string; answer: string; at: number };
export type SpeakerBioView = { state: BiographyState; biography: string; updatedAt: number; questions: SpeakerQuestion[] };

/**
 * 會花錢的動作的最高金額（美元），給確認視窗用。程式限制了呼叫次數、輸入字數和輸出長度，所以不會超過。
 * 問一題：輸入最多約 1.7 萬字，選定的模型最多用兩次、備用模型各一次。
 */
export const answerCostUsd = (model: string) => model.startsWith('@cf/') ? .05 : .15;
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
export type QaRecord = { id: string; at: number; asker: string; title: string; status: 'pending' | 'done' | 'failed'; error: string };
export type QaAdminData = {
  config: QaConfig; models: QaModel[]; tiers: string[]; usedToday: number; previewsLeft: number;
  available: boolean; openAiReady: boolean; history: { id: string; at: number; dailyUsd: number }[]; records: QaRecord[];
};
export type QaPreview = { answer: string; model: string; repaired: boolean; issues: string[]; previewsLeft: number };

export type SpeakerSummary = { keywords: string; direction: string; maxChars: number };
export type SpeakerProfileRow = { name: string; recordings: number; state: BiographyState; updatedAt: number; error: string };
export type SpeakerAdminData = { speakers: SpeakerProfileRow[]; settings: SpeakerSummary; available: boolean };

export type StoryState = 'idle' | 'running' | 'approved' | 'stale' | 'failed';
export type StoryTrack = { trackId: string; title: string; speakers: string[]; state: StoryState; done: number; error: string; ready: boolean; usd: number };
export const UNKNOWN_OWNER = 'unknown';
export const SHARED_OWNER = 'shared';
export type StoryClaim = { id: string; segmentId: string; owner: string; narrator: string; kind: 'personal' | 'retold' | 'shared' | 'unknown'; summary: string; evidence: string; start: number; end: number };
export type StoryDetail = StoryTrack & { total: number; claims: (StoryClaim & { edited: boolean })[] };
