import { isStaff } from '../../shared/access';
import type { Citation, QaEntry, QaRecord } from '../../shared/ai';
import { speakerNames } from '../../shared/studio';
import type { Context } from '../core/api';
import type { Env } from '../core/env';
import { people, unknownPerson } from '../core/members';
import { parseJson } from '../core/tracks';
import type { Shelf } from './library';
import { withoutNote, type Exchange } from './rules';
import { loadPilots } from './stories';

/** 讀取問過的問題。問題和回答都存成留言，qa_claims 記著問誰、進度與引用的片段。 */
type Reader = Pick<Context, 'env' | 'viewer' | 'reader'>;

const AI_ANSWER = "a.authorBadge='AI_SPEAKER' AND a.id LIKE 'qa-%'";

/** 舊版的問題開頭會寫「@講師 」。 */
function plainQuestion(content: string, names: string[]) {
  const name = names.find(item => item && /^[@＠]/.test(content) && content.slice(1).startsWith(item));
  return (name ? content.slice(1 + name.length) : content).trim();
}

export const identityOf = ({ viewer }: Pick<Reader, 'viewer'>, actor: string) => viewer ? `member:${viewer.id}` : actor ? `guest:${actor}` : '';

/**
 * 一位講師的留言板：大家得到回答的問題，加上自己還沒好和沒成功的。
 * 回答是整合好幾場演講寫的，所以別人要「每一場被引用的錄音都聽得到」才看得到，不會把還沒解鎖的內容說出去。
 */
export async function boardEntries(context: Reader, shelf: Shelf, onlyId = ''): Promise<QaEntry[]> {
  const { env, viewer } = context;
  const actor = await context.reader();
  const { results } = await env.DB.prepare(`SELECT k.trackId,k.status,k.error,k.citations,k.createdAt AS at,k.speaker AS asked,k.identity=?2 AS mine,q.id,q.content,q.authorId,q.authorName,
      a.id AS answerId,a.authorName AS speaker,a.content AS answer,a.createdAt AS answeredAt,
      (SELECT p.replyToId FROM comments p WHERE p.id=q.replyToId) AS follows,
      (SELECT COUNT(*) FROM comment_likes WHERE commentId=a.id) AS likes,EXISTS(SELECT 1 FROM comment_likes WHERE commentId=a.id AND actor=?3) AS liked
    FROM track_speakers s JOIN qa_claims k INDEXED BY qa_claims_track ON k.trackId=s.trackId CROSS JOIN comments q ON q.id=k.commentId LEFT JOIN comments a ON a.replyToId=q.id AND ${AI_ANSWER}
    WHERE s.speakerName=?1 AND (a.id IS NOT NULL OR k.identity=?2) AND (?4='' OR q.id=?4) ORDER BY k.createdAt DESC LIMIT 100`).bind(shelf.name, identityOf(context, actor) || '-', actor, onlyId).all();
  if (!results.length) return [];
  const pilots = results.some((row: any) => !row.asked) ? await loadPilots(env) : new Map();
  const rows = results.flatMap((row: any) => {
    const citations: Citation[] = parseJson(row.citations, []);
    const pilot = pilots.get(row.trackId);
    // 舊的紀錄沒有記問誰，看是誰回答的；多人演講要在確認誰說了什麼之後才回答的，才算得到他頭上
    const his = row.asked ? row.asked === shelf.name : row.answerId ? speakerNames([row.speaker]).includes(shelf.name) && (row.mine || !pilot || pilot.ready && row.answeredAt > pilot.approvedAt) : true;
    const shown = row.mine || shelf.seen.has(row.trackId) && (citations.length ? citations.every(item => shelf.playable.has(item.trackId)) : shelf.playable.has(row.trackId));
    return his && shown ? [{ ...row, citations: citations.filter(item => shelf.playable.has(item.trackId)) }] : [];
  });
  const faces = await people(env, rows.map((row: any) => row.authorId));
  return rows.map((row: any): QaEntry => ({
    id: row.id, question: plainQuestion(row.content, [row.speaker, shelf.name]), at: row.at, follows: row.follows || null,
    asker: faces.get(row.authorId) || unknownPerson('', row.authorName || '訪客'), mine: Boolean(row.mine), canDelete: Boolean(row.mine) || viewer?.role === 'owner' || isStaff(viewer) && !row.authorId,
    status: row.answerId ? 'done' : row.status === 'failed' ? 'failed' : 'pending', error: row.answerId ? '' : row.error || '',
    answer: row.answerId ? { id: row.answerId, speaker: row.speaker, text: withoutNote(row.answer), at: row.answeredAt, citations: row.citations, likes: row.likes, liked: Boolean(row.liked) } : null
  }));
}

/** 後台「最近的提問」：不分講師，連問題和回答的內容。 */
export async function recentQuestions(env: Env): Promise<QaRecord[]> {
  const { results } = await env.DB.prepare(`SELECT k.commentId,k.createdAt,k.status,k.error,k.speaker,t.title,q.authorId,q.authorName,q.content,r.authorName AS answeredAs,r.content AS answer
    FROM qa_claims k LEFT JOIN tracks t ON t.id=k.trackId LEFT JOIN comments q ON q.id=k.commentId
    LEFT JOIN comments r ON r.id=(SELECT a.id FROM comments a WHERE a.replyToId=k.commentId AND ${AI_ANSWER} ORDER BY a.createdAt DESC LIMIT 1)
    ORDER BY k.createdAt DESC LIMIT 50`).all();
  const faces = await people(env, results.map((row: any) => row.authorId));
  return results.map((row: any): QaRecord => ({
    id: row.commentId, at: row.createdAt, asker: faces.get(row.authorId)?.name || row.authorName || '已刪除的留言', speaker: row.speaker, title: row.title || '已刪除的錄音', status: row.status, error: row.error || '',
    question: row.content || '', answer: row.answer ? withoutNote(row.answer) : '', answeredAs: row.answeredAs || ''
  }));
}

/** 自己問過而沒有成功的那一題，可以重問。 */
export const failedQuestion = (env: Env, id: string, identity: string) =>
  env.DB.prepare(`SELECT q.id,q.content,q.replyToId,k.trackId,(SELECT p.replyToId FROM comments p WHERE p.id=q.replyToId) AS follows
    FROM qa_claims k CROSS JOIN comments q ON q.id=k.commentId WHERE k.commentId=? AND k.identity=? AND k.status='failed'`).bind(id, identity).first();

const REMEMBER = 3;
/** 追問：往回找同一個人、同一串最近幾次的問答，讓 AI 接得上話。trackId、answerId 是最近那一次的。 */
export async function conversation(env: Env, id: string, identity: string): Promise<{ history: Exchange[]; trackId: string; answerId: string } | null> {
  const history: Exchange[] = [];
  let trackId = '', answerId = '';
  for (let next = id; next && history.length < REMEMBER;) {
    const row = await env.DB.prepare(`SELECT q.content,a.id AS answerId,a.content AS answer,k.trackId,(SELECT p.replyToId FROM comments p WHERE p.id=q.replyToId) AS follows
      FROM qa_claims k CROSS JOIN comments q ON q.id=k.commentId CROSS JOIN comments a ON a.replyToId=q.id AND ${AI_ANSWER} WHERE k.commentId=? AND k.identity=?`).bind(next, identity).first();
    if (!row) break;
    if (!history.length) { trackId = row.trackId; answerId = row.answerId; }
    history.unshift({ question: String(row.content).slice(0, 600), answer: withoutNote(row.answer).slice(0, 1700) });
    next = row.follows;
  }
  return history.length ? { history, trackId, answerId } : null;
}
