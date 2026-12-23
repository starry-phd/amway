/** 一個同步帳號的卡片，分兩個階段：先全部存到雲端硬碟，再由擁有者決定要把哪些傳到影音平台。 */
import {api} from './api.js';
import {dialog, h, icon, lasting, size, toast} from './dom.js';
import {agree, CHECK_LIMIT, money, monthly, paid, PRICE, readingLists} from './pay.js';

export const PLATFORMS = {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee'};
export const NAMES = {...PLATFORMS, gdrive: 'Google 雲端硬碟'};
export const LOGOS = {youtube: 'youtube', gjw: 'ganjingworld', odysee: 'odysee', gdrive: 'googledrive'};
const PRIVACY = {private: '私人', unlisted: '不公開', public: '公開'};
const ORDER = {new: '從最新的開始', old: '從最舊的開始'};
const CHECKS = {0: '不自動檢查', 6: '每 6 小時', 12: '每 12 小時', 24: '每天', 48: '每 2 天', 168: '每週'};
const PER_DAY = [1, 5, 10, 20, 30, 50, 80, 0]; // 1 用來測試；0 是不限
const MOST = 80; // 不限時，YouTube 一天大約也只能傳這麼多
const when = value => new Date(value).toLocaleString('zh-TW', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'});
export const button = (label, onclick, className = 'btn') => h('button', {className, type: 'button', onclick}, label);

/** 執行期間鎖住按鈕，錯誤直接告訴使用者。 */
export async function busy(target, run) {
  target.disabled = true;
  try { return await run(); } catch (error) { toast(error.message, 'bad'); } finally { target.disabled = false; }
}

/** 到 Google 選帳號登入，完成後會回到設定頁。按鈕的 value 是 /api/platforms/gdrive 或 /api/youtube/channels。 */
export const googleLogin = target => busy(target, async () => location.assign((await api(target.value, {})).url));

/** 各平台的連接狀況與 Odysee 的頻道，由 sync.js 讀到後放進來；還不知道時是 null。 */
export const known = {linked: null, channels: null};

/** 這個平台還缺什麼才能上傳，都辦好了就是 null。 */
function missing(name, {youtubeChannel, odyseeChannel}) {
  const {linked} = known;
  if (!linked) return null;
  const link = h('a', {href: '/settings#platforms'}, '去處理');
  const ready = name === 'youtube' && youtubeChannel ? linked.channels.some(({id, connected}) => id === youtubeChannel && connected) : linked[name]?.connected;
  if (!ready) return ['還沒連接，連接後會自動補傳。', link];
  if (name === 'gjw' && linked.gjw.playlists === false) return ['沒有播放清單權限，開通後會自動補傳。', link];
  if (name === 'odysee' && !odyseeChannel) return ['還沒選頻道，選好後會自動補傳。'];
  return null;
}

/** 還沒存到雲端硬碟的影片大約要多大，超過剩下的空間就提醒。 */
function crowded(bytes) {
  const free = known.linked?.gdrive?.connected ? known.linked.gdrive.free : null;
  return free !== null && bytes > free ? [`空間可能不夠：還要大約 ${size(bytes)}，只剩 ${size(free)}。`, h('a', {href: 'https://one.google.com/storage', target: '_blank', rel: 'noopener'}, '看容量')] : null;
}

/** 要同步到哪些平台，至少留一個。 */
function targetPicker(picked, onpick) {
  const inputs = Object.keys(PLATFORMS).map(name => h('input', {type: 'checkbox', value: name, checked: picked.includes(name), onchange: event => {
    if (chosen().length) return onpick(chosen());
    event.target.checked = true;
    toast('至少要選一個平台', 'bad');
  }}));
  const chosen = () => inputs.filter(input => input.checked).map(input => input.value);
  return h('fieldset', {className: 'chips'}, h('legend', {}, '同步到哪些平台'),
    inputs.map(input => h('label', {className: 'chip tick'}, input, h('span', {}, icon('check'), PLATFORMS[input.value]))));
}

/** 同步要傳到哪個頻道，可以和一鍵上傳用的不同。空的選項：YouTube 是主要頻道，Odysee 是還沒選。 */
const CHANNELS = {
  youtube: {label: 'YouTube 頻道', setting: 'youtubeChannel', list: () => known.linked?.channels, more: () => h('button', {className: 'btn small', type: 'button', value: '/api/youtube/channels', onclick: event => googleLogin(event.currentTarget)}, '加入另一個頻道')},
  odysee: {label: 'Odysee 頻道', setting: 'odyseeChannel', list: () => known.channels && [{id: '', name: '請選擇頻道'}, ...known.channels], more: () => h('a', {className: 'btn small', href: 'https://odysee.com/$/channel/new', target: '_blank', rel: 'noopener'}, '開新頻道')},
};
function channelPicker(platform, onpick) {
  const {label, setting, list, more} = CHANNELS[platform];
  const select = h('select', {'aria-label': label, onchange: () => onpick({[setting]: select.value})});
  const node = h('div', {className: 'field'}, h('span', {}, label), select, h('div', {className: 'row'}, more()));
  let shown = '';
  return {node, update({targets, [setting]: picked}) {
    node.hidden = !targets.includes(platform) || !known.linked?.[platform]?.connected;
    const found = list();
    const options = [...(found || [{id: '', name: '讀取中…'}]), ...(picked && !found?.some(({id}) => id === picked) ? [{id: picked, name: found ? '原本的頻道已經不在了' : '已選好的頻道'}] : [])].map(({id, name}) => [id, name]);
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
  const name = `sync-choice-${++count}`;
  return h('fieldset', {className: 'chips'}, h('legend', {}, title), Object.entries(options).map(([key, label]) => h('label', {className: 'chip'},
    h('input', {type: 'radio', name, value: key, checked: key === String(value), onchange: () => onpick(key)}), h('span', {}, label))));
}

/** 階段的開關。onflip 收到要不要打開；沒有真的改變時由 update 撥回來。 */
function toggle(label, onflip) {
  const input = h('input', {type: 'checkbox', role: 'switch', 'aria-label': label, onchange: () => busy(input, () => onflip(input.checked))});
  return {input, node: h('label', {className: 'switch'}, input, h('i', {'aria-hidden': 'true'}))};
}

// ---------- 要傳哪些影片 ----------

const minutes = seconds => Math.round(seconds / 6) / 10;
/** 把一批的條件寫成一句話。 */
function sentence({list, seconds, most, from, to, words}, lists) {
  const date = value => value.replaceAll('-', '/');
  return [
    list && (lists.find(({id}) => id === list)?.name || '已經不在的清單'),
    seconds && most ? `${minutes(seconds)}～${minutes(most)} 分鐘` : seconds ? `${minutes(seconds)} 分鐘以上` : most ? `不到 ${minutes(most)} 分鐘` : '',
    from && to ? `${date(from)}～${date(to)}` : from ? `${date(from)} 以後` : to ? `${date(to)} 以前` : '',
    words && `標題有「${words}」`,
  ].filter(Boolean).join('・') || '全部影片';
}

/** 對全部影片都有效的限制，寫成一句話。 */
const limits = ({skipSeconds, maxSeconds, without}) => [
  skipSeconds && `${skipSeconds} 秒以下不傳`, maxSeconds && `${minutes(maxSeconds)} 分鐘以上不傳`, without && `標題有「${without.replaceAll(' ', '」或「')}」不傳`,
].filter(Boolean).join('、');

/** 停下來一會兒才執行，而且只留最後一次的結果。cancel 之後，還在路上的結果也不算。 */
function settle(run, apply) {
  let timer, turn = 0;
  const cancel = () => { clearTimeout(timer); turn++; };
  return {cancel, ask(...values) {
    cancel();
    const mine = turn;
    timer = setTimeout(async () => {
      const result = await run(...values).catch(error => ({error: error.message}));
      if (mine === turn) apply(result);
    }, 300);
  }};
}

/** 設定一批的條件，每一項都可以空著。preview 會算出符合幾支。 */
function batchDialog(title, batch, lists, preview, onsave) {
  const list = h('select', {}, h('option', {value: ''}, '全部清單'), lists.map(({id, name}) => h('option', {value: id}, name)));
  list.value = batch.list;
  const number = (label, value) => h('input', {type: 'number', min: 0, max: 600, step: 'any', inputMode: 'decimal', 'aria-label': label, placeholder: '不限', value: value ? minutes(value) : ''});
  const [least, most] = [number('至少幾分鐘', batch.seconds), number('不到幾分鐘', batch.most)];
  const [from, to] = [['從哪一天', batch.from], ['到哪一天', batch.to]].map(([label, value]) => h('input', {type: 'date', 'aria-label': label, value}));
  const words = h('input', {type: 'text', maxLength: 60, value: batch.words, placeholder: '例如：早餐'});
  const save = h('button', {className: 'btn sun', type: 'submit'}, '儲存'), found = h('p', {className: 'found', role: 'status'}, '計算中…');
  const values = () => ({list: list.value, seconds: Math.round(least.value * 60), most: Math.round(most.value * 60), from: from.value, to: to.value, words: words.value});
  const asking = settle(() => preview({batches: [values()], rest: false}), ({error, count: matched}) => { found.textContent = error || `符合 ${matched.total.toLocaleString()} 支${matched.total ? `，共 ${lasting(matched.seconds)}` : '，請放寬條件'}`; });
  asking.ask();
  const node = dialog(title, h('form', {oninput: () => asking.ask(), onsubmit: event => {
    event.preventDefault();
    void busy(save, async () => {
      await onsave(values());
      node.close();
    });
  }},
  h('label', {className: 'field'}, h('span', {}, '播放清單'), list),
  h('div', {className: 'field'}, h('span', {}, '影片長度（分鐘）'), h('div', {className: 'span'}, least, '～', most)),
  h('div', {className: 'field'}, h('span', {}, '發布日期'), h('div', {className: 'span dates'}, from, '～', to)),
  h('label', {className: 'field'}, h('span', {}, '標題有這些字'), words), found,
  h('div', {className: 'row ends'}, button('取消', () => node.close()), save)));
}

/** 常用的長度：[名稱, 幾秒以下不傳, 幾秒以上不傳]，順序和伺服器的 lengths 相同，最前面多一個全部。 */
const LENGTHS = [['全部長度', 0, 0], ['不到 1 分鐘', 0, 60], ['1～3 分鐘', 59, 180], ['3～10 分鐘', 179, 600], ['10 分鐘以上', 599, 0]];
const REASONS = {short: '太短', long: '太長', words: '標題有不要的字', lists: '清單沒勾選', batches: '不符合條件'};

/** 要傳哪些影片：先用長度與標題篩掉不要的，再一批一批由上往下傳；沒有任何一批時就是全部。
    ontry 收到還沒儲存的設定，用來先算給使用者看；null 是不改了。 */
function filterBox(id, save, preview, ontry) {
  const rows = h('ol', {className: 'batches'}), rest = h('input', {type: 'checkbox', onchange: () => save({rest: rest.checked})}), restText = h('span');
  const restField = h('label', {className: 'check'}, rest, restText);
  let batches = [], lists = [];
  const add = button('加條件', () => batchDialog('要傳哪些影片', {list: '', seconds: 0, most: 0, from: '', to: '', words: ''}, lists, preview, batch => save({batches: [...batches, batch]}, true)));

  const total = h('strong'), detail = h('p'), left = h('p');
  const see = (label, state) => h('a', {className: 'btn small', href: `/videos?source=${id}&state=${state}`}, label), leftLink = see('看不傳的影片', 'excluded');
  const clear = button('清除全部篩選', () => { if (confirm('清除長度、標題與條件，全部影片都傳？')) return save({skipSeconds: 0, maxSeconds: 0, without: '', batches: [], rest: false}); return null; }, 'btn small');
  const summary = h('div', {className: 'sum', role: 'status'}, h('p', {}, '會傳 ', total), detail, left, h('div', {className: 'row'}, leftLink, clear));

  const field = (label, max, step, input) => {
    const node = h('input', {type: 'number', min: 0, max, step, inputMode: step === 1 ? 'numeric' : 'decimal', placeholder: '不限', 'aria-label': label,
      oninput: () => { if (node.checkValidity()) ontry(input(node.value)); },
      onchange: () => {
        if (node.checkValidity()) return save(input(node.value));
        node.value = node.defaultValue;
        ontry(null);
        return toast(`請填 0 到 ${max} 的${step === 1 ? '整數' : '數字'}`, 'bad');
      }});
    return node;
  };
  const skip = field('幾秒以下的短影片不傳', 3600, 1, value => ({skipSeconds: Number(value)}));
  const longest = field('幾分鐘以上的長影片不傳', 600, 'any', value => ({maxSeconds: Math.round(value * 60)}));
  const without = h('input', {type: 'text', maxLength: 100, placeholder: '例如：抽獎 直播', oninput: () => ontry({without: without.value}), onchange: () => save({without: without.value})});
  const presets = h('div', {className: 'presets', role: 'group', 'aria-label': '影片長度'}, LENGTHS.map(([label, skipSeconds, maxSeconds]) =>
    h('button', {type: 'button', onclick: event => busy(event.currentTarget, () => save({skipSeconds, maxSeconds}))}, label, h('span'))));

  const node = h('fieldset', {className: 'batch-box'}, h('legend', {}, '要傳哪些影片'), summary,
    h('strong', {}, '影片長度'), presets, h('div', {className: 'limits'}, h('label', {className: 'inline'}, skip, '秒以下不傳'), h('label', {className: 'inline'}, longest, '分鐘以上不傳')),
    h('label', {className: 'field'}, h('span', {}, '標題有這些字的不傳（用空格分開）'), without), rows, restField, h('div', {className: 'row'}, add));
  const row = (batch, index) => {
    const others = batches.filter((_, place) => place !== index);
    return h('li', {}, h('strong', {}, `第 ${index + 1} 批`), h('span', {}, sentence(batch, lists)), h('p', {className: 'batch-count'}),
      h('div', {className: 'row'},
        button('改條件', () => batchDialog(`第 ${index + 1} 批`, batch, lists, preview, next => save({batches: batches.map((item, place) => place === index ? next : item)}, true)), 'link'),
        index > 0 && button('往前移', () => save({batches: [...others.slice(0, index - 1), batch, ...others.slice(index - 1)]}), 'link'),
        button('刪掉', () => save({batches: others}), 'link')));
  };
  let drawn = '';
  /** view 是要顯示的數量：正在改的時候是試算的結果。error 是試算不出來的原因。 */
  return {node, update({settings: saved, lengths, lists: known}, view, error) {
    const {settings, lists: found, batches: counts, count, excluded} = view;
    ({batches} = saved);
    lists = saved.lists ? known : [];
    const next = JSON.stringify([batches, lists.map(({id: list, name}) => [list, name])]);
    if (next !== drawn) rows.replaceChildren(...batches.map(row));
    drawn = next;
    rows.querySelectorAll('.batch-count').forEach((item, index) => {
      const {total: size, platforms} = counts[index];
      item.textContent = `共 ${size} 支。已傳好：${Object.entries(platforms).map(([name, done]) => `${PLATFORMS[name]} ${done}`).join('、')}`;
    });
    restField.hidden = !batches.length;
    rest.checked = saved.rest;
    restText.textContent = counts.length ? `不符合的 ${counts.at(-1).total} 支，最後也要傳` : '';
    add.textContent = batches.length ? '再加一批' : '加條件（日期、清單、標題）';
    add.disabled = batches.length >= 20;

    const none = Object.entries(excluded).filter(([, number]) => number), missed = none.reduce((sum, [, number]) => sum + number, 0);
    total.textContent = `${count.total.toLocaleString()} 支`;
    detail.className = error ? 'bad' : '';
    detail.textContent = error || (count.waiting ? `共 ${lasting(count.seconds)}。還沒傳的 ${count.waiting.toLocaleString()} 支，照每天 ${settings.perDay || MOST} 支，大約 ${daysFor({count, settings})} 天傳完。` : `共 ${lasting(count.seconds)}。`);
    left.textContent = missed ? `不傳 ${missed.toLocaleString()} 支：${none.map(([name, number]) => `${REASONS[name]} ${number.toLocaleString()}`).join('、')}` : '';
    left.hidden = leftLink.hidden = !missed;
    clear.hidden = !limits(saved) && !batches.length;
    [...presets.children].forEach((item, index) => {
      item.setAttribute('aria-pressed', String(settings.skipSeconds === LENGTHS[index][1] && settings.maxSeconds === LENGTHS[index][2]));
      item.lastChild.textContent = (index ? lengths[index - 1] : lengths.reduce((sum, number) => sum + number, 0)).toLocaleString();
    });
    if (document.activeElement !== skip) skip.value = skip.defaultValue = saved.skipSeconds || '';
    if (document.activeElement !== longest) longest.value = longest.defaultValue = saved.maxSeconds ? minutes(saved.maxSeconds) : '';
    if (document.activeElement !== without) without.value = saved.without;
  }};
}

// ---------- 現在的狀況 ----------

const again = ({reason, until}) => `${reason}（${when(until)} 再試）`;

/** 第一階段：[標題, 說明, 顏色]。work 會有動畫。 */
function driveState(source) {
  const {backup, now, problems, pauses, settings} = source, pause = pauses.find(({platform}) => platform === 'gdrive');
  if (!settings.backup) return ['已關閉', '打開後會把全部影片存到雲端硬碟。', ''];
  if (!source.indexed) return problems.read ? ['讀清單時停下來了', again(problems.read), 'bad'] : ['正在讀取影片清單', '影片很多時，大約要一個小時。', 'work'];
  if (known.linked && !known.linked.gdrive?.connected) return ['還沒連接 Google 雲端硬碟', '到設定頁的「上傳平台」連接，就會自動開始。', 'bad'];
  if (pause || problems.backup) return ['先停下來了', again(pause || problems.backup), 'bad'];
  if (now?.kind === 'backup') return ['正在存到雲端硬碟', now.title, 'work'];
  if (backup.left) return ['正在存到雲端硬碟', '幾分鐘內接著做。', 'work'];
  if (backup.done < backup.total) return [`有 ${backup.total - backup.done} 支沒有存到`, '微信的下載網址過期了，或影片有問題。其他都存好了。', 'bad'];
  return ['全部都存好了', settings.checkHours ? '有新影片會自動存。' : '', 'done'];
}

/** 第二階段。 */
function publishState(source) {
  const {now, count: {total, waiting, failed}, settings, problems, pauses} = source, quota = pauses.find(({platform}) => platform === 'youtube');
  const before = Object.values(source.platforms).some(({done}) => done);
  if (!settings.publish) return ['沒有打開', before ? '傳過的都記得，打開就從那裡接著傳。' : '選好要傳哪些影片，再打開開關。', ''];
  if (problems.upload) return ['先停下來了', again(problems.upload), 'bad'];
  if (now?.kind === 'upload') return ['正在上傳', now.title, 'work'];
  if (!source.indexed) return ['等第一階段讀好影片清單', '', 'wait'];
  if (!total) return ['沒有符合條件的影片', '改一下「要傳哪些影片」。', 'wait'];
  if (!waiting) return failed ? [`傳完了，但有 ${failed} 支失敗`, '按「重試」再試一次。', 'bad'] : ['符合條件的都傳完了', '之後的新影片，符合條件也會自動傳。', 'done'];
  if (quota) return ['YouTube 先休息', `${quota.reason}（${when(quota.until)} 繼續）`, 'wait'];
  if (source.resumeAt > Date.now()) return [`今天的 ${settings.perDay} 支傳完了`, `${when(source.resumeAt)} 之後自動傳下一批。`, 'rest'];
  return ['正在上傳', '幾分鐘內接著傳下一支。', 'work'];
}

/** 帳號清單上的一行：存了幾支、傳了幾支，有沒有問題。 */
export function summaryOf(source) {
  const states = [driveState(source), publishState(source)], {backup, settings} = source;
  const bad = states.find(([, , tone]) => tone === 'bad');
  const sent = Object.entries(source.platforms).map(([name, {done}]) => `${PLATFORMS[name]} ${done}`).join('、');
  return {
    text: bad || !source.indexed ? (bad || states[0])[0] : `已存 ${backup.done}／${backup.total}・${settings.publish ? sent : '還沒打開上傳'}`,
    tone: bad ? 'bad' : states.some(([, , tone]) => tone === 'work') ? 'work' : states[0][2] === 'done' ? 'done' : '',
    share: backup.total ? backup.done / backup.total : 0,
  };
}

/** 狀況的大面板，下面可以放按鈕。 */
function panel(...actions) {
  const headline = h('strong'), detail = h('p'), away = h('p', {className: 'away'}, '關掉網頁也會繼續。'), row = h('div', {className: 'row'}, actions);
  const node = h('div', {className: 'live', role: 'status'}, h('i', {'aria-hidden': 'true'}), h('div', {}, headline, detail), away, row);
  return {node, show([title, text, tone]) {
    if (headline.textContent !== title) headline.textContent = title;
    if (detail.textContent !== text) detail.textContent = text;
    node.dataset.tone = tone;
    away.hidden = !['work', 'rest'].includes(tone);
    row.hidden = actions.every(({hidden}) => hidden);
  }};
}

/** 一個平台的進度條，note 是它現在怎麼了。 */
function lane(name, {done, total}, {live, held, note = []}, ...more) {
  const bar = h('div', {className: 'bar', role: 'progressbar', 'aria-label': NAMES[name], 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done}, h('i'));
  bar.firstChild.style.width = `${total ? done / total * 100 : 0}%`;
  return h('li', {dataset: {platform: name, ...(live && {live: ''}), ...(held && {held: ''}), ...(done > 0 && {some: ''})}},
    h('img', {src: `/platforms/${LOGOS[name]}.svg`, alt: '', width: 26, height: 26}), h('strong', {}, NAMES[name]),
    h('span', {className: 'tally'}, h('b', {}, String(done)), `／${total}`), bar, note.length > 0 && h('p', {}, note), more);
}

function driveLane(source) {
  const {backup, now, folder} = source, live = source.settings.backup && now?.kind === 'backup', hours = backup.hourly >= 20 && Math.ceil(backup.left / backup.hourly);
  const note = crowded(backup.bytes) || [hours > 0 && `大約再 ${hours} 小時存完`, backup.lost > 0 && `${backup.lost} 支存不了`].filter(Boolean).join('・');
  return lane('gdrive', backup, {live, note: [note].flat().filter(Boolean)}, folder && h('a', {className: 'btn', href: folder.url, target: '_blank', rel: 'noopener'}, `打開資料夾「${folder.name}」`));
}

function platformLane(name, source) {
  const counts = source.platforms[name], {done, failed, total} = counts, on = source.settings.publish;
  const pause = on && source.pauses.find(({platform}) => platform === name), blocked = missing(name, source.settings), live = on && source.now?.platforms?.[name] === 'working';
  const note = blocked || (pause ? [again(pause)] : [[live ? '上傳中…' : done >= total && total ? '全部完成' : '', failed > 0 && `${failed} 支失敗`].filter(Boolean).join('・')]);
  return lane(name, counts, {live, held: blocked || pause, note: note.filter(Boolean)});
}

// ---------- 確認視窗 ----------

const perPlatform = counts => Object.entries(counts).filter(([, total]) => total).map(([name, total]) => `${PLATFORMS[name]} ${total} 支`).join('、');
const daysFor = ({count: {waiting}, settings: {perDay}}) => Math.ceil(waiting / (perDay || MOST));

/** 打開第二階段之前，把會發生的事一次說清楚。 */
function confirmPublish(source, run) {
  const {settings, platforms, lists, count: {total}} = source;
  const left = Object.fromEntries(Object.entries(platforms).map(([name, {done}]) => [name, total - done]));
  const yes = button('開始同步', () => busy(yes, async () => { await run(); node.close(); }), 'btn sun');
  const node = dialog('開始同步到影音平台', h('ul', {className: 'effects'},
    h('li', {}, `會傳：${settings.batches.length ? settings.batches.map(batch => sentence(batch, lists)).join('，再傳 ') + (settings.rest ? '，最後傳剩下的' : '') : '全部影片'}${limits(settings) && `（${limits(settings)}）`}，共 ${total.toLocaleString()} 支。`),
    h('li', {}, `還沒傳的：${perPlatform(left) || '沒有'}。`),
    h('li', {}, `影片會是「${PRIVACY[settings.privacy]}」。`),
    h('li', {}, settings.perDay ? `每天最多 ${settings.perDay} 支，大約 ${daysFor(source)} 天傳完。` : `每天不限支數，大約 ${daysFor(source)} 天傳完。`),
    h('li', {}, '從雲端硬碟讀影片，不花錢。隨時可以關掉。')),
  h('div', {className: 'row ends'}, button('先不要', () => node.close()), yes));
}

const HIDE = '全部改成私人';
/** YouTube 改一支要 50 點，每天的 10,000 點大約夠改 200 支。 */
const HIDES_PER_DAY = 200;

/** 影響所有影片的功能：先說明會發生什麼事，再用第二個視窗確認一次。第二個視窗的「取消」放在第一個視窗的「繼續」的位置，連點兩下不會誤按。 */
function confirmHide(source, run) {
  const {uploaded, videos} = source.privacy, days = Math.ceil(uploaded.youtube / HIDES_PER_DAY);
  const cancel = () => h('button', {className: 'btn', type: 'button', onclick: event => event.target.closest('dialog').close()}, '取消');
  const first = dialog(HIDE,
    h('ul', {className: 'effects'},
      h('li', {}, `「${source.name}」同步的影片（${perPlatform(uploaded)}）都會變成只有你看得到。`),
      h('li', {}, '已經分享出去的連結，別人都會打不開。'),
      h('li', {}, '第二階段會關掉，之後上傳的影片也會是私人。'),
      days > 1 && h('li', {}, `YouTube 每天大約只能改 ${HIDES_PER_DAY} 支，要 ${days} 天才會全部改完。很急的話，請到 `, h('a', {href: 'https://studio.youtube.com/', target: '_blank', rel: 'noopener'}, 'YouTube 工作室'), ' 全選影片，一次改完。'),
      uploaded.odysee > 0 && h('li', {}, 'Odysee 每支會用掉一點點 LBC。'),
      h('li', {}, '改完以後可以恢復成原本的狀態。')),
    h('div', {className: 'row ends'}, cancel(), h('button', {className: 'btn coral', type: 'button', onclick: () => {
      first.close();
      const sure = h('button', {className: 'btn coral', type: 'button', onclick: () => busy(sure, async () => { await run(); second.close(); })}, `確定，${HIDE}`);
      const back = cancel();
      const second = dialog('最後確認', h('p', {}, '真的要把 ', h('strong', {}, `${videos} 支影片`), ' 全部改成私人嗎？'), h('div', {className: 'row ends'}, sure, back));
      back.focus();
    }}, '繼續')));
}

/** 自動檢查要付費，所以每次開啟或檢查得更頻繁都先問。 */
const agreeToChecks = hours => agree({
  title: '自動檢查新影片', every: '每個月', low: monthly(hours)[0], high: monthly(hours)[1], yes: '打開',
  notes: [`${CHECKS[hours] || `每 ${hours} 小時`}向 TikHub 查一次有沒有新影片，一次 ${money(PRICE)}。有新影片時要多查幾次，每次檢查最多 ${money(PRICE * CHECK_LIMIT)}。`, '找到新影片就自動存到雲端硬碟，下載不花錢。', '隨時可以關掉。'],
});

// ---------- 卡片 ----------

/** redraw 用來重畫整張卡片：瀏覽權限改變時，設定裡的選項也要跟著變。 */
export function sourceCard(source, onremove, redraw) {
  const path = `/api/sync/${source.id}`;
  // 正在改篩選時，數量先顯示試算的結果，存好才算數。
  let tried = null, wrong = '';
  const preview = settings => api(`${path}/preview`, {settings});
  const trial = settle(preview, result => { wrong = result.error || ''; tried = result.error ? null : result; update(source); });
  const stopTrying = () => { trial.cancel(); tried = null; wrong = ''; };
  const post = async body => { stopTrying(); const next = await api(path, body); stopTrying(); update(next); };
  const act = (event, body, message) => busy(event.currentTarget, async () => { await post(body); if (message) toast(message); });
  /** strict 時把錯誤丟出去，由呼叫的視窗處理。 */
  const save = async (settings, strict = false, pay = false) => {
    try { await post({settings, ...(pay && {pay})}); toast('已儲存'); } catch (error) {
      update(source);
      if (strict) throw error;
      toast(error.message, 'bad');
    }
  };
  const flip = async body => { try { await post(body); } finally { update(source); } };

  // 第一階段
  const drive = toggle('存到 Google 雲端硬碟', async on => {
    const {checkHours} = source.settings;
    if (on && checkHours && await agreeToChecks(checkHours) !== 'pay') return update(source);
    return flip({settings: {backup: on}, ...(on && checkHours && {pay: true})});
  });
  const driveAgain = button('馬上再試', event => act(event, {action: 'resume'}, '幾分鐘內就會開始'));
  const retryAct = event => act(event, {action: 'retry'}, '幾分鐘內就會開始'), driveRetry = button('', retryAct);
  const drivePanel = panel(driveAgain, driveRetry), driveLanes = h('ul', {className: 'lanes', 'aria-label': '雲端硬碟的進度'});
  const setChecks = async hours => {
    if (hours && (!source.settings.checkHours || hours < source.settings.checkHours) && await agreeToChecks(hours) !== 'pay') return update(source);
    try { await post({settings: {checkHours: hours}, pay: true}); toast(hours ? '自動檢查已打開' : '自動檢查已關閉'); } catch (error) { update(source); toast(error.message, 'bad'); }
  };
  const often = h('select', {'aria-label': '多久檢查一次新影片', onchange: () => setChecks(Number(often.value))});
  const checkNote = h('p'), checkOn = button(paid('打開自動檢查'), event => busy(event.currentTarget, () => setChecks(24)), 'btn sun');
  const checkNow = button(paid('現在檢查'), event => busy(event.currentTarget, async () => {
    const answer = await agree({title: '檢查新影片', low: PRICE, high: PRICE * CHECK_LIMIT, yes: '現在檢查', notes: ['向 TikHub 查有沒有新影片，每查一次 US$0.01。沒有新影片時只查一兩次。', '找到的新影片會存到雲端硬碟，下載不花錢。']});
    if (answer !== 'pay') return;
    await post({action: 'check', pay: true});
    toast('幾分鐘內就會開始');
  }));
  const checks = h('div', {className: 'checks'}, h('strong', {}, '自動檢查新影片'), checkNote, h('div', {className: 'row'}, checkOn, often, checkNow));
  const news = h('div', {className: 'problems'});
  const folder = h('input', {type: 'text', maxLength: 60, onchange: () => save({driveFolder: folder.value})}); // 沒有取名時跟著播放清單的開頭
  const first = h('section', {className: 'stage'}, h('header', {}, h('b', {}, '1'), h('h4', {}, '存到 Google 雲端硬碟'), drive.node),
    h('p', {}, '全部影片都存，不篩選，並照視頻號的分類放進資料夾。之後傳到其他平台都用這裡的檔案。'), drivePanel.node, driveLanes, checks, news,
    h('details', {}, h('summary', {}, '資料夾名稱'), h('div', {className: 'sync-settings'}, h('label', {className: 'field'}, h('span', {}, '全部影片都存在這個資料夾'), folder))));

  // 第二階段
  const publish = toggle('同步到影音平台', async on => {
    if (!on) return flip({settings: {publish: false}});
    update(source); // 確認之前先不要顯示成打開
    return confirmPublish(source, () => post({settings: {publish: true}}));
  });
  const publishAgain = button('馬上再試', event => act(event, {action: 'resume'}, '幾分鐘內就會開始')), retry = button('', retryAct);
  const publishPanel = panel(publishAgain, retry), lanes = h('ul', {className: 'lanes', 'aria-label': '各平台的進度'}), plan = h('p');
  const filters = filterBox(source.id, save, preview, settings => { if (settings) trial.ask(settings); else { stopTrying(); update(source); } });
  const pickers = Object.keys(CHANNELS).map(name => channelPicker(name, save));
  const perDay = h('select', {onchange: () => save({perDay: Number(perDay.value)})},
    [...new Set([...PER_DAY, source.settings.perDay])].sort((a, b) => (a || Infinity) - (b || Infinity)).map(value => h('option', {value}, value ? `${value} 支` : '不限')));
  const prefix = h('input', {type: 'text', maxLength: 60, value: source.settings.prefix, onchange: () => save({prefix: prefix.value}).then(() => { drawn = ''; draw(); })});
  const useLists = h('input', {type: 'checkbox', checked: source.settings.lists, onchange: async () => {
    // 加入時沒有讀過播放清單，現在才要讀，就要付費。
    const unread = useLists.checked && !source.lists.length;
    if (unread && await agree({title: '讀取播放清單', low: readingLists(source.backup.total), yes: '讀取', notes: ['向 TikHub 讀取這個帳號的播放清單，只收這一次。金額是估計的。']}) !== 'pay') return update(source);
    return save({lists: useLists.checked}, false, unread);
  }});
  const [listsLabel, listsFee] = paid('微信的合集變成播放清單');
  const loose = h('input', {type: 'checkbox', checked: source.settings.loose, onchange: () => save({loose: loose.checked})});
  const prefixField = h('label', {className: 'field'}, h('span', {}, '播放清單名稱的開頭'), prefix), looseField = h('label', {className: 'check'}, loose, '沒有放進合集的影片也要傳');
  const options = h('details', {}, h('summary', {}, '平台與上傳設定'), h('div', {className: 'sync-settings'},
    targetPicker(source.settings.targets, targets => save({targets})), pickers.map(({node}) => node),
    choices('誰看得到', PRIVACY, source.settings.privacy, privacy => save({privacy})),
    h('label', {className: 'field'}, h('span', {}, '每天最多傳幾支（新影片不算）'), perDay),
    choices('先傳哪些', ORDER, source.settings.order, order => save({order})),
    h('label', {className: 'check'}, useLists, listsLabel, listsFee), prefixField, looseField));
  const lists = h('ul', {className: 'sync-lists'}), listsTitle = h('summary', {}), listsBox = h('details', {}, listsTitle);
  const setAll = enabled => api(`${path}/lists`, {changes: source.lists.map(({id}) => ({id, enabled}))}).then(next => { toast('已儲存'); drawn = ''; update(next); });
  listsBox.append(h('div', {className: 'row'}, button('全部勾選', event => busy(event.currentTarget, () => setAll(true)), 'btn small'), button('全部不勾', event => busy(event.currentTarget, () => setAll(false)), 'btn small')), lists);
  const recent = h('ul', {className: 'sync-recent'}), recentBox = h('details', {}, h('summary', {}, '最近上傳'), recent);
  const second = h('section', {className: 'stage'}, h('header', {}, h('b', {}, '2'), h('h4', {}, '同步到影音平台'), publish.node),
    publishPanel.node, lanes, plan, filters.node, options, listsBox, recentBox);

  let drawn = '';
  const draw = () => {
    const shown = (tried || source).lists;
    listsTitle.textContent = `播放清單（${source.lists.filter(list => list.enabled).length}／${source.lists.length}）`;
    // 正在打字時不重畫，才不會把輸入到一半的名稱蓋掉。
    const key = JSON.stringify(shown.map(({id, title, total, all, done, enabled, made}) => [id, title, total, all, done, enabled, made]));
    if (key === drawn || (lists.contains(document.activeElement) && document.activeElement.type === 'text')) return;
    drawn = key;
    lists.replaceChildren(...shown.map(list => {
      const change = body => api(`${path}/lists`, {changes: [{id: list.id, ...body}]}).then(next => { toast('已儲存'); update(next); }, error => { toast(error.message, 'bad'); drawn = ''; draw(); });
      // 點名稱就能改；已經在平台上建立的清單，要到平台上改。
      const rename = event => {
        const input = h('input', {type: 'text', value: list.title, maxLength: 150, 'aria-label': `「${list.name}」的播放清單名稱`,
          onkeydown: key => key.key === 'Enter' && input.blur(),
          onblur: () => { drawn = ''; if (input.value.trim() === list.title) draw(); else void change({title: input.value}); }});
        event.currentTarget.replaceWith(input);
        input.focus();
      };
      return h('li', {},
        h('input', {type: 'checkbox', checked: list.enabled, 'aria-label': `同步合集「${list.name}」`, onchange: event => change({enabled: event.target.checked})}),
        list.made ? h('strong', {}, list.title) : h('button', {type: 'button', title: '點一下改名', onclick: rename}, list.title),
        h('span', {}, h('b', {}, `${list.done}／${list.total}`), list.total !== list.all && h('small', {}, `原本 ${list.all}`)));
    }));
  };

  // 危險功能
  const changeAll = async body => { await api(`${path}/privacy`, body); await redraw(); };
  const hiding = h('div', {className: 'problems'});
  const restore = button('恢復原本的瀏覽權限', event => busy(event.currentTarget, async () => { if (confirm('把之前改成私人的影片，恢復成原本的狀態？')) await changeAll({action: 'restore'}); }));
  const hide = button(HIDE, () => confirmHide(source, () => changeAll({action: 'hide', confirm: HIDE})), 'btn danger');
  const danger = h('details', {}, h('summary', {}, '危險功能'), h('div', {className: 'sync-settings'}, h('div', {className: 'row'}, hide, restore)));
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
    const {settings, backup, count: {total, waiting, failed}, problems, pauses} = source, on = settings.publish, held = name => pauses.some(({platform}) => platform === name);
    drive.input.checked = settings.backup;
    driveAgain.hidden = !settings.backup || !(problems.backup || held('gdrive') || (problems.read && !source.indexed));
    driveRetry.hidden = !settings.backup || !backup.lost;
    driveRetry.textContent = `重試存不了的 ${backup.lost} 支`;
    drivePanel.show(driveState(source));
    driveLanes.replaceChildren(driveLane(source));
    driveLanes.hidden = !backup.total;

    const {checkHours} = settings;
    checks.hidden = !settings.backup || !source.indexed;
    checkNote.className = problems.read ? 'bad' : '';
    checkNote.textContent = problems.read ? again(problems.read) : source.reading ? '正在檢查有沒有新影片。' : checkHours ? `下次檢查：${when(source.nextAt)}` : '沒有打開，對方發布新影片時不會自動存。';
    checkOn.hidden = Boolean(checkHours);
    if (document.activeElement !== often) {
      often.replaceChildren(...Object.entries({...CHECKS, ...(!CHECKS[checkHours] && {[checkHours]: `每 ${checkHours} 小時`})}).map(([value, label]) => h('option', {value}, Number(value) ? `${label}（需付費）` : label)));
      often.value = checkHours;
    }
    often.hidden = !checkHours;
    listsFee.hidden = source.lists.length > 0; // 已經讀過的，打開不用再付費
    checkNow.disabled = source.reading;
    news.replaceChildren(...source.news.map(({title, at}) => h('p', {}, `${when(at)} 新的播放清單：`, h('strong', {}, title))));
    if (document.activeElement !== folder) folder.value = settings.driveFolder || settings.prefix;

    publish.input.checked = on;
    publish.input.disabled = source.privacy.active;
    publishAgain.hidden = !on || !(problems.upload || Object.keys(PLATFORMS).some(held));
    retry.hidden = !failed;
    retry.textContent = `重試失敗的 ${failed} 支`;
    publishPanel.show(publishState(source));
    lanes.replaceChildren(...Object.keys(source.platforms).map(name => platformLane(name, source)));
    lanes.hidden = !total;
    plan.textContent = on && waiting && settings.perDay !== 1 ? `照現在的設定，大約 ${daysFor(source)} 天傳完。` : '';
    plan.hidden = !plan.textContent;
    filters.update(source, tried || source, wrong);
    for (const picker of pickers) picker.update(settings);
    if (document.activeElement !== perDay) perDay.value = settings.perDay;
    for (const node of [prefixField, looseField, listsBox]) node.hidden = !settings.lists;
    draw();
    recentBox.hidden = !source.recent.length;
    recent.replaceChildren(...source.recent.map(video => h('li', {dataset: {status: video.status}},
      h('strong', {}, video.title || '未命名影片'),
      h('span', {}, video.status === 'working' ? '處理中…' : video.links.map(({platform, url}) => h('a', {href: url, target: '_blank', rel: 'noopener'}, NAMES[platform]))),
      (video.error || video.notes.length > 0) && h('span', {className: 'bad'}, video.error || video.notes.join('；')))));
    showPrivacy(source.privacy);
  }
  update(source);

  const node = h('article', {className: 'sync'}, h('header', {}, h('h3', {}, source.name), h('a', {className: 'btn', href: `/videos?source=${source.id}`}, '影片庫')), first, second, hiding, danger,
    button('移除這個帳號', async () => {
      if (!confirm(`停止同步「${source.name}」並清除進度？已經上傳的影片和播放清單都會保留。`)) return;
      try { await api(path, {}, 'DELETE'); toast('已移除'); onremove(); } catch (error) { toast(error.message, 'bad'); }
    }, 'link'));
  return {node, update, refresh: () => update(source), id: source.id};
}
