/**
 * 影片的完整資料。每支影片旁邊有一個同名的 .json：
 * - upload 是同步到影音平台時實際使用的標題與說明，以這裡為準；
 * - video 是檔案與帳號，stats 是讀清單時的互動數字，wechat 是微信給的全部欄位。
 * 雲端硬碟的「說明」只是給人看的，不會拿來同步。資料庫另外留一份，檔案不見或改壞時使用。
 */

const taipei = seconds => seconds ? new Date((seconds + 28800) * 1000).toISOString().replace('.000Z', '+08:00') : '';
const megabytes = bytes => `${(bytes / 1048576).toFixed(1)} MB`;
const number = value => Number(value || 0).toLocaleString('en-US');
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;
const lines = (...rows) => rows.filter(([, value]) => value).map(([label, value]) => `${label}：${value}`).join('\n');

/** 【原始資料】裡可以選擇要不要帶到平台的部分。其他的（來源、原作者、原發布時間）一定會帶，上傳中斷時要靠發布時間找回同一支。 */
const LINK = /^原始連結：/, QUALITY = /^(畫質|位元率)：/;
/** 說明可以另外選的部分，technical 預設不帶。 */
export const PARTS = ['link', 'quality', 'technical'];

/** 微信的原始資料裡，實際下載到的那個版本：大小和檔案最接近的。 */
function versionOf(raw, size) {
  const specs = (raw?.objectDesc?.media?.[0]?.spec || []).map(spec => ({...spec, size: Number(JSON.stringify(spec?.bypass ?? '').match(/size_ps\D+(\d+)/)?.[1]) || 0}));
  return specs.sort((a, b) => Math.abs(a.size - size) - Math.abs(b.size - size))[0] || {};
}

/** 補上存檔時還沒有的資料：以前存的沒有畫質，公開連結是後來才取得的，技術資料來自微信的原始資料。 */
export function enrich(draft, {id = '', raw = null, share = '', size = 0, width = 0, height = 0, duration = 0, lists = []}) {
  const spec = versionOf(raw, size), media = raw?.objectDesc?.media?.[0] || {}, seconds = spec.durationMs / 1000 || duration;
  const original = size > 0 && size === Number(media.fileSize);
  let notes = (draft.notes || '【原始資料】\n來源：微信視頻號').split('\n');
  if (share) {
    notes = notes.filter(line => !LINK.test(line));
    notes.splice(notes.findLastIndex(line => /^(【原始資料】|來源：)/.test(line)) + 1, 0, `原始連結：${share}`);
  }
  // 檔案的大小與版本最準，知道的就照實際的重寫：換成更高畫質的檔案後，舊的數字才不會留著。
  const put = (label, value) => { if (value) notes = [...notes.filter(line => !line.startsWith(`${label}：`)), `${label}：${value}`]; };
  const wide = width || spec.width, high = height || spec.height, codec = {h264: 'H.264', h265: 'H.265', hevc: 'H.265'}[spec.codingFormat];
  put('畫質', size > 0 && wide && high && `${wide}×${high}${codec ? `（${codec}）` : ''}`);
  put('位元率', size > 0 && seconds && `${number(Math.round(size * 8 / seconds / 1000))} kbps`);
  const technical = lines(
    ['影片編號', id], ['影片長度', seconds && clock(seconds)], ['檔案大小', size > 0 && megabytes(size)], ['微信版本', spec.fileFormat],
    ['影像', [codec, spec.vfps && `${spec.vfps} fps`, spec.videoBitrate && `${number(spec.videoBitrate)} kbps`].filter(Boolean).join('・')], ['聲音', spec.audioBitrate && `${number(spec.audioBitrate)} kbps`],
    // 微信多半不開放下載作者上傳的檔案，不是存到的畫質；只有部分舊影片（xV0）給的就是原檔，大小會完全相同。
    [original ? '作者上傳的原檔（就是存到的這個檔案）' : '作者上傳的原檔（微信不開放下載）', Number(media.fileSize) > 0 && [media.width && `${media.width}×${media.height}`, megabytes(media.fileSize), media.bitrate && `${number(Math.round(media.bitrate / 1000))} kbps`].filter(Boolean).join('・')],
    ['檔案指紋（MD5）', media.md5Sum], ['微信合集', lists.join('、')], ['認證', raw?.contact?.authInfo?.authProfession], ['發布地區', raw?.ipRegionInfo?.regionText],
  );
  return {...draft, notes: notes.join('\n'), technical: technical ? `【技術資料】\n${technical}` : draft.technical || ''};
}

/** 上傳到平台的說明。parts 是另外選了要帶哪些，見 PARTS。 */
export function compose({caption, notes, technical}, parts = ['link', 'quality']) {
  const kept = (notes || '').split('\n').filter(line => (parts.includes('link') || !LINK.test(line)) && (parts.includes('quality') || !QUALITY.test(line))).join('\n');
  return [caption, kept, parts.includes('technical') && technical].filter(Boolean).join('\n\n');
}

/** 讀清單時的互動數字。微信的 fav 是拇指（讚），like 是愛心。 */
const statsOf = raw => raw && {讚: raw.favCount, 愛心: raw.likeCount, 轉發: raw.forwardCount, 留言: raw.commentCount};

/** 雲端硬碟的「說明」：看得懂的都放，只給人看。 */
export function readable(draft, raw) {
  const stats = lines(...Object.entries(statsOf(raw) || {}).map(([label, value]) => [label, value !== undefined && number(value)]));
  return [compose(draft, PARTS), stats && `【互動數字】（讀取清單時）\n${stats}`].filter(Boolean).join('\n\n');
}

/** 檔案比微信列出的最高版本小超過這個比例，就算不是最高畫質。 */
export const NEARLY = 0.995;

const FORMAT = 'starry-download/video/1';
/** 資料檔的內容。 */
export const recordOf = (draft, {id, raw, share, size, best, width, height, duration, published, account, lists, fileId, coverId}) => `${JSON.stringify({
  format: FORMAT,
  readme: '繁星捕手的影片資料，同步到影音平台時讀 upload 這一段。要改標題或說明，改 upload 裡的文字就好；格式改壞時會改用資料庫裡的備份。',
  upload: Object.fromEntries(['title', 'guessed_title', 'caption', 'notes', 'technical', 'tags', 'recording_date'].filter(name => draft[name] !== undefined).map(name => [name, draft[name]])),
  video: {
    id, account, publishedAt: taipei(published), duration, lists, wechatUrl: share || '',
    file: {drive: fileId, cover: coverId, bytes: size, width, height, isBest: !best || size >= best * NEARLY},
  },
  stats: statsOf(raw), wechat: raw,
}, null, 2)}\n`;

/** 從資料檔讀出上傳要用的資料；不是我們的格式、改壞了就回傳 null，改用資料庫裡的。 */
export function readRecord(text) {
  let found;
  try { found = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return null; }
  const {format, upload} = found || {}, words = value => typeof value === 'string';
  if (format !== FORMAT || !upload || !words(upload.title) || !upload.title.trim() || !words(upload.caption) || !words(upload.notes) || !Array.isArray(upload.tags) || !upload.tags.every(words)) return null;
  return upload;
}
