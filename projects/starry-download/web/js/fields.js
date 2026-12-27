/**
 * 欄位對應：資料檔（.json）裡的每一項，中文叫什麼、在各平台放到哪裡。網頁的設定與預覽、伺服器實際上傳都用這一份。
 * 有專屬欄位的放專屬欄位，其餘一律寫進說明。
 */
export const TARGETS = {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee'};
export const GROUPS = {main: '影片內容', origin: '來源', stats: '互動數字', file: '畫質與檔案'};
export const NOTE = '說明';

const every = place => Object.fromEntries(Object.keys(TARGETS).map(name => [name, place]));
/**
 * own 是平台的專屬欄位，沒有列的平台寫進說明；also 是專屬欄位以外，說明也要寫一次的平台。
 * must 是一定要放的平台與原因，on 是原廠設定要不要放，只有某些平台要放時列出平台。
 */
export const FIELDS = [
  {id: 'title', name: '標題', group: 'main', own: every('標題'), must: every('每支影片都要有標題')},
  {id: 'caption', name: '說明文字', group: 'main', on: true},
  {id: 'tags', name: '標籤', group: 'main', on: true, own: {youtube: '標籤', odysee: '標籤'}},
  {id: 'cover', name: '封面圖', group: 'main', on: true, own: {youtube: '縮圖', gjw: '封面', odysee: '縮圖'}, must: {gjw: '乾淨世界規定一定要有封面'}},
  {id: 'published', name: '原發布時間', group: 'main', on: true, own: {youtube: '拍攝日期', odysee: '發布日期'}, also: ['youtube'], must: {youtube: '靠這一行認出傳過的影片，才不會重複上傳'}},
  {id: 'source', name: '來源', group: 'origin', on: true},
  {id: 'link', name: '原始連結', group: 'origin', on: true},
  {id: 'author', name: '原作者', group: 'origin', on: true},
  {id: 'company', name: '認證', group: 'origin'},
  {id: 'biz', name: '公眾號', group: 'origin'},
  {id: 'region', name: '發布地區', group: 'origin'},
  {id: 'place', name: '標記地點', group: 'origin'},
  {id: 'lists', name: '微信合集', group: 'origin'},
  {id: 'event', name: '參加的活動', group: 'origin'},
  {id: 'mentions', name: '提到的帳號', group: 'origin'},
  {id: 'music', name: '背景音樂', group: 'origin'},
  {id: 'reading', name: '延伸閱讀', group: 'origin'},
  {id: 'ai', name: 'AI 標示', group: 'origin', on: ['youtube'], own: {youtube: 'AI 聲明'}},
  {id: 'likes', name: '讚', group: 'stats'},
  {id: 'hearts', name: '愛心', group: 'stats'},
  {id: 'stars', name: '收藏', group: 'stats'},
  {id: 'shares', name: '轉發', group: 'stats'},
  {id: 'comments', name: '留言', group: 'stats'},
  {id: 'bullets', name: '彈幕', group: 'stats'},
  {id: 'quality', name: '畫質', group: 'file', on: true},
  {id: 'bitrate', name: '位元率', group: 'file', on: true},
  {id: 'duration', name: '影片長度', group: 'file'},
  {id: 'size', name: '檔案大小', group: 'file'},
  {id: 'version', name: '微信版本', group: 'file'},
  {id: 'video', name: '影像', group: 'file'},
  {id: 'audio', name: '聲音', group: 'file'},
  {id: 'original', name: '作者原檔', group: 'file'},
  {id: 'md5', name: '檔案指紋', group: 'file'},
  {id: 'number', name: '影片編號', group: 'file'},
];

/** 說明裡的順序：來源、作者與時間放在一起。 */
const FIRST = ['source', 'link', 'author', 'published'];
export const LINES = [...FIRST.map(id => FIELDS.find(field => field.id === id)), ...FIELDS.filter(({id}) => !FIRST.includes(id))];

/** 這個平台一定要放的原因；可以不放的是空字串。 */
export const must = (field, target) => field.must?.[target] || '';
/** 這個欄位在這個平台放到哪裡，例如「標籤」「說明」「拍攝日期＋說明」。 */
export const placeOf = ({own, also}, target) => own?.[target] ? `${own[target]}${also?.includes(target) ? `＋${NOTE}` : ''}` : NOTE;
/** 有自己的欄位，不是寫在說明裡。 */
export const isOwn = ({own}, target) => Boolean(own?.[target]);

/** 只留認得的欄位，一定要放的都補上，順序固定。input 沒有寫的平台用 current。 */
export const cleanFields = (input, current) => Object.fromEntries(Object.keys(TARGETS).map(target => {
  const wanted = Array.isArray(input?.[target]) ? input[target] : current[target];
  return [target, FIELDS.filter(field => must(field, target) || wanted.includes(field.id)).map(({id}) => id)];
}));
/** 原廠設定。 */
export const FACTORY = cleanFields({}, Object.fromEntries(Object.keys(TARGETS).map(target => [target, FIELDS.filter(({on}) => on === true || on?.includes(target)).map(({id}) => id)])));

/**
 * 每支影片固定加上的內容：說明最後的一段文字，以及標籤。所有平台強制共用同一份，之後新增的平台也一樣（擁有者 2026-12-25 指定）。
 * input 沒有寫的用 current。舊的格式是每個平台各一份 {平台: {ending, tags}}，取第一個有填的。
 */
const together = (input, key) => {
  if (!input || Object.hasOwn(input, 'ending') || Object.hasOwn(input, 'tags')) return input?.[key];
  const each = Object.values(input).filter(part => part && typeof part === 'object').map(part => part[key]);
  return each.find(value => String(value ?? '')) ?? each.find(value => value !== undefined);
};
const words = input => [...new Set((Array.isArray(input) ? input : String(input ?? '').split(/[\s,，、#＃]+/)).map(tag => String(tag).replace(/[<>#＃,，"\s]/g, '').slice(0, 30)).filter(Boolean))].slice(0, 15);
export const cleanExtras = (input, current) => ({
  ending: Array.from(String(together(input, 'ending') ?? current.ending).replace(/[<>]/g, '')).slice(0, 500).join('').trim(),
  tags: words(together(input, 'tags') ?? current.tags),
});
export const NOTHING = {ending: '', tags: []};

/**
 * 固定欄位：微信沒有的資料，由擁有者指定一次，每支影片都填一樣。target 是哪個平台的，blank 是不指定時上傳會填的內容，空白的欄位就是空白。
 * 只列平台開放程式填的。YouTube 的影片地點、字幕認證、自動章節、Shorts 重混、留言不開放，要到 YouTube Studio 改；
 * Odysee 的押金要用 LBC、價格只有公開影片能設、限制內容要先開頻道會員，所以不列。乾淨世界沒有這類欄位。
 */
const LANGUAGES = {'zh-CN': '中文（中國）', 'zh-TW': '中文（台灣）', 'zh-HK': '中文（香港）', yue: '粵語', en: '英文', ja: '日文', ko: '韓文'};
const DEEDS = {by: '姓名標示', 'by-sa': '姓名標示－相同方式分享', 'by-nd': '姓名標示－禁止改作', 'by-nc': '姓名標示－非商業性', 'by-nc-sa': '姓名標示－非商業性－相同方式分享', 'by-nc-nd': '姓名標示－非商業性－禁止改作'};
const YOUTUBE = [
  {id: 'audio', name: '影片語言', options: LANGUAGES, blank: ''},
  {id: 'language', name: '標題和說明的語言', options: LANGUAGES, blank: 'zh-TW'},
  {id: 'category', name: '類別', options: {1: '電影與動畫', 2: '汽車與車輛', 10: '音樂', 15: '寵物與動物', 17: '體育', 19: '旅遊與活動', 20: '遊戲', 22: '人物與網誌', 23: '喜劇', 24: '娛樂', 25: '新聞與政治', 26: 'DIY 教學', 27: '教育', 28: '科學與科技'}, blank: '22'},
  {id: 'paid', name: '付費宣傳', options: {no: '不含付費宣傳內容', yes: '含有付費宣傳內容'}, blank: ''},
  {id: 'license', name: '授權', options: {youtube: '標準授權', creativeCommon: '創用 CC - 姓名標示'}, blank: 'youtube'},
  {id: 'embed', name: '允許嵌入', options: {yes: '允許', no: '不允許'}, blank: 'yes'},
];
const ODYSEE = [
  {id: 'odyseeLanguage', name: '語言', options: {'zh-Hant': '中文（繁體）', 'zh-Hans': '中文（簡體）', en: '英文', ja: '日文', ko: '韓文'}, blank: 'zh-Hant'},
  {id: 'odyseeLicense', name: '授權', options: {none: '無', copyright: '版權所有', public: '公有領域', ...Object.fromEntries(Object.entries(DEEDS).map(([id, name]) => [id, `創用 CC ${name}`]))}, blank: 'none'},
  {id: 'odyseeDownload', name: '下載按鈕', options: {show: '顯示', hide: '隱藏'}, blank: 'show'},
  {id: 'odyseeTips', name: '小費和助推', options: {on: '開放', off: '禁用'}, blank: 'on'},
];
export const FIXED = [...YOUTUBE.map(field => ({...field, target: 'youtube'})), ...ODYSEE.map(field => ({...field, target: 'odysee'}))];
/** 有固定欄位可以指定的平台。 */
export const PINNABLE = [...new Set(FIXED.map(({target}) => target))];
/** 只留認得的內容，空字串是不指定。input 沒有寫的用 current。 */
export const cleanFixed = (input, current = {}) => Object.fromEntries(FIXED.map(({id, options}) => {
  const value = String(input?.[id] ?? current[id] ?? '');
  return [id, Object.hasOwn(options, value) ? value : ''];
}));
export const UNFIXED = cleanFixed({});
/** 這個平台指定了哪些，濃縮成一行，記在影片上：和現在的不同，就知道還沒填上。都沒有指定是空字串。 */
export const fixedOf = (fixed, platform) => FIXED.filter(({id, target}) => target === platform && fixed?.[id]).map(({id}) => `${id}=${fixed[id]}`).join();
export const fixedText = ({id, options}, value) => options[value] || '不指定';
/** 這個平台的兩份固定欄位差在哪裡：[[欄位, 原本, 改成], …]。 */
export const fixedChanges = (before, after, platform) => FIXED.filter(({id, target}) => target === platform && before[id] !== after[id]).map(field => [field.name, fixedText(field, before[field.id]), fixedText(field, after[field.id])]);

const LIMIT = 5000; // 三個平台的說明都照 YouTube 的上限：5,000 bytes，一個中文字是 3 bytes
const encoder = new TextEncoder();
const bytes = text => encoder.encode(text).length;
function shorten(text, room) {
  let kept = '';
  for (const character of text) {
    room -= bytes(character);
    if (room < 0) break;
    kept += character;
  }
  return kept.trimEnd();
}

/**
 * 一支影片在一個平台上實際要填的內容。draft 是 {title, caption, tags, fields, recording_date}，fields 是 {中文欄位名稱: 值}；
 * picked 是這個平台要放的欄位，最後一個是固定加上的內容。說明太長時只縮短說明文字，後面的資料不會被切掉；cut 表示有縮短。
 */
export function fill(target, picked, {title, caption = '', tags = [], fields = {}, recording_date: day = ''}, {ending, tags: fixed} = NOTHING) {
  const has = id => picked.includes(id), published = has('published') && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(fields['原發布時間']) ? fields['原發布時間'] : '';
  // 固定的標籤放前面，平台有數量限制時才不會被擠掉。沒有標籤欄位的平台寫在說明，說明文字裡已經有的不重複。
  const text = has('caption') ? caption : '', all = [...new Set([...fixed, ...has('tags') ? tags : []])], own = isOwn(FIELDS.find(({id}) => id === 'tags'), target);
  const values = {...fields, 標籤: all.filter(tag => !text.includes(tag) && !ending.includes(tag)).map(tag => `#${tag}`).join(' ')};
  const rows = LINES.filter(field => (has(field.id) || field.id === 'tags') && !['title', 'caption', 'cover'].includes(field.id) && placeOf(field, target).endsWith(NOTE) && values[field.name]).map(({name}) => `${name}：${values[name]}`);
  const rest = [ending, rows.length && `【原始資料】\n${rows.join('\n')}`].filter(Boolean).join('\n\n'), room = LIMIT - bytes(rest) - 2, kept = bytes(text) > room ? shorten(text, room) : text;
  return {
    title, description: [kept, rest].filter(Boolean).join('\n\n'), cut: kept !== text, tags: own ? all : [], cover: has('cover'),
    published, recordingDate: target === 'youtube' && has('published') ? published.slice(0, 10) || day : '',
    containsSyntheticMedia: target === 'youtube' && has('ai') && Boolean(fields['AI 標示']), // YouTube 自己會在影片上標示，不必再寫進說明
  };
}

/** 檔名裡不能有的符號換成空白，同步到電腦時才不會出錯。 */
export const fileTitle = title => title.replace(/[\\/:*?"|]+/g, ' ').replace(/\s+/g, ' ').trim();
/**
 * Odysee 的播放清單只收公開的影片，所以不公開和私人的改把播放清單名稱寫在標題最前面（擁有者 2026-12-25 指定），
 * 例如「微信安利-企業實力 | 極地科考」。shelves 是播放清單的名稱，沒有就維持原樣。
 */
export const shelved = (title, shelves = []) => shelves.length ? `${shelves[0]} | ${title}` : title;
export const needsShelf = (target, privacy) => target === 'odysee' && privacy !== 'public';

/** 兩份設定差在哪裡，照平台列出來：[[哪一項, 原本, 改成], …]。 */
export function difference(before, after) {
  const names = (ids, others) => FIELDS.filter(({id}) => ids.includes(id) && !others.includes(id)).map(({name}) => `「${name}」`).join('');
  const [old, next] = [before.extras, after.extras].map(extras => cleanExtras(extras, NOTHING)), hashed = tags => tags.map(tag => `#${tag}`).join(' ') || '沒有';
  const targets = Object.entries(TARGETS).flatMap(([target, label]) => {
    const [was, now] = [before.fields[target], after.fields[target]], [added, removed] = [names(now, was), names(was, now)];
    return added || removed ? [[`${label} 要放的欄位`, `${was.length} 項`, `${now.length} 項：${[added && `加上${added}`, removed && `拿掉${removed}`].filter(Boolean).join('；')}`]] : [];
  });
  const shared = [
    old.ending !== next.ending && ['所有平台的固定結尾', old.ending || '沒有', next.ending || '沒有'],
    String(old.tags) !== String(next.tags) && ['所有平台的固定標籤', hashed(old.tags), hashed(next.tags)],
  ].filter(Boolean);
  return [...targets, ...shared, ...PINNABLE.flatMap(target => fixedChanges(cleanFixed(before.fixed), cleanFixed(after.fixed), target).map(([name, from, to]) => [`${TARGETS[target]} 的${name}`, from, to]))];
}
