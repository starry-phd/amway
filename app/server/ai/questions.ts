import type { QaEntry, SpeakerQuestion } from '../../shared/ai';
import { speakerNames } from '../../shared/studio';
import type { Context } from '../core/api';
import { people, unknownPerson } from '../core/members';
import { listTracks, parseJson } from '../core/tracks';
import { withoutNote } from './rules';
import type { Pilot } from './stories';

/** 讀取問過的問題。問題和回答都是留言，qa_claims 記著進度與引用的片段。 */
type Reader = Pick<Context, 'env' | 'viewer' | 'reader'>;

const AI_ANSWER = "a.authorBadge='AI_SPEAKER' AND a.id LIKE 'qa-%'";

/** 舊版的問題開頭會寫「@講師 」。 */
function plainQuestion(content: string, names: string[]) {
  const name = names.find(item => item && /^[@＠]/.test(content) && content.slice(1).startsWith(item));
  return (name ? content.slice(1 + name.length) : content).trim();
}

export const identityOf = ({ viewer }: Reader, actor: string) => viewer ? `member:${viewer.id}` : actor ? `guest:${actor}` : '';

/** 這場的問答。還沒好和沒成功的只有本人看得到。 */
export async function trackQuestions(context: Reader, track: { id: string; speakers: string[] }, onlyId = ''): Promise<QaEntry[]> {
  const { env, viewer } = context;
  const me = identityOf(context, await context.reader());
  const { results } = await env.DB.prepare(`SELECT q.id,q.content,q.authorId,q.authorName,q.createdAt,k.identity,k.status,k.error,k.citations,a.id AS answerId,a.authorName AS speaker,a.content AS answer,a.createdAt AS answeredAt
    FROM comments q LEFT JOIN qa_claims k ON k.commentId=q.id LEFT JOIN comments a ON a.replyToId=q.id AND ${AI_ANSWER}
    WHERE q.trackId=?1 AND (?3='' OR q.id=?3) AND (a.id IS NOT NULL OR k.identity=?2) ORDER BY q.createdAt DESC LIMIT 30`).bind(track.id, me, onlyId).all();
  const faces = await people(env, results.map((row: any) => row.authorId));
  const entries = results.map((row: any): QaEntry => ({
    id: row.id, question: plainQuestion(row.content, [row.speaker, ...track.speakers]), at: row.createdAt, mine: Boolean(me) && row.identity === me,
    asker: faces.get(row.authorId) || unknownPerson('', row.authorName || '訪客'),
    status: row.answerId ? 'done' : row.status === 'failed' ? 'failed' : 'pending', error: row.answerId ? '' : row.error || '',
    answer: row.answerId ? { id: row.answerId, speaker: row.speaker, text: withoutNote(row.answer), at: row.answeredAt, citations: parseJson(row.citations, []) } : null
  }));
  // 引用到別場錄音時，看的人也要聽得到那一場才顯示
  if (entries.some((entry: QaEntry) => entry.answer?.citations.some(item => item.trackId !== track.id))) {
    const playable = new Set((await listTracks(env, viewer, await context.reader())).filter(item => item.access === 'play').map(item => item.id)).add(track.id);
    for (const { answer } of entries) if (answer) answer.citations = answer.citations.filter((item: { trackId: string }) => playable.has(item.trackId));
  }
  return entries;
}

/** 講師頁的歷史問答：只列看的人聽得到的錄音；多人演講要是歸屬確認之後才回答的。 */
export async function speakerQuestions(context: Reader, name: string, pilots: Map<string, Pilot>): Promise<SpeakerQuestion[]> {
  const { env, viewer } = context;
  const { results } = await env.DB.prepare(`SELECT a.id,a.trackId,a.content AS answer,a.authorName AS speaker,a.createdAt,q.content AS question,q.authorId,q.authorName FROM track_speakers s
    JOIN comments a ON a.trackId=s.trackId AND ${AI_ANSWER} JOIN comments q ON q.id=a.replyToId WHERE s.speakerName=? ORDER BY a.createdAt DESC LIMIT 100`).bind(name).all();
  if (!results.length) return [];
  const titles = new Map((await listTracks(env, viewer, await context.reader())).filter(track => track.access === 'play').map(track => [track.id, track.title]));
  const rows = results.filter((row: any) => {
    const pilot = pilots.get(row.trackId);
    return titles.has(row.trackId) && speakerNames([row.speaker]).includes(name) && (!pilot || pilot.ready && row.createdAt > pilot.approvedAt);
  });
  const faces = await people(env, rows.map((row: any) => row.authorId));
  return rows.map((row: any): SpeakerQuestion => ({
    id: row.id, trackId: row.trackId, title: titles.get(row.trackId)!, asker: faces.get(row.authorId)?.name || row.authorName || '訪客', at: row.createdAt,
    question: plainQuestion(row.question, [name, row.speaker]), answer: withoutNote(row.answer)
  }));
}
