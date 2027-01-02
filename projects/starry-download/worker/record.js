/**
 * 影片的完整資料。每支影片旁邊有一個同名的 .json：
 * - 「中文欄位」是同步到影音平台時實際使用的資料，以這裡為準。每一項在各平台放到哪裡，見 web/js/fields.js；
 * - video 是檔案與帳號，wechat 是微信給的全部欄位。
 * 雲端硬碟的「說明」只是給人看的，不會拿來同步。資料庫另外留一份，檔案不見或改壞時使用。
 */
import {LINES, NOTHING, tagLine, tagsOf} from '../web/js/fields.js';

const taipei = seconds => seconds ? new Date((seconds + 28800) * 1000).toISOString().replace('.000Z', '+08:00') : '';
const megabytes = bytes => `${(bytes / 1048576).toFixed(1)} MB`;
const number = value => Number(value || 0).toLocaleString('en-US');
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;
const together = (...parts) => parts.filter(Boolean).join('・');
const PLACES = {
  Beijing: '北京', Tianjin: '天津', Hebei: '河北', Shanxi: '山西', 'Inner Mongolia': '內蒙古', Liaoning: '遼寧', Jilin: '吉林', Heilongjiang: '黑龍江', Shanghai: '上海', Jiangsu: '江蘇', Zhejiang: '浙江', Anhui: '安徽',
  Fujian: '福建', Jiangxi: '江西', Shandong: '山東', Henan: '河南', Hubei: '湖北', Hunan: '湖南', Guangdong: '廣東', Guangxi: '廣西', Hainan: '海南', Chongqing: '重慶', Sichuan: '四川', Guizhou: '貴州', Yunnan: '雲南',
  Tibet: '西藏', Shaanxi: '陝西', Gansu: '甘肅', Qinghai: '青海', Ningxia: '寧夏', Xinjiang: '新疆', 'Hong Kong': '香港', Macao: '澳門', Taiwan: '台灣', Japan: '日本',
};

/** 微信的原始資料裡，實際下載到的那個版本：大小和檔案最接近的。 */
function versionOf(raw, size) {
  const specs = (raw?.objectDesc?.media?.[0]?.spec || []).map(spec => ({...spec, size: Number(JSON.stringify(spec?.bypass ?? '').match(/size_ps\D+(\d+)/)?.[1]) || 0}));
  return specs.sort((a, b) => Math.abs(a.size - size) - Math.abs(b.size - size))[0] || {};
}

/** 微信的提示是英文，而且同一個位置也會放別的內容（例如「作者的第一條萬讚」）。 */
const aboutAi = text => !/\bAI\b/.test(text) ? '' : /watermark/i.test(text) ? '可能有 AI 浮水印' : /may/i.test(text) ? '可能含有 AI 生成的內容' : '作者標示含有 AI 生成的內容';

/** 【原始資料】【技術資料】這種一行一項的文字 → {名稱: 內容}。以前存的只有文字。 */
const NAMED = {'微信合集': '微信合集', '檔案指紋（MD5）': '檔案指紋', '作者上傳的原檔（微信不開放下載）': '作者原檔', '作者上傳的原檔（就是存到的這個檔案）': '作者原檔'};
const readLines = text => Object.fromEntries((text || '').split('\n').map(line => line.match(/^([^：【]+)：(.+)$/)).filter(Boolean).map(([, name, value]) => [NAMED[name] || name, value]));

/** 原始資料裡要轉成繁體的內容；帳號名稱維持原文，才搜尋得到。 */
export const foreign = raw => {
  const {location, posterLocation, event, followPostInfo, extReading} = raw?.objectDesc || {};
  return [raw?.contact?.authInfo?.authProfession, raw?.ipRegionInfo?.regionText, location?.city || posterLocation?.city, event?.eventName, followPostInfo?.musicInfo?.name, followPostInfo?.musicInfo?.artist, extReading?.title].filter(text => /[\u4e00-\u9fff]/.test(text));
};

/** 從微信的原始資料與實際的檔案整理出每一個中文欄位；沒有內容的不列。 */
function read({id, raw, share, size, width, height, duration, published, lists, say}) {
  const spec = versionOf(raw, size), about = raw?.objectDesc || {}, media = about.media?.[0] || {}, seconds = spec.durationMs / 1000 || duration, song = about.followPostInfo?.musicInfo || {};
  const codec = {h264: 'H.264', h265: 'H.265', hevc: 'H.265'}[spec.codingFormat], [wide, high] = [width || spec.width, height || spec.height], region = raw?.ipRegionInfo?.regionText;
  const local = text => say.get(text) || text, place = about.location?.city || about.posterLocation?.city;
  const count = value => value === undefined ? '' : number(value), stats = raw || {};
  return {
    原發布時間: taipei(published).slice(0, 19).replace('T', ' '),
    來源: '微信視頻號', 原始連結: share, 原作者: raw?.contact?.nickname || raw?.nickname, 認證: local(raw?.contact?.authInfo?.authProfession),
    公眾號: raw?.contact?.bindInfo?.map(item => item.bizInfo?.info?.[0]?.bizNickname).find(Boolean), 發布地區: PLACES[region] || local(region), 標記地點: local(place),
    微信合集: lists.join('、'), 參加的活動: local(about.event?.eventName), 提到的帳號: (about.mentionedUser || []).map(({nickname}) => nickname).filter(Boolean).join('、'),
    背景音樂: together(local(song.name), local(song.artist)), 延伸閱讀: [local(about.extReading?.title), about.extReading?.link].filter(Boolean).join(' '), 'AI 標示': aboutAi(raw?.objectExtend?.dynamicReason?.dynamicReason || ''),
    // 微信的 fav 是拇指（讚），like 是愛心。
    讚: count(stats.favCount), 愛心: count(stats.likeCount), 收藏: count(stats.objectExtend?.favInfo?.starFavCount), 轉發: count(stats.forwardCount), 留言: count(stats.commentCount), 彈幕: count(stats.objectExtend?.monotonicData?.countInfo?.bulletcommentCount),
    // 檔案的大小與版本最準，照實際的寫：換成更高畫質的檔案後，舊的數字才不會留著。
    畫質: size > 0 && wide && high ? `${wide}×${high}${codec ? `（${codec}）` : ''}` : '', 位元率: size > 0 && seconds ? `${number(Math.round(size * 8 / seconds / 1000))} kbps` : '',
    影片長度: seconds ? clock(seconds) : '', 檔案大小: size > 0 ? megabytes(size) : '', 微信版本: spec.fileFormat,
    影像: together(codec, spec.vfps && `${spec.vfps} fps`, spec.videoBitrate && `${number(spec.videoBitrate)} kbps`), 聲音: spec.audioBitrate ? `${number(spec.audioBitrate)} kbps` : '',
    // 原檔的位元率有兩種單位：早期的影片是 bps（35 萬以上），後來的是 kbps（2 萬以下）。
    // 微信多半不開放下載作者上傳的檔案，這不是存到的畫質；只有部分舊影片（xV0）給的就是原檔，大小會完全相同。
    作者原檔: Number(media.fileSize) > 0 ? `${together(media.width && `${media.width}×${media.height}`, megabytes(media.fileSize), media.bitrate && `${number(Math.round(media.bitrate / (media.bitrate < 100000 ? 1 : 1000)))} kbps`)}（${size === Number(media.fileSize) ? '存到的就是這個檔案' : '微信不開放下載'}）` : '',
    檔案指紋: media.md5Sum, 影片編號: id,
  };
}

const filled = fields => Object.fromEntries(Object.entries(fields).filter(([, value]) => value).map(([name, value]) => [name, String(value)]));
/** 寫成一行一項的文字，照固定的順序。 */
const written = (title, fields, wanted) => {
  const rows = LINES.filter(field => wanted(field) && fields[field.name]).map(({name}) => `${name}：${fields[name]}`);
  return rows.length ? `【${title}】\n${rows.join('\n')}` : '';
};
const basic = ({id, group, on}) => on === true && (id === 'published' || group !== 'main');

/**
 * 把每個欄位補齊。before 是我們上次寫的，draft 可能是從資料檔讀回來、擁有者改過的：改過或刪掉的欄位記在 own，之後更新時不會蓋掉。
 * about.say 是 {原文: 繁體}，見 foreign。notes 與 technical 是「一鍵上傳」與 API 用的文字，內容相同。
 */
export function enrich(draft, about = {}, before = draft) {
  const {id = '', raw = null, share = '', size = 0, width = 0, height = 0, duration = 0, published = 0, lists = [], say = new Map()} = about, last = before.fields, edited = draft.fields || {};
  const fresh = {...readLines(draft.notes), ...readLines(draft.technical), ...!raw && last, ...filled(read({id, raw, share, size, width, height, duration, published, lists, say}))};
  const changed = last && draft !== before ? [...new Set([...Object.keys(last), ...Object.keys(edited)])].map(name => [name, edited[name] || '']).filter(([name, value]) => value !== (last[name] || '') && value !== (fresh[name] || '')) : [];
  const own = {...before.own, ...Object.fromEntries(changed)}, fields = {...fresh, ...own};
  return {
    ...before, ...draft, fields, ...(Object.keys(own).length && {own}), notes: written('原始資料', fields, basic), technical: written('技術資料', fields, field => field.group !== 'main' && field.group !== 'stats' && !basic(field)),
    recording_date: fields['原發布時間']?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || draft.recording_date || '',
  };
}

/** 雲端硬碟的「說明」：看得懂的都放，只給人看。about 的 extras 與 topic 見 web/js/fields.js 的 tagsOf。 */
export const readable = ({caption, tags, notes, technical, fields}, {extras = NOTHING, topic} = {}) => [caption, tagLine(tagsOf(extras, {tags, topic}), caption), notes, written('互動數字（讀取清單時）', fields, ({group}) => group === 'stats'), technical].filter(Boolean).join('\n\n');

/** 檔案比微信列出的最高版本小超過這個比例，就算不是最高畫質。 */
export const NEARLY = 0.995;

const [FORMAT, OLD] = ['starry-download/video/2', 'starry-download/video/1'];
/** 系統自動加上的標籤另外列在這一項，讀回來時才分得出哪些是作者寫的：換了播放清單，舊的名稱才不會留著。 */
const ADDED = '自動加上的標籤';
const plainTag = tag => tag.replace(/^[#＃]+/, '').trim(), key = tag => tag.toLowerCase();
function hashed(author, extras, topic) {
  const mine = new Set(author.map(key)), all = tagsOf(extras, {tags: author, topic}), added = all.filter(tag => !mine.has(key(tag))), write = tags => tags.map(tag => `#${tag}`);
  return {標籤: write(all), ...(added.length && {[ADDED]: write(added)})};
}
/** 資料檔的內容。 */
export const recordOf = (draft, {id, raw, share, size, best, width, height, duration, published, account, lists, fileId, coverId, extras = NOTHING, topic}) => `${JSON.stringify({
  format: FORMAT,
  readme: '繁星捕手的影片資料，同步到影音平台時讀「中文欄位」這一段。要改標題、說明文字或任何一項，改裡面的文字就好；格式改壞時會改用資料庫裡的備份。',
  中文欄位: {標題: draft.title, 說明文字: draft.caption || '', ...hashed(draft.tags || [], extras, topic), ...Object.fromEntries(LINES.filter(({name}) => draft.fields[name]).map(({name}) => [name, draft.fields[name]]))},
  video: {
    id, account, publishedAt: taipei(published), duration, lists, wechatUrl: share || '',
    file: {drive: fileId, cover: coverId, bytes: size, width, height, isBest: !best || size >= best * NEARLY},
  },
  wechat: raw,
}, null, 2)}\n`;

const words = value => typeof value === 'string';
/** 從資料檔讀出上傳要用的資料；不是我們的格式、改壞了就回傳 null，改用資料庫裡的。 */
export function readRecord(text) {
  let found;
  try { found = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return null; }
  if (found?.format === OLD) {
    const {upload} = found;
    return upload && words(upload.title) && upload.title.trim() && words(upload.caption) && words(upload.notes) && Array.isArray(upload.tags) && upload.tags.every(words) ? upload : null;
  }
  const {標題: title, 說明文字: caption, 標籤: tags, [ADDED]: added = [], ...fields} = found?.中文欄位 || {};
  if (found?.format !== FORMAT || !words(title) || !title.trim() || !words(caption) || !Array.isArray(tags) || !tags.every(words) || !Array.isArray(added) || !added.every(words) || !Object.values(fields).every(words)) return null;
  const ours = new Set(added.map(tag => key(plainTag(tag))));
  return {title, caption, tags: [...new Set(tags.map(plainTag).filter(tag => tag && !ours.has(key(tag))))], fields};
}
