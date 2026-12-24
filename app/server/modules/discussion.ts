import { z } from 'zod';
import { isListed, isStaff } from '../../shared/access';
import { toBatteries } from '../../shared/battery';
import { COMMENT_MAX, GUEST_NAME_MAX, type Comment, type CommentSaved, type Newcomer, type NewTrack, type NoticeItem, type NoticeKind, type NotificationFeed } from '../../shared/discussion';
import { DAY, normalizeDate } from '../../shared/time';
import type { Person } from '../../shared/types';
import { withoutNote } from '../ai/rules';
import { route, type Context, type Module } from '../core/api';
import type { Env } from '../core/env';
import { rateLimit } from '../core/guest';
import { HttpError, forbidden } from '../core/http';
import { reward } from '../core/ledger';
import { people } from '../core/members';
import { noticeStatement, notify, type Notice } from '../core/notify';
import { getSettings } from '../core/settings';
import { accessOf, coverUrls, openPlayable, openTrack, trackLabel } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { reserveCommentReward, reverseCommentReward, settleCommentRewards, waitingUnits } from '../rewards/comments';

/** 問 AI 的問題和回答也存成留言，用 authorBadge 分辨；它們有自己的留言板（ai/questions.ts），不混在心得裡。 */
const AI_BADGE = 'AI_SPEAKER', QUESTION_BADGE = 'AI_QUESTION';
const isAi = (row: any) => row.id.startsWith('qa-') && row.authorBadge === AI_BADGE;
const isQa = (row: any) => isAi(row) || row.authorBadge === QUESTION_BADGE;

const commentLink = (trackId: string, commentId: string) => `/track/${encodeURIComponent(trackId)}#c-${encodeURIComponent(commentId)}`;
/** AI 的回答在講師頁的留言板。 */
const answerLink = (speaker: string, commentId: string) => `/speaker/${encodeURIComponent(speaker)}#c-${encodeURIComponent(commentId)}`;
const excerpt = (text: string) => { const line = text.replace(/\s+/g, ' ').trim(); return line.length > 80 ? `${line.slice(0, 80)}…` : line; };
const flat = (text: string) => text.replaceAll('＠', '@').toLowerCase();

// ── 讀取 ────────────────────────────────────────────────────────────────────

/** 舊版的回覆會自動在開頭加「@對方」，新版改用縮排呈現，不重複顯示。 */
function cleanContent(row: any) {
  const text = String(row.content || '');
  if (isAi(row)) return withoutNote(text); // 免責聲明由畫面統一標示，不必每則重複
  const mention = row.replyToId && row.replyToAuthor ? `@${String(row.replyToAuthor).trim()}` : '';
  return mention && flat(text).startsWith(flat(mention)) && /^\s/.test(text.slice(mention.length)) ? text.slice(mention.length).trim() : text;
}

type Reader = Pick<Context, 'env' | 'viewer' | 'reader'>;
const owns = (row: any, viewer: Viewer | null, reader: string) => Boolean(reader) && (viewer ? row.authorId === viewer.id : !row.authorId && row.deviceId === reader);

/** 以前的問答和心得放在一起，有幾則被夥伴回覆過；那幾串連同問題留在心得區，回覆的人說了什麼才看得懂。 */
function withoutQa(rows: any[]) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const kept = new Set<string>();
  for (const row of rows) if (!isQa(row)) for (let up = row; up && !kept.has(up.id); up = byId.get(up.replyToId)) kept.add(up.id);
  return rows.filter(row => kept.has(row.id));
}

async function readComments({ env, viewer, reader }: Reader, track: any, onlyId = ''): Promise<Comment[]> {
  const me = await reader();
  const { results } = await env.DB.prepare(`SELECT c.*,(SELECT COUNT(*) FROM comment_likes WHERE commentId=c.id) AS likeCount,
      EXISTS(SELECT 1 FROM comment_likes WHERE commentId=c.id AND actor=?1) AS likedByMe
    FROM comments c WHERE c.trackId=?2 AND (?3='' OR c.id=?3) ORDER BY c.createdAt DESC,c.id`).bind(me, track.id, onlyId).all();
  const rows = withoutQa(results);
  const members = await people(env, rows.map((row: any) => row.authorId));
  return rows.map((row: any): Comment => {
    const mine = owns(row, viewer, me);
    const kind = isAi(row) ? 'ai' : row.authorId || row.authorEmail ? 'member' : 'guest';
    return {
      id: row.id, kind, content: cleanContent(row), createdAt: Number(row.createdAt) || 0, editedAt: row.editedAt ?? null, replyToId: row.replyToId || null,
      author: members.get(row.authorId) || {
        id: '', name: row.authorName || '訪客', avatar: kind === 'ai' ? coverUrls(row.authorAvatar).thumb : '', rank: kind === 'ai' && track.speakerRank ? track.speakerRank : '無'
      },
      likes: row.likeCount, liked: Boolean(row.likedByMe), mine, canDelete: mine || viewer?.role === 'owner' || isStaff(viewer) && !row.authorId
    };
  });
}

async function findComment(env: Env, id: string) {
  const row = await env.DB.prepare('SELECT * FROM comments WHERE id=?').bind(id).first();
  if (!row) throw new HttpError(404, '這則心得已經不在了', 'NOT_FOUND');
  return row;
}

// ── 新增 ────────────────────────────────────────────────────────────────────

/** 會員、訪客，或 AI 扮演的講師（avatar 用錄音的 speakerAvatar 原值）。asking 是問 AI 的問題：不是心得，沒有心得獎勵，也不會 @ 到人。 */
export type CommentAuthor = { viewer: Viewer; asking?: boolean } | { guestId: string; name: string; asking?: boolean } | { speaker: string; avatar: string };

/** 內容裡 @ 到哪些會員。名字長的先比對，「@王小明」才不會同時通知到「王小」。 */
async function mentioned(env: Env, content: string): Promise<string[]> {
  let text = flat(content);
  if (!text.includes('@')) return [];
  const { results } = await env.STARRY_ID_DB.prepare(`SELECT l.sourceUserId AS id,LOWER(TRIM(p.name)) AS name FROM legacy_links l JOIN profiles p ON p.userId=l.userId
    WHERE l.sourceApp='echostars' AND TRIM(p.name)<>'' AND INSTR(?,'@'||LOWER(TRIM(p.name)))>0 ORDER BY LENGTH(p.name) DESC`).bind(text).all();
  const hits: string[] = [];
  for (const name of new Set<string>(results.map((row: any) => row.name))) {
    if (!text.includes(`@${name}`)) continue;
    hits.push(...results.filter((row: any) => row.name === name).map((row: any) => row.id));
    text = text.replaceAll(`@${name}`, ' ');
  }
  return hits;
}

/**
 * 寫入一則留言：心得獎勵的保留、回覆與 @ 的通知都在同一個交易裡。回傳留言代碼。
 * 呼叫前要先用 openPlayable 確認他聽得到這場錄音；獎勵要另外呼叫 settleCommentRewards 才會發。
 */
export async function createComment(env: Env, track: any, author: CommentAuthor, content: string, replyToId?: string | null): Promise<string> {
  const parent = replyToId ? await env.DB.prepare('SELECT id,authorId,authorName FROM comments WHERE id=? AND trackId=?').bind(replyToId, track.id).first() : null;
  if (replyToId && !parent) throw new HttpError(409, '你要回覆的心得剛剛被刪除了', 'PARENT_GONE');
  const viewer = 'viewer' in author ? author.viewer : null;
  const ai = 'speaker' in author, asking = 'asking' in author && Boolean(author.asking);
  const id = `${ai ? 'qa' : 'c'}-${crypto.randomUUID()}`;
  const at = Date.now();
  const name = 'speaker' in author ? author.speaker : 'name' in author ? author.name : author.viewer.name;
  const statements = [env.DB.prepare(`INSERT INTO comments(id,trackId,authorId,authorName,authorAvatar,authorBadge,authorEmail,deviceId,content,createdAt,replyToId,replyToAuthor) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, track.id, viewer?.id ?? null, name, 'avatar' in author ? author.avatar : '', ai ? AI_BADGE : asking ? QUESTION_BADGE : '', viewer?.email ?? '', 'guestId' in author ? author.guestId : '', content, at, parent?.id ?? null, parent?.authorName ?? null)];
  if (viewer && !asking) statements.push(await reserveCommentReward(env, viewer, track, { id, at, parent }));

  const notice = { message: excerpt(withoutNote(content)), link: ai ? answerLink(name, id) : commentLink(track.id, id) };
  const notices: Notice[] = [];
  if (parent?.authorId && parent.authorId !== viewer?.id) {
    notices.push({ ...notice, userId: parent.authorId, type: 'comment_reply', title: ai ? `${name}（AI）回答了你的提問` : `${name} 回覆了你的心得`, sourceId: `reply:${id}` });
  }
  for (const userId of ai || asking ? [] : await mentioned(env, content)) {
    if (userId !== viewer?.id && userId !== parent?.authorId) notices.push({ ...notice, userId, type: 'comment_mention', title: `${name} 在心得裡提到你`, sourceId: `mention:${id}:${userId}` });
  }
  await env.DB.batch([...statements, ...notices.map(item => noticeStatement(env, item))]);
  return id;
}

const content = z.string().trim().min(1, '還沒寫內容').max(COMMENT_MAX, `最多 ${COMMENT_MAX} 個字`);
const draft = z.object({ content, replyToId: z.string().max(100).nullish(), name: z.string().trim().max(GUEST_NAME_MAX, `暱稱最多 ${GUEST_NAME_MAX} 個字`).optional() });

async function limitPosting({ env, viewer, request }: Pick<Context, 'env' | 'viewer' | 'request'>, actor: string) {
  await rateLimit(env, `comment:${actor}`, viewer ? 8 : 3, 60, '留言太快了，請休息一分鐘再送出');
  await rateLimit(env, `comment-day:${actor}`, viewer ? 200 : 20, 86400, '今天的留言次數已經用完，明天再來');
  // 訪客清掉 Cookie 就會變成新的人，所以同一個網路另外算一次
  if (!viewer) await rateLimit(env, `comment-net:${request.headers.get('CF-Connecting-IP') || 'local'}`, 40, 86400, '這個網路今天的訪客留言已達上限，登入後就能繼續留言');
}

async function guestName(env: Env, name = '') {
  if (!name) throw new HttpError(400, '請先取一個暱稱');
  if (await env.STARRY_ID_DB.prepare('SELECT 1 FROM profiles WHERE LOWER(TRIM(name))=LOWER(?)').bind(name).first()) throw new HttpError(409, '這是會員的名字。如果就是你，請先登入；不是的話請換一個暱稱');
  return name;
}

// ── 通知 ────────────────────────────────────────────────────────────────────

const KINDS: [RegExp, NoticeKind][] = [[/^comment_reply/, 'reply'], [/^comment_mention/, 'mention'], [/^comment_like/, 'like'], [/battery|sticker|grant|gift|lucky/, 'battery'], [/rank/, 'rank'], [/transcript|correction/, 'transcript']];

/** 通知是誰引起的：回覆與提及看那則留言的作者，按讚看來源代碼裡的會員。 */
const actorId = (row: any) => row.type === 'comment_like' ? String(row.sourceId || '').split(':')[1] || '' : row.authorId || '';

async function notificationFeed(env: Env, viewer: Viewer): Promise<NotificationFeed> {
  const [notices, tracks] = await env.DB.batch([
    env.DB.prepare(`SELECT n.*,c.authorId FROM member_notifications n LEFT JOIN comments c ON c.id=SUBSTR(n.link,INSTR(n.link,'#c-')+3) AND n.type IN ('comment_reply','comment_mention')
      WHERE n.userId=? ORDER BY n.createdAt DESC LIMIT 100`).bind(viewer.id),
    env.DB.prepare(`SELECT id,title,speaker,speakerAvatar,createdAt,requiredRank,isPrivateVip,authorizedOnlyVisible,stickerUnlockCost,uploaderId FROM tracks WHERE createdAt>? AND COALESCE(isPrivateVip,0)=0
      ORDER BY createdAt DESC LIMIT 100`).bind(Date.now() - 90 * DAY)
  ]);
  const [faces, pendingAudits] = await Promise.all([
    people(env, notices.results.map(actorId)),
    isStaff(viewer) ? env.STARRY_ID_DB.prepare(`SELECT COUNT(*) AS n FROM legacy_links l JOIN profiles p ON p.userId=l.userId JOIN users u ON u.id=l.userId AND u.status='active'
      LEFT JOIN app_memberships m ON m.userId=l.userId AND m.appId=l.sourceApp WHERE l.sourceApp='echostars' AND COALESCE(p.rankApproved,0)=0 AND COALESCE(m.status,'active')='active'`).first('n') : 0
  ]);
  return {
    items: notices.results.map((row: any): NoticeItem => ({
      id: row.id, kind: KINDS.find(([pattern]) => pattern.test(row.type))?.[1] || 'other', title: row.title, message: row.message, at: row.createdAt, unread: !row.readAt,
      link: row.link || '', person: faces.get(actorId(row)) || null
    })),
    tracks: tracks.results.filter((row: any) => isListed(accessOf(row), viewer)).slice(0, 30).map((row: any): NewTrack => ({ id: row.id, title: row.title, speakers: row.speaker, ...coverUrls(row.speakerAvatar), at: row.createdAt })),
    pendingAudits: Number(pendingAudits || 0)
  };
}

/** 最近加入、獎銜已通過審核的夥伴。要看過所有會員才排得出來，所以點開那個分頁才讀。 */
async function newcomers(env: Env): Promise<Newcomer[]> {
  const { results } = await env.STARRY_ID_DB.prepare(`SELECT l.sourceUserId AS id,p.registerDate FROM legacy_links l JOIN profiles p ON p.userId=l.userId JOIN users u ON u.id=l.userId
    WHERE l.sourceApp='echostars' AND p.rankApproved=1 AND u.status='active' ORDER BY p.registerDate DESC LIMIT 30`).all();
  const faces = await people(env, results.map((row: any) => row.id));
  return results.flatMap((row: any) => faces.has(row.id) ? [{ person: faces.get(row.id)!, joined: normalizeDate(row.registerDate) }] : []);
}

// ── API ─────────────────────────────────────────────────────────────────────

export const discussion: Module = {
  name: 'discussion',
  routes: [
    route('GET', '/api/tracks/:id/comments', 'public', {}, async context => {
      const { row } = await openTrack(context, context.params.id);
      return { comments: await readComments(context, row) };
    }),
    route('POST', '/api/tracks/:id/comments', 'public', { body: draft }, async (context): Promise<CommentSaved> => {
      const { env, viewer, body, params } = context;
      const { row } = await openPlayable(context, params.id);
      const actor = await context.actor();
      await limitPosting(context, actor);
      const author = viewer ? { viewer } : { guestId: actor, name: await guestName(env, body.name) };
      const id = await createComment(env, row, author, body.content, body.replyToId);
      const units = viewer ? await settleCommentRewards(env, viewer, row.id) : 0;
      const [comment] = await readComments({ env, viewer, reader: async () => actor }, row, id);
      return { comment, reward: toBatteries(units), waiting: viewer ? toBatteries(await waitingUnits(env, id)) : 0 };
    }),
    route('PUT', '/api/comments/:id', 'public', { body: z.object({ content }) }, async context => {
      const { env, viewer, params, body } = context;
      const row = await findComment(env, params.id);
      const me = await context.reader();
      if (!owns(row, viewer, me)) throw forbidden('只能修改自己的心得');
      await rateLimit(env, `comment-edit:${me}`, 20, 60);
      const editedAt = Date.now();
      // replyToAuthor 是舊版用來去掉開頭「@對方」的；這次存的已經是整理過的內容
      await env.DB.prepare('UPDATE comments SET content=?,editedAt=?,replyToAuthor=NULL WHERE id=?').bind(body.content, editedAt, row.id).run();
      return { content: body.content, editedAt };
    }),
    route('DELETE', '/api/comments/:id', 'public', {}, async context => {
      const { env, viewer, params } = context;
      const row = await findComment(env, params.id);
      const mine = owns(row, viewer, await context.reader());
      if (!mine && viewer?.role !== 'owner' && !(isStaff(viewer) && !row.authorId)) throw forbidden('只能刪除自己的心得');
      // 先收回電池再刪留言：中途失敗時重按一次就好，不會少收
      const units = mine && viewer ? await reverseCommentReward(env, viewer, row) : 0;
      // 刪問題就連 AI 的回答一起刪
      const answers = row.authorBadge === QUESTION_BADGE ? (await env.DB.prepare('SELECT id,trackId,authorName FROM comments WHERE replyToId=? AND authorBadge=?').bind(row.id, AI_BADGE).all()).results : [];
      await env.DB.batch([row, ...answers].reverse().flatMap((gone: any) => [
        // 底下的回覆往上接一層；刪的是最上層，回覆就各自成為一則心得
        env.DB.prepare('UPDATE comments SET replyToId=? WHERE replyToId=?').bind(row.replyToId ?? null, gone.id),
        env.DB.prepare('DELETE FROM comment_likes WHERE commentId=?').bind(gone.id),
        env.DB.prepare('DELETE FROM member_notifications WHERE link IN (?,?)').bind(commentLink(gone.trackId, gone.id), answerLink(gone.authorName, gone.id)),
        env.DB.prepare('DELETE FROM comments WHERE id=?').bind(gone.id)
      ]));
      return { returned: toBatteries(units) };
    }),
    route('PUT', '/api/comments/:id/like', 'public', { body: z.object({ on: z.boolean() }) }, async context => {
      const { env, viewer, params, body } = context;
      const row = await findComment(env, params.id);
      const actor = await context.actor();
      await rateLimit(env, `comment-like:${actor}`, 60, 60);
      if (body.on && owns(row, viewer, actor)) throw new HttpError(400, '不能幫自己的心得按讚');
      const { meta } = await (body.on ? env.DB.prepare('INSERT OR IGNORE INTO comment_likes(commentId,actor,createdAt) VALUES(?,?,?)').bind(row.id, actor, Date.now())
        : env.DB.prepare('DELETE FROM comment_likes WHERE commentId=? AND actor=?').bind(row.id, actor)).run();
      const likes = Number(await env.DB.prepare('SELECT COUNT(*) AS n FROM comment_likes WHERE commentId=?').bind(row.id).first('n'));
      if (!viewer || !body.on || !meta.changes) return { likes, reward: 0 };
      if (row.authorId) await notify(env, { userId: row.authorId, type: 'comment_like', title: `${viewer.name} 喜歡你的心得`, message: excerpt(cleanContent(row)), link: commentLink(row.trackId, row.id), sourceId: `comment-like:${viewer.id}:${row.id}` });
      const track = await openTrack(context, row.trackId).catch(() => null);
      const given = track?.access === 'play' ? await reward(env, viewer, {
        units: (await getSettings(env)).like_reward_units, type: 'comment_like_reward', key: `comment-like:${viewer.id}:${row.id}`, description: '按讚他人心得',
        sourceId: row.id, commentId: row.id, trackId: row.trackId, actor: viewer.centralId, label: trackLabel(track.row)
      }) : null;
      return { likes, reward: given?.status === 'applied' ? toBatteries(given.units) : 0 };
    }),
    /** 輸入 @ 時可以選的會員。 */
    route('GET', '/api/mentions', 'member', {}, async ({ env, viewer }) => {
      const { results } = await env.DB.prepare('SELECT id FROM users WHERE COALESCE(isBlocked,0)=0 AND id<>? ORDER BY lastActive DESC LIMIT 500').bind(viewer.id).all();
      return { people: [...(await people(env, results.map((row: any) => row.id))).values()] satisfies Person[] };
    }),
    route('GET', '/api/notifications', 'member', {}, ({ env, viewer }) => notificationFeed(env, viewer)),
    route('GET', '/api/notifications/newcomers', 'member', {}, async ({ env }) => ({ newcomers: await newcomers(env) })),
    route('POST', '/api/notifications/read', 'member', { body: z.object({ id: z.string().max(100).optional() }) }, async ({ env, viewer, body }) => {
      await env.DB.prepare("UPDATE member_notifications SET readAt=?1 WHERE userId=?2 AND readAt IS NULL AND (?3='' OR id=?3)").bind(Date.now(), viewer.id, body.id || '').run();
    })
  ]
};
