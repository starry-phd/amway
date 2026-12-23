import { AUDIO_EXTENSIONS, fileExtension, MAX_AUDIO_BYTES, PART_BYTES, sniffAudio, type CoverItem } from '../../shared/studio';
import { DAY } from '../../shared/time';
import type { Env } from '../core/env';
import { HttpError, notFound } from '../core/http';
import { fileKey } from '../core/tracks';
import type { Viewer } from '../core/viewer';

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/opus', webm: 'audio/webm',
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp'
};
/** 資料庫裡的檔案網址沿用舊格式，退回舊版也讀得到。 */
export const storedUrl = (key: string) => `/api/r2/file/${encodeURIComponent(key)}`;
/** 檔名去掉網址和檔案系統的保留字元。 */
const safe = (value: string, length: number) => [...value.replace(/[\\/:*?"<>|#&+=%\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim()].slice(0, length).join('');

// ── 錄音：分段上傳 ──────────────────────────────────────────────────────────

/**
 * 錄音流水號：在一句 SQL 裡取號，兩個人同時上傳也不會拿到同一號。
 * 起點取資料庫裡最大的號碼，以及舊版放在 KV 的計數（刪掉的錄音也佔過號）。
 */
async function nextNumber(env: Env): Promise<string> {
  const floor = Number(await env.KV?.get('AUDIO_SEQUENCE_COUNTER').catch(() => 0)) || 0;
  const value = await env.DB.prepare(`INSERT INTO app_config(key,value) SELECT 'audio_sequence',CAST(MAX(CAST(?1 AS INTEGER),COALESCE(MAX(CAST(SUBSTR(audioUrl,INSTR(audioUrl,'ES')+2,8) AS INTEGER)),0))+1 AS TEXT)
      FROM tracks WHERE audioUrl LIKE '%uploads_2FES%'
    ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(app_config.value AS INTEGER)+1,CAST(excluded.value AS INTEGER)) AS TEXT) RETURNING value`).bind(floor).first('value');
  return String(value).padStart(5, '0');
}

export type StartUpload = { fileName: string; size: number; head: string; title: string; speakers: string[]; speakerRank: string };
const partCount = (size: number) => Math.ceil(size / PART_BYTES);

export async function startUpload(env: Env, viewer: Viewer, { fileName, size, head, title, speakers, speakerRank }: StartUpload) {
  if (size > MAX_AUDIO_BYTES) throw new HttpError(413, `錄音檔最大 ${MAX_AUDIO_BYTES / 1024 / 1024} MB，請先壓縮或分成上下集`, 'TOO_LARGE');
  if (!(AUDIO_EXTENSIONS as readonly string[]).includes(fileExtension(fileName))) throw new HttpError(415, `只能上傳 ${AUDIO_EXTENSIONS.join('、')} 錄音檔`, 'NOT_AUDIO');
  const kind = sniffAudio(Uint8Array.from(atob(head), char => char.charCodeAt(0)));
  if (!kind) throw new HttpError(415, '這個檔案打不開，內容不是錄音', 'NOT_AUDIO');
  const speaker = safe(speakers.join('').replace(/\s/g, ''), 40) || '繁星講師';
  const rank = speakerRank === '無' ? '' : safe(speakerRank, 20);
  const key = `uploads/ES${await nextNumber(env)}-${speaker}${rank}-${safe(title, 60) || '演講錄音'}.${kind}`;
  const upload = await env.R2_BUCKET.createMultipartUpload(key, { httpMetadata: { contentType: MIME[kind] } });
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO audio_uploads(id,userId,fileKey,r2Id,size,kind,createdAt) VALUES(?,?,?,?,?,?,?)').bind(id, viewer.id, key, upload.uploadId, size, kind, Date.now()).run();
  return { id, parts: partCount(size) };
}

export async function ownUpload(env: Env, viewer: Viewer, id: string) {
  const row = await env.DB.prepare('SELECT * FROM audio_uploads WHERE id=? AND userId=?').bind(id, viewer.id).first();
  if (!row) throw new HttpError(404, '這次上傳已經失效，請重新選擇檔案', 'UPLOAD_GONE');
  return row;
}

export async function uploadedParts(env: Env, id: string): Promise<{ part: number; etag: string }[]> {
  return (await env.DB.prepare('SELECT part,etag FROM audio_upload_parts WHERE uploadId=? ORDER BY part').bind(id).all()).results;
}

export async function savePart(env: Env, viewer: Viewer, id: string, part: number, request: Request) {
  const row = await ownUpload(env, viewer, id);
  if (row.doneAt) return;
  const count = partCount(row.size);
  if (!Number.isInteger(part) || part < 1 || part > count) throw new HttpError(400, '上傳的段落不正確');
  const expected = part < count ? PART_BYTES : row.size - PART_BYTES * (count - 1);
  if (Number(request.headers.get('Content-Length') || 0) > expected) throw new HttpError(413, '這一段太大了');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length !== expected) throw new HttpError(400, '這一段沒有傳完整', 'PART_INCOMPLETE');
  if (part === 1 && sniffAudio(bytes) !== row.kind) throw new HttpError(415, '檔案內容和一開始選的不一樣，請重新選擇', 'NOT_AUDIO');
  const { etag } = await env.R2_BUCKET.resumeMultipartUpload(row.fileKey, row.r2Id).uploadPart(part, bytes);
  await env.DB.prepare('INSERT INTO audio_upload_parts(uploadId,part,etag) VALUES(?,?,?) ON CONFLICT(uploadId,part) DO UPDATE SET etag=excluded.etag').bind(id, part, etag).run();
}

export async function completeUpload(env: Env, viewer: Viewer, id: string) {
  const row = await ownUpload(env, viewer, id);
  if (row.doneAt) return;
  const parts = await uploadedParts(env, id);
  if (parts.length < partCount(row.size)) throw new HttpError(409, '還有段落沒傳完', 'PARTS_MISSING');
  await env.R2_BUCKET.resumeMultipartUpload(row.fileKey, row.r2Id).complete(parts.map(({ part, etag }) => ({ partNumber: part, etag }))).catch(async (error: unknown) => {
    // 上一次其實已經合併成功，只是回應沒送到手機
    if ((await env.R2_BUCKET.head(row.fileKey))?.size !== row.size) throw error;
  });
  await env.DB.batch([
    env.DB.prepare('UPDATE audio_uploads SET doneAt=? WHERE id=?').bind(Date.now(), id),
    env.DB.prepare('DELETE FROM audio_upload_parts WHERE uploadId=?').bind(id),
    // 傳完卻一直沒存成錄音的檔案會過期清掉；存檔時再從垃圾桶拿回來
    trashStatement(env, row.fileKey)
  ]);
}

export async function cancelUpload(env: Env, row: any) {
  if (row.trackId) return;
  if (row.doneAt) await trashStatement(env, row.fileKey, 0).run();
  else await env.R2_BUCKET.resumeMultipartUpload(row.fileKey, row.r2Id).abort().catch(() => undefined);
  await env.DB.batch([env.DB.prepare('DELETE FROM audio_upload_parts WHERE uploadId=?').bind(row.id), env.DB.prepare('DELETE FROM audio_uploads WHERE id=?').bind(row.id)]);
}

// ── 刪檔 ────────────────────────────────────────────────────────────────────

/** 換掉或刪掉的錄音檔先留七天：正在聽的人不會中斷，誤刪也還救得回來。 */
export const trashStatement = (env: Env, key: string, deleteAfter = Date.now() + 7 * DAY) =>
  env.DB.prepare('INSERT INTO file_trash(fileKey,deleteAfter) VALUES(?,?) ON CONFLICT(fileKey) DO UPDATE SET deleteAfter=excluded.deleteAfter').bind(key, deleteAfter);
export const keepStatement = (env: Env, key: string) => env.DB.prepare('DELETE FROM file_trash WHERE fileKey=?').bind(key);

/** 只刪 uploads/ 底下的錄音，而且沒有任何錄音在用。封面、逐字稿等其他檔案一律不碰。 */
export const isDeletable = (key: string) => key.startsWith('uploads/') && !key.split('/').includes('..') && (AUDIO_EXTENSIONS as readonly string[]).includes(fileExtension(key));

export async function emptyTrash(env: Env, now = Date.now()) {
  const [trash, stale] = (await env.DB.batch([
    env.DB.prepare('SELECT fileKey FROM file_trash WHERE deleteAfter<=?').bind(now),
    env.DB.prepare('SELECT * FROM audio_uploads WHERE doneAt IS NULL AND createdAt<?').bind(now - 6 * DAY)
  ])).map((result: any) => result.results);
  for (const row of stale) await cancelUpload(env, row);
  const keys: string[] = trash.map((row: any) => row.fileKey);
  if (!keys.length) return;
  const { results: tracks } = await env.DB.prepare('SELECT audioUrl FROM tracks').all();
  const used = new Set(tracks.map((row: any) => fileKey(row.audioUrl)));
  const unused = keys.filter(key => !used.has(key) && isDeletable(key));
  if (unused.length) await env.R2_BUCKET.delete(unused);
  await env.DB.prepare('DELETE FROM file_trash WHERE fileKey IN (SELECT value FROM json_each(?))').bind(JSON.stringify(keys)).run();
}

// ── 封面 ────────────────────────────────────────────────────────────────────

const coverItem = (file: string): CoverItem => ({
  // 舊檔名有 cover-姓名-時間戳-亂碼、同名加數字兩種，圖庫只顯示姓名
  name: file.replace(/\.[^.]+$/, '').replace(/^cover-/i, '').replace(/-\d{10,14}-[a-z0-9]{4,8}$/i, '').replace(/\d+$/, '').replace(/-/g, ' ').trim() || '未命名',
  cover: `/media/cover/${encodeURIComponent(file)}`, thumb: `/media/thumb/${encodeURIComponent(file)}`
});

/** 列出 R2 的檔案要照次數付費，所以清單記一天；上傳新封面時重新列。 */
const COVER_LIST = 'studio:covers';
export async function listCovers(env: Env): Promise<CoverItem[]> {
  const remembered = await env.KV?.get(COVER_LIST, 'json').catch(() => null);
  if (remembered) return remembered;
  const objects: any[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.R2_BUCKET.list({ prefix: 'cover/', cursor });
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const covers = objects.map(({ key }) => key.slice(6)).filter(file => /^[^/]+\.(jpe?g|png|webp)$/i.test(file)).map(coverItem).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  await env.KV?.put(COVER_LIST, JSON.stringify(covers), { expirationTtl: DAY / 1000 }).catch(() => undefined);
  return covers;
}

const isImage = (bytes: Uint8Array) => {
  const head = String.fromCharCode(...bytes.slice(0, 12));
  return head.startsWith('\xff\xd8\xff') ? 'jpg' : head.startsWith('\x89PNG') ? 'png' : head.startsWith('RIFF') && head.slice(8) === 'WEBP' ? 'webp' : null;
};
const MAX_COVER = 4 * 1024 * 1024;

/** 網頁已經裁成方形並做好縮圖；這裡確認真的是圖片，檔名用講師名字，同名的加 2、3…。 */
export async function saveCover(env: Env, form: FormData): Promise<CoverItem> {
  const read = async (field: string) => {
    const file = form.get(field);
    if (!file || typeof file === 'string') throw new HttpError(400, '沒有收到圖片');
    if (file.size > MAX_COVER) throw new HttpError(413, '圖片太大，請換一張小一點的');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = isImage(bytes);
    if (!kind) throw new HttpError(415, '只能上傳 JPG、PNG 或 WebP 圖片');
    return { bytes, kind };
  };
  const [image, thumb] = [await read('image'), await read('thumb')];
  const base = safe(String(form.get('name') || ''), 40).replace(/\s/g, '-') || '講師';
  let file = `${base}.${image.kind}`;
  for (let n = 2; await env.R2_BUCKET.head(`cover/${file}`); n += 1) file = `${base}${n}.${image.kind}`;
  await env.R2_BUCKET.put(`cover/${file}`, image.bytes, { httpMetadata: { contentType: MIME[image.kind] } });
  await env.R2_BUCKET.put(`thumb/${file}.webp`, thumb.bytes, { httpMetadata: { contentType: MIME[thumb.kind] } });
  await env.KV?.delete(COVER_LIST).catch(() => undefined);
  return coverItem(file);
}

/** 表單送來的 /media/cover/<檔名> 換成資料庫的舊格式，並確認檔案還在。 */
export async function coverUrl(env: Env, cover: string): Promise<string> {
  if (!cover) return '';
  let key = '';
  try { key = `cover/${decodeURIComponent(cover.replace(/^\/media\/cover\//, ''))}`; } catch { /* 網址壞掉，下面會擋 */ }
  if (!cover.startsWith('/media/cover/') || key.slice(6).includes('/') || !await env.R2_BUCKET.head(key)) throw notFound('這張封面，請重新選擇');
  return storedUrl(key);
}
