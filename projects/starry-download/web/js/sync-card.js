/** 一個同步帳號的卡片，分兩個階段：先全部存到雲端硬碟，再由擁有者決定要把哪些傳到影音平台。 */
import {api} from './api.js';
import {busy, button, channelText, dialog, h, icon, item, size, term, tip, toast} from './dom.js';
import {fieldDialog, fieldsRow} from './fields-card.js';
import {difference} from './fields.js';
import {fixedDialog, fixedRows, keepGoing} from './fixed-card.js';
import {daysFor, filterBox, limits, PLATFORMS, sentence} from './filters.js';
import {agreeToSpend, confirmCost, costBox, eachUpload, EACH, moreToSend, spendTable, sumCosts, uploadCost} from './cost.js';
import {askOnce} from './once.js';
import {dropShelf, isOwn, renameShelf} from './placing.js';
import {agree, CHECK_LIMIT, money, monthly, paid, PRICE, REFETCH} from './pay.js';
import {buyShares} from './shares.js';
import {autoTitle} from './tally.js';

export const NAMES = {...PLATFORMS, gdrive: 'Google 雲端硬碟'};
export const LOGOS = {youtube: 'youtube', gjw: 'ganjingworld', odysee: 'odysee', gdrive: 'googledrive'};
const PRIVACY = {private: '私人', unlisted: '不公開', public: '公開'};
const ORDER = {new: '最新的', old: '最舊的'};
const CHECKS = {0: '不自動檢查', 6: '每 6 小時', 12: '每 12 小時', 24: '每天', 48: '每 2 天', 168: '每週'};
const PER_DAY = [1, 5, 10, 20, 30, 50, 80, 0]; // 1 用來測試；0 是不限
const when = value => new Date(value).toLocaleString('zh-TW', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'});
/** 到 Google 選帳號登入，完成後會回到設定頁。按鈕的 value 是 /api/platforms/gdrive 或 /api/youtube/channels。 */
export const googleLogin = target => busy(target, async () => location.assign((await api(target.value, {})).url));

/** 各平台的連接狀況與 Odysee 的頻道，由 sync.js 讀到後放進來；還不知道時是 null。 */
export const known = {linked: null, channels: null, quota: null};

/** 今天還能傳幾支。數字由 sync.js 讀進來（/api/quota），還不知道時是 null。 */
function quotaOf(name) {
  const quota = known.quota?.[name];
  if (!quota) return null;
  if (name === 'gjw') return '沒有公布每日上限';
  if (name === 'youtube') return quota.left ? `今天還能傳約 ${quota.left} 支` : `今天的額度用完了，${when(quota.resetAt)} 重新計算`;
  return quota.balance === null ? '每天不限支數' : `每天不限，LBC 還夠傳約 ${quota.left.toLocaleString()} 支`;
}
const quotaLine = name => { const text = quotaOf(name); return text && h('p', {className: 'quota'}, text); };

/** 這個平台還缺什麼才能上傳，都辦好了就是 null。 */
function missing(name, {youtubeChannel, odyseeChannel}) {
  const {linked} = known;
  if (!linked) return null;
  const link = h('a', {href: '/settings#platforms'}, '去處理');
  const ready = name === 'youtube' && youtubeChannel ? linked.channels.some(({id, connected}) => id === youtubeChannel && connected) : linked[name]?.connected;
  if (!ready) return ['還沒連接，', link];
  if (name === 'gjw' && linked.gjw.playlists === false) return ['沒有播放清單權限，', link];
  if (name === 'odysee' && !odyseeChannel) return ['還沒選頻道'];
  return null;
}

/** 還沒存到雲端硬碟的影片大約要多大，超過剩下的空間就提醒。 */
function crowded(bytes) {
  const free = known.linked?.gdrive?.connected ? known.linked.gdrive.free : null;
  return free !== null && bytes > free ? [`空間可能不夠：還要大約 ${size(bytes)}，只剩 ${size(free)}。`, h('a', {href: 'https://one.google.com/storage', target: '_blank', rel: 'noopener'}, '看容量')] : null;
}

/** 同步要傳到哪個頻道，可以和一鍵上傳用的不同。空的選項：YouTube 是主要頻道，Odysee 是還沒選。 */
const CHANNELS = {
  youtube: {label: 'YouTube 帳號・頻道', setting: 'youtubeChannel', list: () => known.linked?.channels, more: () => h('button', {className: 'btn small', type: 'button', value: '/api/youtube/channels', onclick: event => googleLogin(event.currentTarget)}, '加入另一個頻道')},
  odysee: {label: 'Odysee 頻道', setting: 'odyseeChannel', list: () => known.channels && [{id: '', name: '請選擇頻道'}, ...known.channels], more: () => h('a', {className: 'btn small', href: 'https://odysee.com/$/channel/new', target: '_blank', rel: 'noopener'}, '開新頻道')},
};
function channelPicker(platform, onpick) {
  const {label, setting, list, more} = CHANNELS[platform];
  const select = h('select', {'aria-label': label, onchange: () => onpick({[setting]: select.value})});
  const node = h('div', {className: 'field'}, h('div', {className: 'field-head'}, h('span', {}, label), more()), select);
  let shown = '';
  return {node, update({targets, [setting]: picked}) {
    node.hidden = !targets.includes(platform) || !known.linked?.[platform]?.connected;
    const found = list();
    const options = [...(found || [{id: '', name: '讀取中…'}]), ...(picked && !found?.some(({id}) => id === picked) ? [{id: picked, name: found ? '原本的頻道已經不在了' : '已選好的頻道'}] : [])].map(channel => [channel.id, channelText(channel)]);
    // 內容沒變就不重畫，才不會把正在打開的選單關掉。
    if (shown !== JSON.stringify(options)) {
      shown = JSON.stringify(options);
      select.replaceChildren(...options.map(([value, text]) => h('option', {value}, text)));
    }
    select.value = picked;
  }};
}

let count = 0;
function choices(title, options, value, onpick) {
  const name = `sync-choice-${++count}`, inputs = Object.keys(options).map(key => h('input', {type: 'radio', name, value: key, checked: key === String(value), onchange: () => onpick(key)}));
  return {update: picked => inputs.forEach(input => { input.checked = input.value === String(picked); }),
    node: h('fieldset', {className: 'chips side'}, h('legend', {}, title), inputs.map(input => h('label', {className: 'chip'}, input, h('span', {}, options[input.value]))))};
}

/** 階段的開關。onflip 收到要不要打開；沒有真的改變時由 update 撥回來。 */
function toggle(label, onflip) {
  const input = h('input', {type: 'checkbox', role: 'switch', 'aria-label': label, onchange: () => busy(input, () => onflip(input.checked))});
  return {input, node: h('label', {className: 'switch'}, input, h('i', {'aria-hidden': 'true'}))};
}

// ---------- 現在的狀況 ----------

const again = ({reason, until}) => `${reason}（${when(until)} 再試）`;

/** 第一次讀清單讀到一半，先等影片存到 70% 才接著讀。 */
const resting = ({listing, backup}) => listing?.until > backup.done;

/** 第一階段：[標題, 說明, 顏色]。work 會有動畫。 */
function driveState(source) {
  const {backup, now, problems, pauses, settings} = source, pause = pauses.find(({platform}) => platform === 'gdrive');
  if (!settings.backup) return ['已關閉', '', ''];
  if (known.linked && !known.linked.gdrive?.connected) return ['還沒連接 Google 雲端硬碟', '到設定頁的「上傳平台」連接，就會自動開始。', 'bad'];
  if (pause || problems.backup) return ['先停下來了', again(pause || problems.backup), 'bad'];
  if (now?.kind === 'record') return ['影片都存好了，正在補 .json', '', 'work'];
  if (now?.kind === 'tidy') return ['正在整理雲端硬碟', '', 'work'];
  if (!source.indexed && problems.read) return ['讀清單時停下來了', again(problems.read), 'bad'];
  if (!source.indexed && !backup.done && now?.kind !== 'backup') return ['正在讀取影片清單', '', 'work'];
  if (now?.kind === 'backup') return [source.indexed || resting(source) ? '正在存到雲端硬碟' : '一邊讀清單，一邊存到雲端硬碟', now.title, 'work'];
  if (!source.indexed) return [resting(source) ? '正在存到雲端硬碟' : '一邊讀清單，一邊存到雲端硬碟', '幾分鐘內接著做。', 'work'];
  if (backup.left) return ['正在存到雲端硬碟', '幾分鐘內接著做。', 'work'];
  if (backup.done < backup.total) return [`有 ${backup.total - backup.done} 支沒有存到`, backup.refused < backup.lost ? '試了很多次都下載不到，可能是下載網址過期了。可以重試、付費重新取得，或略過。其他都存好了。' : '微信不提供這幾支影片，付費也拿不到，可以按「略過」。其他都存好了。', 'bad'];
  return ['全部都存好了', '', 'done'];
}

/** 第二階段打開了，或正在單次同步。 */
const publishing = ({settings, once}) => settings.publish || Boolean(once && !once.over);

/** 這個平台還有影片要傳，而且沒有在休息。兩支之間、兩輪排程之間都算，動畫才不會停下來讓人以為沒有在傳。 */
const moving = (name, {platforms, pauses, settings}) => platforms[name].total > platforms[name].done + platforms[name].failed && !pauses.some(({platform}) => platform === name) && !missing(name, settings);

/** 第二階段。 */
function publishState(source) {
  const {now, count: {total, waiting, filing, failed}, settings, problems, pauses, once} = source, rest = pauses.find(({platform}) => source.platforms[platform]), single = once && `單次同步 ${once.done}／${once.total}`;
  if (!settings.publish && once?.over) return [`單次同步${once.failed ? '停了' : '完成'}：傳好 ${once.done} 支${once.failed ? `，失敗 ${once.failed} 支` : ''}`, once.failed ? '按「重試」再試一次。' : '已經停下來，不會再自動傳。', once.failed ? 'bad' : 'done'];
  if (!settings.publish && !once) return [source.backup.done ? '沒有打開，隨時可以開始' : '沒有打開', '', ''];
  if (problems.upload) return ['先停下來了', again(problems.upload), 'bad'];
  if (now?.kind === 'upload') return [single || '正在上傳', now.title, 'work'];
  if (!source.indexed) return ['等第一階段讀好影片清單', '', 'wait'];
  if (!total && !once) return ['沒有符合條件的影片', source.lists.some(({enabled}) => enabled) ? '改一下「要傳哪些影片」。' : '先到「要傳哪些影片」勾要傳的播放清單。', 'wait'];
  if (!waiting && !filing && !once) return failed ? [`傳完了，但有 ${failed} 支失敗`, '按「重試」再試一次。', 'bad'] : ['符合條件的都傳完了', '', 'done'];
  // 有平台在休息，其他的照傳：休息的寫在它自己那一列。沒有要傳的平台不必提。
  if (rest && !Object.keys(source.platforms).some(name => moving(name, source))) return [`${PLATFORMS[rest.platform]} 先休息`, `${rest.reason}（${when(rest.until)} 繼續）`, 'wait'];
  if (!waiting && !once) return ['影片都傳好了，正在放進播放清單', '幾分鐘內完成。', 'work'];
  if (source.resumeAt > Date.now()) return [`今天的 ${settings.perDay} 支傳完了`, `${when(source.resumeAt)} 之後自動傳下一批。`, 'rest'];
  return [single || '正在上傳', once ? '幾分鐘內開始，傳完自動停。' : '幾分鐘內接著傳下一支。', 'work'];
}

/** 帳號清單上的一行：存了幾支、傳了幾支，有沒有問題。 */
export function summaryOf(source) {
  const states = [driveState(source), publishState(source)], {backup, settings} = source;
  const bad = states.find(([, , tone]) => tone === 'bad');
  const sent = Object.entries(source.platforms).map(([name, {done}]) => `${PLATFORMS[name]} ${done}`).join('、');
  return {
    text: bad || !source.indexed && !backup.done ? (bad || states[0])[0] : `已存 ${backup.done}／${backup.total}・${resting(source) ? '清單先暫停' : !source.indexed ? '還在讀清單' : settings.publish || source.count.done ? sent : '還沒打開上傳'}`,
    tone: bad ? 'bad' : states.some(([, , tone]) => tone === 'work') ? 'work' : states[0][2] === 'done' ? 'done' : '',
    share: backup.total ? backup.done / backup.total : 0,
  };
}

/** 現在的狀況，一條有顏色的橫列，下面可以放按鈕。 */
function panel(...actions) {
  const headline = h('strong'), detail = h('p'), row = h('div', {className: 'row'}, actions);
  const node = h('div', {className: 'live', role: 'status'}, h('i', {'aria-hidden': 'true'}), h('div', {}, headline, detail), row);
  return {node, show([title, text, tone]) {
    if (headline.textContent !== title) headline.textContent = title;
    if (detail.textContent !== text) detail.textContent = text;
    node.dataset.tone = tone;
    detail.hidden = !text;
    row.hidden = actions.every(({hidden}) => hidden);
  }};
}

const LANE = {...PLATFORMS, gdrive: '雲端硬碟', cover: '封面圖', json: '.json', quality: '最高畫質'}, ICONS = {...LOGOS, cover: 'cover', json: 'json', quality: 'quality'};

/** 一列進度：圖示、名稱、進度條、數字。note 只放現在的問題或要等多久，用途寫在「!」裡。 */
export function lane(name, {done, total}, {live, held, note = []}) {
  const bar = h('div', {className: 'bar', role: 'progressbar', 'aria-label': LANE[name], 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done}, h('i'));
  bar.firstChild.style.width = `${total ? done / total * 100 : 0}%`;
  return h('li', {dataset: {platform: name, ...(live && {live: ''}), ...(held && {held: ''}), ...(done > 0 && {some: ''})}},
    h('img', {src: `/platforms/${ICONS[name]}.svg`, alt: '', width: 20, height: 20}), h('strong', {}, LANE[name]), bar,
    h('span', {className: 'tally'}, h('b', {}, String(done)), `／${total}`), note.length > 0 && h('p', {}, note));
}

const at = seconds => seconds ? new Date(seconds * 1000).toLocaleString('zh-TW', {timeZone: 'Asia/Taipei', dateStyle: 'medium', timeStyle: 'short', hour12: false}) : '日期不明';
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
const MOST_SHARES = 50; // 按一次最多取得幾支的連結

const open = (label, href) => href && h('a', {className: 'btn small', href, target: '_blank', rel: 'noopener'}, label);

/** 存到的不是最高畫質的影片：現在多大、微信最高多大、會不會再試，並附上雲端硬碟和視頻號的連結。 */
async function showLower(source, redraw) {
  const {videos, more} = await api(`/api/sync/${source.id}/videos?low=1`), list = h('ul', {className: 'repeats lowers'}), ticked = new Set();
  // 還會自動重抓的不能略過，否則就拿不到最高畫質了。
  const able = () => videos.filter(({refetch, kept}) => !refetch && !kept);
  const all = h('input', {type: 'checkbox', onchange: () => { for (const {id} of able()) if (all.checked) ticked.add(id); else ticked.delete(id); draw(); }}), allText = h('span'), allRow = h('label', {className: 'check all'}, all, allText);
  const post = async (ids, on) => {
    await api(`/api/sync/${source.id}`, {action: 'keepLower', videos: ids, on});
    for (const video of videos) if (ids.includes(video.id)) video.kept = on;
    for (const id of ids) ticked.delete(id);
    draw();
    redraw();
  };
  const skip = button('', () => { const ids = [...ticked]; confirmCost({title: `略過 ${ids.length} 支`, notes: ['留著現在的檔案，不再提醒，也不再重抓。', '照樣可以同步到影音平台。', '之後可以在這個視窗按「恢復提醒」。'], yes: '確認略過', run: async () => { await post(ids, true); toast(`略過了 ${ids.length} 支，不再提醒`); }}); }, 'btn sun');
  const payable = () => able().filter(({id, asked}) => ticked.has(id) && !asked).slice(0, REFETCH);
  const again = button('', () => busy(again, async () => {
    const ids = payable().map(({id}) => id), price = ids.length * PRICE;
    const answer = await agree({title: `重抓 ${ids.length} 支`, low: price, high: price, yes: '重抓', notes: [
      `向 TikHub 重新查這 ${ids.length} 支的下載網址，每支 US$${PRICE}，這是最多會花的錢。`, '不保證拿得到更高的：微信還是不給的話，錢不會退。', '拿到更高的才換掉雲端硬碟裡的檔案，沒有就留著現在的。', '每支只能付費重抓一次。']});
    if (answer !== 'pay') return;
    const {refetched: {found, missing}} = await api(`/api/sync/${source.id}`, {action: 'refetchLower', videos: ids, pay: true});
    toast(missing ? `查到 ${found} 支，${missing} 支查不到` : `查到 ${found} 支，正在下載`, missing ? 'bad' : '');
    ticked.clear();
    const fresh = (await api(`/api/sync/${source.id}/videos?low=1`)).videos;
    videos.splice(0, videos.length, ...fresh);
    draw();
    redraw();
  }), 'btn small pay-again');
  const foot = h('div', {className: 'lower-foot'}, allRow, skip, again);
  const draw = () => {
    const free = able(), here = free.filter(({id}) => ticked.has(id)).length;
    foot.hidden = !free.length;
    allText.textContent = `全選 ${free.length} 支`;
    all.checked = here > 0 && here === free.length;
    all.indeterminate = here > 0 && here < free.length;
    const buying = payable().length;
    again.hidden = !buying;
    again.replaceChildren(...[paid(`重抓 ${buying} 支`)].flat());
    skip.disabled = !here;
    skip.textContent = here ? `略過 ${here} 支` : '先勾選影片';
    list.replaceChildren(...[...videos].sort((one, two) => Number(one.kept) - Number(two.kept)).map(row));
  };
  const row = video => {
    const buy = button(paid('視頻號連結'), () => busy(buy, () => buyShares([{source: source.id, id: video.id}], (_, links) => { video.share = links[video.id]; draw(); })), 'btn small');
    const title = video.title || '未命名影片', tick = !video.refetch && !video.kept && h('input', {type: 'checkbox', checked: ticked.has(video.id), 'aria-label': `勾選「${title}」`, onchange: event => { if (event.target.checked) ticked.add(video.id); else ticked.delete(video.id); draw(); }});
    const undo = video.kept && button('恢復提醒', () => busy(undo, () => post([video.id], false)), 'btn small');
    return h('li', {}, h('div', {}, tick ? h('label', {className: 'check'}, tick, h('strong', {}, title)) : h('strong', {}, title), h('span', {}, `${at(Date.parse(video.publishedAt) / 1000)} 發布・長 ${clock(video.duration || 0)}`),
      h('b', {}, `目前存到 ${size(video.size)}，微信最高 ${size(video.better)}`),
      h('span', {}, video.kept ? '你已經略過，不再提醒。' : video.refetch ? '會自動重抓，抓到就換掉雲端硬碟裡的同一個檔案，不用付費。' : video.asked ? '付費重抓過了，微信還是只給這個版本。' : '試了 3 次，微信都只給這個版本，先保留。'),
      h('p', {}, open('雲端硬碟', video.platforms.gdrive?.url), open('視頻號', video.share), video.share === '' && '微信沒有提供這支的連結', video.share === null && buy, undo)));
  };
  draw();
  dialog('不是最高畫質的影片', h('div', {}, videos.length ? list : h('p', {}, '現在每一支都是最高畫質。'), more && h('p', {}, '一次只列出 100 支。'), foot));
}

function lowerButton(source, redraw) {
  const node = button(`不是最高畫質 ${source.backup.lower} 支`, () => busy(node, () => showLower(source, redraw)), 'btn small');
  return source.backup.lower > 0 && node;
}

/** 重複的影片：兩支並排，都附上雲端硬碟和視頻號的連結，讓擁有者自己打開比對。 */
async function showRepeats(source) {
  const {repeats} = await api(`/api/sync/${source.id}/repeats`), body = h('div', {});
  const side = (label, video, kept) => h('div', {}, h('b', {}, label), !video ? h('p', {}, '原本的帳號已經移除，檔案還在你的雲端硬碟。') : [
    h('strong', {}, video.title), h('span', {}, `${at(video.publishedAt)} 發布・長 ${clock(video.duration)}${video.source === source.id ? '' : `・${video.account}`}`),
    (video.size > 0 || video.width > 0) && h('span', {}, [video.size > 0 && size(video.size), video.width > 0 && `${video.width}×${video.height}`].filter(Boolean).join('・')),
    kept && h('span', {}, video.folder ? `位置：${video.folder}` : '還沒存好，存好後這裡會有雲端硬碟連結。'),
    h('p', {}, open('雲端硬碟', video.url), open('視頻號', video.share), video.share === '' && '微信沒有提供這支的連結', video.share === null && one(video))]);
  const part = (title, note, labels, found, kept = true) => found.length > 0 && [h('h3', {}, `${title}（${found.length} 組）`, tip(title, ...[note].flat())), h('ul', {className: 'repeats'}, found.map(item =>
    h('li', {}, side(labels[0], item.first, true), side(labels[1], item, kept))))];
  const missing = found => [...new Map(found.filter(video => video?.share === null).map(video => [`${video.source}/${video.id}`, video])).values()].slice(0, MOST_SHARES);
  /** 沒有存的看不到檔案，只能靠連結，所以先問這些；都有了再問其餘的。 */
  const next = () => {
    const unsaved = missing(repeats.filter(({same, url}) => same && !url));
    return unsaved.length ? [unsaved, `沒有存的 ${unsaved.length} 支視頻號連結`] : (rest => [rest, `其餘 ${rest.length} 支視頻號連結`])(missing(repeats.flatMap(item => [item, item.first])));
  };
  const one = video => { const node = button(paid('視頻號連結'), () => get(node, [video]), 'btn small'); return node; };

  const get = (target, wanted) => busy(target, () => buyShares(wanted, (from, links) => {
    for (const video of repeats.flatMap(item => [item, item.first])) if (video?.source === from && links[video.id] !== undefined) video.share = links[video.id];
    draw();
  }));
  const buy = button('', () => get(buy, next()[0]), 'btn sun');
  const draw = () => {
    const [left, label] = next();
    if (left.length) buy.replaceChildren(...paid(label));
    body.replaceChildren(...[left.length > 0 && buy,
      part('檔案完全相同', ['同一個檔案重新發布，只存先找到的那一支。', '存好的，大小和解析度是雲端硬碟裡的實際檔案；沒有存的，是微信列出、可以下載的最高畫質。微信每次轉檔的大小會差一點。'], ['存這一支', '重複，沒有存'], repeats.filter(({same, url}) => same && !url), false),
      part('檔案完全相同，之前已經存了兩份', '兩份都留著，不需要的可以自己刪。', ['第一份', '第二份'], repeats.filter(({same, url}) => same && url)),
      part('疑似重複', '說明和長度一樣，但檔案不同，兩支都會存。', ['第一支', '第二支'], repeats.filter(({same}) => !same))].flat(9).filter(Boolean));
  };
  draw();
  dialog('重複的影片', body);
}

function repeatsButton(source) {
  const {same, alike} = source.repeats, again = button([same > 0 && `重複 ${same} 支`, alike > 0 && `疑似重複 ${alike} 支`].filter(Boolean).join('、'), () => busy(again, () => showRepeats(source)), 'btn small');
  return same + alike > 0 && again;
}

function driveLane(source) {
  const {backup, now} = source, live = source.settings.backup && now?.kind === 'backup', {listing} = source;
  // 還沒讀到的也要算進去
  const left = listing ? Math.max(backup.left, listing.total - backup.done - backup.lost) : backup.left, hours = backup.hourly >= 20 && Math.ceil(left / backup.hourly);
  const note = crowded(backup.bytes) || [!source.indexed && !listing && backup.total > 0 && '先讀合集，總數還會增加', listing && `清單讀到 ${listing.read.toLocaleString()}／${listing.total.toLocaleString()}${resting(source) ? `，存到 ${listing.until.toLocaleString()} 支再接著讀` : ''}`, hours > 0 && `約 ${hours} 小時存完`, backup.lost > 0 && `${backup.lost} 支存不了`].filter(Boolean).join('・');
  return lane('gdrive', backup, {live, note: [note].flat().filter(Boolean)});
}

const reviews = new Map(); // 正在檢查或剛檢查完的帳號：編號 → {checked, lower, unsure, missing, busy}

/** 逐支向 Google 核對實際檔案，一批一批來。redraw 讓進度條跟著動。 */
async function review(source, redraw) {
  const sum = {checked: 0, lower: 0, unsure: 0, missing: 0, busy: true};
  reviews.set(source.id, sum);
  redraw();
  try {
    for (let after = ''; ;) {
      const part = await api(`/api/sync/${source.id}/quality`, {after});
      for (const name of ['checked', 'lower', 'unsure', 'missing']) sum[name] += part[name];
      redraw();
      if (!(after = part.next)) break;
    }
    toast(sum.lower ? `檢查完了，${sum.lower} 支不是最高畫質，會自動重抓` : '檢查完了，都是最高畫質');
  } catch (error) {
    reviews.delete(source.id);
    throw error;
  } finally {
    sum.busy = false;
    redraw();
  }
}

/** 存到的檔案有幾支和微信列出的最高版本一樣。 */
function qualityLane(source) {
  const {done, lower, kept, unsure} = source.backup, seen = reviews.get(source.id);
  if (seen?.busy) return lane('quality', {done: Math.min(seen.checked, done), total: done}, {live: true, note: `正在逐支核對，請先不要關掉這一頁${seen.lower ? `。目前 ${seen.lower} 支不是最高` : ''}`});
  const note = [seen && `剛才檢查了 ${seen.checked.toLocaleString()} 支`, kept > 0 && `另外 ${kept} 支較低的已略過`, unsure > 0 && `${unsure} 支沒有資料可以核對`, seen?.missing > 0 && `${seen.missing} 支在雲端硬碟找不到`];
  return lane('quality', {done: done - lower - unsure - kept, total: done - kept}, {note: note.filter(Boolean).join('・')});
}

const coverLane = ({backup: {done, covers}, now, settings}) => lane('cover', {done: covers, total: done}, {live: settings.backup && now?.kind === 'backup'});
/** 每支存好的影片旁邊都有一個同名的資料檔。 */
const recordLane = ({backup: {done, records}, now, settings}) => lane('json', {done: records, total: done}, {live: settings.backup && now?.kind === 'record'});

/** 沒有分類的影片不會傳到影音平台（擁有者 2026-12-24 指定）：寫出還有幾支，按了直接去分類。都分好了就是 null。 */
export function unsortedNote({id, indexed, excluded}, whose = '') {
  if (!indexed || !excluded.unsorted) return null;
  return h('p', {className: 'remind'}, h('span', {}, `${whose && `${whose} `}待分類 ${excluded.unsorted.toLocaleString()} 支，分類後才會傳`), h('a', {className: 'btn small', href: `/sort?source=${id}`}, '去分類'));
}

/** 進度下面的一排按鈕。 */
function driveTools(source, redraw) {
  const {folder, backup} = source, link = (label, href, more = {}) => h('a', {className: 'btn small', href, ...more}, label);
  const again = button('檢查畫質', () => review(source, redraw).catch(error => toast(error.message, 'bad')), 'btn small');
  again.disabled = Boolean(reviews.get(source.id)?.busy);
  return [link('影片庫', `/videos?source=${source.id}`), link('整理分類', `/sort?source=${source.id}`), folder && link('打開資料夾', folder.url, {target: '_blank', rel: 'noopener', 'aria-label': `打開雲端硬碟資料夾「${folder.name}」`}), backup.done > 0 && again, lowerButton(source, redraw), repeatsButton(source)].filter(Boolean);
}

/** 第一階段的說明。 */
const aboutDrive = ({backup: {done, covers, records}}) => [
  '全部影片都存，不篩選，並照視頻號的分類放進資料夾。之後傳到其他平台都用這裡的檔案，不必再付費。關掉網頁也會繼續存。',
  term('最高畫質', '存到的檔案和微信列出的最高版本一樣大。按「檢查畫質」會向 Google 核對每一支的實際檔案，不花錢；不是最高的會自動重抓。'),
  term('封面圖', `和影片放在一起，檔名多一個 -cover。${covers < done ? `有 ${(done - covers).toLocaleString()} 支微信沒有提供封面。` : ''}`),
  term('.json', `每支影片的完整資料，和影片同名。${records < done ? '影片存完就自動補，不會過期，也不用付費。不必等它補完，現在就能打開第 2 階段。' : ''}`),
];
/** 第二階段的說明。 */
const ABOUT_PUBLISH = [
  '把雲端硬碟裡的影片傳到你選的平台，不花錢。每支影片都要有明確的分類才會傳，沒有分類的只存在雲端硬碟。', '先選好要傳哪些影片，再打開開關；打開前會再確認一次。',
  '標題、說明、標籤這些欄位，用的是每支影片自己的 .json。還沒有的，輪到它上傳時會先做好那一支再傳，所以不必等全部的 .json 都做完。',
  '傳過的都記得，關掉再打開會從那裡接著傳。之後的新影片，符合條件也會自動傳。關掉網頁也會繼續。',
  term('各平台的開關', '每個平台右邊都有開關，決定要不要傳到那裡，改之前會再確認一次。關掉只是先不傳，傳好的都會留著，再打開就接著傳。'),
  term('每天還能傳幾支', 'YouTube 每天大約能傳 99 支，台灣時間下午 4 點重新計算，所有帳號共用。YouTube 不提供查詢，這是自己記的。Odysee 沒有每日上限，傳一支大約 0.0018 LBC，其中 0.001 是押金，刪掉影片會退回。'),
  term('單次同步', '開關關著也能按。選這次傳幾支，傳完自動停。'),
];

/** 沒有打開的平台：只寫以前傳過幾支。 */
const closedLane = (name, uploaded) => h('li', {dataset: {platform: name, off: ''}}, h('img', {src: `/platforms/${LOGOS[name]}.svg`, alt: '', width: 20, height: 20}), h('strong', {}, PLATFORMS[name]),
  h('span', {className: 'closed'}, uploaded ? `沒有打開・傳過 ${uploaded.toLocaleString()} 支` : '沒有打開'), quotaLine(name));

/** 打開或關閉一個平台之前，列出「原本 → 改成」和會發生的事。left 是打開以後會補傳幾支。 */
function confirmPlatform(name, on, source, left, run) {
  const {settings: {publish}, platforms, pauses} = source;
  const pause = pauses.find(({platform}) => platform === name), gap = missing(name, source.settings), rest = platforms[name] && platforms[name].total - platforms[name].done;
  const cost = on ? uploadCost({[name]: left || 0}) : null, yes = button('確認修改', () => busy(yes, async () => { if (await agreeToSpend(cost)) { await run(); node.close(); } }), 'btn sun');
  const node = dialog(`${on ? '打開' : '關閉'} ${PLATFORMS[name]}`,
    h('ul', {className: 'moves'}, h('li', {}, h('div', {}, h('strong', {}, PLATFORMS[name]), h('span', {}, on ? '關閉 → 打開' : '打開 → 關閉')))),
    h('ul', {className: 'effects'}, (on ? [
      left ? `會補傳 ${left.toLocaleString()} 支。已經傳過的不會重傳。` : '符合條件的都傳過了，之後的新影片會傳。',
      gap ? [`${PLATFORMS[name]} `, ...gap, '，處理好才會開始傳。'] : pause ? `${pause.reason}（${when(pause.until)} 繼續）` : publish && left > 0 && '確認後幾分鐘內開始。',
      !publish && '第 2 階段的開關打開以後才會開始傳。',
    ] : [rest > 0 ? `還有 ${rest.toLocaleString()} 支沒傳，先不傳。` : '之後的新影片不會傳到這裡。', '已經傳好的都會留著，再打開就接著傳。', '其他平台照樣傳。']).filter(Boolean).map(line => h('li', {}, line))), costBox(cost),
    h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
}

function platformLane(name, source) {
  const counts = source.platforms[name], {failed} = counts, on = publishing(source);
  const pause = on && source.pauses.find(({platform}) => platform === name), blocked = missing(name, source.settings), live = on && moving(name, source) && publishState(source)[2] === 'work';
  const note = blocked || [pause ? again(pause) : failed > 0 && `${failed} 支失敗`];
  const node = lane(name, counts, {live, held: blocked || pause, note: note.filter(Boolean)});
  if (!pause) node.append(quotaLine(name) || ''); // 休息的原因已經寫了，不必再說一次
  return node;
}

// ---------- 確認視窗 ----------

const perPlatform = counts => Object.entries(counts).filter(([, total]) => total).map(([name, total]) => `${PLATFORMS[name]} ${total} 支`).join('、');

/** 打開第二階段之前，把會發生的事一次說清楚。 */
function confirmPublish(source, run) {
  const {settings, platforms, lists, count: {total, waiting, done: over}} = source, ticked = lists.filter(({enabled}) => enabled).length;
  const left = Object.fromEntries(Object.entries(platforms).map(([name, {done}]) => [name, total - done]));
  const cost = uploadCost(left), yes = button('開始同步', () => busy(yes, async () => { if (await agreeToSpend(cost)) { await run(); node.close(); } }), 'btn sun');
  const node = dialog('開始同步到影音平台', h('ul', {className: 'effects'},
    h('li', {}, `會傳：${settings.batches.length ? settings.batches.map(batch => sentence(batch, lists)).join('，再傳 ') + (settings.rest ? '，最後傳剩下的' : '') : '全部影片'}${limits(settings) && `（${limits(settings)}）`}${ticked < lists.length ? `，只傳勾選的 ${ticked} 個播放清單` : ''}，共 ${waiting.toLocaleString()} 支${over ? `，已經傳過的 ${over.toLocaleString()} 支不會再傳` : ''}。`),
    source.excluded.unsorted > 0 && h('li', {}, `還沒分類的 ${source.excluded.unsorted.toLocaleString()} 支不會傳，分類後才會自動接著傳。`),
    h('li', {}, `還沒傳的：${perPlatform(left) || '沒有'}。`),
    h('li', {}, `影片會是「${PRIVACY[settings.privacy]}」。`),
    h('li', {}, settings.perDay ? `每天最多 ${settings.perDay} 支，大約 ${daysFor(source.count.waiting, settings.perDay)} 天傳完。` : `每天不限支數，大約 ${daysFor(source.count.waiting, 0, settings.targets)} 天傳完。`),
    h('li', {}, '從雲端硬碟讀影片，不花錢。隨時可以關掉。')), costBox(cost),
  h('div', {className: 'row ends'}, button('先不要', () => node.close()), yes));
}

const HIDE = '全部改成私人';
/** YouTube 改一支要 50 點，每天的 10,000 點大約夠改 200 支。 */
const HIDES_PER_DAY = 200;

/** 危險的功能：先說明會發生什麼事，再用第二個視窗確認一次。第二個視窗的「取消」放在第一個視窗的「繼續」的位置，連點兩下不會誤按。 */
function confirmTwice(title, effects, question, yes, run, cost) {
  const cancel = () => h('button', {className: 'btn', type: 'button', onclick: event => event.target.closest('dialog').close()}, '取消');
  const first = dialog(title, h('ul', {className: 'effects'}, effects.filter(Boolean).map(effect => h('li', {}, effect))), costBox(cost),
    h('div', {className: 'row ends'}, cancel(), h('button', {className: 'btn coral', type: 'button', onclick: event => busy(event.currentTarget, async () => {
      const table = await spendTable(cost); // 先查還剩多少，和最後確認寫在同一個視窗
      first.close();
      const sure = h('button', {className: 'btn coral', type: 'button', onclick: () => busy(sure, async () => { await run(); second.close(); })}, yes);
      const back = cancel(), second = dialog('最後確認', h('p', {}, question), table, h('div', {className: 'row ends'}, sure, back));
      back.focus();
    })}, '繼續')));
}

/** 取代移除：收起來、全部暫停，紀錄都留著，隨時可以恢復。 */
function confirmPutAway({name, backup}, run) {
  const yes = button('隱藏', () => busy(yes, async () => { await run(); node.close(); }), 'btn sun');
  const node = dialog(`隱藏「${name}」`, h('ul', {className: 'effects'},
    h('li', {}, '收到最下面的「已隱藏的帳號」，影片庫也看不到。'),
    h('li', {}, '紀錄、設定、雲端硬碟的檔案和已經上傳的影片全部留著。'),
    h('li', {}, '存檔、上傳和檢查新影片都會暫停。按「恢復顯示」就從停下來的地方接著做，不必重新付費。'),
    backup.left > 0 && h('li', {}, h('strong', {}, `還有 ${backup.left.toLocaleString()} 支沒存到雲端硬碟。微信的下載網址會過期，隱藏太久就存不了了，建議先等它存完。`))),
  h('div', {className: 'row ends'}, button('先不要', () => node.close()), yes));
}

/** 改瀏覽權限會用掉多少，counts 是各平台幾支。 */
const privacyCost = ({youtube = 0, odysee = 0}) => ({youtube: youtube * EACH.youtube.privacy, odysee: odysee * EACH.odysee.update});

function confirmHide(source, run) {
  const {uploaded, videos} = source.privacy, days = Math.ceil(uploaded.youtube / HIDES_PER_DAY);
  confirmTwice(HIDE, [
    `「${source.name}」同步的影片（${perPlatform(uploaded)}）都會變成只有你看得到。`,
    '已經分享出去的連結，別人都會打不開。',
    '第二階段會關掉，之後上傳的影片也會是私人。',
    days > 1 && [`YouTube 每天大約只能改 ${HIDES_PER_DAY} 支，要 ${days} 天才會全部改完。很急的話，請到 `, h('a', {href: 'https://studio.youtube.com/', target: '_blank', rel: 'noopener'}, 'YouTube 工作室'), ' 全選影片，一次改完。'],
    '改完以後可以恢復成原本的狀態。'], ['真的要把 ', h('strong', {}, `${videos} 支影片`), ' 全部改成私人嗎？'], `確定，${HIDE}`, run, privacyCost(uploaded));
}

/** 自動檢查要付費，所以每次開啟或檢查得更頻繁都先問。 */
const agreeToChecks = (hours, settings) => agree({
  title: '自動檢查新影片', every: '每個月', low: monthly(hours)[0], high: monthly(hours)[1], yes: '打開',
  notes: [`${CHECKS[hours] || `每 ${hours} 小時`}向 TikHub 查一次有沒有新影片，一次 ${money(PRICE)}。有新影片時要多查幾次，每次檢查最多 ${money(PRICE * CHECK_LIMIT)}。`, '找到新影片就自動存到雲端硬碟，下載不花錢。', eachUpload(settings), '隨時可以關掉。'].filter(Boolean),
});

// ---------- 還沒確認的修改 ----------

const SETTINGS = {
  name: '帳號名稱', driveFolder: '雲端硬碟資料夾',
  youtubeChannel: 'YouTube 帳號・頻道', odyseeChannel: 'Odysee 頻道', privacy: '誰看得到', perDay: '每天最多傳幾支', order: '先傳哪些',
};
/** 一項設定的內容寫成看得懂的字。 */
function tell(name, value) {
  if (typeof value === 'boolean') return value ? '是' : '否';
  const channels = {youtubeChannel: known.linked?.channels, odyseeChannel: known.channels}[name];
  if (channels) { const found = channels.find(({id}) => id === value); return found ? channelText(found) : '沒有選'; }
  if (name === 'perDay') return value ? `${value} 支` : '不限';
  return {privacy: PRIVACY, order: ORDER}[name]?.[value] || value || '沒有';
}

/** 畫面下方固定的一塊，每個有修改的帳號各一張。 */
const tray = h('div', {className: 'tray'});
const waiting = new Set();
addEventListener('beforeunload', event => { if (waiting.size) event.preventDefault(); });

/** 修改先放在這裡，列出「原本 → 改成」，按了確認才真的送出。 */
function confirmBar(onconfirm, oncancel) {
  const title = h('strong'), list = h('ul'), yes = button('確認修改', () => busy(yes, onconfirm), 'btn sun');
  const node = h('section', {className: 'pending', role: 'region', 'aria-label': '還沒確認的修改'}, title, list, h('div', {className: 'row ends'}, button('取消', oncancel), yes));
  return {close() { node.remove(); waiting.delete(node); }, show(name, changes) {
    if (!changes.length) return this.close();
    title.textContent = `「${name}」有 ${changes.length} 項修改，還沒生效`;
    list.replaceChildren(...changes.map(([label, from, to]) => h('li', {}, h('b', {}, label), h('span', {}, h('s', {}, from), ' → ', h('em', {}, to)))));
    waiting.add(node);
    if (!tray.isConnected) document.body.append(tray);
    if (!node.isConnected) tray.append(node);
    return null;
  }};
}

// ---------- 卡片 ----------

/** reload 重新讀取，redraw 重畫整張卡片：瀏覽權限改變時，設定裡的選項也要跟著變。 */
export function sourceCard(source, reload, redraw) {
  const path = `/api/sync/${source.id}`;
  const post = async body => update(await api(path, body));
  // 修改先記在 draft 與 listDraft，確認後才送出。「要傳哪些影片」例外，改了就自動儲存（filters.js）。
  let draft = {}, listDraft = new Map();
  const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);
  const saved = name => name === 'name' ? source.name : name === 'driveFolder' ? folderOf(source.settings) : source.settings[name];
  const folderOf = settings => settings.driveFolder || settings.prefix.replace(/-$/, '');
  const stage = changes => {
    for (const [name, value] of Object.entries(changes)) if (same(value, saved(name))) delete draft[name]; else draft[name] = value;
    update(source);
  };
  const stageLists = changes => {
    for (const {id, ...change} of changes) {
      const now = source.lists.find(list => list.id === id), next = Object.fromEntries(Object.entries({...listDraft.get(id), ...change}).filter(([name, value]) => value !== now[name]));
      if (Object.keys(next).length) listDraft.set(id, next); else listDraft.delete(id);
    }
    update(source);
  };
  const drop = () => { draft = {}; listDraft = new Map(); update(source); };
  const bar = confirmBar(async () => {
    const {name, ...settings} = draft, renamed = name !== undefined, changes = [...listDraft].map(([id, change]) => ({id, ...change}));
    // 補選 Odysee 頻道以後，之前沒傳的會自動補傳。
    const {odysee} = source.platforms, joined = settings.odyseeChannel && !source.settings.odyseeChannel && source.settings.publish && odysee ? odysee.total - odysee.done : 0;
    if (Object.keys(settings).length && !await agreeToSpend(sumCosts(uploadCost(await moreToSend(source, [], settings)), uploadCost({odysee: joined})))) return;
    if (Object.keys(draft).length) await post({settings, ...(renamed && {name})});
    draft = {};
    if (changes.length) { const next = await api(`${path}/lists`, {changes}); listDraft = new Map(); update(next); }
    update(source);
    if (renamed) await reload(); // 上面那一列的名稱也要換
    toast((settings.fields || settings.extras || settings.fixed) && source.privacy.videos ? '修改已經生效。已上傳的影片不會自己變，要換的到「更新已上傳的影片」選' : '修改已經生效');
  }, drop);
  const showChanges = () => {
    const {lists} = source, changes = Object.entries(draft).filter(([name]) => SETTINGS[name]).map(([name, value]) => [SETTINGS[name], tell(name, saved(name)), tell(name, value)]);
    changes.push(...difference(source.settings, {...source.settings, ...draft})); // 欄位對應
    if (draft.name) changes.push(['播放清單的開頭', source.settings.prefix, `${draft.name}-`]);
    for (const [id, {title}] of listDraft) changes.push(['播放清單改名', lists.find(list => list.id === id).title, title]);
    bar.show(source.name, changes);
  };
  const act = (event, body, message) => busy(event.currentTarget, async () => { await post(body); if (message) toast(message); });
  const flip = async body => { try { await post(body); } finally { update(source); } };

  // 第一階段
  const drive = toggle('存到 Google 雲端硬碟', async on => {
    const {checkHours} = source.settings;
    if (on && checkHours ? await agreeToChecks(checkHours, source.settings) !== 'pay' : !confirm(on ? '打開「存到 Google 雲端硬碟」？影片會自動存進去，不花錢。' : '關閉「存到 Google 雲端硬碟」？還沒存的和之後的新影片都不會自動存，已經存好的會保留。')) return update(source);
    return flip({settings: {backup: on}, ...(on && checkHours && {pay: true})});
  });
  // 平台也在休息時，按了會連上傳一起接著做，要先寫出會用掉多少。
  const driveAgain = button('馬上再試', event => publishing(source) && (source.problems.upload || source.pauses.some(({platform}) => platform !== 'gdrive')) ? publishAgain.click() : act(event, {action: 'resume'}, '幾分鐘內就會開始'));
  // 重試會連同上傳失敗的一起重試，那些要先寫出會用掉多少。
  const driveRetry = button('', event => Object.values(source.platforms).some(({failed}) => failed) ? retry.click() : act(event, {action: 'retry'}, '幾分鐘內就會開始'));
  const drawLanes = () => {
    driveLanes.replaceChildren(driveLane(source), ...source.backup.done ? [qualityLane(source), coverLane(source), recordLane(source)] : []);
    tools.replaceChildren(...driveTools(source, () => (reviews.get(source.id)?.busy ? drawLanes() : reload().catch(drawLanes))));
  };
  const driveSkip = button('略過', () => {
    const {lost} = source.backup;
    confirmCost({title: `略過 ${lost.toLocaleString()} 支`, notes: ['這幾支以後不再下載，也不會傳到平台，紅色提醒會消失。', '其他影片不受影響。', '到影片庫選「不同步」還看得到是哪幾支。'], yes: '確認略過',
      run: async () => { await post({action: 'skip'}); await reload(); toast(`略過了 ${lost.toLocaleString()} 支`); }});
  });
  const driveBuy = button('', event => busy(event.currentTarget, async () => {
    const count = Math.min(REFETCH, source.backup.lost - source.backup.refused);
    const answer = await agree({title: `重新取得 ${count} 支`, low: count * PRICE, high: count * PRICE, yes: '重新取得', notes: [`向 TikHub 重新查這 ${count} 支的下載網址，每支 US$${PRICE}，這是最多會花的錢。`, '查到就馬上下載最高畫質，存到雲端硬碟，以後不必再付費。', '作者已經刪掉的影片，付費也拿不到。', eachUpload(source.settings)].filter(Boolean)});
    if (answer !== 'pay') return;
    const {refetched: {found, missing}, ...next} = await api(path, {action: 'refetch', count, pay: true});
    update(next);
    toast(missing ? `查到 ${found} 支，${missing} 支查不到` : `查到 ${found} 支，正在下載`, missing ? 'bad' : '');
    await reload();
  }));
  const drivePanel = panel(driveBuy, driveAgain, driveRetry, driveSkip), driveLanes = h('ul', {className: 'lanes', 'aria-label': '雲端硬碟的進度'}), tools = h('div', {className: 'acts'});
  const setChecks = async hours => {
    const more = hours && (!source.settings.checkHours || hours < source.settings.checkHours);
    often.blur();
    if (more ? await agreeToChecks(hours, source.settings) !== 'pay' : !confirm(hours ? `改成${CHECKS[hours]}檢查一次？` : '關閉自動檢查？對方發布新影片時就不會自動存。')) return update(source);
    try { await post({settings: {checkHours: hours}, pay: true}); toast(hours ? '自動檢查已打開' : '自動檢查已關閉'); } catch (error) { update(source); toast(error.message, 'bad'); }
  };
  const often = h('select', {'aria-label': '多久檢查一次新影片', onchange: () => setChecks(Number(often.value))});
  const checkNote = h('span'), checkOn = button(paid('打開自動檢查'), event => busy(event.currentTarget, () => setChecks(24)), 'btn small sun');
  const checkNow = button(paid('現在檢查'), event => busy(event.currentTarget, async () => {
    const answer = await agree({title: '檢查新影片', low: PRICE, high: PRICE * CHECK_LIMIT, yes: '現在檢查', notes: ['向 TikHub 查有沒有新影片，每查一次 US$0.01。沒有新影片時只查一兩次。', '找到的新影片會存到雲端硬碟，下載不花錢。', eachUpload(source.settings)].filter(Boolean)});
    if (answer !== 'pay') return;
    await post({action: 'check', pay: true});
    toast('幾分鐘內就會開始');
  }), 'btn small');
  const checks = h('div', {className: 'checks'}, h('strong', {}, '自動檢查新影片', tip('自動檢查新影片', '向付費服務 TikHub 查對方有沒有發布新影片，每次按都會先顯示金額，同意才查。', '沒有打開時，新影片不會自動存。找到的新影片下載不花錢。')), checkNote, h('div', {className: 'acts'}, checkOn, often, checkNow));
  const news = h('div', {className: 'problems'});
  const first = h('section', {className: 'stage'}, h('header', {}, h('b', {}, '1'), h('h4', {}, '存到 Google 雲端硬碟', tip('存到 Google 雲端硬碟', () => aboutDrive(source))), drive.node),
    drivePanel.node, driveLanes, tools, checks, news);

  // 第二階段
  const publish = toggle('同步到影音平台', async on => {
    update(source); // 確認之前先不要顯示成改好了
    if (!on) return confirm('關閉同步？已經傳好的都會保留，打開就從那裡接著傳。') ? flip({settings: {publish: false}}) : null;
    if (Object.keys(draft).length || listDraft.size) throw new Error('還有修改沒確認，請先按下面的「確認修改」或「取消」');
    await filters.flush();
    return confirmPublish(source, () => post({settings: {publish: true}}));
  });
  const send = async (body, message) => { await post(body); toast(message); };
  /** 每個平台還有幾支要傳（left）或失敗了幾支（failed）。 */
  const publishAgain = button('馬上再試', () => {
    const {platforms, pauses, problems} = source, names = Object.keys(platforms).filter(name => problems.upload || pauses.some(({platform}) => platform === name)), left = Object.fromEntries(names.map(name => [name, platforms[name].total - platforms[name].done - platforms[name].failed]));
    confirmCost({title: `${names.map(name => PLATFORMS[name]).join('、')} 馬上再試`, notes: [`還沒傳的：${perPlatform(left) || '沒有'}。`, '幾分鐘內就會接著傳。平台真的還不能傳時，會再自動休息。'], cost: uploadCost(left), yes: '馬上再試', run: () => send({action: 'resume'}, '幾分鐘內就會開始')});
  });
  const retry = button('', () => {
    const failed = Object.fromEntries(Object.entries(source.platforms).map(([name, one]) => [name, one.failed]));
    confirmCost({title: '重試失敗的影片', notes: [`重新傳：${perPlatform(failed) || '沒有'}。已經傳好的平台不會重傳。`], cost: uploadCost(failed), yes: '確認重試', run: () => send({action: 'retry'}, '幾分鐘內就會開始')});
  });
  const single = button('單次同步', () => busy(single, async () => {
    if (Object.keys(draft).length || listDraft.size) throw new Error('還有修改沒確認，請先按下面的「確認修改」或「取消」');
    await filters.flush();
    const {settings, count, platforms} = source, names = Object.keys(platforms), ready = names.filter(name => !missing(name, settings)), called = list => list.map(name => PLATFORMS[name]);
    // 傳完以後才連接的平台，伺服器在按下去時才認得，所以這裡看各平台還差幾支。
    const most = Math.max(count.waiting, ...ready.map(name => platforms[name].total - platforms[name].done - platforms[name].failed));
    if (!most) throw new Error(count.total ? '符合條件的都傳完了' : '沒有符合條件的影片，先到「要傳哪些影片」勾要傳的播放清單');
    if (!ready.length) throw new Error('選的平台都還沒連接，請先到設定頁連接');
    askOnce({most, names: ready, to: called(ready), off: called(names.filter(name => !ready.includes(name))), privacy: PRIVACY[settings.privacy], perDay: settings.perDay, first: settings.batches.length ? '照你排的順序先傳' : `${ORDER[settings.order]}先傳`,
      run: async wanted => { await post({action: 'once', count: wanted}); toast('幾分鐘內就會開始'); }});
  }), 'btn small');
  const halt = button('停止', event => confirm('停止單次同步？已經傳好的都會保留。') && act(event, {action: 'pause'}, '已經停止'), 'btn small');
  const publishPanel = panel(single, halt, publishAgain, retry), lanes = h('ul', {className: 'lanes flips', 'aria-label': '各平台的開關與進度'});
  // 每個平台一個開關，直接在這裡打開或關閉。列會一直重畫，開關留著，才不會按到一半不見。
  const flips = Object.keys(PLATFORMS).map(name => {
    const {input, node} = toggle(`同步到 ${PLATFORMS[name]}`, async on => {
      update(source); // 確認之前先不要顯示成改好了
      const targets = Object.keys(PLATFORMS).filter(one => one === name ? on : source.settings.targets.includes(one));
      if (!targets.length) throw new Error('至少要留一個平台。要全部停止，請關掉上面的開關');
      const count = on && (await api(`${path}/preview`, {settings: {targets}})).platforms[name];
      confirmPlatform(name, on, source, count && count.total - count.done, async () => { await post({settings: {targets}}); toast(`${PLATFORMS[name]} ${on ? '已打開' : '已關閉'}`); });
    }), row = h('li', {}, node);
    return {row, update() {
      const on = source.settings.targets.includes(name), next = on ? platformLane(name, source) : closedLane(name, source.privacy.uploaded[name]);
      input.checked = on;
      for (const key of Object.keys(row.dataset)) delete row.dataset[key];
      Object.assign(row.dataset, next.dataset);
      while (row.firstChild !== node) row.firstChild.remove();
      node.before(...next.childNodes);
    }};
  });
  lanes.append(...flips.map(({row}) => row));
  const filters = filterBox(source.id, next => update(next));
  const pickers = Object.keys(CHANNELS).map(name => channelPicker(name, stage));
  const perDay = h('select', {onchange: () => stage({perDay: Number(perDay.value)})},
    [...new Set([...PER_DAY, source.settings.perDay])].sort((a, b) => (a || Infinity) - (b || Infinity)).map(value => h('option', {value}, value ? `${value} 支` : '不限')));
  const typed = (name, label, changed = value => ({[name]: value})) => { const input = h('input', {type: 'text', maxLength: 60, onchange: () => stage(changed(input.value.trim()))}); return {input, node: h('label', {className: 'field'}, h('span', {}, label), input)}; };
  // 名稱結尾的「-」會自動加，不必打。資料夾原本和帳號同名時，跟著一起改。
  const rename = typing => {
    const name = typing.replace(/[\s-]+$/, ''), before = draft.name ?? source.name, together = (draft.driveFolder ?? folderOf(source.settings)) === before;
    return name ? {name, ...(together && {driveFolder: name})} : {};
  };
  const naming = {name: typed('name', '帳號名稱', rename), driveFolder: typed('driveFolder', '雲端硬碟資料夾')};
  const privacy = choices('誰看得到', PRIVACY, source.settings.privacy, picked => stage({privacy: picked})), order = choices('先傳哪些', ORDER, source.settings.order, picked => stage({order: picked}));
  // 欄位對應改過以後，已經上傳的影片要自己選哪些要跟著換。
  const renewCount = h('em'), renewing = h('a', {className: 'fields-row', href: `/rewrite?source=${source.id}`}, h('strong', {}, '更新已上傳的影片'), renewCount, icon('next'));
  const fieldList = fieldsRow(() => fieldDialog(source, {...source.settings, ...draft}, stage));
  // 固定欄位有自己的確認視窗，可以同時寫進已經上傳的影片，所以不放進 draft。
  const pinned = fixedRows(platform => {
    if (Object.keys(draft).length || listDraft.size) return toast('還有修改沒確認，請先按下面的「確認修改」或「取消」', 'bad');
    return fixedDialog(platform, source, async (next, all) => {
      if (next) update(next);
      if (all) void keepGoing(source.id).then(reload);
      await reload();
    });
  });
  const options = item('頻道與上傳設定', tip('頻道與上傳設定', '傳到哪個頻道、誰看得到。要傳到哪些平台，用上面各平台的開關。', '每天的支數只算舊影片，新影片隨時會傳。', '留言和按讚一律關閉：Odysee 兩個都關，乾淨世界只能關留言。YouTube 不讓網站設定，要在 YouTube Studio 關。'), h('div', {className: 'sync-settings'},
    pickers.map(({node}) => node), privacy.node,
    h('label', {className: 'side'}, h('span', {}, '每天最多傳幾支'), perDay),
    order.node));
  const lists = h('ul', {className: 'sync-lists'}), {node: listsBox, value: listsCount} = item('播放清單名稱', tip('播放清單名稱', '前面固定是「帳號名稱-」。要換的話，到「帳號名稱與資料夾」改帳號名稱，下面會一起變。', '只想改其中一個，直接點那個名稱來改。自己建立的分類可以改名和刪除。', '已經在平台上建立的清單，要到平台上改名。', '在 YouTube 刪掉的清單，新影片上傳時會重新建立；以前傳的影片，到「更新已上傳的影片」勾「播放清單」就會放回去。', '要傳哪些清單，在「要傳哪些影片」裡勾選。'), lists);
  const recent = h('ul', {className: 'sync-recent'}), {node: recentBox} = item('最近上傳', null, recent);
  const unsortedBox = h('div', {className: 'problems'});
  const second = h('section', {className: 'stage'}, h('header', {}, h('b', {}, '2'), h('h4', {}, '同步到影音平台', tip('同步到影音平台', ...ABOUT_PUBLISH)), publish.node),
    publishPanel.node, unsortedBox, lanes, h('div', {className: 'items'}, filters.node, fieldList.node, pinned.nodes, renewing, options.node, listsBox, recentBox));

  let drawn = '';
  const draw = () => {
    // 帳號名稱改了還沒確認時，先給看改完的名稱；自己取過名字的和已經建立的不會變。
    const {prefix} = source.settings, moves = list => draft.name && !list.made && list.title === autoTitle(prefix, list.name);
    const shown = source.lists.map(list => ({...list, ...(moves(list) && {title: autoTitle(`${draft.name}-`, list.name)}), ...listDraft.get(list.id)}));
    listsCount.textContent = `${shown.length} 個`;
    // 正在打字時不重畫，才不會把輸入到一半的名稱蓋掉。
    const key = JSON.stringify(shown.map(({id, title, total, done, made}) => [id, title, total, done, made]));
    if (key === drawn || lists.contains(document.activeElement)) return;
    drawn = key;
    lists.replaceChildren(...shown.map(list => {
      const input = !list.made && h('textarea', {rows: 1, value: list.title, maxLength: 150, // 名稱長的自動換行，才看得到全部
        'aria-label': `「${list.name}」的播放清單名稱`,
        onkeydown: key => { if (key.key === 'Enter') { key.preventDefault(); input.blur(); } }, onchange: () => { input.value = input.value.replace(/\s+/g, ' ').trim() || list.title; stageLists([{id: list.id, title: input.value}]); }});
      const tools = isOwn(list) && h('div', {className: 'acts'}, button('改名', event => busy(event.currentTarget, () => renameShelf(source.id, list, reload)), 'btn small'), button('刪除', event => busy(event.currentTarget, () => dropShelf(source.id, list, reload)), 'btn small'));
      return h('li', {}, tools ? h('strong', {}, list.title) : input || h('strong', {}, list.title), h('span', {}, `已傳 ${list.done}／${list.total}`), tools);
    }));
  };

  // 危險功能
  const changeAll = async body => { await api(`${path}/privacy`, body); await redraw(); };
  const hiding = h('div', {className: 'problems'});
  const restore = button('恢復原本的瀏覽權限', () => confirmCost({title: '恢復原本的瀏覽權限', notes: [`把之前改成私人的 ${source.privacy.restorable.toLocaleString()} 支，恢復成原本的狀態。`], cost: privacyCost(source.privacy.was), yes: '確認恢復', run: () => changeAll({action: 'restore'})}));
  const hide = button(HIDE, () => confirmHide(source, () => changeAll({action: 'hide', confirm: HIDE})), 'btn danger');
  const {node: danger} = item('危險功能', null, h('div', {className: 'acts'}, hide, restore));
  const showPrivacy = ({kind, active, left, refused, restorable, uploaded, pauses}) => {
    danger.hidden = !Object.values(uploaded).some(Boolean) && !restorable;
    hide.hidden = active;
    restore.hidden = active || !restorable;
    hiding.replaceChildren(...active ? [
      h('p', {}, h('strong', {}, kind === 'hide' ? '正在改成私人' : '正在恢復瀏覽權限'), `，還剩 ${perPlatform(left) || '最後幾支'}。可以離開這個頁面。`),
      ...pauses.map(pause => h('p', {}, `${PLATFORMS[pause.platform]}：${again(pause)}`)),
      h('div', {className: 'row'}, button('停止', event => busy(event.currentTarget, () => changeAll({action: 'stop'})))),
    ] : refused ? [h('p', {className: 'bad'}, `有 ${refused} 支影片改不了瀏覽權限，請到平台上手動改。`)] : []);
  };

  function update(next) {
    source = next;
    const {settings, backup, count: {failed}, problems, pauses} = source, wanted = {...settings, ...draft}, on = settings.publish, held = name => pauses.some(({platform}) => platform === name);
    drive.input.checked = settings.backup;
    driveAgain.hidden = !settings.backup || !(problems.backup || held('gdrive') || (problems.read && !source.indexed));
    const worth = backup.lost - backup.refused; // 微信不提供的，重試和付費都沒有用
    driveSkip.hidden = !settings.backup || !backup.lost;
    driveRetry.hidden = driveBuy.hidden = !settings.backup || !worth;
    driveRetry.textContent = `重試存不了的 ${worth} 支`;
    driveBuy.replaceChildren(...paid(`重新取得 ${Math.min(REFETCH, worth)} 支`));
    drivePanel.show(driveState(source));
    drawLanes();
    driveLanes.hidden = !backup.total;

    const {checkHours} = settings;
    checks.hidden = !settings.backup || !source.indexed;
    checkNote.className = problems.read ? 'bad' : '';
    checkNote.textContent = problems.read ? again(problems.read) : source.reading ? '正在檢查…' : checkHours ? `下次 ${when(source.nextAt)}` : '沒有打開';
    checkOn.hidden = Boolean(checkHours);
    if (document.activeElement !== often) {
      often.replaceChildren(...Object.entries({...CHECKS, ...(!CHECKS[checkHours] && {[checkHours]: `每 ${checkHours} 小時`})}).map(([value, label]) => h('option', {value}, Number(value) ? `${label}（需付費）` : label)));
      often.value = checkHours;
    }
    often.hidden = !checkHours;
    checkNow.disabled = source.reading;
    news.replaceChildren(...source.news.map(({title, at}) => h('p', {}, `${when(at)} 新的播放清單：`, h('strong', {}, title))));
    const names = {name: draft.name ?? source.name, driveFolder: draft.driveFolder ?? folderOf(settings)};
    for (const [name, {input}] of Object.entries(naming)) if (document.activeElement !== input) input.value = names[name];

    publish.input.checked = on;
    publish.input.disabled = source.privacy.active;
    single.hidden = on || publishing(source) || !source.indexed || !backup.done;
    halt.hidden = on || !publishing(source);
    const paused = Object.keys(source.platforms).filter(held), others = Object.keys(source.platforms).some(name => moving(name, source));
    publishAgain.hidden = !publishing(source) || !(problems.upload || paused.length);
    publishAgain.textContent = `${!problems.upload && others ? `${paused.map(name => PLATFORMS[name]).join('、')} ` : ''}馬上再試`; // 其他平台還在傳時，寫清楚是哪一個
    retry.hidden = !failed;
    retry.textContent = `重試失敗的 ${failed} 支`;
    publishPanel.show(publishState(source));
    for (const row of flips) row.update();
    options.value.textContent = `${PRIVACY[wanted.privacy]}・${wanted.perDay ? `每天 ${wanted.perDay}` : '不限量'}`;
    filters.update(source, draft);
    for (const picker of pickers) picker.update(wanted);
    privacy.update(wanted.privacy);
    fieldList.update(wanted.fields);
    pinned.update(wanted, source.privacy.uploaded);
    const sentOut = source.privacy.videos, {rewrite} = source;
    renewing.hidden = !sentOut;
    renewCount.textContent = rewrite?.left ? `更新中 ${rewrite.done + rewrite.failed}／${rewrite.total}` : rewrite?.failed ? `${rewrite.failed} 項失敗` : `${sentOut.toLocaleString()} 支`;
    order.update(wanted.order);
    if (document.activeElement !== perDay) perDay.value = wanted.perDay;
    listsBox.hidden = !source.lists.length;
    unsortedBox.replaceChildren(...[unsortedNote(source)].filter(Boolean));
    draw();
    recentBox.hidden = !source.recent.length;
    recent.replaceChildren(...source.recent.map(video => h('li', {dataset: {status: video.status}},
      h('strong', {}, video.title || '未命名影片'),
      h('span', {}, video.status === 'working' ? '處理中…' : video.links.map(({platform, url}) => h('a', {href: url, target: '_blank', rel: 'noopener'}, NAMES[platform]))),
      (video.error || video.notes.length > 0) && h('span', {className: 'bad'}, video.error || video.notes.join('；')))));
    showPrivacy(source.privacy);
    showChanges();
  }
  update(source);

  const node = h('article', {className: 'sync'}, first, second, hiding,
    h('div', {className: 'items'}, item('帳號名稱與資料夾', tip('帳號名稱與資料夾', '播放清單的開頭一定是「帳號名稱-」，改了帳號名稱會一起變。', '資料夾和帳號同名時也會一起改，裡面的影片都不會動。'), h('div', {className: 'sync-settings'}, naming.name.node, naming.driveFolder.node)).node, danger),
    button('隱藏這個帳號', () => confirmPutAway(source, async () => { await api(path, {action: 'hide'}); toast('已隱藏，隨時可以恢復'); reload(); }), 'link'));
  return {node, update, refresh: () => update(source), close() { bar.close(); filters.close(); }, id: source.id};
}
