/** 一個同步帳號的卡片，分兩個階段：先全部存到雲端硬碟，再由擁有者決定要把哪些傳到影音平台。 */
import {api} from './api.js';
import {dialog, h, icon, item, lasting, size, term, tip, toast} from './dom.js';
import {fieldDialog, fieldsRow} from './fields-card.js';
import {difference} from './fields.js';
import {agree, CHECK_LIMIT, money, monthly, paid, PRICE, range, readingLists} from './pay.js';
import {buyShares} from './shares.js';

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

/** 要同步到哪些平台，至少留一個。 */
function targetPicker(picked, onpick) {
  const inputs = Object.keys(PLATFORMS).map(name => h('input', {type: 'checkbox', value: name, checked: picked.includes(name), onchange: event => {
    if (chosen().length) return onpick(chosen());
    event.target.checked = true;
    toast('至少要選一個平台', 'bad');
  }}));
  const chosen = () => inputs.filter(input => input.checked).map(input => input.value);
  return {update: names => inputs.forEach(input => { input.checked = names.includes(input.value); }), node: h('fieldset', {className: 'chips'}, h('legend', {}, '同步到哪些平台'),
    inputs.map(input => h('label', {className: 'chip tick'}, input, h('span', {}, icon('check'), PLATFORMS[input.value]))))};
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
  const name = `sync-choice-${++count}`, inputs = Object.keys(options).map(key => h('input', {type: 'radio', name, value: key, checked: key === String(value), onchange: () => onpick(key)}));
  return {update: picked => inputs.forEach(input => { input.checked = input.value === String(picked); }),
    node: h('fieldset', {className: 'chips'}, h('legend', {}, title), inputs.map(input => h('label', {className: 'chip'}, input, h('span', {}, options[input.value]))))};
}

/** 階段的開關。onflip 收到要不要打開；沒有真的改變時由 update 撥回來。 */
function toggle(label, onflip) {
  const input = h('input', {type: 'checkbox', role: 'switch', 'aria-label': label, onchange: () => busy(input, () => onflip(input.checked))});
  return {input, node: h('label', {className: 'switch'}, input, h('i', {'aria-hidden': 'true'}))};
}

// ---------- 要傳哪些影片 ----------

const minutes = seconds => Math.round(seconds / 6) / 10;
/** 把一批的條件寫成一句話。 */
function sentence({list, seconds, most, from, to, words, tags}, lists) {
  const date = value => value.replaceAll('-', '/');
  return [
    list && (lists.find(({id}) => id === list)?.name || '已經不在的清單'),
    seconds && most ? `${minutes(seconds)}～${minutes(most)} 分鐘` : seconds ? `${minutes(seconds)} 分鐘以上` : most ? `不到 ${minutes(most)} 分鐘` : '',
    from && to ? `${date(from)}～${date(to)}` : from ? `${date(from)} 以後` : to ? `${date(to)} 以前` : '',
    words && `標題有「${words}」`,
    tags && `標籤有「${tags.replaceAll(' ', '」或「')}」`,
  ].filter(Boolean).join('・') || '全部影片';
}

/** 對全部影片都有效的限制，寫成一句話。 */
const limits = ({skipSeconds, maxSeconds, without, withoutTags}) => [
  skipSeconds && `${skipSeconds} 秒以下不傳`, maxSeconds && `${minutes(maxSeconds)} 分鐘以上不傳`, without && `標題有「${without.replaceAll(' ', '」或「')}」不傳`, withoutTags && `標籤有「${withoutTags.replaceAll(' ', '」或「')}」不傳`,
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

/** 填 # 標籤的欄位：下面列出這個帳號用過的標籤，點一下就加進去，再點一次拿掉。「中國」是標籤裡有這些字，「#中國」是剛好就是這個標籤。 */
function tagField(id, label, value, {oninput = () => {}, onchange = () => {}} = {}) {
  const input = h('input', {type: 'text', maxLength: 200, value, placeholder: '例如：中國 #抽獎', oninput: () => { oninput(input.value); look(); }, onchange: () => onchange(input.value), onfocus: () => look()});
  const note = h('p', {}), row = h('div', {className: 'row'}), found = h('div', {className: 'tags', hidden: true}, note, row);
  const words = () => input.value.split(/\s+/).filter(Boolean);
  const typing = () => /\s$/.test(input.value) || (words().at(-1) || '#').startsWith('#') ? '' : words().at(-1); // 打到一半、還沒選標籤的字
  const paint = () => [...row.children].forEach(item => item.setAttribute('aria-pressed', String(words().includes(item.value))));
  const asking = settle(word => api(`/api/sync/${id}/tags?q=${encodeURIComponent(word)}`), ({tags = [], videos}) => {
    const word = typing();
    found.hidden = !tags.length;
    note.textContent = word ? `標籤裡有「${word}」的共 ${videos.toLocaleString()} 支。只要其中幾個標籤的話，點下面：` : '常用的標籤：';
    row.replaceChildren(...tags.map(({name, total}) => h('button', {className: 'btn small', type: 'button', value: `#${name}`,
      onmousedown: event => event.preventDefault(), // 焦點留在欄位裡，不會先把打到一半的字送出去
      onclick: event => {
        const tag = event.currentTarget.value, half = typing(), now = words();
        input.value = (now.includes(tag) ? now.filter(item => item !== tag) : [...half ? now.slice(0, -1) : now, tag]).join(' ');
        paint();
        oninput(input.value);
        onchange(input.value);
      }}, `#${name}`, h('small', {}, String(total)))));
    paint();
  });
  const look = () => asking.ask(typing());
  return {input, node: h('div', {className: 'field'}, h('label', {className: 'field'}, h('span', {}, label), input), found)};
}

/** 設定一批的條件，每一項都可以空著。preview 會算出符合幾支。 */
function batchDialog(id, title, batch, lists, preview, onsave) {
  const list = h('select', {}, h('option', {value: ''}, '全部清單'), lists.map(({id, name}) => h('option', {value: id}, name)));
  list.value = batch.list;
  const number = (label, value) => h('input', {type: 'number', min: 0, max: 600, step: 'any', inputMode: 'decimal', 'aria-label': label, placeholder: '不限', value: value ? minutes(value) : ''});
  const [least, most] = [number('至少幾分鐘', batch.seconds), number('不到幾分鐘', batch.most)];
  const [from, to] = [['從哪一天', batch.from], ['到哪一天', batch.to]].map(([label, value]) => h('input', {type: 'date', 'aria-label': label, value}));
  const words = h('input', {type: 'text', maxLength: 60, value: batch.words, placeholder: '例如：早餐'}), tags = tagField(id, '# 標籤有其中一個', batch.tags || '', {onchange: () => asking.ask()});
  const save = h('button', {className: 'btn sun', type: 'submit'}, '確定'), found = h('p', {className: 'found', role: 'status'}, '計算中…');
  const values = () => ({list: list.value, seconds: Math.round(least.value * 60), most: Math.round(most.value * 60), from: from.value, to: to.value, words: words.value, tags: tags.input.value});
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
  h('label', {className: 'field'}, h('span', {}, '標題有這些字'), words), tags.node, found,
  h('div', {className: 'row ends'}, button('取消', () => node.close()), save)));
}

/** 常用的長度：[名稱, 幾秒以下不傳, 幾秒以上不傳]，順序和伺服器的 lengths 相同，最前面多一個全部。 */
const LENGTHS = [['全部長度', 0, 0], ['不到 1 分鐘', 0, 60], ['1～3 分鐘', 59, 180], ['3～10 分鐘', 179, 600], ['10 分鐘以上', 599, 0]];
const REASONS = {short: '太短', long: '太長', words: '標題有不要的字', tags: '標籤有不要的字', lists: '清單沒勾選', batches: '不符合條件'};

/** 要傳哪些影片：先用長度與標題篩掉不要的，再一批一批由上往下傳；沒有任何一批時就是全部。
    ontry 收到還沒儲存的設定，用來先算給使用者看；null 是不改了。 */
function filterBox(id, save, preview, ontry) {
  const rows = h('ol', {className: 'batches'}), rest = h('input', {type: 'checkbox', onchange: () => save({rest: rest.checked})}), restText = h('span');
  const restField = h('label', {className: 'check'}, rest, restText);
  let batches = [], lists = [];
  const add = button('加條件', () => batchDialog(id, '要傳哪些影片', {list: '', seconds: 0, most: 0, from: '', to: '', words: '', tags: ''}, lists, preview, batch => save({batches: [...batches, batch]})));

  const total = h('strong'), detail = h('p'), left = h('p');
  const see = (label, state) => h('a', {className: 'btn small', href: `/videos?source=${id}&state=${state}`}, label), leftLink = see('看不傳的影片', 'excluded');
  const clear = button('清除全部篩選', () => save({skipSeconds: 0, maxSeconds: 0, without: '', withoutTags: '', batches: [], rest: false}), 'btn small');
  const summary = h('div', {className: 'sum', role: 'status'}, h('p', {}, '會傳 ', total), detail, left, h('div', {className: 'row'}, leftLink, clear));
  const line = item('要傳哪些影片', tip('要傳哪些影片', '改了先看數量，按「確認修改」才生效。', '已經傳出去的影片不會撤下來，只影響還沒傳的。', term('標題', '用空格分開，有其中一個就不傳。'), term('# 標籤', '「中國」是標籤裡有這些字的都算；「#中國」是剛好就是這個標籤。'), term('條件', '一批一批由上往下傳，每一批可以選日期、播放清單、長度、標題和標籤。')));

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
  const unwanted = tagField(id, '# 標籤有這些的不傳（用空格分開）', '', {oninput: withoutTags => ontry({withoutTags}), onchange: withoutTags => save({withoutTags})});
  const presets = h('div', {className: 'presets', role: 'group', 'aria-label': '影片長度'}, LENGTHS.map(([label, skipSeconds, maxSeconds]) =>
    h('button', {type: 'button', onclick: () => save({skipSeconds, maxSeconds})}, label, h('span'))));

  const {node, value} = line;
  node.lastChild.append(h('fieldset', {className: 'batch-box', 'aria-label': '要傳哪些影片'}, summary, presets, h('div', {className: 'limits'}, h('label', {className: 'inline'}, skip, '秒以下不傳'), h('label', {className: 'inline'}, longest, '分鐘以上不傳')),
    h('label', {className: 'field'}, h('span', {}, '標題有這些字的不傳（用空格分開）'), without), unwanted.node, rows, restField, h('div', {className: 'row'}, add)));
  const row = (batch, index) => {
    const others = batches.filter((_, place) => place !== index);
    return h('li', {}, h('strong', {}, `第 ${index + 1} 批`), h('span', {}, sentence(batch, lists)), h('p', {className: 'batch-count'}),
      h('div', {className: 'row'},
        button('改條件', () => batchDialog(id, `第 ${index + 1} 批`, batch, lists, preview, next => save({batches: batches.map((item, place) => place === index ? next : item)})), 'link'),
        index > 0 && button('往前移', () => save({batches: [...others.slice(0, index - 1), batch, ...others.slice(index - 1)]}), 'link'),
        button('刪掉', () => save({batches: others}), 'link')));
  };
  let drawn = '';
  /** 第一個是要顯示的設定（含還沒確認的），view 是數量：正在改的時候是試算的結果。error 是試算不出來的原因。 */
  return {node, update({settings: saved, lengths, lists: known}, view, error) {
    const {settings, lists: found, batches: counts, count, excluded} = view;
    ({batches} = saved);
    lists = saved.lists ? known : [];
    const next = JSON.stringify([batches, lists.map(({id: list, name}) => [list, name])]);
    if (next !== drawn) rows.replaceChildren(...batches.map(row));
    drawn = next;
    rows.querySelectorAll('.batch-count').forEach((item, index) => {
      const {total: size, platforms} = counts[index] || {}; // 剛改好，還沒算出來
      item.textContent = !platforms ? '計算中…' : `共 ${size} 支。已傳好：${Object.entries(platforms).map(([name, done]) => `${PLATFORMS[name]} ${done}`).join('、')}`;
    });
    restField.hidden = !batches.length;
    rest.checked = saved.rest;
    restText.textContent = counts.length > batches.length ? `不符合的 ${counts.at(-1).total} 支，最後也要傳` : '';
    add.textContent = batches.length ? '再加一批' : '加條件（日期、清單、標題、標籤）';
    add.disabled = batches.length >= 20;

    const none = Object.entries(excluded).filter(([, number]) => number), missed = none.reduce((sum, [, number]) => sum + number, 0);
    total.textContent = `${count.total.toLocaleString()} 支`;
    value.textContent = `${total.textContent}${count.waiting ? `・約 ${daysFor({count, settings})} 天` : ''}`;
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
    if (document.activeElement !== unwanted.input) unwanted.input.value = saved.withoutTags;
  }};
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
  if (backup.done < backup.total) return [`有 ${backup.total - backup.done} 支沒有存到`, '微信的下載網址過期了，或影片有問題。其他都存好了。', 'bad'];
  return ['全部都存好了', '', 'done'];
}

/** 第二階段。 */
function publishState(source) {
  const {now, count: {total, waiting, failed}, settings, problems, pauses} = source, quota = pauses.find(({platform}) => platform === 'youtube');
  if (!settings.publish) return [source.backup.done ? '沒有打開，隨時可以開始' : '沒有打開', '', ''];
  if (problems.upload) return ['先停下來了', again(problems.upload), 'bad'];
  if (now?.kind === 'upload') return ['正在上傳', now.title, 'work'];
  if (!source.indexed) return ['等第一階段讀好影片清單', '', 'wait'];
  if (!total) return ['沒有符合條件的影片', '改一下「要傳哪些影片」。', 'wait'];
  if (!waiting) return failed ? [`傳完了，但有 ${failed} 支失敗`, '按「重試」再試一次。', 'bad'] : ['符合條件的都傳完了', '', 'done'];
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
    text: bad || !source.indexed && !backup.done ? (bad || states[0])[0] : `已存 ${backup.done}／${backup.total}・${resting(source) ? '清單先暫停' : !source.indexed ? '還在讀清單' : settings.publish ? sent : '還沒打開上傳'}`,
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
function lane(name, {done, total}, {live, held, note = []}) {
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
async function showLower(source) {
  const {videos, more} = await api(`/api/sync/${source.id}/videos?low=1`), list = h('ul', {className: 'repeats'});
  const draw = () => list.replaceChildren(...videos.map(video => {
    const buy = button(paid('視頻號連結'), () => busy(buy, () => buyShares([{source: source.id, id: video.id}], (_, links) => { video.share = links[video.id]; draw(); })), 'btn small');
    return h('li', {}, h('div', {}, h('strong', {}, video.title || '未命名影片'), h('span', {}, `${at(Date.parse(video.publishedAt) / 1000)} 發布・長 ${clock(video.duration || 0)}`),
      h('b', {}, `目前存到 ${size(video.size)}，微信最高 ${size(video.better)}`),
      h('span', {}, video.refetch ? '會自動重抓，抓到就換掉雲端硬碟裡的同一個檔案，不用付費。' : '試了 3 次，微信都只給這個版本，先保留。'),
      h('p', {}, open('打開雲端硬碟', video.platforms.gdrive?.url), open('打開視頻號', video.share), video.share === '' && '微信沒有提供這支的連結', video.share === null && buy)));
  }));
  draw();
  dialog('不是最高畫質的影片', h('div', {}, videos.length ? list : h('p', {}, '現在每一支都是最高畫質。'), more && h('p', {}, '只列出最新的 100 支。')));
}

function lowerButton(source) {
  const node = button(`不是最高畫質 ${source.backup.lower} 支`, () => busy(node, () => showLower(source)), 'btn small');
  return source.backup.lower > 0 && node;
}

/** 重複的影片：兩支並排，都附上雲端硬碟和視頻號的連結，讓擁有者自己打開比對。 */
async function showRepeats(source) {
  const {repeats} = await api(`/api/sync/${source.id}/repeats`), body = h('div', {});
  const side = (label, video, kept) => h('div', {}, h('b', {}, label), !video ? h('p', {}, '原本的帳號已經移除，檔案還在你的雲端硬碟。') : [
    h('strong', {}, video.title), h('span', {}, `${at(video.publishedAt)} 發布・長 ${clock(video.duration)}${video.source === source.id ? '' : `・${video.account}`}`),
    kept && h('span', {}, video.folder ? `位置：${video.folder}` : '還沒存好，存好後這裡會有雲端硬碟連結。'),
    h('p', {}, open('打開雲端硬碟', video.url), open('打開視頻號', video.share), video.share === '' && '微信沒有提供這支的連結', video.share === null && one(video))]);
  const part = (title, note, labels, found, kept = true) => found.length > 0 && [h('h3', {}, `${title}（${found.length} 組）`, tip(title, note)), h('ul', {className: 'repeats'}, found.map(item =>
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
      part('檔案完全相同', '同一個檔案重新發布，只存先找到的那一支。', ['存這一支', '重複，沒有存'], repeats.filter(({same, url}) => same && !url), false),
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
  const note = crowded(backup.bytes) || [listing && `清單讀到 ${listing.read.toLocaleString()}／${listing.total.toLocaleString()}${resting(source) ? `，存到 ${listing.until.toLocaleString()} 支再接著讀` : ''}`, hours > 0 && `約 ${hours} 小時存完`, backup.lost > 0 && `${backup.lost} 支存不了`].filter(Boolean).join('・');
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
  const {done, lower, unsure} = source.backup, seen = reviews.get(source.id);
  if (seen?.busy) return lane('quality', {done: Math.min(seen.checked, done), total: done}, {live: true, note: `正在逐支核對，請先不要關掉這一頁${seen.lower ? `。目前 ${seen.lower} 支不是最高` : ''}`});
  const note = [seen && `剛才檢查了 ${seen.checked.toLocaleString()} 支`, unsure > 0 && `${unsure} 支微信沒有寫大小，無法核對`, seen?.missing > 0 && `${seen.missing} 支在雲端硬碟找不到`];
  return lane('quality', {done: done - lower - unsure, total: done}, {note: note.filter(Boolean).join('・')});
}

const coverLane = ({backup: {done, covers}, now, settings}) => lane('cover', {done: covers, total: done}, {live: settings.backup && now?.kind === 'backup'});
/** 每支存好的影片旁邊都有一個同名的資料檔。 */
const recordLane = ({backup: {done, records}, now, settings}) => lane('json', {done: records, total: done}, {live: settings.backup && now?.kind === 'record'});

/** 進度下面的一排按鈕。 */
function driveTools(source, redraw) {
  const {folder, backup} = source, link = (label, href, more = {}) => h('a', {className: 'btn small', href, ...more}, label);
  const again = button('檢查畫質', () => review(source, redraw).catch(error => toast(error.message, 'bad')), 'btn small');
  again.disabled = Boolean(reviews.get(source.id)?.busy);
  return [link('影片庫', `/videos?source=${source.id}`), folder && link('打開資料夾', folder.url, {target: '_blank', rel: 'noopener', 'aria-label': `打開雲端硬碟資料夾「${folder.name}」`}), backup.done > 0 && again, lowerButton(source), repeatsButton(source)].filter(Boolean);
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
  '把雲端硬碟裡的影片傳到你選的平台，不花錢。先選好要傳哪些影片，再打開開關；打開前會再確認一次。',
  '不必等第 1 階段的 .json：每支影片上傳前，會先寫好自己的資料檔。',
  '傳過的都記得，關掉再打開會從那裡接著傳。之後的新影片，符合條件也會自動傳。關掉網頁也會繼續。',
];

function platformLane(name, source) {
  const counts = source.platforms[name], {failed} = counts, on = source.settings.publish;
  const pause = on && source.pauses.find(({platform}) => platform === name), blocked = missing(name, source.settings), live = on && source.now?.platforms?.[name] === 'working';
  const note = blocked || [pause ? again(pause) : failed > 0 && `${failed} 支失敗`];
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

/** 危險的功能：先說明會發生什麼事，再用第二個視窗確認一次。第二個視窗的「取消」放在第一個視窗的「繼續」的位置，連點兩下不會誤按。 */
function confirmTwice(title, effects, question, yes, run) {
  const cancel = () => h('button', {className: 'btn', type: 'button', onclick: event => event.target.closest('dialog').close()}, '取消');
  const first = dialog(title, h('ul', {className: 'effects'}, effects.filter(Boolean).map(effect => h('li', {}, effect))),
    h('div', {className: 'row ends'}, cancel(), h('button', {className: 'btn coral', type: 'button', onclick: () => {
      first.close();
      const sure = h('button', {className: 'btn coral', type: 'button', onclick: () => busy(sure, async () => { await run(); second.close(); })}, yes);
      const back = cancel(), second = dialog('最後確認', h('p', {}, question), h('div', {className: 'row ends'}, sure, back));
      back.focus();
    }}, '繼續')));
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

function confirmHide(source, run) {
  const {uploaded, videos} = source.privacy, days = Math.ceil(uploaded.youtube / HIDES_PER_DAY);
  confirmTwice(HIDE, [
    `「${source.name}」同步的影片（${perPlatform(uploaded)}）都會變成只有你看得到。`,
    '已經分享出去的連結，別人都會打不開。',
    '第二階段會關掉，之後上傳的影片也會是私人。',
    days > 1 && [`YouTube 每天大約只能改 ${HIDES_PER_DAY} 支，要 ${days} 天才會全部改完。很急的話，請到 `, h('a', {href: 'https://studio.youtube.com/', target: '_blank', rel: 'noopener'}, 'YouTube 工作室'), ' 全選影片，一次改完。'],
    uploaded.odysee > 0 && 'Odysee 每支會用掉一點點 LBC。',
    '改完以後可以恢復成原本的狀態。'], ['真的要把 ', h('strong', {}, `${videos} 支影片`), ' 全部改成私人嗎？'], `確定，${HIDE}`, run);
}

/** 自動檢查要付費，所以每次開啟或檢查得更頻繁都先問。 */
const agreeToChecks = hours => agree({
  title: '自動檢查新影片', every: '每個月', low: monthly(hours)[0], high: monthly(hours)[1], yes: '打開',
  notes: [`${CHECKS[hours] || `每 ${hours} 小時`}向 TikHub 查一次有沒有新影片，一次 ${money(PRICE)}。有新影片時要多查幾次，每次檢查最多 ${money(PRICE * CHECK_LIMIT)}。`, '找到新影片就自動存到雲端硬碟，下載不花錢。', '隨時可以關掉。'],
});

// ---------- 還沒確認的修改 ----------

const SETTINGS = {
  name: '帳號名稱', driveFolder: '雲端硬碟資料夾', prefix: '播放清單名稱的開頭', skipSeconds: '太短的不傳', maxSeconds: '太長的不傳', without: '標題有這些字的不傳', withoutTags: '標籤有這些的不傳', batches: '條件', rest: '不符合條件的也傳',
  targets: '同步到哪些平台', youtubeChannel: 'YouTube 頻道', odyseeChannel: 'Odysee 頻道', privacy: '誰看得到', perDay: '每天最多傳幾支', order: '先傳哪些', lists: '微信的合集變成播放清單', loose: '沒有放進合集的影片也要傳',
};
/** 一項設定的內容寫成看得懂的字。 */
function tell(name, value, lists) {
  if (typeof value === 'boolean') return value ? '是' : '否';
  const channels = {youtubeChannel: known.linked?.channels, odyseeChannel: known.channels}[name];
  if (channels) return channels.find(({id}) => id === value)?.name || '沒有選';
  if (name === 'skipSeconds') return value ? `${value} 秒以下` : '不限';
  if (name === 'maxSeconds') return value ? `${minutes(value)} 分鐘以上` : '不限';
  if (name === 'perDay') return value ? `${value} 支` : '不限';
  if (name === 'targets') return value.map(target => PLATFORMS[target]).join('、');
  if (name === 'batches') return value.map((batch, index) => `第 ${index + 1} 批 ${sentence(batch, lists)}`).join('；') || '沒有';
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
  // 正在改篩選時，數量先顯示試算的結果，存好才算數。
  let tried = null, wrong = '';
  const preview = settings => api(`${path}/preview`, body(settings));
  const trial = settle(wanted => api(`${path}/preview`, wanted), result => { wrong = result.error || ''; tried = result.error ? null : result; update(source); });
  const stopTrying = () => { trial.cancel(); tried = null; wrong = ''; };
  const post = async body => { stopTrying(); const next = await api(path, body); stopTrying(); update(next); };
  // 修改先記在 draft 與 listDraft，確認後才送出。
  let draft = {}, listDraft = new Map();
  const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);
  const saved = name => name === 'name' ? source.name : name === 'driveFolder' ? folderOf(source.settings) : source.settings[name];
  const folderOf = settings => settings.driveFolder || settings.prefix;
  const body = (more = {}) => { const {name, ...settings} = {...draft, ...more}; return {settings, changes: [...listDraft].map(([id, change]) => ({id, ...change})), ...(name !== undefined && {name})}; };
  const refigure = () => { if (Object.keys(draft).length || listDraft.size) trial.ask(body()); else stopTrying(); update(source); };
  const stage = changes => {
    for (const [name, value] of Object.entries(changes)) if (same(value, saved(name))) delete draft[name]; else draft[name] = value;
    refigure();
  };
  const stageLists = changes => {
    for (const {id, ...change} of changes) {
      const now = source.lists.find(list => list.id === id), next = Object.fromEntries(Object.entries({...listDraft.get(id), ...change}).filter(([name, value]) => value !== now[name]));
      if (Object.keys(next).length) listDraft.set(id, next); else listDraft.delete(id);
    }
    refigure();
  };
  const drop = () => { draft = {}; listDraft = new Map(); refigure(); };
  const bar = confirmBar(async () => {
    const {changes, ...wanted} = body(), renamed = draft.name !== undefined;
    if (Object.keys(draft).length) await post(wanted);
    draft = {};
    if (changes.length) { stopTrying(); const next = await api(`${path}/lists`, {changes}); listDraft = new Map(); stopTrying(); update(next); }
    update(source);
    if (renamed) await reload(); // 上面那一列的名稱也要換
    toast('修改已經生效');
  }, drop);
  const showChanges = () => {
    const {lists} = source, changes = Object.entries(draft).filter(([name]) => SETTINGS[name]).map(([name, value]) => [SETTINGS[name], tell(name, saved(name), lists), tell(name, value, lists)]);
    changes.push(...difference(source.settings, {...source.settings, ...draft})); // 欄位對應
    const flips = [...listDraft].filter(([, {enabled}]) => enabled !== undefined), nameOf = id => lists.find(list => list.id === id);
    if (flips.length > 3) for (const enabled of [true, false]) {
      const many = flips.filter(([, change]) => change.enabled === enabled);
      if (many.length) changes.push([`${many.length} 個播放清單`, enabled ? '不勾' : '勾選', enabled ? '勾選' : '不勾']);
    } else for (const [id, {enabled}] of flips) changes.push([`播放清單「${nameOf(id).name}」`, enabled ? '不勾' : '勾選', enabled ? '勾選' : '不勾']);
    for (const [id, {title}] of listDraft) if (title !== undefined) changes.push(['播放清單改名', nameOf(id).title, title]);
    bar.show(source.name, changes);
  };
  const act = (event, body, message) => busy(event.currentTarget, async () => { await post(body); if (message) toast(message); });
  const flip = async body => { try { await post(body); } finally { update(source); } };

  // 第一階段
  const drive = toggle('存到 Google 雲端硬碟', async on => {
    const {checkHours} = source.settings;
    if (on && checkHours ? await agreeToChecks(checkHours) !== 'pay' : !confirm(on ? '打開「存到 Google 雲端硬碟」？影片會自動存進去，不花錢。' : '關閉「存到 Google 雲端硬碟」？還沒存的和之後的新影片都不會自動存，已經存好的會保留。')) return update(source);
    return flip({settings: {backup: on}, ...(on && checkHours && {pay: true})});
  });
  const driveAgain = button('馬上再試', event => act(event, {action: 'resume'}, '幾分鐘內就會開始'));
  const retryAct = event => act(event, {action: 'retry'}, '幾分鐘內就會開始'), driveRetry = button('', retryAct);
  const drawLanes = () => {
    driveLanes.replaceChildren(driveLane(source), ...source.backup.done ? [qualityLane(source), coverLane(source), recordLane(source)] : []);
    tools.replaceChildren(...driveTools(source, () => (reviews.get(source.id)?.busy ? drawLanes() : reload().catch(drawLanes))));
  };
  const drivePanel = panel(driveAgain, driveRetry), driveLanes = h('ul', {className: 'lanes', 'aria-label': '雲端硬碟的進度'}), tools = h('div', {className: 'acts'});
  const setChecks = async hours => {
    const more = hours && (!source.settings.checkHours || hours < source.settings.checkHours);
    often.blur();
    if (more ? await agreeToChecks(hours) !== 'pay' : !confirm(hours ? `改成${CHECKS[hours]}檢查一次？` : '關閉自動檢查？對方發布新影片時就不會自動存。')) return update(source);
    try { await post({settings: {checkHours: hours}, pay: true}); toast(hours ? '自動檢查已打開' : '自動檢查已關閉'); } catch (error) { update(source); toast(error.message, 'bad'); }
  };
  const often = h('select', {'aria-label': '多久檢查一次新影片', onchange: () => setChecks(Number(often.value))});
  const checkNote = h('span'), checkOn = button(paid('打開自動檢查'), event => busy(event.currentTarget, () => setChecks(24)), 'btn small sun');
  const checkNow = button(paid('現在檢查'), event => busy(event.currentTarget, async () => {
    const answer = await agree({title: '檢查新影片', low: PRICE, high: PRICE * CHECK_LIMIT, yes: '現在檢查', notes: ['向 TikHub 查有沒有新影片，每查一次 US$0.01。沒有新影片時只查一兩次。', '找到的新影片會存到雲端硬碟，下載不花錢。']});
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
    return confirmPublish(source, () => post({settings: {publish: true}}));
  });
  const publishAgain = button('馬上再試', event => act(event, {action: 'resume'}, '幾分鐘內就會開始')), retry = button('', retryAct);
  const publishPanel = panel(publishAgain, retry), lanes = h('ul', {className: 'lanes', 'aria-label': '各平台的進度'});
  const filters = filterBox(source.id, stage, preview, settings => { if (settings) trial.ask(body(settings)); else refigure(); });
  const pickers = Object.keys(CHANNELS).map(name => channelPicker(name, stage));
  const perDay = h('select', {onchange: () => stage({perDay: Number(perDay.value)})},
    [...new Set([...PER_DAY, source.settings.perDay])].sort((a, b) => (a || Infinity) - (b || Infinity)).map(value => h('option', {value}, value ? `${value} 支` : '不限')));
  const typed = (name, label) => { const input = h('input', {type: 'text', maxLength: 60, onchange: () => stage({[name]: input.value.trim()})}); return {input, node: h('label', {className: 'field'}, h('span', {}, label), input)}; };
  const naming = {name: typed('name', '帳號名稱'), driveFolder: typed('driveFolder', '雲端硬碟資料夾'), prefix: typed('prefix', '播放清單名稱的開頭')};
  const useLists = h('input', {type: 'checkbox', checked: source.settings.lists, onchange: async () => {
    // 加入時沒有讀過播放清單，現在才要讀，就要付費。
    const unread = useLists.checked && !source.lists.length;
    if (!unread) return stage({lists: useLists.checked});
    if (await agree({title: '讀取播放清單', low: readingLists(source.backup.total), yes: '讀取', notes: ['向 TikHub 讀取這個帳號的播放清單，只收這一次。金額是估計的。']}) !== 'pay') return update(source);
    try { await post({settings: {lists: true}, pay: true}); toast('幾分鐘內就會開始讀'); } catch (error) { update(source); toast(error.message, 'bad'); }
    return null;
  }});
  const [listsLabel, listsFee] = paid('微信的合集變成播放清單');
  const loose = h('input', {type: 'checkbox', checked: source.settings.loose, onchange: () => stage({loose: loose.checked})});
  const targets = targetPicker(source.settings.targets, names => stage({targets: names})), privacy = choices('誰看得到', PRIVACY, source.settings.privacy, picked => stage({privacy: picked})), order = choices('先傳哪些', ORDER, source.settings.order, picked => stage({order: picked}));
  const fieldList = fieldsRow(() => fieldDialog(source, {...source.settings, ...draft}, stage));
  const looseField = h('label', {className: 'check'}, loose, '沒有放進合集的影片也要傳');
  const options = item('平台與上傳設定', tip('平台與上傳設定', '同步到哪些平台、哪個頻道、誰看得到。', '每天的支數只算舊影片，新影片隨時會傳。'), h('div', {className: 'sync-settings'},
    targets.node, pickers.map(({node}) => node), privacy.node,
    h('label', {className: 'field'}, h('span', {}, '每天最多傳幾支'), perDay),
    order.node,
    h('label', {className: 'check'}, useLists, listsLabel, listsFee), naming.prefix.node, looseField));
  const lists = h('ul', {className: 'sync-lists'}), {node: listsBox, value: listsCount} = item('播放清單', tip('播放清單', '沒勾的清單不會傳。', '點名稱可以改名；已經在平台上建立的，要到平台上改。'));
  const setAll = enabled => stageLists(source.lists.map(({id}) => ({id, enabled})));
  listsBox.lastChild.append(h('div', {className: 'acts'}, button('全部勾選', () => setAll(true), 'btn small'), button('全部不勾', () => setAll(false), 'btn small')), lists);
  const recent = h('ul', {className: 'sync-recent'}), {node: recentBox} = item('最近上傳', null, recent);
  const second = h('section', {className: 'stage'}, h('header', {}, h('b', {}, '2'), h('h4', {}, '同步到影音平台', tip('同步到影音平台', ...ABOUT_PUBLISH)), publish.node),
    publishPanel.node, lanes, h('div', {className: 'items'}, filters.node, fieldList.node, options.node, listsBox, recentBox));

  let drawn = '';
  const draw = () => {
    const shown = (tried || source).lists.map(list => ({...list, ...listDraft.get(list.id)}));
    listsCount.textContent = `${shown.filter(list => list.enabled).length}／${source.lists.length}`;
    // 正在打字時不重畫，才不會把輸入到一半的名稱蓋掉。
    const key = JSON.stringify(shown.map(({id, title, total, all, done, enabled, made}) => [id, title, total, all, done, enabled, made]));
    if (key === drawn || (lists.contains(document.activeElement) && document.activeElement.type === 'text')) return;
    drawn = key;
    lists.replaceChildren(...shown.map(list => {
      const change = body => stageLists([{id: list.id, ...body}]);
      // 點名稱就能改；已經在平台上建立的清單，要到平台上改。
      const rename = event => {
        const input = h('input', {type: 'text', value: list.title, maxLength: 150, 'aria-label': `「${list.name}」的播放清單名稱`,
          onkeydown: key => key.key === 'Enter' && input.blur(),
          onblur: () => { drawn = ''; change({title: input.value.trim() || list.title}); }});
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
    const {settings, backup, count: {total, failed}, problems, pauses} = source, wanted = {...settings, ...draft}, on = settings.publish, held = name => pauses.some(({platform}) => platform === name);
    drive.input.checked = settings.backup;
    driveAgain.hidden = !settings.backup || !(problems.backup || held('gdrive') || (problems.read && !source.indexed));
    driveRetry.hidden = !settings.backup || !backup.lost;
    driveRetry.textContent = `重試存不了的 ${backup.lost} 支`;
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
    listsFee.hidden = source.lists.length > 0; // 已經讀過的，打開不用再付費
    checkNow.disabled = source.reading;
    news.replaceChildren(...source.news.map(({title, at}) => h('p', {}, `${when(at)} 新的播放清單：`, h('strong', {}, title))));
    const names = {name: draft.name ?? source.name, driveFolder: draft.driveFolder ?? folderOf(settings), prefix: wanted.prefix};
    for (const [name, {input}] of Object.entries(naming)) if (document.activeElement !== input) input.value = names[name];

    publish.input.checked = on;
    publish.input.disabled = source.privacy.active;
    publishAgain.hidden = !on || !(problems.upload || Object.keys(PLATFORMS).some(held));
    retry.hidden = !failed;
    retry.textContent = `重試失敗的 ${failed} 支`;
    publishPanel.show(publishState(source));
    lanes.replaceChildren(...Object.keys(source.platforms).map(name => platformLane(name, source)));
    lanes.hidden = !total;
    options.value.textContent = `${PRIVACY[wanted.privacy]}・每天${wanted.perDay ? ` ${wanted.perDay} 支` : '不限'}`;
    filters.update({...source, settings: wanted}, tried || source, wrong);
    for (const picker of pickers) picker.update(wanted);
    targets.update(wanted.targets);
    privacy.update(wanted.privacy);
    fieldList.update(wanted.fields);
    order.update(wanted.order);
    if (document.activeElement !== perDay) perDay.value = wanted.perDay;
    useLists.checked = wanted.lists;
    loose.checked = wanted.loose;
    for (const node of [naming.prefix.node, looseField, listsBox]) node.hidden = !wanted.lists;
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
    h('div', {className: 'items'}, item('帳號名稱與資料夾', tip('帳號名稱與資料夾', '改資料夾的名稱，裡面的影片都不會動。'), h('div', {className: 'sync-settings'}, naming.name.node, naming.driveFolder.node)).node, danger),
    button('隱藏這個帳號', () => confirmPutAway(source, async () => { await api(path, {action: 'hide'}); toast('已隱藏，隨時可以恢復'); reload(); }), 'link'));
  return {node, update, refresh: () => update(source), close: bar.close, id: source.id};
}
