/**
 * 貼上連結時，直接用擁有者 Google 雲端硬碟裡已經有的那個檔案，不必再向 TikHub 付費。
 *
 * 檔案有兩種來源，都記在 downloadstarry_sync_files：
 *   自動同步存的，sourceId 是同步帳號；
 *   貼連結付費抓過的，sourceId 是「paste-使用者」。付費當下先記一筆，再由排程（sync.js 的 savePastes）存進硬碟。
 *
 * 網頁與其他 App 只拿到 /backup/來源/影片 這種網址；檔案編號與授權由 Worker 換上，只送進容器（server/drive_copy.py）。
 */
import {forgetBackup, TRIES} from './backup.js';
import {withDb} from './db.js';
import {describeFile} from './drive.js';
import {HttpError, sha256} from './http.js';
import {requireOwner} from './session.js';

const COPY = /^https:\/\/[^/]+\/backup\/([\w-]{1,80})\/([\w-]{1,80})$/;
const ownerOf = member => `paste-${member.id}`;
const titleOf = draft => draft.guessed_title || draft.title || '';

/** 認出同一支影片用的三樣資料：原發布時間、帳號、從說明判斷的標題（網頁版讀不到創作者填的標題）。 */
export const identity = info => ({publishedAt: info.published_at || '', channel: info.channel || '', title: titleOf(info.youtube || {})});
const keyOf = async ({publishedAt, channel, title}) => (await sha256([publishedAt, channel, title].join('|'))).slice(0, 40);

/** 同一秒發布的不只一支時，再比對標題。rows 都要有 draft。 */
const same = (rows, title) => rows.length > 1 ? rows.find(({draft}) => titleOf(JSON.parse(draft || '{}')) === title) : rows[0];

const syncedFiles = (db, member, {publishedAt, channel}) => db.prepare(`
  SELECT v.videoId, v.sourceId, f.fileId, f.coverId, COALESCE(f.draft, '{}') AS draft FROM downloadstarry_sync_sources s
  JOIN downloadstarry_sync_videos v ON v.sourceId = s.id AND v.publishedAt = ?
  LEFT JOIN downloadstarry_sync_files f ON f.sourceId = s.id AND f.videoId = v.videoId
  WHERE s.userId = ? AND s.name = ?
`).bind(Date.parse(publishedAt) / 1000 || 0, member.id, channel);

/** 硬碟裡的同一支影片，內容和 /api/info 相同；沒有就沒有回傳值。 */
export async function findCopy(env, member, video, origin) {
  if (!video.publishedAt || !video.title) return;
  const [pasted, synced] = await withDb(env, async db => db.batch([
    db.prepare("SELECT * FROM downloadstarry_sync_files WHERE sourceId = ? AND videoId = ? AND fileId != ''").bind(ownerOf(member), await keyOf(video)),
    syncedFiles(db, member, video),
  ]));
  const row = same(synced.results.filter(({fileId}) => fileId), video.title) || pasted.results[0];
  if (!row) return;
  try {
    const {size, videoMediaMetadata: {width, height, durationMillis} = {}} = await describeFile(env, row.fileId);
    const draft = JSON.parse(row.draft), quality = [width && height && `${width}×${height}`, `${(size / 1048576).toFixed(1)} MB`].filter(Boolean).join('・');
    return {saved: true, key: row.videoId, source: `${origin}/backup/${row.sourceId}/${row.videoId}`, info: {
      title: draft.title, caption: draft.caption || '', named: draft.guessed_title ? draft.title : '', channel: video.channel, platform: 'WeChat', thumbnail: null, media: 'video', image_count: 0, more_images: false,
      published_at: video.publishedAt, fields: [{key: 'versions.0', label: '採用的畫質', value: `${quality}（Google 雲端硬碟裡的檔案）`, youtube: '只存檔，不上傳', basic: false}],
      resolution: width && height ? quality : null, duration: durationMillis ? Math.round(durationMillis / 1000) : null, qualities: [], subtitles: [], has_playlist: false, youtube: draft,
    }};
  } catch (error) {
    if (error.status === 404) await forgetBackup(env, row.sourceId, row.videoId); // 擁有者自己刪掉了
    console.error('saved copy unavailable', error);
  }
}

/** 記下貼連結抓過的影片，等排程存進硬碟；以前存過但被刪掉的（例如檔案壞了）也會重存。自動同步的帳號會自己存，不必再存一份。draft 是上傳要用的資料，加上原本的分享連結。回傳影片在硬碟裡的編號。 */
export async function rememberPaste(env, member, video, draft) {
  if (!video.publishedAt || !video.title) return '';
  const key = await keyOf(video);
  const synced = same((await withDb(env, db => syncedFiles(db, member, video).all())).results, video.title);
  if (synced) {
    await env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_files SET tries = 0, savedAt = 0 WHERE sourceId = ? AND videoId = ? AND fileId = ''").bind(synced.sourceId, synced.videoId).run();
    return synced.videoId;
  }
  await env.STARRY_ID_DB.prepare(`
    INSERT INTO downloadstarry_sync_files (sourceId, videoId, draft, savedAt) VALUES (?, ?, ?, ?)
    ON CONFLICT(sourceId, videoId) DO UPDATE SET tries = 0, savedAt = excluded.savedAt, draft = excluded.draft WHERE fileId = ''
  `).bind(ownerOf(member), key, JSON.stringify(draft), Date.now()).run();
  return key;
}

/** 下一支要存的影片，順便佔住十分鐘。剛貼的也先等十分鐘：擁有者可能正在上傳同一支。link 是還能用的下載網址。 */
export async function nextPaste(env, now = Date.now()) {
  const {results: [row]} = await withDb(env, db => db.prepare(`
    UPDATE downloadstarry_sync_files SET savedAt = ?1 WHERE rowid = (
      SELECT rowid FROM downloadstarry_sync_files WHERE sourceId LIKE 'paste-%' AND fileId = '' AND tries < ?2 AND savedAt < ?1 - 600000 ORDER BY savedAt LIMIT 1
    ) RETURNING *
  `).bind(now, TRIES).all());
  if (!row) return;
  const {share, ...draft} = JSON.parse(row.draft);
  const known = await env.STARRY_ID_DB.prepare('SELECT link FROM downloadstarry_original_links WHERE userId = ? AND url = ?').bind(row.sourceId.slice('paste-'.length), share || '').first();
  return {...row, draft, link: known?.link || ''};
}

/** 請求的網址是硬碟裡的檔案時，換成容器讀得到的網址；不是就沒有回傳值。只有擁有者能用。 */
export async function openCopy(request, env) {
  const input = await request.clone().json().catch(() => null), [, sourceId, videoId] = String(input?.url ?? '').match(COPY) || [];
  if (!sourceId) return;
  const member = await requireOwner(request, env);
  const row = await withDb(env, db => db.prepare(`
    SELECT f.* FROM downloadstarry_sync_files f WHERE f.sourceId = ?1 AND f.videoId = ?2 AND f.fileId != ''
      AND (f.sourceId = ?3 OR EXISTS (SELECT 1 FROM downloadstarry_sync_sources s WHERE s.id = f.sourceId AND s.userId = ?4))
  `).bind(sourceId, videoId, ownerOf(member), member.id).first());
  if (!row) throw new HttpError(404, '雲端硬碟裡找不到這支影片，請重新貼一次連結');
  const details = new URLSearchParams({token: await env.PLATFORMS.driveToken(), title: JSON.parse(row.draft).title || '', ...(row.coverId && {cover: row.coverId})});
  return new Request(request.url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...input, url: `https://www.googleapis.com/drive/v3/files/${row.fileId}?alt=media#${details}`})});
}
