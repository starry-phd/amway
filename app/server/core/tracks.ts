import { canEditTrack, isListed, isOwner, ownsTrack, trackAccess, type AccessTrack, type TrackAccess } from '../../shared/access';
import { speechDate } from '../../shared/studio';
import { normalizeDate } from '../../shared/time';
import type { LinkItem, SocialLink, Track, TrackDetail } from '../../shared/types';
import type { Env } from './env';
import type { Context } from './api';
import { sign, verify } from './config';
import { HttpError, notFound } from './http';
import { people } from './members';
import type { Viewer } from './viewer';

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  try { return (JSON.parse(value) as T) ?? fallback; } catch { return fallback; }
}

const strings = (value: unknown) => parseJson<unknown[]>(value, []).map(item => String(item ?? '').trim()).filter(Boolean);
const links = (value: unknown) => parseJson<LinkItem[]>(value, []).filter(item => item?.url && item.name !== '__ECHOSTARS_V185_META__').map(({ name, url }) => ({ name: String(name || ''), url: String(url) }));

/** 資料庫裡的封面是舊網址，換成 /media/cover/<檔名>；外部圖片原樣保留。 */
export function coverUrls(raw: unknown): { cover: string; thumb: string } {
  const value = String(raw || '');
  const at = value.indexOf('/api/r2/file/');
  let key = at >= 0 ? value.slice(at + 13).split(/[?#]/)[0] : value.startsWith('/media/cover/') ? `cover%2F${value.slice(13)}` : '';
  try { key = decodeURIComponent(key); } catch { key = ''; }
  if (!key.startsWith('cover/')) return /^https:\/\//.test(value) ? { cover: value, thumb: value } : { cover: '', thumb: '' };
  const name = encodeURIComponent(key.slice(6));
  return { cover: `/media/cover/${name}`, thumb: `/media/thumb/${name}` };
}

export function fileKey(raw: unknown): string {
  const value = String(raw || '');
  const at = value.indexOf('/api/r2/file/');
  if (at < 0) return '';
  try { return decodeURIComponent(value.slice(at + 13).split(/[?#]/)[0]); } catch { return ''; }
}

export const accessOf = (row: any): AccessTrack => ({
  requiredRank: String(row.requiredRank || '無'), isVip: Boolean(row.isPrivateVip), isHidden: Boolean(row.authorizedOnlyVisible),
  unlockCost: Math.max(0, Number(row.stickerUnlockCost) || 0), uploaderId: String(row.uploaderId || '')
});

const SELECT = `SELECT t.*,
  (SELECT json_group_array(speakerName) FROM (SELECT speakerName FROM track_speakers WHERE trackId=t.id ORDER BY position)) AS speakersJson,
  (SELECT COUNT(*) FROM track_likes WHERE trackId=t.id) AS likeCount,
  (SELECT COUNT(*) FROM track_ratings WHERE trackId=t.id) AS scoreCount,
  (SELECT AVG(score) FROM track_ratings WHERE trackId=t.id) AS scoreAverage,
  (SELECT COUNT(*) FROM comments WHERE trackId=t.id AND COALESCE(authorBadge,'') NOT IN ('AI_SPEAKER','AI_QUESTION')) AS commentTotal,
  EXISTS(SELECT 1 FROM transcript_index WHERE trackId=t.id AND COALESCE(r2Key,'')<>'') AS transcribed,
  EXISTS(SELECT 1 FROM track_likes WHERE trackId=t.id AND actor=?1) AS likedByMe,
  EXISTS(SELECT 1 FROM track_favorites WHERE trackId=t.id AND userId=?1) AS favoritedByMe,
  EXISTS(SELECT 1 FROM sticker_unlocks WHERE trackId=t.id AND userId=?1) AS unlocked,
  (SELECT score FROM track_ratings WHERE trackId=t.id AND actor=?1) AS myScore,
  l.position AS listenPosition,l.progress AS listenProgress,l.completedAt AS listenCompletedAt,l.lastAt AS listenLastAt
  FROM tracks t LEFT JOIN listens l ON l.trackId=t.id AND l.listener=?1`;

export type TrackProof = { vip?: boolean; shared?: boolean };

export function toTrack(row: any, viewer: Viewer | null, proof: TrackProof = {}): Track {
  const access = accessOf(row);
  const speakers = strings(row.speakersJson);
  return {
    id: row.id, title: String(row.title || '').trim(), speakers: speakers.length ? speakers : [String(row.speaker || '').trim()].filter(Boolean),
    speakerRank: row.speakerRank && row.speakerRank !== '無' ? row.speakerRank : '',
    ...coverUrls(row.speakerAvatar),
    categories: strings(row.categories), keywords: strings(row.keywords), series: String(row.series || '').trim(), seriesOrder: String(row.seriesOrder || '').trim(),
    speechDate: speechDate(row.speechDate), uploadDate: normalizeDate(row.createdAt) || normalizeDate(row.uploadDate), duration: Number(row.durationSeconds) || 0,
    requiredRank: access.requiredRank, isVip: access.isVip, isHidden: access.isHidden, guestVisible: Boolean(row.guestVisible),
    unlockCost: access.unlockCost, commentReward: Math.max(0, Number(row.commentStickerReward) || 0),
    access: trackAccess(access, viewer, { ...proof, unlocked: Boolean(row.unlocked) }), canEdit: canEditTrack(viewer, access),
    rating: Math.round((row.scoreAverage || 0) * 10) / 10, ratingCount: row.scoreCount, myRating: row.myScore || 0,
    likes: row.likeCount, liked: Boolean(row.likedByMe), favorited: Boolean(row.favoritedByMe), comments: row.commentTotal, plays: Number(row.playCount) || 0, hasTranscript: Boolean(row.transcribed),
    listen: row.listenLastAt ? { position: row.listenPosition, progress: Math.round(row.listenProgress), completed: Boolean(row.listenCompletedAt), lastAt: row.listenLastAt } : null
  };
}

/** 看得到的錄音，新的在前。給 speaker 就只讀那位講師的。 */
export async function listTracks(env: Env, viewer: Viewer | null, actor: string, speaker = ''): Promise<Track[]> {
  const { results } = await (speaker
    ? env.DB.prepare(`${SELECT} WHERE t.id IN (SELECT trackId FROM track_speakers WHERE speakerName=?2) ORDER BY t.createdAt DESC,t.id DESC`).bind(actor, speaker)
    : env.DB.prepare(`${SELECT} ORDER BY t.createdAt DESC,t.id DESC`).bind(actor)).all();
  return results.filter((row: any) => isListed(accessOf(row), viewer)).map((row: any) => toTrack(row, viewer));
}

export type Reader = Pick<Context, 'env' | 'request' | 'viewer' | 'reader'>;
export type OpenTrack = { row: any; proof: TrackProof; access: TrackAccess };

/**
 * 通行證：從分享連結進來的人，伺服器給他一張這場錄音專用的通行證，之後的請求放在 X-Echo-Grant。
 * 內容由目前的分享碼與密碼算出來，所以重設密碼後舊的通行證立刻失效。
 */
async function grantMessage(env: Env, row: any, kind: 'share' | 'vip') {
  if (kind === 'share') return `share:${row.id}:${row.shareSlug || ''}`;
  const password = await env.DB.prepare('SELECT password FROM vip_share_access WHERE trackId=?').bind(row.id).first('password');
  return password && !(row.vipExpiresAt && Date.now() > Number(row.vipExpiresAt)) ? `vip:${row.id}:${row.shareSlug || ''}:${password}` : '';
}

export async function issueGrant(env: Env, row: any): Promise<string> {
  const kind = row.isPrivateVip ? 'vip' : 'share';
  const message = await grantMessage(env, row, kind);
  return message ? `${kind}.${await sign(env, message)}` : '';
}

async function proofFrom({ env, request }: Reader, row: any): Promise<TrackProof> {
  const [kind, signature] = (request.headers.get('X-Echo-Grant') || '').split('.');
  if (kind !== 'share' && kind !== 'vip' || !signature) return {};
  const message = await grantMessage(env, row, kind);
  return message && await verify(env, message, signature) ? { shared: true, vip: kind === 'vip' } : {};
}

/** 讀一場錄音並算出目前這個人的權限。看不到的（隱藏或不存在）一律回「找不到」，不透露它存在。 */
export async function openTrack(context: Reader, id: string): Promise<OpenTrack> {
  const row = await context.env.DB.prepare(`${SELECT} WHERE t.id=?2`).bind(await context.reader(), id).first();
  if (!row) throw notFound('這場錄音');
  const proof = await proofFrom(context, row);
  if (!isListed(accessOf(row), context.viewer) && !(proof.shared && row.hiddenShareAllowed)) throw notFound('這場錄音');
  return { row, proof, access: trackAccess(accessOf(row), context.viewer, { ...proof, unlocked: Boolean(row.unlocked) }) };
}

const REASONS: Record<Exclude<TrackAccess, 'play'>, [number, string]> = {
  login: [401, '請先登入會員'], rank: [403, '目前的獎銜還不能聽這場錄音'], battery: [402, '請先用電池解鎖這場錄音'], vip: [403, '這是私密錄音，請使用分享連結開啟']
};

/** 只有聽得到這場錄音的人才能繼續（播放、評分、留言、逐字稿都用這個）。 */
export async function openPlayable(context: Reader, id: string): Promise<OpenTrack> {
  const track = await openTrack(context, id);
  if (track.access !== 'play') throw new HttpError(REASONS[track.access][0], REASONS[track.access][1], `ACCESS_${track.access.toUpperCase()}`);
  return track;
}

/** 這場的關鍵字，和其中這個人可以刪掉的。 */
export function keywordsOf(row: any, viewer: Viewer | null): Pick<TrackDetail, 'keywords' | 'myKeywords'> {
  const keywords = strings(row.keywords), meta = parseJson<Record<string, { creatorId?: string }>>(row.keywordMeta, {});
  const all = isOwner(viewer) || ownsTrack(viewer, accessOf(row));
  return { keywords, myKeywords: all ? keywords : viewer ? keywords.filter(name => meta[name]?.creatorId === viewer.id) : [] };
}

export async function trackDetail(context: Reader, id: string): Promise<TrackDetail> {
  const { row, proof } = await openTrack(context, id);
  const uploaders = await people(context.env, [row.uploaderId]);
  return {
    ...toTrack(row, context.viewer, proof), ...keywordsOf(row, context.viewer), description: String(row.description || ''), videos: links(row.externalVideos), slides: links(row.externalPpts), files: links(row.externalFiles),
    socials: parseJson<SocialLink[]>(row.socialLinks, []), uploader: uploaders.get(row.uploaderId) || null
  };
}

export const trackLabel = (row: any) => `${row.speaker || ''}${row.speakerRank && row.speakerRank !== '無' ? row.speakerRank : ''}－${row.title}`;
