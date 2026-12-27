/**
 * 把影片存到擁有者自己的 Google 雲端硬碟，永遠只有本人看得到。授權的保管見 connections.js，不會送到瀏覽器。
 *
 * 權限是 drive.file：只碰得到這個程式建立的檔案。檔案與資料夾都用 appProperties 做記號（只有這個程式看得到），
 * 所以使用者可以自由改名或搬動，也不會重複上傳同一支影片。
 */
import {fileTitle} from '../web/js/fields.js';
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
const JSON_TYPE = 'application/json';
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
    if (response.ok) return text ? JSON.parse(text) : {}; // 刪除成功時沒有內容
    // 查詢可以放心重試；建立與修改只有在 Google 明確說太快時才重試，免得做兩次。
    const busy = response.status === 429 || /[rR]ateLimitExceeded/.test(text);
    if (attempt === 3 || !(busy || (method === 'GET' && response.status >= 500))) throw new RemoteError(response.status, text);
    await pause((env.POLL_MS || 1000) * 2 ** attempt);
  }
}

/**
 * 最上層的資料夾。home 是名稱（一鍵上傳），或同步帳號的 {title, key}：用帳號編號 key 認，title 只是給人看的，
 * 所以改名稱時就算剛好有一輪還在用舊名稱，也不會多出第二個資料夾。
 */
const topOf = (env, home) => home?.key ? folder(env, home.title, undefined, home.key) : folder(env, home || HOME);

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

const markOf = async name => (await sha256(name)).slice(0, 40); // 記號最多 124 bytes，中文名稱可能放不下

async function lookUp(env, title) {
  const mark = await markOf(title);
  const {files} = await call(env, '', {q: `${marked('folder', mark)} and mimeType = ${quoted(FOLDER)}`, orderBy: 'createdTime', pageSize: 1, fields: 'files(id)'});
  return {mark, id: files[0]?.id};
}

export const renameFolder = (env, id, name) => call(env, `/${id}`, {method: 'PATCH', fields: 'id', body: {name}});

/** 分類改名：同步帳號的資料夾（top 是編號）裡，那個分類的資料夾跟著改。還沒有建立就不用做。 */
export async function renameShelfFolder(env, top, listId, name) {
  const {id} = await lookUp(env, `${top}/${listId}`);
  if (id) await renameFolder(env, id, name);
}

/** 準備好同步帳號的資料夾，回傳 {home: 目前的名稱, id, key}。saved 是上次的結果：沒有換名稱就不動，使用者可能自己在硬碟裡改過。 */
export async function openHome(env, home, saved) {
  const {id} = await lookUp(env, home.key);
  if (id && saved && saved.home !== home.title) await renameFolder(env, id, home.title);
  return {home: home.title, id: id || await topOf(env, home), key: home.key};
}

/** 符合條件的全部檔案，Map 的鍵是檔案編號。 */
async function listAll(env, q, fields) {
  const files = new Map();
  for (let pageToken = ''; pageToken !== undefined;) {
    const page = await call(env, '', {q, pageSize: 1000, fields: `nextPageToken,files(${fields})`, ...(pageToken && {pageToken})});
    for (const file of page.files) files.set(file.id, file);
    pageToken = page.nextPageToken;
  }
  return files;
}
export const listVideos = env => listAll(env, `trashed = false and mimeType = ${quoted('video/mp4')}`, 'id,size,videoMediaMetadata(width,height)');

/** 封面和影片的檔名相同，多一個 -cover。 */
const coverName = (name, mimeType) => `${name.replace(/\.(mp4|mov|webm|mkv)$/i, '')}-cover.${EXTENSIONS[mimeType] || 'jpg'}`;

/**
 * 整理以前存的檔案。舊版把封面全部放在同一個資料夾，檔名也沒有日期，同名的分不出是哪一支：
 * 改成放在影片旁邊、用影片的檔名，影片的檔名加上發布的時間。videos 是 {fileId, coverId, published}。
 * 影片放在哪裡、其餘的檔名都不動，因為使用者可能自己改過。做完回傳 true；late 變成 true 就先停，下次接著做。
 */
export async function pairCovers(env, videos, late, lanes = 3) {
  if (!videos.length) return true;
  const files = await listAll(env, 'trashed = false', 'id,name,parents,mimeType'), queue = [...videos];
  const change = (id, name, query) => call(env, `/${id}`, {method: 'PATCH', fields: 'id', body: {name}, ...query}).catch(error => {
    if (![403, 404].includes(error.status) || /[rR]ateLimit/.test(error.detail)) throw error; // Google 忙不過來，下次再繼續
    console.error('file not renamed', id, error.message); // 只有這個檔案不能改，不要擋住其他的
  });
  const lane = async () => {
    while (queue.length && !late()) {
      const {fileId, coverId, published} = queue.shift(), file = files.get(fileId), cover = files.get(coverId);
      if (!file) continue;
      const {date, clock} = stampOf(published), name = published ? file.name.replace(new RegExp(`^${date} (?!\\d\\d\\.\\d\\d )`), `${date} ${clock} `) : file.name;
      if (name !== file.name) await change(fileId, name);
      if (!cover) continue;
      const beside = coverName(name, cover.mimeType), [to] = file.parents || [], [from] = cover.parents || [];
      if (cover.name !== beside || from !== to) await change(coverId, beside, to && from !== to && {addParents: to, ...(from && {removeParents: from})});
    }
  };
  await Promise.all(Array.from({length: lanes}, lane));
  return !queue.length;
}

/** 合集的資料夾，或「未分類」裡面的月份。 */
const placeOf = async (env, top, {title, listId, inside}) => inside
  ? folder(env, title, await folder(env, inside, top, `${top}/${inside}`), `${top}/${inside}/${title}`) : folder(env, title, top, listId && `${top}/${listId}`);
const shortcutsOf = async (env, id, target) => {
  const shortcut = (await sha256(`${target}/${id}`)).slice(0, 40);
  return {shortcut, ...await call(env, '', {q: marked('shortcut', shortcut), pageSize: 1, fields: 'files(id)'})};
};

/**
 * 檔案只能有一個位置：還沒有歸類的就搬進去，已經在別的合集裡的就放一個捷徑（move 是 true 時一律搬）。
 * 同步的合集用 listId 認，不怕對方改名或兩個帳號有同名的合集。inside 是中間還有一層資料夾。
 */
export async function fileInDrive(env, id, {move, ...place}, home) {
  const top = await topOf(env, home), target = await placeOf(env, top, place);
  const {name, parents = []} = await call(env, `/${id}`, {fields: 'name,parents'});
  if (parents.includes(target)) return;
  if (move || parents.includes(top)) {
    await call(env, `/${id}`, {method: 'PATCH', addParents: target, ...(parents.length && {removeParents: parents.join()}), fields: 'id', body: {}});
    return;
  }
  // 不能用 shortcutDetails.targetId 查，正式環境的 Google 會拒絕，所以和影片、資料夾一樣用記號認。
  const {shortcut, files} = await shortcutsOf(env, id, target);
  if (!files.length) await call(env, '', {method: 'POST', fields: 'id', body: {name, mimeType: SHORTCUT, parents: [target], shortcutDetails: {targetId: id}, appProperties: {shortcut}}});
}

/** 從合集（gone 是合集編號）的資料夾拿出來：裡面放的是捷徑就丟掉捷徑，是檔案本身就搬到 stay（還在的合集，或「未分類」）。 */
export async function takeOutOfDrive(env, id, gone, stay, home) {
  const top = await topOf(env, home), {parents = []} = await call(env, `/${id}`, {fields: 'parents'});
  const dropShortcut = async target => { for (const file of (await shortcutsOf(env, id, target)).files) await call(env, `/${file.id}`, {method: 'PATCH', fields: 'id', body: {trashed: true}}); };
  for (const listId of gone) {
    const {id: from} = await lookUp(env, `${top}/${listId}`);
    if (!from) continue; // 擁有者把整個資料夾刪掉了
    if (!parents.includes(from)) { await dropShortcut(from); continue; }
    const target = await placeOf(env, top, stay);
    await dropShortcut(target);
    await call(env, `/${id}`, {method: 'PATCH', addParents: target, removeParents: parents.join(), fields: 'id', body: {}});
  }
}

/** 分段上傳；中斷時問 Google 收到哪裡，再從那裡接著傳。有 id 時換掉那個檔案的內容。 */
async function send(env, video, file, onProgress, id = '') {
  const started = await fetch(`${UPLOAD}${id && `/${id}`}?uploadType=resumable&fields=id,webViewLink`, {
    method: id ? 'PATCH' : 'POST', body: JSON.stringify(file),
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
    const from = offset, end = Math.min(from < video.first ? video.first : from + CHUNK, video.size); // first 見 direct.js
    try {
      let sent = 0;
      const body = countedBody(await video.read(from, end), end - from, onProgress && (bytes => { sent += bytes; onProgress(from + sent); }));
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

/** 台灣時間的日期與時間。檔名不能有冒號。 */
const stampOf = published => { const [date, time] = new Date((published + 8 * 3600) * 1000).toISOString().split('T'); return {date, clock: time.slice(0, 5).replace(':', '.')}; };

/** 檔名開頭是原發布日期與時間：在硬碟裡就會依時間排列，同名的影片也分得出來。同步到電腦時不能有的符號換成空白。 */
function fileName({title, date, clock}, mimeType) {
  return `${[date, clock, fileTitle(title)].filter(Boolean).join(' ')}.${EXTENSIONS[mimeType] || 'mp4'}`;
}

/** 檔名最前面的日期與時間，後面接名稱。 */
export const stampName = published => { if (!published) return ''; const {date, clock} = stampOf(published); return `${date} ${clock} `; };
/** 改檔名（stem 不含副檔名），原本的副檔名不變。 */
export async function renameFile(env, id, stem) {
  const old = await fileNameOf(env, id), name = `${stem}${old.match(/\.[a-z0-9]{2,5}$/i)?.[0] || ''}`;
  if (name !== old) await renameFolder(env, id, name);
}

/** 一支影片的全部檔案：影片、封面、資料檔，在垃圾桶裡的也算。 */
export const filesOf = async (env, key) => (await Promise.all(['video', 'cover', 'data'].map(kind => call(env, '', {q: marked(kind, key).replace('trashed = false and ', ''), pageSize: 100, fields: 'files(id)'})))).flatMap(({files}) => files.map(({id}) => id));
/** 永久刪除，不經過垃圾桶，拿不回來。已經不在的也算完成。 */
export const destroyFile = (env, id) => call(env, `/${encodeURIComponent(id)}`, {method: 'DELETE'}).catch(error => { if (error.status !== 404) throw error; });

/** 檔案現在的名稱，擁有者自己改過的也對。 */
export const fileNameOf = async (env, fileId) => (await call(env, `/${encodeURIComponent(fileId)}`, {fields: 'name'})).name;

/** 已經存過的檔案。kind 是 video 或 cover，key 是影片在來源的編號。 */
const saved = async (env, kind, key) => key && (await call(env, '', {q: marked(kind, key), orderBy: 'createdTime', pageSize: 1, fields: 'files(id,webViewLink,size)'})).files[0];

/** 同一支影片已經在硬碟裡就不再上傳，除非那一份比較小（畫質較低）。published 是原發布時間（秒）。 */
export async function saveToDrive(env, {video, metadata, published, folders, home, key, onProgress}) {
  const found = await saved(env, 'video', key);
  if (Number(found?.size) < video.size) await replaceVideo(env, found.id, video, published);
  if (found) return found;
  const top = await topOf(env, home);
  const time = published ? new Date(published * 1000).toISOString() : metadata.recordingDate && `${metadata.recordingDate}T04:00:00.000Z`; // 只有日期時，當作台灣的中午
  return send(env, video, {
    name: fileName({title: metadata.title, ...(published ? stampOf(published) : {date: metadata.recordingDate})}, video.mimeType), description: metadata.description, mimeType: video.mimeType,
    parents: [folders[0] ? await folder(env, folders[0], top) : top], ...(time && {createdTime: time, modifiedTime: time}), ...(key && {appProperties: {video: key}}),
  }, onProgress);
}

/** 拿到更高畫質時換掉內容：同一個檔案，編號、名稱、位置與分享都不變。 */
export const replaceVideo = (env, id, video, published) => send(env, video, published ? {modifiedTime: new Date(published * 1000).toISOString()} : {}, null, id);

/** 封面也存一份，放在影片（beside）旁邊：之後補傳時還要用，乾淨世界也規定一定要有。回傳檔案編號。 */
export async function saveCover(env, {cover, beside, key}) {
  const found = await saved(env, 'cover', key);
  if (found) return found.id;
  const {name, parents} = await call(env, `/${beside}`, {fields: 'name,parents'});
  const file = {size: cover.image.byteLength, mimeType: cover.mimeType, read: async (start, end) => new Blob([cover.image.slice(start, end)]).stream()};
  return (await send(env, file, {name: coverName(name, cover.mimeType), mimeType: cover.mimeType, ...(parents && {parents}), appProperties: {cover: key}}, null)).id;
}

/**
 * 影片的說明，以及放在旁邊的資料檔（同名的 .json，見 record.js）。回傳資料檔的編號。
 * 資料檔是我們寫的，內容更新時整份換掉；擁有者刪掉的就重新建立。
 */
export async function saveRecord(env, {fileId, dataId, key, description, text, published}) {
  const time = published ? new Date(published * 1000).toISOString() : '';
  const {name, parents} = await call(env, `/${fileId}`, {method: 'PATCH', fields: 'name,parents', body: {description, ...(time && {modifiedTime: time})}});
  const write = async (path, method, type, body) => {
    const response = await fetch(`${UPLOAD}${path}`, {method, headers: {...await authorization(env), 'Content-Type': type}, body}), answer = await response.text();
    if (!response.ok) throw new RemoteError(response.status, answer);
    return JSON.parse(answer).id;
  };
  const id = dataId || (await saved(env, 'data', key))?.id;
  if (id) {
    try { return await write(`/${id}?uploadType=media&fields=id`, 'PATCH', JSON_TYPE, text); } catch (error) { if (error.status !== 404) throw error; }
  }
  const file = {name: `${name.replace(/\.(mp4|mov|webm|mkv)$/i, '')}.json`, mimeType: JSON_TYPE, ...(parents && {parents}), ...(time && {createdTime: time, modifiedTime: time}), appProperties: {data: key}};
  const edge = `starry-${key}`, part = body => `--${edge}\r\nContent-Type: ${JSON_TYPE}; charset=UTF-8\r\n\r\n${body}\r\n`;
  return write('?uploadType=multipart&fields=id', 'POST', `multipart/related; boundary=${edge}`, `${part(JSON.stringify(file))}${part(text)}--${edge}--`);
}

/** 讀資料檔的內容；沒有或已經刪掉時是空字串。 */
export async function readRecordFile(env, id) {
  const response = id && await content(env, id);
  if (!response) return '';
  const text = await response.text();
  if (response.ok) return text;
  if (response.status === 404) return '';
  throw new RemoteError(response.status, text);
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

/** 小張的封面，大約 20 KB；Google 還沒做好縮圖時用原圖。 */
export async function readDriveThumb(env, id) {
  const {thumbnailLink = ''} = await call(env, `/${id}`, {fields: 'thumbnailLink'});
  if (/^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//.test(thumbnailLink)) {
    const small = await fetch(thumbnailLink.replace(/=s\d+$/, '=s360'), {headers: await authorization(env)});
    if (small.ok) return {image: small.body, mimeType: (small.headers.get('Content-Type') || '').split(';')[0]};
    await small.body?.cancel();
  }
  return readDriveCover(env, id);
}

export async function readDriveCover(env, id) {
  const response = id && await content(env, id);
  if (!response) return null;
  if (!response.ok) throw new RemoteError(response.status, await response.text());
  return {image: await response.arrayBuffer(), mimeType: response.headers.get('Content-Type').split(';')[0]};
}
