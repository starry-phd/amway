/**
 * 把影片存到擁有者自己的 Google 雲端硬碟，永遠只有本人看得到。授權由繁星共振保管，不會送到瀏覽器。
 *
 * 權限是 drive.file：只碰得到這個程式建立的檔案。檔案與資料夾都用 appProperties 做記號（只有這個程式看得到），
 * 所以使用者可以自由改名或搬動，也不會重複上傳同一支影片。
 */
import {sha256} from './http.js';
import {countedBody} from './stream.js';
import {RemoteError, temporary} from './tus.js';

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const SHORTCUT = 'application/vnd.google-apps.shortcut';
const CHUNK = 32 * 1024 * 1024; // Google 規定是 256 KB 的倍數
const EXTENSIONS = {'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv'};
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

const quoted = value => `'${String(value).replace(/[\\']/g, '\\$&')}'`;
const marked = (name, value) => `trashed = false and appProperties has { key=${quoted(name)} and value=${quoted(value)} }`;

/** 用建立時的名稱找資料夾，沒有就建立。之後改名或搬到別處也找得到。 */
async function folder(env, title, parent) {
  const mark = (await sha256(title)).slice(0, 40); // 記號最多 124 bytes，中文名稱可能放不下
  const {files} = await call(env, '', {q: `${marked('folder', mark)} and mimeType = ${quoted(FOLDER)}`, orderBy: 'createdTime', pageSize: 1, fields: 'files(id)'});
  if (files[0]) return files[0].id;
  return (await call(env, '', {method: 'POST', fields: 'id', body: {name: title, mimeType: FOLDER, appProperties: {folder: mark}, ...(parent && {parents: [parent]})}})).id;
}

/** 檔案只能有一個位置：還沒有歸類的就搬進去，已經在別的合集裡的就放一個捷徑。 */
export async function fileInDrive(env, id, title, home) {
  const top = await folder(env, home || HOME), target = await folder(env, title, top);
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

/** key 是影片在來源的編號：同一支影片已經在硬碟裡就不再上傳。published 是原發布時間（秒）。 */
export async function saveToDrive(env, {video, metadata, published, folders, home, key, onProgress}) {
  const {files} = key ? await call(env, '', {q: marked('video', key), orderBy: 'createdTime', pageSize: 1, fields: 'files(id,webViewLink)'}) : {files: []};
  if (files[0]) return files[0];
  const top = await folder(env, home || HOME);
  const time = published ? new Date(published * 1000).toISOString() : metadata.recordingDate && `${metadata.recordingDate}T04:00:00.000Z`; // 只有日期時，當作台灣的中午
  const date = published ? new Date((published + 8 * 3600) * 1000).toISOString().slice(0, 10) : metadata.recordingDate;
  return send(env, video, {
    name: fileName({title: metadata.title, date}, video.mimeType), description: metadata.description, mimeType: video.mimeType,
    parents: [folders[0] ? await folder(env, folders[0], top) : top], ...(time && {createdTime: time, modifiedTime: time}), ...(key && {appProperties: {video: key}}),
  }, onProgress);
}
