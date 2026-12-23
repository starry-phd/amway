/** 逐字稿的資料型別與純規則。時間單位都是秒，電池單位都是顆。 */

export type Segment = { id: string; start: number; end: number; text: string };

/**
 * 會員看到的逐字稿。none 還沒有稿、working 製作中、login 要先登入、locked 要先解鎖、open 可以看。
 * renewing：正在重新轉錄，目前給的是上一份稿。
 */
export type TranscriptView =
  | { state: 'none' }
  | { state: 'working' }
  | { state: 'login' | 'locked'; unlockCost: number; words: number }
  | { state: 'open'; segments: Segment[]; renewing: boolean; correctionReward: number };

/** 畫面上的一句話。一個段落可能切成好幾句，from、to 是它在段落文字裡的位置。 */
export type Sentence = { key: string; segmentId: string; from: number; to: number; start: number; end: number; text: string };

const HARD_STOP = /[。！？!?；;\n]/;
const SOFT_STOP = /[，,、：:]/;
const CLOSING = /[」』”）)]/;
const LATIN = /[A-Za-z0-9'’%-]/;
const SOFT_AFTER = 12;
const LONGEST = 30;

/** 切成一口氣讀得完的句子：先看句號，太長才在逗號切，都沒有標點最後才硬切（不切斷英文單字）。 */
export function splitSentences(segments: Segment[]): Sentence[] {
  return segments.flatMap(segment => {
    const chars = [...segment.text];
    const seconds = Math.max(.2, segment.end - segment.start);
    const sentences: Sentence[] = [];
    let from = 0;
    const cut = (end: number) => {
      let to = end;
      while (from < to && /\s/.test(chars[from])) from += 1;
      while (to > from && /\s/.test(chars[to - 1])) to -= 1;
      if (to > from) sentences.push({
        key: `${segment.id}:${from}`, segmentId: segment.id, from, to, text: chars.slice(from, to).join(''),
        start: segment.start + seconds * from / chars.length, end: segment.start + seconds * to / chars.length
      });
      from = end;
    };
    chars.forEach((char, i) => {
      const next = chars[i + 1] ?? '';
      const length = i + 1 - from;
      if (!next || HARD_STOP.test(next) || SOFT_STOP.test(next) || CLOSING.test(next)) return;
      const stop = HARD_STOP.test(char) || CLOSING.test(char) && HARD_STOP.test(chars[i - 1] ?? '');
      const tooLong = length >= LONGEST && chars.length - i > 6 && !(LATIN.test(char) && LATIN.test(next));
      if (stop || SOFT_STOP.test(char) && length >= SOFT_AFTER || tooLong) cut(i + 1);
    });
    cut(chars.length);
    return sentences;
  });
}

/** 這個時間點講到第幾句；停頓時停在上一句，還沒開口是 -1。 */
export function sentenceAt(sentences: Sentence[], time: number): number {
  let low = 0, high = sentences.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sentences[middle].start <= time + .05) low = middle + 1; else high = middle;
  }
  return low - 1;
}

/** 把段落裡的一句換成新的文字，回傳整個段落。勘誤一律以段落為單位存檔。 */
export function replaceSentence(segmentText: string, sentence: Pick<Sentence, 'from' | 'to'>, next: string): string {
  const chars = [...segmentText];
  return chars.slice(0, sentence.from).join('') + next.trim() + chars.slice(sentence.to).join('');
}

/** 找出改了哪裡，審核時只標出不同的字。 */
export function textChange(before: string, after: string): { head: string; removed: string; added: string; tail: string } {
  const a = [...before], b = [...after];
  let start = 0, end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return { head: a.slice(0, start).join(''), removed: a.slice(start, a.length - end).join(''), added: b.slice(start, b.length - end).join(''), tail: a.slice(a.length - end).join('') };
}

export const LANGUAGES = [
  ['auto', '自動判斷'], ['zh', '國語'], ['nan', '台語'], ['yue', '粵語'], ['en', '英語'], ['ja', '日語'], ['ko', '韓語'], ['vi', '越南語'], ['other', '其他語言']
] as const;
export type LanguageHint = typeof LANGUAGES[number][0];

/** 口語清理規則。replacements 讀取時套用，存檔後所有逐字稿立刻生效；其餘只影響之後新轉錄的錄音。 */
export type CleanupRules = {
  enabled: boolean;
  fillerWords: string[];
  keepWords: string[];
  conditionalWords: string[];
  removeStutters: boolean;
  semanticJudgment: boolean;
  replacements: { from: string; to: string }[];
};
export const DEFAULT_CLEANUP: CleanupRules = {
  enabled: true, fillerWords: ['呃', '呃呃', '嗯呃', '厄', '呃嗯'], keepWords: ['嗯', '對', '好', '喔', '非常', '重要'],
  conditionalWords: ['那個', '就是', '然後'], removeStutters: true, semanticJudgment: true, replacements: []
};
export type CleanupSettings = { version: number; rules: CleanupRules; history: { version: number; at: number }[] };

// ── 後台 ────────────────────────────────────────────────────────────────────

/** waiting：還沒有人同意付費；pending 以後都是同意過的。 */
export type TranscriptStatus = 'waiting' | 'pending' | 'queued' | 'processing' | 'ready' | 'failed';
export type TranscriptRow = {
  trackId: string; title: string; speaker: string; status: TranscriptStatus; error: string; updatedAt: number;
  segments: number; words: number; duration: number; language: LanguageHint; hasDraft: boolean;
};
export type TranscriptPrices = { unlockCost: number; correctionReward: number };
export type TranscriptAdminData = { rows: TranscriptRow[]; prices: TranscriptPrices; pendingCorrections: number; available: boolean };
export type TranscriptFull = { segments: Segment[]; original: Segment[] };
export type TranscriptHit = { trackId: string; title: string; speaker: string; start: number; text: string };

export type CorrectionStatus = 'pending_review' | 'accepted' | 'supplemented' | 'revoked';
export type CorrectionAction = 'accept' | 'supplement' | 'revoke';
export type Correction = {
  id: string; trackId: string; title: string; speaker: string; start: number; before: string; after: string; finalText: string;
  member: string; reward: number; rewardReversed: boolean; status: CorrectionStatus; current: boolean; createdAt: number;
};

/**
 * 轉錄一場的最高金額（美元）：每分鐘 0.004。
 * 語音辨識每分鐘 0.00051，一段最多試三次；加上繁體整理和口頭禪判斷，兩者都有輸出上限而且不重試。
 */
export const transcribeCostUsd = (seconds: number) => Math.max(.01, Math.ceil(Math.max(0, seconds) / 60 * .4) / 100);
