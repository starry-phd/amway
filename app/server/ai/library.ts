import type { Citation } from '../../shared/ai';
import { requiredLevel } from '../../shared/ranks';
import type { Track } from '../../shared/types';
import type { Context } from '../core/api';
import { notFound } from '../core/http';
import { listTracks, openTrack, toTrack } from '../core/tracks';
import { loadTranscripts } from '../transcribe/store';
import { loadPilots, storyFacts } from './stories';

/**
 * 一位講師的「書架」：提問的人聽得到、而且有逐字稿的所有演講。
 * 現在的模型一次讀得完一位講師的全部演講，所以整份交給它讀，不用關鍵字先挑片段；
 * 挑片段會漏掉換句話說的內容，那是舊版答不準的主因。只有書架太大或換到小模型時才會挑（見 fit）。
 */
export type Shelf = {
  name: string; talks: Track[];
  /** 有逐字稿，但這個人還聽不到的場數。 */
  more: number;
  /** 他的錄音裡，這個人看得到的（seen）和聽得到的（playable）。別人的私密錄音兩邊都不算。 */
  seen: Set<string>; playable: Set<string>;
};

type Reader = Pick<Context, 'env' | 'request' | 'viewer' | 'reader'>;

/** hereId 是目前所在的錄音頁；私密錄音只有在自己那一頁才算，不會被別的地方引用。 */
export async function shelfOf(context: Reader, name: string, hereId = ''): Promise<Shelf> {
  const { env, viewer } = context;
  const own = await listTracks(env, viewer, await context.reader(), name);
  if (hereId && !own.some(track => track.id === hereId && track.access === 'play')) {
    // 從分享連結進來的人有通行證，要單獨打開這一場才知道他聽不聽得到
    const { row, proof } = await openTrack(context, hereId);
    const here = toTrack(row, viewer, proof);
    if (here.speakers.includes(name)) own.splice(0, own.length, here, ...own.filter(track => track.id !== hereId));
  }
  if (!own.length) throw notFound('這位講師');
  const seen = own.filter(track => !track.isVip || track.id === hereId);
  const playable = seen.filter(track => track.access === 'play');
  const talks = playable.filter(track => track.hasTranscript).sort((a, b) => Number(b.id === hereId) - Number(a.id === hereId));
  const ids = (list: Track[]) => new Set(list.map(track => track.id));
  return { name, talks, more: seen.filter(track => track.hasTranscript).length - talks.length, seen: ids(seen), playable: ids(playable) };
}

/** 從講師頁提問時，問題要記在哪一場：選最多人聽得到的那一場。 */
export const openest = (talks: Track[]): Track => {
  const barrier = (track: Track) => (track.unlockCost > 0 ? 100 : 0) + (track.isHidden ? 50 : 0) + requiredLevel(track.requiredRank);
  return [...talks].sort((a, b) => barrier(a) - barrier(b))[0];
};

// ── 段落 ────────────────────────────────────────────────────────────────────

/** 一小段演講（大約二十秒），編號給 AI 標示出處用。 */
export type Passage = { n: number; trackId: string; parts: { start: number; text: string }[] };
export type Reading = { speaker: string; talks: { id: string; title: string; note: string; facts: string[] }[]; passages: Passage[] };

const PASSAGE_CHARS = 90;
const textOf = (passage: Passage) => passage.parts.map(part => part.text).join('');

export async function readShelf(context: Pick<Context, 'env'>, name: string, talks: Track[]): Promise<Reading> {
  const { env } = context;
  const [transcripts, pilots] = await Promise.all([loadTranscripts(env, talks.map(track => track.id)), loadPilots(env)]);
  const facts = await storyFacts(env, talks.flatMap(track => pilots.get(track.id) ?? []), name, 60);
  const passages: Passage[] = [];
  for (const track of talks) {
    let open: Passage | null = null;
    for (const { start, text } of transcripts.get(track.id)?.segments || []) {
      if (!text) continue;
      if (!open || textOf(open).length >= PASSAGE_CHARS) passages.push(open = { n: passages.length + 1, trackId: track.id, parts: [] });
      open.parts.push({ start, text });
    }
  }
  return {
    speaker: name, passages,
    talks: talks.filter(track => transcripts.has(track.id)).map(track => {
      const partners = track.speakers.filter(other => other !== name);
      return {
        id: track.id, title: track.title, facts: facts.filter(fact => fact.trackId === track.id).map(fact => fact.text),
        note: partners.length ? `和${partners.join('、')}共同主講，沒有標示每一句是誰說的` : `${name}主講`
      };
    })
  };
}

/** 中文沒有空格，用相鄰兩個字當作詞；英文數字照單字。 */
function terms(text: string): Set<string> {
  const found = new Set<string>(text.toLowerCase().match(/[a-z0-9]{2,}/g) || []);
  for (const run of text.match(/\p{Script=Han}{2,}/gu) || []) for (let i = 0; i + 1 < run.length; i += 1) found.add(run.slice(i, i + 2));
  return found;
}

/** 每段文字和問題有多相關。到處都有的詞（這個、可以）分數低，少見的詞分數高。 */
export function relevance(question: string, texts: string[]): number[] {
  const wanted = [...terms(question)];
  const bags = texts.map(terms);
  const weights = wanted.map(term => { const n = bags.filter(bag => bag.has(term)).length; return n ? Math.log(1 + texts.length / n) : 0; });
  return bags.map(bag => wanted.reduce((sum, term, i) => sum + (bag.has(term) ? weights[i] : 0), 0));
}

/**
 * 放得下就整份都給，順序不變。放不下才挑：先放最相關的段落和它的前後文，剩下的空間平均取樣，
 * 讓「重點是什麼」這種比對不到詞的問題也有完整的輪廓。
 */
export function fit(passages: Passage[], question: string, room: number): Passage[] {
  const sizes = passages.map(passage => textOf(passage).length + 6);
  if (sizes.reduce((sum, size) => sum + size, 0) <= room) return passages;
  const own = relevance(question, passages.map(textOf));
  const near = (i: number, step: number) => passages[i + step]?.trackId === passages[i].trackId ? own[i + step] / 2 : 0;
  const scores = own.map((score, i) => score + near(i, -1) + near(i, 1));
  const ranked = passages.map((_, i) => i).filter(i => scores[i] > 0).sort((a, b) => scores[b] - scores[a]);
  const kept = new Set<number>();
  let used = 0;
  const add = (i: number, limit: number) => { if (!kept.has(i) && used + sizes[i] <= limit) { kept.add(i); used += sizes[i]; } };
  for (const i of ranked) add(i, room * .8);
  const average = sizes.reduce((sum, size) => sum + size, 0) / sizes.length;
  const step = Math.max(1, passages.length / Math.max(1, (room - used) / average));
  for (let at = 0; at < passages.length; at += step) add(Math.floor(at), room);
  return passages.filter((_, i) => kept.has(i));
}

/** 已確認的經歷最多放多少字；內容演講裡都有，這裡只是幫 AI 分清楚是誰的故事。 */
const FACT_CHARS = 3000;
/** 交給 AI 讀的樣子：每一場一個標題，底下每一段前面有編號。 */
export function evidence({ talks }: Reading, passages: Passage[]): string {
  let room = FACT_CHARS;
  return talks.map((talk, i) => {
    const lines = passages.filter(passage => passage.trackId === talk.id).map(passage => `[${passage.n}] ${textOf(passage)}`);
    return [`■ 第 ${i + 1} 場：${talk.title}（${talk.note}）`, ...talk.facts.filter(fact => (room -= fact.length + 8) >= 0).map(fact => `已確認的經歷：${fact}`), ...lines].join('\n');
  }).join('\n\n');
}

// ── 出處 ────────────────────────────────────────────────────────────────────

const MARK = /\s*[[［【]\s*(?:段落?\s*)?(\d{1,5}(?:\s*[,，、;；~～–—-]\s*\d{1,5})*)\s*[\]］】]/g;
const CITED = 4;

/** 那一句話和標的段落（含前後一段）有沒有講到同樣的東西；模型偶爾會亂標編號，對不上的不能當出處。 */
function matches(sentence: string, passages: Passage[]): (n: number) => boolean {
  const scores = relevance(sentence, passages.map(textOf));
  const best = Math.max(...scores, 0), byNumber = new Map(passages.map((passage, i) => [passage.n, scores[i]]));
  return n => best > 0 && Math.max(...[n - 1, n, n + 1].map(near => byNumber.get(near) ?? 0)) >= best * .25;
}

/**
 * AI 在句尾用 [編號] 標出根據哪一段。這裡把編號拿掉、換成可以點的出處。
 * 編號不存在、或和那句話對不上就不算，所以不會出現假的出處；[0] 表示他在演講裡沒有講過這件事。
 */
export function readMarks(raw: string, { talks, passages }: Reading): { text: string; citations: Citation[]; marked: boolean } {
  const byNumber = new Map(passages.map(passage => [passage.n, passage]));
  const titles = new Map(talks.map(talk => [talk.id, talk.title]));
  const picked: { passage: Passage; sentence: string }[] = [];
  let marked = false;
  for (const match of raw.matchAll(MARK)) {
    const sentence = raw.slice(0, match.index).replace(MARK, '').split(/[。！？!?\n]/).filter(part => part.trim()).at(-1) || '';
    const fits = matches(sentence, passages);
    for (const number of match[1].match(/\d+/g)!) {
      const passage = byNumber.get(Number(number));
      if (Number(number) && !(passage && fits(passage.n))) continue;
      marked = true;
      // 相鄰的兩段講的是同一件事，只留前面那段
      if (passage && !picked.some(item => item.passage.trackId === passage.trackId && Math.abs(item.passage.n - passage.n) <= 1)) picked.push({ passage, sentence });
    }
  }
  return { text: raw.replace(MARK, ''), marked, citations: picked.slice(0, CITED).map(({ passage, sentence }) => quote(passage, sentence, titles.get(passage.trackId)!)) };
}

/** 從最像那一句的地方開始播，不用從整段的開頭聽起。 */
function quote({ trackId, parts }: Passage, sentence: string, title: string): Citation {
  const scores = relevance(sentence, parts.map(part => part.text));
  const at = Math.max(0, scores.indexOf(Math.max(...scores)));
  const text = parts.slice(at).map(part => part.text).join('');
  return { trackId, title, start: parts[at].start, text: text.length > 90 ? `${text.slice(0, 90)}…` : text };
}

/** 模型忘了標編號時的備案：比對回答和段落共同的詞，很像才算。 */
export function guess(answer: string, { talks, passages }: Reading): Citation[] {
  const scores = relevance(answer, passages.map(textOf));
  const best = Math.max(...scores, 0);
  const titles = new Map(talks.map(talk => [talk.id, talk.title]));
  return passages.map((passage, i) => ({ passage, score: scores[i] })).filter(item => item.score > 0 && item.score > best * .6).sort((a, b) => b.score - a.score).slice(0, 2)
    .map(({ passage }) => quote(passage, answer, titles.get(passage.trackId)!));
}
