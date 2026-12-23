/**
 * 把影片存到擁有者自己的 Google 雲端硬碟，永遠只有本人看得到。授權由繁星共振保管，不會送到瀏覽器。
 *
 * 權限是 drive.file：只碰得到這個程式建立的檔案。檔案與資料夾都用 appProperties 做記號（只有這個程式看得到），
 * 所以使用者可以自由改名或搬動，也不會重複上傳同一支影片。
 */
import {sha256} from './http.js';
import {countedBody, SourceError} from './stream.js';
import {RemoteError, temporary} from './tus.js';

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const SHORTCUT = 'application/vnd.google-apps.shortcut';
const CHUNK = 32 * 1024 * 1024; // Google 規定是 256 KB 的倍數
const EXTENSIONS = {'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv', 'image/jpeg': 'jpg', 'image/png': 'png'};
const RETRIES = 4;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** 沒有放進合集的影片，以及一鍵上傳，存在這個資料夾。 */
export const HOME = '繁星捕手';

const authorization = async env => ({Authorization: `Bearer ${await env.PLATFORMS.driveToken()}`});

async function call(env, path, {method = 'GET', body, ...query} = {}) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${API}${path}?${new URLSearchParams(query)}`, {
      method, headers: {...await authorization(env), ...(body && {'Content-Type': 'application/json'})}, ...(body && {body: JSON.stringify(body)}),
    });
    const text = await response.text();
    if (response.ok) return JSON.parse(text);
    // 查詢可以放心重試；建立與修改只有在 Google 明確說太快時才重試，免得做兩次。
    const busy = response.status === 429 || /[rR]ateLimitExceeded/.test(text);
    if (attempt === 3 || !(busy || (method === 'GET' && response.status >= 500))) throw new RemoteError(response.status, text);
    await pause((env.POLL_MS || 1000) * 2 ** attempt);
  }
}

/** 存放同步影片的最上層資料夾。 */
export const homeFolder = (env, home) => folder(env, home || HOME);
const covers = home => `${home || HOME} 封面`;

const quoted = value => `'${String(value).replace(/[\\']/g, '\\$&')}'`;
const marked = (name, value) => `trashed = false and appProperties has { key=${quoted(name)} and value=${quoted(value)} }`;

const known = new WeakMap();
const REMEMBER = 10 * 60000;

/** 同時備份好幾支影片時，同一個資料夾只找一次，才不會各自建立一個。 */
function folder(env, title, parent, name = title) {
  if (!known.has(env)) known.set(env, new Map());
  const folders = known.get(env), saved = folders.get(name);
  if (saved?.at > Date.now() - REMEMBER) return saved.id;
  const id = findFolder(env, title, parent, name);
  folders.set(name, {id, at: Date.now()});
  id.catch(() => folders.delete(name));
  return id;
}

/** 用記號（name，通常是建立時的名稱）找資料夾，沒有就建立。之後改名或搬到別處也找得到。 */
async function findFolder(env, title, parent, name) {
  const {mark, id} = await lookUp(env, name);
  return id || (await call(env, '', {method: 'POST', fields: 'id', body: {name: title, mimeType: FOLDER, appProperties: {folder: mark}, ...(parent && {parents: [parent]})}})).id;
}

async function lookUp(env, title) {
  const mark = (await sha256(title)).slice(0, 40); // 記號最多 124 bytes，中文名稱可能放不下
  const {files} = await call(env, '', {q: `${marked('folder', mark)} and mimeType = ${quoted(FOLDER)}`, orderBy: 'createdTime', pageSize: 1, fields: 'files(id)'});
  return {mark, id: files[0]?.id};
}

/** 使用者換了資料夾名稱：直接幫原本的資料夾改名，已經存好的影片不必搬。新名稱的資料夾已經存在時就改用那一個。 */
export async function renameHome(env, from, to) {
  for (const [before, after] of [[from || HOME, to || HOME], [covers(from), covers(to)]]) {
    const [old, next] = await Promise.all([lookUp(env, before), lookUp(env, after)]);
    if (old.id && !next.id) await call(env, `/${old.id}`, {method: 'PATCH', fields: 'id', body: {name: after, appProperties: {folder: next.mark}}});
  }
  known.delete(env);
}

/** 檔案只能有一個位置：還沒有歸類的就搬進去，已經在別的合集裡的就放一個捷徑。同步的合集用 listId 認，不怕對方改名或兩個帳號有同名的合集。 */
export async function fileInDrive(env, id, {title, listId}, home) {
  const top = await folder(env, home || HOME), target = await folder(env, title, top, listId && `${top}/${listId}`);
  const {name, parents = []} = await call(env, `/${id}`, {fields: 'name,parents'});
  if (parents.includes(target)) return;
  if (parents.includes(top)) {
    await call(env, `/${id}`, {method: 'PATCH', addParents: target, removeParents: top, fields: 'id', body: {}});
    return;
  }
  const {files} = await call(env, '', {q: `trashed = false and ${quoted(target)} in parents and shortcutDetails.targetId = ${quoted(id)}`, pageSize: 1, fields: 'files(id)'});
  if (!files.length) await call(env, '', {method: 'POST', fields: 'id', body: {name, mimeType: SHORTCUT, parents: [target], shortcutDetails: {targetId: id}}});
}

/** 分段上傳；中斷時問 Google 收到哪裡，再從那裡接著傳。 */
async function send(env, video, file, onProgress) {
  const started = await fetch(`${UPLOAD}?uploadType=resumable&fields=id,webViewLink`, {
    method: 'POST', body: JSON.stringify(file),
    headers: {...await authorization(env), 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': video.mimeType, 'X-Upload-Content-Length': String(video.size)},
  });
  const url = started.headers.get('Location');
  if (!started.ok || !url) throw new RemoteError(started.status, await started.text());

  let offset = 0;
  // 308 是還沒傳完，Range 是目前收到的範圍；傳完時回傳檔案資料。
  const put = async (range, init) => {
    const response = await fetch(url, {method: 'PUT', redirect: 'manual', ...init, headers: {...await authorization(env), 'Content-Range': `bytes ${range}/${video.size}`}});
    const text = await response.text();
    if (response.status === 308) {
      offset = Number(response.headers.get('Range')?.match(/-(\d+)$/)?.[1] ?? -1) + 1;
      return null;
    }
    if (!response.ok) throw new RemoteError(response.status, text);
    return JSON.parse(text);
  };
  for (let failures = 0; ;) {
    const from = offset, end = Math.min(from + CHUNK, video.size);
    try {
      let sent = 0;
      const body = countedBody(await video.read(from, end), end - from, bytes => { sent += bytes; onProgress(from + sent); });
      const done = await put(`${from}-${end - 1}`, {body, duplex: 'half'});
      if (done) return done;
      if (offset <= from) throw new Error('Google Drive did not accept the chunk');
      failures = 0;
    } catch (error) {
      if (++failures > RETRIES || !temporary(error)) throw error;
      console.error('Google Drive chunk failed, resuming', failures, error?.message);
      await pause((env.POLL_MS || 1000) * 2 ** (failures - 1));
      const done = await put('*', {}).catch(() => null);
      if (done) return done;
    }
  }
}

/** 檔名開頭是原發布日期，在硬碟裡就會依時間排列。同步到電腦時不能有的符號換成空白。 */
function fileName({title, date}, mimeType) {
  return `${[date, title.replace(/[\\/:*?"|]+/g, ' ').replace(/\s+/g, ' ').trim()].filter(Boolean).join(' ')}.${EXTENSIONS[mimeType] || 'mp4'}`;
}

/** 已經存過的檔案。kind 是 video 或 cover，key 是影片在來源的編號。 */
const saved = async (env, kind, key) => key && (await call(env, '', {q: marked(kind, key), orderBy: 'createdTime', pageSize: 1, fields: 'files(id,webViewLink)'})).files[0];

/** 同一支影片已經在硬碟裡就不再上傳。published 是原發布時間（秒）。 */
export async function saveToDrive(env, {video, metadata, published, folders, home, key, onProgress}) {
  const found = await saved(env, 'video', key);
  if (found) return found;
  const top = await folder(env, home || HOME);
  const time = published ? new Date(published * 1000).toISOString() : metadata.recordingDate && `${metadata.recordingDate}T04:00:00.000Z`; // 只有日期時，當作台灣的中午
  const date = published ? new Date((published + 8 * 3600) * 1000).toISOString().slice(0, 10) : metadata.recordingDate;
  return send(env, video, {
    name: fileName({title: metadata.title, date}, video.mimeType), description: metadata.description, mimeType: video.mimeType,
    parents: [folders[0] ? await folder(env, folders[0], top) : top], ...(time && {createdTime: time, modifiedTime: time}), ...(key && {appProperties: {video: key}}),
  }, onProgress);
}

/** 封面另外存一份：之後補傳時還要用，乾淨世界也規定一定要有。回傳檔案編號。 */
export async function saveCover(env, {cover, title, home, key}) {
  const found = await saved(env, 'cover', key);
  if (found) return found.id;
  const top = await folder(env, home || HOME);
  const file = {size: cover.image.byteLength, mimeType: cover.mimeType, read: async (start, end) => new Blob([cover.image.slice(start, end)]).stream()};
  return (await send(env, file, {
    name: fileName({title}, cover.mimeType), mimeType: cover.mimeType, parents: [await folder(env, covers(home), top)], appProperties: {cover: key},
  }, () => {})).id;
}

const content = async (env, id, headers) => fetch(`${API}/${id}?alt=media`, {headers: {...await authorization(env), ...headers}});

/** 影片的大小與畫質。剛上傳的檔案 Google 還沒分析完，videoMediaMetadata 可能是空的。在垃圾桶裡的當作已經刪除。 */
export async function describeFile(env, id) {
  const file = await call(env, `/${id}`, {fields: 'trashed,size,videoMediaMetadata(width,height,durationMillis)'});
  if (file.trashed) throw new RemoteError(404, 'trashed');
  return file;
}

/** 開啟硬碟裡的影片以便分段讀取，格式和 stream.js 的 openVideo 相同。檔案已經刪除時丟出 404 的 RemoteError。 */
export async function openDriveVideo(env, id) {
  const {size, mimeType} = await call(env, `/${id}`, {fields: 'size,mimeType'});
  return {size: Number(size), mimeType, async read(start, end) {
    const part = await content(env, id, {Range: `bytes=${start}-${end - 1}`});
    if (part.status !== 206 && !(part.ok && start === 0 && end === Number(size))) {
      await part.body?.cancel();
      throw new SourceError('暫時讀不到雲端硬碟裡的影片，稍後會自動再試');
    }
    return part.body;
  }};
}

export async function readDriveCover(env, id) {
  const response = id && await content(env, id);
  if (!response) return null;
  if (!response.ok) throw new RemoteError(response.status, await response.text());
  return {image: await response.arrayBuffer(), mimeType: response.headers.get('Content-Type').split(';')[0]};
}
