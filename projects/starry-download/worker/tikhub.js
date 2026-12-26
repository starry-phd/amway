/**
 * 透過 TikHub（https://docs.tikhub.io ，付費服務）讀取視頻號帳號的合集與影片。
 * 微信沒有對外提供帳號的影片清單；分享連結一次只能看到一支。每次查詢 0.01 美元，失敗不收費。
 * 欄位以官方規格 https://api.tikhub.io/openapi.json 為準；影片用 raw 格式，才有封面與各種畫質。
 */
const BASE = 'https://api.tikhub.io/api/v1';
/**
 * 微信沒有公布下載網址能用多久（其他供應商說約一天），所以不自己設期限，直接試。
 * 超過這個天數的一定清掉，不讓帶授權的網址一直留在資料庫。
 */
export const KEEP_LINKS = 30 * 24 * 3600 * 1000;
const PATIENCE = 45000; // 官方說微信回應慢，太早放棄可能已經扣款卻拿不到資料

export class TikhubError extends Error {
  constructor(status, message, wait = 0) {
    super(message);
    this.status = status;
    this.wait = wait; // 多久之後再試（毫秒），0 由呼叫端決定
  }
}

const reason = status => ({
  400: 'TikHub 不接受這個查詢', 401: 'TikHub 金鑰不正確或已停用，請重新貼上', 402: 'TikHub 餘額不足，請先儲值（贈送的試用額度不能查視頻號）', 403: 'TikHub 拒絕存取，請確認金鑰有開啟微信視頻號權限', 429: 'TikHub 說查詢太頻繁，稍後會自動再試',
})[status] || `TikHub 暫時無法使用（${status}），稍後會自動再試`;

/** 換一支影片也一樣會失敗的錯誤：要停下來等，不能算在影片頭上。 */
export const isAccountError = error => error instanceof TikhubError && [401, 402, 403, 429].includes(error.status);

/** 微信的編號有 20 位數，超過 JavaScript 數字的精確範圍，要保留原本的文字。 */
export const parse = text => JSON.parse(text, (_name, value, context) =>
  typeof value === 'number' && !Number.isSafeInteger(value) && /^\d+$/.test(context?.source ?? '') ? context.source : value);

async function call(key, method, path, body) {
  let response, text;
  try {
    response = await fetch(BASE + path, {
      method, signal: AbortSignal.timeout(PATIENCE), body: body && JSON.stringify(body),
      headers: {Authorization: `Bearer ${key}`, Accept: 'application/json', ...(body && {'Content-Type': 'application/json'})},
    });
    text = await response.text();
  } catch {
    throw new TikhubError(0, 'TikHub 沒有回應，稍後會自動再試');
  }
  if (!response.ok) {
    console.error('TikHub refused', path, response.status, text.slice(0, 300));
    throw new TikhubError(response.status, reason(response.status));
  }
  try { return parse(text); } catch { throw new TikhubError(502, reason(502)); }
}

/** 付費查詢。payer 是 usage.js 的 {key, paid}，成功就扣款，所以馬上記帳。回應裡的 params 是我們送出去的參數，只留下真正的結果。 */
async function channels({key, paid}, name, body) {
  const {data} = await call(key, 'POST', `/wechat_channels/v2/${name}`, body);
  await paid(name);
  return data ?? {};
}

/** 由外到內找第一個符合的資料。各介面把內容包了幾層並不一致，文件也沒有寫清楚。 */
function search(data, fits) {
  for (let level = [data]; level.length;) {
    for (const item of level) if (fits(item)) return item;
    level = level.flatMap(item => Object.values(item).filter(value => value && typeof value === 'object'));
  }
}
const has = name => item => !Array.isArray(item) && item[name] !== undefined && item[name] !== null;
/** 最外層的優先；同一層有好幾種寫法時，依 names 的順序。 */
const find = (data, ...names) => {
  const item = search(data, value => names.some(name => has(name)(value)));
  return item?.[names.find(name => has(name)(item))];
};

const withToken = (url, token) => {
  if (!url || !token) return url || '';
  return url + (/^[?&]/.test(token) ? (url.includes('?') ? '&' : '?') + token.slice(1) : (url.includes('?') ? '&' : '?') + token);
};
const secure = url => String(url || '').replace(/^http:/i, 'https:');

/**
 * 可以長期保存的原始資料：每個欄位都留，只去掉下載授權、金鑰、其他使用者的留言名單和空白欄位。
 * 說明是創作者寫的文字，裡面的網址保持原樣；其他網址去掉會過期的簽章。
 */
const PRIVATE = /token|decode_?key|nonce|encrypt|cookie|session|signature|buffer|^(comment|like|fav|forward)\w*list$/i;
export function archive(value, name = '') {
  if (typeof value === 'string') return name === 'description' ? value : value.replace(/(https?:\/\/[^\s"'<>?#]+)[?#][^\s"'<>]*/g, '$1');
  if (Array.isArray(value)) return value.map(item => archive(item));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !PRIVATE.test(key)).map(([key, item]) => [key, archive(item, key)])
    .filter(([, item]) => item !== null && item !== '' && !(typeof item === 'object' && !Object.keys(item).length)));
}

/** 說明裡的 # 標籤，規則和 server/youtube_draft.py 的 hashtags 相同。 */
export const hashtags = text => [...new Set(Array.from(String(text ?? '').matchAll(/[#＃]([^\s#＃,，。、；;！!？?<>]+)/g), ([, tag]) => tag))];

/** 微信列出的最高畫質檔案有多大（bytes），下載後用來核對；0 是沒有寫。先比解析度（差不到 3% 算一樣大，和 server/wechat_quality.py 相同），再比大小，HEVC 同樣畫質的檔案比較小。 */
export const bestSize = specs => bestSpec(specs).size;
/** 可以下載的最高畫質：{size, width, height}，不知道的是 0。 */
export function bestSpec(specs) {
  const sizes = (Array.isArray(specs) ? specs : []).map(spec => ({
    width: spec?.width || 0, height: spec?.height || 0, area: (spec?.width || 0) * (spec?.height || 0), hevc: /265|hevc/i.test(spec?.codingFormat), size: Number(JSON.stringify(spec?.bypass ?? '').match(/size_ps\D+(\d+)/)?.[1]) || 0,
  })).filter(({size}) => size);
  const most = Math.max(...sizes.map(({area}) => area)), area = item => item.area >= most * 0.97 ? most : item.area;
  return sizes.sort((a, b) => area(b) - area(a) || b.size * (b.hevc ? 1.5 : 1) - a.size * (a.hevc ? 1.5 : 1)).map(({size, width, height}) => ({size, width, height}))[0] || {size: 0, width: 0, height: 0};
}

/** 影片的共同格式。link 是繁星捕手解析用的網址，有時效、帶授權：只可保存在 downloadstarry_sync_links 與 downloadstarry_original_links，不可寫進紀錄或回傳給網頁。 */
export function toVideo(item, known = {}) {
  const about = item.objectDesc || {};
  const media = about.media?.[0] || {};
  const description = String(about.description ?? item.title ?? '');
  // 創作者自己填的「短標題」。官方規格沒有寫，微信的原始資料裡是 [{shortTitle: '…'}]，沒有填就沒有。
  const named = Array.isArray(about.shortTitle) ? about.shortTitle.map(part => part?.shortTitle).find(Boolean) : about.shortTitle;
  const name = typeof named === 'string' ? named.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
  const publishedAt = known.publishedAt || Number(item.createtime ?? item.createTime ?? item.create_time) || 0;
  // 完整的封面最好。沒有時（多半是 2021～2023 年的影片）把其餘的都附上，下載時比較實際大小，取最大的。
  const covers = (media.fullCoverUrl ? ['fullCoverUrl'] : ['coverUrl', 'fullThumbUrl', 'thumbUrl']).filter(field => media[field]).map(field => ['cover', secure(withToken(media[field], media[`${field}Token`]))]);
  const url = secure(withToken(media.url, media.urlToken));
  const type = Number(media.mediaType ?? about.mediaType);
  const duration = Math.round(Number(media.videoPlayLen ?? media.duration ?? media.spec?.[0]?.durationMs / 1000)) || 0; // 秒；0 是不知道
  return {
    id: String(item.id ?? ''), nonce: String(item.objectNonceId ?? ''), name, title: name || description.replace(/\s+/g, ' ').trim().slice(0, 300), tags: hashtags(description), publishedAt,
    isVideo: !type || type === 4, duration, best: Math.min(bestSize(media.spec), Number(media.fileSize) || Infinity), raw: archive(item),
    link: url && `${url}#${new URLSearchParams([...Object.entries({
      key: media.decodeKey ?? '', ...(name && {name}), title: description.slice(0, 1500), time: String(publishedAt || ''), author: item.contact?.nickname || item.nickname || known.author || '',
      formats: (media.spec || []).map(spec => spec.fileFormat).filter(Boolean).join(','),
    }), ...covers])}`,
  };
}

const isVideoItem = item => has('objectDesc')(item);

/** more 是「還有下一頁」的欄位；空的表示沒有可靠的欄位，由呼叫端判斷哪裡是最後一頁。 */
function toPage(data, more, author) {
  const items = search(data, value => Array.isArray(value) && value.some(item => item && isVideoItem(item))) || [];
  return {videos: items.filter(item => item && isVideoItem(item)).map(item => toVideo(item, {author})).filter(video => video.id), next: !more || find(data, more) ? String(find(data, 'lastBuffer', 'last_buffer') || '') : ''};
}

/**
 * 剩餘金額（美元）；金鑰不正確時丟出錯誤。這個查詢不收費。
 * 只算儲值的部分：視頻號的介面不接受贈送的試用額度（free_credit），官方標示 allow_free_credit: false。
 */
export async function balance(key) {
  const data = await call(key, 'GET', '/tikhub/user/get_user_info');
  const paid = Number(find(data, 'balance') ?? NaN);
  return Number.isFinite(paid) ? paid : null;
}

/** 今天（美國西岸的日期）各介面的收費次數與金額。這個查詢不收費。視頻號的介面只留名稱，其他的保留完整路徑。 */
export async function todayUsage(key) {
  const data = search(await call(key, 'GET', '/tikhub/user/get_user_daily_usage'), has('uri_counts')) || {};
  const counts = Object.entries(data.uri_counts || {}).filter(([uri, count]) => count > 0 && !uri.startsWith('/api/v1/tikhub/'));
  return {day: String(data.date ?? '').slice(0, 10), usd: Number.isFinite(Number(data.usage)) ? Number(data.usage) : null, counts: Object.fromEntries(counts.map(([uri, count]) => [uri.replace('/api/v1/wechat_channels/v2/', ''), Number(count)]))};
}

/**
 * 影片分享連結或 sph 開頭的影音號 ID → 查詢用的帳號代碼。
 * 分享連結比較可靠：TikHub 是用微信搜尋來找 ID，有些帳號明明存在也找不到（2026-12 實際遇過）。
 */
export async function account(payer, from) {
  const data = await (/^https:/.test(from) ? channels(payer, 'fetch_video_detail', {share_url: from, raw: false}) : channels(payer, 'fetch_channel_id_to_username', {channel_id: from, raw: false}));
  const username = String(find(data, 'username') || '');
  return username ? {username, name: String(find(data, 'nickname') || '視頻號')} : null;
}

export async function collections(payer, username) {
  const data = await channels(payer, 'fetch_user_collections', {username, raw: false});
  return (find(data, 'collections') || []).map(item => ({
    id: String(item.topic_id ?? ''), topic: String(item.name ?? ''), type: Number(item.topic_type) || 16, total: Number(item.feed_count) || 0,
  })).filter(item => item.id);
}

export async function collectionPage(payer, {username, name}, {id, topic, type}, buffer) {
  return toPage(await channels(payer, 'fetch_collection_videos', {topic_id: id, topic, username, topic_type: type, ...(buffer && {last_buffer: buffer}), raw: true}), 'downContinueFlag', name);
}

export async function accountPage(payer, {username, name}, buffer) {
  const data = await channels(payer, 'fetch_user_videos', {username, ...(buffer && {last_buffer: buffer}), raw: true});
  // 文件說用 upContinueFlag 判斷，但它一直是 0（2026-12 實際只讀到第一頁就停）。
  return {...toPage(data, '', name), total: Number(find(data, 'feedsCount')) || 0};
}

/** 影片編號 → 分享連結（https://weixin.qq.com/sph/…），微信不給時是空字串。 */
export async function shareLink(payer, id) {
  const url = String(find(await channels(payer, 'fetch_video_share_url', {object_id: id, raw: false}), 'share_url', 'feedH5Url') || '');
  return /^https:\/\/weixin\.qq\.com\/sph\/[\w-]+$/.test(url) ? url : '';
}

/** 由分享連結（https://weixin.qq.com/sph/…）取得影片。 */
export async function sharedVideo(payer, url) {
  const item = search(await channels(payer, 'fetch_video_detail', {share_url: url, raw: true}), isVideoItem);
  return item ? toVideo(item) : null;
}

/** 由影片編號取得影片，不必先查分享連結。nonce 可以提高找到的機會，TikHub 只收數字的部分。回來的不是同一支就當作沒找到。 */
export async function videoById(payer, id, nonce = '') {
  const item = search(await channels(payer, 'fetch_video_detail', {object_id: id, ...(/^\d+/.test(nonce) && {object_nonce_id: nonce.match(/^\d+/)[0]}), raw: true}), isVideoItem), video = item && toVideo(item);
  return video?.id === id ? video : null;
}
