import { z } from 'zod';
import { canEditTrack, viewerLevel } from '../../shared/access';
import { toBatteries } from '../../shared/battery';
import { cleanKeyword, MAX_KEYWORD_LENGTH, MAX_KEYWORDS } from '../../shared/catalog';
import { SOCIAL_PLATFORMS } from '../../shared/options';
import { isKnownRank, isSpeakerRank, MAX_CATEGORIES, MAX_COMMENT_REWARD, MAX_SPEAKERS, MAX_UNLOCK, MAX_VIP_TRACKS, redoesTranscript, speakerNames, speakerText, speechDate, splitSpeakerRank,
  type BatchChange, type EditableTrack, type NewAudio, type StudioOptions, type StudioTrack, type TrackInput } from '../../shared/studio';
import { RANKS, requiredLevel } from '../../shared/ranks';
import { DAY, minutesLabel, taiwanDay } from '../../shared/time';
import { transcribeCostUsd } from '../../shared/transcripts';
import { requireConsent } from '../ai/models';
import type { Context } from '../core/api';
import type { Env } from '../core/env';
import { HttpError, isUniqueError, notFound } from '../core/http';
import { record } from '../core/ledger';
import { people } from '../core/members';
import { notify } from '../core/notify';
import { getSettings } from '../core/settings';
import { accessOf, coverUrls, fileKey, listTracks, parseJson, trackDetail, trackLabel } from '../core/tracks';
import { roleOf, type Viewer } from '../core/viewer';
import { logAdmin } from '../manage/log';
import { tablesWith } from '../manage/tables';
import { coverUrl, keepStatement, ownUpload, storedUrl, trashStatement } from './files';

// ── 欄位檢查 ────────────────────────────────────────────────────────────────

const text = (max: number, name: string) => z.string().trim().max(max, `${name}最多 ${max} 個字`);
const count = (max: number, name: string) => z.number(`請輸入${name}`).int(`${name}要是整數`).min(0, `${name}不能小於 0`).max(max, `${name}最多 ${max} 顆`);
const unique = (values: string[]) => [...new Set(values)];
/** 少了 https:// 的網址補上；其他協定（javascript: 之類）一律擋掉。 */
const webUrl = z.string().trim().max(2000, '網址太長').transform((value, context) => {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    if (/^https?:$/.test(url.protocol) && url.hostname.includes('.')) return url.href;
  } catch { /* 不是網址，下面會擋 */ }
  context.addIssue({ code: 'custom', message: `網址不正確：${value.slice(0, 40)}` });
  return z.NEVER;
});
const linkList = z.array(z.object({ name: text(80, '連結名稱'), url: webUrl })).max(20, '每種連結最多 20 個');
const requiredRank = z.string().refine(isKnownRank, '請選擇瀏覽權限');

export const trackInput = z.object({
  title: text(200, '標題').min(1, '請填寫標題'),
  speakers: z.array(text(60, '講師姓名')).transform(speakerNames).pipe(z.array(z.string()).min(1, '請填寫講師').max(MAX_SPEAKERS, `講師最多 ${MAX_SPEAKERS} 位`)),
  speakerRank: z.string().refine(isSpeakerRank, '請選擇講師獎銜'),
  cover: z.string().max(2000),
  categories: z.array(text(40, '分類')).transform(unique).pipe(z.array(z.string()).max(MAX_CATEGORIES, `分類最多 ${MAX_CATEGORIES} 個`)),
  keywords: z.array(z.string().transform(cleanKeyword)).max(100).transform(values => unique(values.filter(Boolean))),
  series: text(80, '系列名稱'), seriesOrder: text(20, '集數'),
  speechDate: z.string().transform(speechDate),
  description: text(20_000, '說明'),
  requiredRank, unlockCost: count(MAX_UNLOCK, '解鎖電池'), commentReward: count(MAX_COMMENT_REWARD, '心得獎勵'),
  guestVisible: z.boolean(), isHidden: z.boolean(), hiddenShare: z.boolean(),
  isVip: z.boolean(),
  videos: linkList, slides: linkList, files: linkList,
  socials: z.array(z.object({ platform: z.enum(SOCIAL_PLATFORMS), name: text(80, '連結名稱'), url: webUrl })).max(20, '社群連結最多 20 個')
});
export const newAudio = z.object({ uploadId: z.uuid(), duration: z.number().min(0).max(DAY / 1000) });
export const batchChange = z.object({
  categories: trackInput.shape.categories, requiredRank, unlockCost: trackInput.shape.unlockCost, commentReward: trackInput.shape.commentReward,
  guestVisible: z.boolean(), isHidden: z.boolean(), hiddenShare: z.boolean()
}).partial();

// ── 讀取 ────────────────────────────────────────────────────────────────────

export async function studioTracks(env: Env, viewer: Viewer): Promise<StudioTrack[]> {
  const [tracks, { results }] = await Promise.all([
    listTracks(env, viewer, viewer.id),
    env.DB.prepare('SELECT t.id,t.uploaderId,t.vipExpiresAt,t.hiddenShareAllowed,i.status FROM tracks t LEFT JOIN transcript_index i ON i.trackId=t.id').all()
  ]);
  const extra = new Map<string, any>(results.map((row: any) => [row.id, row]));
  const uploaders = await people(env, results.map((row: any) => row.uploaderId));
  return tracks.filter(track => track.canEdit).map(track => {
    const row = extra.get(track.id) || {};
    return { ...track, uploader: uploaders.get(row.uploaderId) || null, transcript: row.status || '', vipExpiresAt: Number(row.vipExpiresAt) || 0, hiddenShare: Boolean(row.hiddenShareAllowed) };
  });
}

export async function studioOptions(env: Env, viewer: Viewer): Promise<StudioOptions> {
  const [{ results: users }, settings, vip] = await Promise.all([
    env.DB.prepare('SELECT id,role,isAdminUser FROM users WHERE COALESCE(isBlocked,0)=0').all(),
    getSettings(env),
    vipCount(env, viewer.id)
  ]);
  const profiles = await people(env, users.map((user: any) => user.id));
  const levels = users.map((user: any) => viewerLevel({ id: user.id, role: roleOf(user), rank: profiles.get(user.id)?.rank || '無', canUpload: false }));
  return {
    audience: RANKS.map((_, level) => levels.filter((value: number) => value >= level).length),
    vipCost: toBatteries(settings.vip_upload_cost_units), vipLeft: viewer.role === 'owner' ? null : Math.max(0, MAX_VIP_TRACKS - vip)
  };
}
const vipCount = async (env: Env, userId: string) => Number(await env.DB.prepare('SELECT COUNT(*) AS n FROM tracks WHERE uploaderId=? AND isPrivateVip=1').bind(userId).first('n'));

/** 讀出可以編輯的錄音；別人的錄音回「找不到」，不透露它存在。 */
async function ownTrack(env: Env, viewer: Viewer, id: string) {
  const row = await env.DB.prepare('SELECT * FROM tracks WHERE id=?').bind(id).first();
  if (!row || !canEditTrack(viewer, accessOf(row))) throw notFound('這場錄音');
  return row;
}

const vipPaid = async (env: Env, id: string) => Boolean(await env.STARRY_ID_DB.prepare("SELECT 1 AS ok FROM battery_transactions WHERE type='vip_upload_cost' AND (trackId=?1 OR sourceId=?1) LIMIT 1").bind(id).first());

const transcriptStatus = async (env: Env, id: string) => String(await env.DB.prepare('SELECT status FROM transcript_index WHERE trackId=?').bind(id).first('status') || '');

export async function editableTrack(context: Pick<Context, 'env' | 'request' | 'viewer' | 'reader'> & { viewer: Viewer }, id: string): Promise<EditableTrack> {
  const { env, viewer } = context;
  const row = await ownTrack(env, viewer, id);
  const [track, paid, transcript] = await Promise.all([trackDetail(context, id), row.isPrivateVip ? true : vipPaid(env, id), transcriptStatus(env, id)]);
  const { title, cover, categories, keywords, series, seriesOrder, description, unlockCost, commentReward, guestVisible, isHidden, isVip, videos, slides, files, socials } = track;
  const { rank, gar } = splitSpeakerRank(track.speakerRank || '無');
  const speakerRank = gar ? `GAR${rank}` : rank;
  return {
    id, duration: track.duration, vipPaid: paid, redoTranscript: redoesTranscript(transcript),
    input: {
      title, speakers: speakerNames(track.speakers), speakerRank: isSpeakerRank(speakerRank) ? speakerRank : '無', cover, categories, keywords, series, seriesOrder,
      speechDate: speechDate(row.speechDate), description, requiredRank: RANKS[requiredLevel(row.requiredRank)], unlockCost, commentReward,
      guestVisible, isHidden, hiddenShare: Boolean(row.hiddenShareAllowed), isVip, videos, slides, files, socials
    }
  };
}

// ── 儲存 ────────────────────────────────────────────────────────────────────

async function readyAudio(env: Env, viewer: Viewer, audio: NewAudio, trackId: string) {
  const upload = await ownUpload(env, viewer, audio.uploadId);
  if (!upload.doneAt || upload.trackId && upload.trackId !== trackId) throw new HttpError(409, '錄音檔還沒有傳完，請稍候再儲存', 'UPLOAD_NOT_READY');
  return upload.fileKey as string;
}

/** 第一次設為私密錄音才扣電池；取消後再設定不會重複扣。先扣款再存檔，重試時帳本會認出是同一筆。 */
async function chargeVip(env: Env, viewer: Viewer, id: string, title: string) {
  if (viewer.role !== 'owner' && await vipCount(env, viewer.id) >= MAX_VIP_TRACKS) throw new HttpError(409, `每人最多 ${MAX_VIP_TRACKS} 場私密錄音`, 'VIP_LIMIT');
  const units = (await getSettings(env)).vip_upload_cost_units;
  if (units <= 0 || await vipPaid(env, id)) return;
  const { status } = await record(env, { account: viewer.centralId, units: -units, type: 'vip_upload_cost', key: `vip-upload:${viewer.id}:${id.replace(/^t-/, '')}`, description: `設定私密錄音：${title}`, trackId: id, actor: viewer.id });
  if (status === 'insufficient') throw new HttpError(402, `設定私密錄音需要 ${toBatteries(units)} 顆電池，你的電池不夠`, 'INSUFFICIENT_BATTERY');
}

/** 送來的分類可能剛好被後台刪掉，只留還存在的。 */
async function existingCategories(env: Env, names: string[]): Promise<string[]> {
  const { results } = await env.DB.prepare('SELECT name FROM categories WHERE name IN (SELECT value FROM json_each(?))').bind(JSON.stringify(names)).all();
  return names.filter(name => results.some((row: any) => row.name === name));
}

type Columns = Record<string, unknown>;

async function columnsFor(env: Env, viewer: Viewer, input: TrackInput, before: any): Promise<Columns> {
  const now = Date.now();
  const oldKeywords = parseJson<string[]>(before?.keywords, []);
  if (input.keywords.length > Math.max(MAX_KEYWORDS, oldKeywords.length)) throw new HttpError(400, `每場錄音最多 ${MAX_KEYWORDS} 個關鍵字`);
  if (input.keywords.some(name => name.length > MAX_KEYWORD_LENGTH && !oldKeywords.includes(name))) throw new HttpError(400, `關鍵字最多 ${MAX_KEYWORD_LENGTH} 個字`);
  const oldMeta = parseJson<Record<string, unknown>>(before?.keywordMeta, {});
  const sameCover = before && input.cover === coverUrls(before.speakerAvatar).cover;
  return {
    title: input.title, speaker: speakerText(input.speakers), speakerRank: input.speakerRank,
    speakerAvatar: sameCover ? before.speakerAvatar : await coverUrl(env, input.cover),
    categories: JSON.stringify(await existingCategories(env, input.categories)),
    keywords: JSON.stringify(input.keywords),
    keywordMeta: JSON.stringify(Object.fromEntries(input.keywords.flatMap(name => oldKeywords.includes(name) ? oldMeta[name] ? [[name, oldMeta[name]]] : [] : [[name, { creatorId: viewer.id, createdAt: now }]]))),
    series: input.series, seriesOrder: input.seriesOrder, speechDate: input.speechDate.replaceAll('-', '/'), description: input.description,
    requiredRank: input.requiredRank, stickerUnlockCost: input.unlockCost, commentStickerReward: input.commentReward,
    guestVisible: input.guestVisible && !input.isHidden, authorizedOnlyVisible: input.isHidden, hiddenShareAllowed: input.isHidden && input.hiddenShare,
    isPrivateVip: input.isVip,
    // 公開和私密互相切換時，之前發出去的連結與期限一起作廢；私密連結的密碼和期限在錄音頁的「私密分享」設定
    ...(Boolean(before?.isPrivateVip) !== input.isVip ? { shareSlug: null, vipDurationDays: 0, vipExpiresAt: null } : {}),
    externalVideos: JSON.stringify(input.videos), externalPpts: JSON.stringify(input.slides), externalFiles: JSON.stringify(input.files), socialLinks: JSON.stringify(input.socials)
  };
}

const syncVisibility = (env: Env, ids: string[]) => env.DB.prepare(`INSERT INTO track_visibility_settings(trackId,authorizedOnlyVisible,hiddenShareAllowed,updatedAt)
  SELECT id,COALESCE(authorizedOnlyVisible,0),hiddenShareAllowed,? FROM tracks WHERE id IN (SELECT value FROM json_each(?))
  ON CONFLICT(trackId) DO UPDATE SET authorizedOnlyVisible=excluded.authorizedOnlyVisible,hiddenShareAllowed=excluded.hiddenShareAllowed,updatedAt=excluded.updatedAt`).bind(Date.now(), JSON.stringify(ids));

const relatedStatements = (env: Env, id: string, input: TrackInput, audio: NewAudio | undefined, key: string) => [
  env.DB.prepare('DELETE FROM track_speakers WHERE trackId=?').bind(id),
  env.DB.prepare('INSERT INTO track_speakers(trackId,speakerName,position) SELECT ?,value,key FROM json_each(?)').bind(id, JSON.stringify(input.speakers)),
  env.DB.prepare('INSERT OR IGNORE INTO keyword_catalog(name,createdAt) SELECT value,? FROM json_each(?)').bind(Date.now(), JSON.stringify(input.keywords)),
  syncVisibility(env, [id]),
  ...(audio ? [
    keepStatement(env, key),
    env.DB.prepare('UPDATE audio_uploads SET trackId=? WHERE id=?').bind(id, audio.uploadId)
  ] : [])
];
const audioColumns = (key: string, { duration }: NewAudio) => ({ audioUrl: storedUrl(key), durationSeconds: Math.round(duration), duration: duration ? minutesLabel(duration) : '' });

type Payment = { pay?: boolean; usd: number };
/** 轉錄逐字稿要付費，只有超級管理員能同意，而且不能超過確認視窗上的金額。讀不到長度就算不出最高金額，不能請他同意。 */
function paysTranscript(viewer: Viewer, { duration }: NewAudio, { pay, usd }: Payment): boolean {
  if (viewer.role !== 'owner' || !pay || duration <= 0) return false;
  if (transcribeCostUsd(duration) > usd) throw new HttpError(409, '費用和剛才看到的不一樣，請重新確認一次', 'PRICE_CHANGED');
  return true;
}

/** 別人上傳的錄音，請超級管理員決定要不要付費轉錄。 */
async function askOwners(env: Env, viewer: Viewer, id: string, title: string) {
  const { results } = await env.DB.prepare("SELECT id FROM users WHERE role='超級管理員' AND COALESCE(isBlocked,0)=0").all();
  await notify(env, ...results.map((owner: any) => ({
    userId: owner.id, type: 'transcript_waiting', title: '有新錄音等你決定要不要轉錄逐字稿', message: `${viewer.name}上傳了「${title}」`, link: '/manage/transcripts', sourceId: `transcript-waiting:${id}:${owner.id}`
  })));
}

/**
 * 編號由瀏覽器這次填表的代碼決定：連按兩次、斷線重送都是同一筆。
 * 沒有同意付費的錄音先不轉錄，留在逐字稿後台等超級管理員決定。
 */
export async function createTrack(env: Env, viewer: Viewer, operationId: string, input: TrackInput, audio: NewAudio, payment: Payment = { usd: 0 }): Promise<{ id: string }> {
  const id = `t-${operationId}`;
  const existing = async () => (await env.DB.prepare('SELECT uploaderId FROM tracks WHERE id=?').bind(id).first('uploaderId')) === viewer.id;
  if (await existing()) return { id };
  const transcribe = paysTranscript(viewer, audio, payment);
  const now = Date.now();
  const key = await readyAudio(env, viewer, audio, id);
  const columns: Columns = {
    id, ...await columnsFor(env, viewer, input, null), ...audioColumns(key, audio),
    uploaderId: viewer.id, uploaderEmail: viewer.email, createdAt: now, uploadDate: taiwanDay(), playCount: 0
  };
  if (input.isVip) await chargeVip(env, viewer, id, input.title);
  const names = Object.keys(columns);
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO tracks(${names.join(',')}) VALUES(${names.map(() => '?').join(',')})`).bind(...Object.values(columns)),
      env.DB.prepare('INSERT OR IGNORE INTO transcript_index(trackId,status,durationSeconds,createdAt,updatedAt) VALUES(?,?,?,?,?)').bind(id, transcribe ? 'pending' : 'waiting', audio.duration, now, now),
      ...relatedStatements(env, id, input, audio, key)
    ]);
  } catch (error) {
    if (!isUniqueError(error) || !await existing()) throw error;
    return { id };
  }
  if (viewer.role !== 'owner') await askOwners(env, viewer, id, input.title);
  if (transcribe) await logAdmin(env, viewer, '付費轉錄逐字稿', input.title, `同意最高 US$${payment.usd.toFixed(2)}`);
  return { id };
}

/**
 * 換掉已經有逐字稿的錄音，舊的稿子對不上，要再付一次轉錄的費用。
 * 只有超級管理員看過金額並同意才會排進去；其他上傳者換檔時，等管理員在逐字稿後台決定要不要重做。
 */
export async function updateTrack(env: Env, viewer: Viewer, id: string, input: TrackInput, audio?: NewAudio, payment: Payment = { usd: 0 }): Promise<{ id: string }> {
  const before = await ownTrack(env, viewer, id);
  const redo = audio && redoesTranscript(await transcriptStatus(env, id));
  if (redo && viewer.role === 'owner' && audio.duration > 0) requireConsent(payment);
  const queue = redo && paysTranscript(viewer, audio, payment);
  const key = audio ? await readyAudio(env, viewer, audio, id) : '';
  const columns: Columns = { ...await columnsFor(env, viewer, input, before), ...(audio ? audioColumns(key, audio) : {}) };
  if (input.isVip && !before.isPrivateVip) await chargeVip(env, viewer, id, input.title);
  const oldKey = fileKey(before.audioUrl);
  await env.DB.batch([
    env.DB.prepare(`UPDATE tracks SET ${Object.keys(columns).map(name => `${name}=?`).join(',')} WHERE id=?`).bind(...Object.values(columns), id),
    ...(audio && oldKey && oldKey !== key ? [trashStatement(env, oldKey)] : []),
    ...(redo ? [env.DB.prepare('UPDATE transcript_index SET status=?,error=?,r2Key=NULL,durationSeconds=?,updatedAt=? WHERE trackId=?')
      .bind(...(queue ? ['pending', null] : ['waiting', '換過錄音檔']), audio.duration, Date.now(), id)] : []),
    ...(input.isVip ? [] : [env.DB.prepare('DELETE FROM vip_share_access WHERE trackId=?').bind(id)]),
    ...relatedStatements(env, id, input, audio, key)
  ]);
  if (queue) await logAdmin(env, viewer, '付費轉錄逐字稿', input.title, `換過錄音檔，同意最高 US$${payment.usd.toFixed(2)}`);
  return { id };
}

/** 一次改多場；其中有一場不能改就整批不做。 */
export async function batchUpdate(env: Env, viewer: Viewer, ids: string[], change: BatchChange): Promise<string[]> {
  const list = JSON.stringify(ids);
  const { results: rows } = await env.DB.prepare('SELECT * FROM tracks WHERE id IN (SELECT value FROM json_each(?))').bind(list).all();
  if (rows.length !== new Set(ids).size || rows.some((row: any) => !canEditTrack(viewer, accessOf(row)))) throw notFound('其中一場錄音，請重新整理');
  const columns: Columns = {
    ...(change.categories && { categories: JSON.stringify(await existingCategories(env, change.categories)) }),
    ...(change.requiredRank && { requiredRank: change.requiredRank }),
    ...(change.unlockCost !== undefined && { stickerUnlockCost: change.unlockCost }),
    ...(change.commentReward !== undefined && { commentStickerReward: change.commentReward }),
    ...(change.guestVisible !== undefined && { guestVisible: change.guestVisible }),
    ...(change.isHidden !== undefined && { authorizedOnlyVisible: change.isHidden }),
    ...(change.hiddenShare !== undefined && { hiddenShareAllowed: change.hiddenShare })
  };
  if (!Object.keys(columns).length) throw new HttpError(400, '請選擇要修改的項目');
  await env.DB.batch([
    env.DB.prepare(`UPDATE tracks SET ${Object.keys(columns).map(name => `${name}=?`).join(',')} WHERE id IN (SELECT value FROM json_each(?))`).bind(...Object.values(columns), list),
    // 隱藏的錄音不會出現在訪客首頁；沒有隱藏就沒有「隱藏但可分享」
    env.DB.prepare(`UPDATE tracks SET guestVisible=CASE WHEN authorizedOnlyVisible=1 THEN 0 ELSE guestVisible END,hiddenShareAllowed=CASE WHEN authorizedOnlyVisible=1 THEN hiddenShareAllowed ELSE 0 END
      WHERE id IN (SELECT value FROM json_each(?))`).bind(list),
    syncVisibility(env, ids)
  ]);
  return rows.map(trackLabel);
}

export async function deleteTrack(env: Env, viewer: Viewer, id: string): Promise<string> {
  const row = await ownTrack(env, viewer, id);
  const [byTrack, byComment] = await Promise.all([tablesWith(env, 'trackId'), tablesWith(env, 'commentId')]);
  const key = fileKey(row.audioUrl);
  await env.DB.batch([
    ...byComment.map(table => env.DB.prepare(`DELETE FROM "${table}" WHERE commentId IN (SELECT id FROM comments WHERE trackId=?)`).bind(id)),
    ...byTrack.map(table => env.DB.prepare(`DELETE FROM "${table}" WHERE trackId=?`).bind(id)),
    // 網址後面接 ? 或 # 的也算；用範圍比對才用得到索引（@ 是 ? 的下一個字，$ 是 # 的下一個字）
    env.DB.prepare("UPDATE member_notifications SET link=NULL WHERE link=?1 OR (link>=?1||'?' AND link<?1||'@') OR (link>=?1||'#' AND link<?1||'$')").bind(`/track/${encodeURIComponent(id)}`),
    env.DB.prepare('DELETE FROM tracks WHERE id=?').bind(id),
    ...(key ? [trashStatement(env, key)] : [])
  ]);
  return trackLabel(row);
}
