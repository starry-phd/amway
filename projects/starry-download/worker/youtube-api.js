/** YouTube Data API。每個函式的第一個參數都是短期權杖；YouTube 拒絕時回傳 {ok: false, status, error}，讓呼叫端決定怎麼說。 */

const API = 'https://www.googleapis.com/youtube/v3';
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3';
const bearer = (access, json) => ({Authorization: `Bearer ${access}`, ...(json && {'Content-Type': 'application/json; charset=UTF-8'})});
/** 還沒記進資料庫的額度（quota.js 會拿走）：讀取 1 點、寫入 50 點，被拒絕的 1 點；上傳另外算支數。full 是 YouTube 說用完了的那一種。 */
const spent = {units: 0, uploads: 0, full: ''}, WRITE = 50;
export const takeSpent = () => { const taken = {...spent}; Object.assign(spent, {units: 0, uploads: 0, full: ''}); return taken; };
async function paid(request, units = WRITE) {
  const response = await request;
  spent.units += response.ok ? units : 1;
  return response;
}
async function refusal(response, kind = 'units') {
  const error = (await response.text()).slice(0, 500);
  if (/quotaExceeded|dailyLimitExceeded/.test(error)) spent.full = kind;
  return {ok: false, status: response.status, error};
}
const get = (access, path, query) => paid(fetch(`${API}/${path}?${new URLSearchParams(query)}`, {headers: bearer(access)}), 1);

async function must(response, what) {
  if (!response.ok) throw new Error(`YouTube ${what} ${response.status} ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

/** 擁有者指定的固定欄位（web/js/fields.js 的 FIXED）放在 YouTube 的哪裡，沒有指定的不寫。 */
const fixedSnippet = ({audio, language, category}) => ({...(category && {categoryId: category}), ...(language && {defaultLanguage: language}), ...(audio && {defaultAudioLanguage: audio})});
const fixedStatus = ({license, embed}) => ({...(license && {license}), ...(embed && {embeddable: embed === 'yes'})});
const fixedPaid = ({paid}) => paid ? {paidProductPlacementDetails: {hasPaidProductPlacement: paid === 'yes'}} : {};

export function buildUpload({title, description, tags = [], privacy = 'private', publishAt = '', recordingDate = '', containsSyntheticMedia = false, fixed = {}}) {
  const body = {
    snippet: {title, description, tags, categoryId: '22', defaultLanguage: 'zh-TW', ...fixedSnippet(fixed)},
    // 預約公開的影片，在時間到以前一定是私人的。
    status: {
      privacyStatus: publishAt ? 'private' : privacy, ...(publishAt && {publishAt}), selfDeclaredMadeForKids: false, containsSyntheticMedia: Boolean(containsSyntheticMedia),
      license: 'youtube', embeddable: true, publicStatsViewable: true, ...fixedStatus(fixed),
    },
    ...fixedPaid(fixed),
    ...(recordingDate && {recordingDetails: {recordingDate: `${recordingDate}T00:00:00Z`}}),
  };
  return {body, query: new URLSearchParams({uploadType: 'resumable', part: Object.keys(body).join(), notifySubscribers: 'false'})};
}

/** 建立上傳工作，回傳要把檔案送去的網址。 */
export async function startUpload(access, {fileSize, mimeType, ...video}) {
  const {body, query} = buildUpload(video);
  const response = await fetch(`${UPLOAD}/videos?${query}`, {
    method: 'POST', body: JSON.stringify(body), headers: {...bearer(access, true), 'X-Upload-Content-Length': String(fileSize), 'X-Upload-Content-Type': mimeType || 'video/mp4'},
  });
  if (!response.ok) return refusal(response, 'uploads');
  spent.uploads++;
  const uploadUrl = response.headers.get('Location');
  return uploadUrl ? {ok: true, uploadUrl} : {ok: false, status: 502, error: 'no upload url'};
}

export const myChannel = async access => (await must(await get(access, 'channels', {part: 'snippet', mine: 'true'}), 'channel')).items?.[0];

/** 頻道的所有播放清單；每頁最多 50 個，最多讀 10 頁。 */
export async function listPlaylists(access) {
  const playlists = [];
  for (let page = 0, pageToken = ''; page < 10 && (!page || pageToken); page++) {
    const data = await must(await get(access, 'playlists', {part: 'snippet,status', mine: 'true', maxResults: '50', ...(pageToken && {pageToken})}), 'playlists');
    for (const {id, snippet, status} of data.items || []) playlists.push({id: String(id), title: String(snippet?.title || id), privacy: String(status?.privacyStatus || '')});
    pageToken = data.nextPageToken || '';
  }
  return playlists;
}

export async function insertPlaylist(access, title, privacy) {
  const response = await paid(fetch(`${API}/playlists?part=snippet,status`, {method: 'POST', headers: bearer(access, true), body: JSON.stringify({snippet: {title}, status: {privacyStatus: privacy}})}));
  if (!response.ok) return refusal(response);
  const {id, snippet} = await response.json();
  return {ok: true, playlist: {id: String(id), title: String(snippet?.title || title), privacy}};
}

/** 改播放清單的名稱，說明不變。已經在 YouTube 刪掉的不用改。 */
export async function renamePlaylist(access, id, title) {
  const response = await get(access, 'playlists', {part: 'snippet', id});
  if (!response.ok) return refusal(response);
  const [found] = (await response.json()).items || [];
  if (!found) return {ok: true};
  const {description = '', defaultLanguage} = found.snippet || {};
  const update = await paid(fetch(`${API}/playlists?part=snippet`, {method: 'PUT', headers: bearer(access, true), body: JSON.stringify({id, snippet: {title, description, ...(defaultLanguage && {defaultLanguage})}})}));
  if (!update.ok) return refusal(update);
  await update.body?.cancel();
  return {ok: true};
}

export async function setThumbnail(access, videoId, image, mimeType) {
  const response = await paid(fetch(`${UPLOAD}/thumbnails/set?${new URLSearchParams({videoId, uploadType: 'media'})}`, {method: 'POST', headers: {...bearer(access), 'Content-Type': mimeType}, body: image}));
  return response.ok ? {ok: true} : refusal(response);
}

/** first 為 true 時放到清單最前面；清單設定成自動排序時不能指定位置，改放到最後。 */
export async function insertPlaylistItem(access, playlistId, videoId, first = false) {
  const response = await paid(fetch(`${API}/playlistItems?part=snippet`, {
    method: 'POST', headers: bearer(access, true), body: JSON.stringify({snippet: {playlistId, resourceId: {kind: 'youtube#video', videoId}, ...(first && {position: 0})}}),
  }));
  if (response.ok) return {ok: true};
  const refused = await refusal(response);
  return first && refused.status === 400 && /manualSortRequired|position/i.test(refused.error) ? insertPlaylistItem(access, playlistId, videoId) : refused;
}

/** 影片在不在清單裡。查不到時回傳原因，不能當成「不在」，否則同一支會重複加進去；清單剛建立時 YouTube 可能還說找不到，那就是不在。 */
export async function inPlaylist(access, playlistId, videoId) {
  const response = await get(access, 'playlistItems', {part: 'id', playlistId, videoId, maxResults: '1'});
  if (!response.ok) return response.status === 404 ? false : refusal(response);
  return ((await response.json()).items || []).length > 0;
}

/** 從播放清單拿掉，影片本身不會動。本來就不在裡面，或清單已經刪掉，都算完成。 */
export async function removePlaylistItem(access, playlistId, videoId) {
  const response = await get(access, 'playlistItems', {part: 'id', playlistId, videoId, maxResults: '50'});
  if (!response.ok) return response.status === 404 ? {ok: true} : refusal(response);
  for (const {id} of (await response.json()).items || []) {
    const removed = await paid(fetch(`${API}/playlistItems?${new URLSearchParams({id})}`, {method: 'DELETE', headers: bearer(access)}));
    if (!removed.ok && removed.status !== 404) return refusal(removed);
    await removed.body?.cancel();
  }
  return {ok: true};
}

/** 頻道自己上傳過的影片（包含不公開與私人），新的在前，一次 50 支。 */
export async function listUploads(access, channelId, pageToken = '') {
  const response = await get(access, 'playlistItems', {part: 'snippet', playlistId: channelId.replace(/^UC/, 'UU'), maxResults: '50', ...(pageToken && {pageToken})});
  if (response.status === 404) return {items: [], next: ''}; // 還沒上傳過任何影片
  const data = await must(response, 'uploads');
  return {
    items: (data.items || []).map(({snippet}) => ({id: String(snippet?.resourceId?.videoId || ''), title: String(snippet?.title || ''), description: String(snippet?.description || '')})),
    next: String(data.nextPageToken || ''),
  };
}

export const GONE = '在 YouTube 找不到這支影片，可能已經刪除';
/** 額度、授權或 YouTube 本身的問題，換一支也一樣；其他的拒絕只影響那一支。 */
export const wide = ({status, error}) => [401, 429].includes(status) || status >= 500 || /quota|rateLimit|insufficientPermissions|SCOPE_INSUFFICIENT/i.test(error);
const whyNot = ({status}) => status === 403 ? '這支影片不屬於這個 YouTube 頻道' : `YouTube 不接受（${status}）`;
/** 更新時會把沒送的欄位恢復成預設值，所以其他設定要原樣送回。 */
const keptStatus = ({embeddable, license, publicStatsViewable, selfDeclaredMadeForKids, containsSyntheticMedia}) => ({embeddable, license, publicStatsViewable, selfDeclaredMadeForKids, containsSyntheticMedia});

/**
 * 改影片的瀏覽權限，一次最多 50 支，每支約 50 點額度。changed 是每支影片原本的狀態，之後才能恢復。
 * 額度用完或授權有問題時停在那一支（stopped），已經改好的照樣回報；其餘的拒絕只影響那一支（refused）。
 */
export async function changePrivacy(access, videos) {
  const result = {changed: {}, refused: {}};
  const response = await get(access, 'videos', {part: 'status', id: videos.map(({id}) => id).join(), maxResults: '50'});
  if (!response.ok) return {...result, stopped: await refusal(response)};
  const found = new Map(((await response.json()).items || []).map(({id, status = {}}) => [String(id), status]));
  for (const {id, privacy} of videos) {
    const status = found.get(id);
    if (!status) {
      result.refused[id] = GONE;
      continue;
    }
    // 還有預約公開時間的影片也要改：時間一到它就會自己公開。
    if (status.privacyStatus !== privacy || status.publishAt) {
      const update = await paid(fetch(`${API}/videos?part=status`, {
        method: 'PUT', headers: bearer(access, true),
        body: JSON.stringify({id, status: {privacyStatus: privacy, ...keptStatus(status)}}),
      }));
      if (!update.ok) {
        const stopped = await refusal(update);
        if (wide(stopped)) return {...result, stopped};
        result.refused[id] = whyNot(stopped);
        continue;
      }
      await update.body?.cancel();
    }
    result.changed[id] = String(status.privacyStatus || privacy);
  }
  return result;
}

/** 永久刪除影片，50 點額度。已經不在的也算完成。refused 是這支影片不能刪的原因；其他的拒絕要等一下再試。 */
export async function deleteVideo(access, id) {
  const response = await paid(fetch(`${API}/videos?${new URLSearchParams({id})}`, {method: 'DELETE', headers: bearer(access)}));
  if (response.ok || response.status === 404) { await response.body?.cancel(); return {ok: true}; }
  const refused = await refusal(response);
  return wide(refused) ? refused : {ok: false, refused: whyNot(refused)};
}

const same = (one, other) => Array.isArray(one) ? [...one].sort().join('\n') === [...other || []].sort().join('\n') : one === other;
/** next 裡有沒有和 now 不同的。 */
const differs = (next, now) => Object.entries(next).some(([name, value]) => !same(value, now[name]));
/**
 * 更新已經上傳的影片：標題、說明、標籤、拍攝日期（沒有給 title 就都不動），指定的固定欄位（fixed），以及封面。
 * 只送真的有改的部分，其他設定都不變；內容已經相同的不重送，所以做到一半停下來，再做一次也不會多花。
 * 改一次 50 點額度，不管改幾項；換封面另外 50 點。
 * 回傳 {ok: true, note}；refused 是這支影片不能改的原因；其他的拒絕（status, error）換一支也一樣，要等一下再試。
 */
export async function rewriteVideo(access, id, {title, description = '', tags = [], recordingDate = '', containsSyntheticMedia = false, cover = null, fixed = {}}) {
  const promo = fixedPaid(fixed), response = await get(access, 'videos', {part: ['snippet', 'status', 'recordingDetails', ...Object.keys(promo)].join(), id});
  if (!response.ok) return refusal(response);
  const [video] = (await response.json()).items || [];
  if (!video) return {ok: false, refused: GONE};
  const {snippet = {}, status = {}, recordingDetails = {}} = video;
  const words = {title: snippet.title, description: snippet.description || '', tags: snippet.tags || []}, body = {};
  const text = {...(title !== undefined && {title, description, tags}), ...fixedSnippet(fixed)}, setting = {...(containsSyntheticMedia && {containsSyntheticMedia: true}), ...fixedStatus(fixed)};
  if (differs(text, {...snippet, ...words})) {
    const {categoryId = '22', defaultLanguage = 'zh-TW', defaultAudioLanguage} = snippet;
    body.snippet = {...words, categoryId, defaultLanguage, ...(defaultAudioLanguage && {defaultAudioLanguage}), ...text};
  }
  // YouTube 讀取時不回報「AI 使用」有沒有勾，送 status 又可能把它清掉，所以沒有要改的就整個不送。
  if (differs(setting, status)) {
    const {privacyStatus, publishAt} = status;
    body.status = {privacyStatus, ...(Date.parse(publishAt) > Date.now() && {publishAt}), ...keptStatus(status), ...setting};
  }
  if (title !== undefined && recordingDate && String(recordingDetails.recordingDate || '').slice(0, 10) !== recordingDate) body.recordingDetails = {recordingDate: `${recordingDate}T00:00:00Z`};
  // 還沒有聲明過和「不含」讀起來可能一樣，所以指定「不含」時一律送出，才不會留空白。
  if (promo.paidProductPlacementDetails && !(fixed.paid === 'yes' && video.paidProductPlacementDetails?.hasPaidProductPlacement)) Object.assign(body, promo);
  if (Object.keys(body).length) {
    const update = await paid(fetch(`${API}/videos?${new URLSearchParams({part: Object.keys(body).join()})}`, {method: 'PUT', headers: bearer(access, true), body: JSON.stringify({id, ...body})}));
    if (!update.ok) {
      const refused = await refusal(update);
      return wide(refused) ? refused : {ok: false, refused: whyNot(refused)};
    }
    await update.body?.cancel();
  }
  const changed = cover ? await setThumbnail(access, id, cover.image, cover.mimeType) : {ok: true};
  if (changed.ok) return {ok: true, note: ''};
  // 短時間換太多封面時 YouTube 會要求等一下，不是額度用完。
  if (/uploadRateLimitExceeded/.test(changed.error)) return {...changed, busy: true};
  if (wide(changed)) return changed;
  return {ok: true, note: changed.status === 403 ? '封面沒有換：YouTube 頻道要先完成電話驗證' : '封面沒有換：YouTube 不接受這張圖'};
}
