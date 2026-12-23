import type { Citation, QaScope } from '../../shared/ai';
import { requiredLevel } from '../../shared/ranks';
import type { Segment } from '../../shared/transcripts';
import type { Context } from '../core/api';
import { accessOf, listTracks } from '../core/tracks';
import { loadTranscripts } from '../transcribe/store';
import { storyFacts, type Pilot } from './stories';

/** 找出和問題最相關的演講片段，交給 AI 當依據。只做文字比對，不花錢。 */
export type Excerpt = { trackId: string; title: string; label: string; parts: { start: number; text: string }[] };

const CHUNK = 6;
const CHUNK_CHARS = 1250;
const EVIDENCE_CHARS = 9000;
const textOf = (excerpt: Excerpt) => excerpt.parts.map(part => part.text).join(' ').slice(0, CHUNK_CHARS);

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

/** 先取最相關的；問「重點是什麼」這種比對不到詞的問題，就平均取樣整場。 */
export function pick(excerpts: Excerpt[], question: string, limit: number): Excerpt[] {
  const scores = relevance(question, excerpts.map(textOf));
  const ranked = excerpts.map((excerpt, i) => ({ excerpt, score: scores[i] })).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map(item => item.excerpt);
  const rest = excerpts.filter(excerpt => !ranked.includes(excerpt));
  const missing = Math.min(limit - ranked.length, rest.length);
  return [...ranked, ...Array.from({ length: missing }, (_, i) => rest[Math.floor(i * rest.length / missing)])];
}

type Asked = { row: any; speakers: string[]; speaker: string; scope: QaScope; question: string; pilots: Map<string, Pilot> };

/**
 * 回答會公開在這場錄音的留言區，所以「所有演講」只引用：提問的人聽得到，
 * 而且聽得到這場的人也都聽得到的錄音（獎銜要求不更高、不用另外解鎖、不是私密或隱藏）。
 */
export async function findExcerpts(context: Pick<Context, 'env' | 'viewer' | 'reader'>, { row, speakers, speaker, scope, question, pilots }: Asked): Promise<Excerpt[]> {
  const { env, viewer } = context;
  const here = { id: row.id as string, title: String(row.title), speakers };
  const level = requiredLevel(accessOf(row).requiredRank);
  const others = scope === 'all' ? (await listTracks(env, viewer, await context.reader())).filter(track => track.id !== here.id && track.access === 'play' && !track.isVip && !track.isHidden && !track.unlockCost
    && requiredLevel(track.requiredRank) <= level && track.speakers.some(name => speaker ? name === speaker : speakers.includes(name)) && (track.speakers.length === 1 || pilots.has(track.id))) : [];
  const tracks = [here, ...others].slice(0, 70);
  const reviewed = tracks.flatMap(track => pilots.get(track.id) ?? []);
  const plain = tracks.filter(track => !pilots.has(track.id));
  const [facts, transcripts] = await Promise.all([speaker ? storyFacts(env, reviewed, speaker, 60) : [], loadTranscripts(env, plain.map(track => track.id))]);
  const titles = new Map(tracks.map(track => [track.id, track.title]));
  const excerpts = [
    ...facts.map(({ trackId, start, text }): Excerpt => ({ trackId, title: titles.get(trackId)!, label: `【${titles.get(trackId)}｜AI 故事歸屬（未經獨立查證）：${speaker}】`, parts: [{ start, text }] })),
    ...plain.flatMap(track => chunk(transcripts.get(track.id)?.segments || []).map((parts): Excerpt => ({ trackId: track.id, title: track.title, label: `【${track.title}｜${track.speakers.join('&')}】`, parts })))
  ];
  return pick(excerpts, question, scope === 'all' ? 9 : 7);
}

function chunk(segments: Segment[]) {
  const filled = segments.filter(segment => segment.text);
  return Array.from({ length: Math.ceil(filled.length / CHUNK) }, (_, i) => filled.slice(i * CHUNK, (i + 1) * CHUNK).map(({ start, text }) => ({ start, text })));
}

export const evidence = (excerpts: Excerpt[]) => excerpts.map(excerpt => excerpt.label + textOf(excerpt)).join('\n').slice(0, EVIDENCE_CHARS);

/** 回答用到了哪幾段：比對回答和片段共同的詞，再從片段裡找出最像的那一句當作跳轉位置。 */
export function cite(answer: string, excerpts: Excerpt[]): Citation[] {
  const scores = relevance(answer, excerpts.map(textOf));
  const best = Math.max(...scores, 0);
  return excerpts.map((excerpt, i) => ({ excerpt, score: scores[i] })).filter(item => item.score > best * .5 && item.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map(({ excerpt }) => {
    const near = relevance(answer, excerpt.parts.map(part => part.text));
    const at = near.indexOf(Math.max(...near));
    const text = excerpt.parts.slice(at).map(part => part.text).join('');
    return { trackId: excerpt.trackId, title: excerpt.title, start: excerpt.parts[at].start, text: text.length > 90 ? `${text.slice(0, 90)}…` : text };
  });
}
