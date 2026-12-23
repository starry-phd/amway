/** 設定頁的「微信自動同步」：加入視頻號帳號、選平台與播放清單、看進度。 */
import {enablePush, pushSupported} from './account.js';
import {api} from './api.js';
import {dialog, h, icon, size, toast} from './dom.js';

export const PLATFORMS = {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee', gdrive: 'Google 雲端硬碟'};
const LOGOS = {youtube: 'youtube', gjw: 'ganjingworld', odysee: 'odysee', gdrive: 'googledrive'};
const PRIVACY = {private: '私人', unlisted: '不公開', public: '公開'};
const LISTS = '微信的合集變成播放清單';
const ORDER = {new: '從最新的開始', old: '從最舊的開始'};
const PER_DAY = [1, 5, 10, 20, 30, 50, 80, 0]; // 1 用來測試；0 是不限
const MOST = 80; // 不限時，YouTube 一天大約也只能傳這麼多
export const TIKHUB = 'https://user.tikhub.io/';
export const PRICE = 0.01; // TikHub 每查一次的美元價格
const when = value => new Date(value).toLocaleString('zh-TW', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'});
export const money = value => `US$${value.toFixed(2)}`;
const button = (label, onclick, className = 'btn') => h('button', {className, type: 'button', onclick}, label);

/** 執行期間鎖住按鈕，錯誤直接告訴使用者。 */
async function busy(target, run) {
  target.disabled = true;
  try { return await run(); } catch (error) { toast(error.message, 'bad'); } finally { target.disabled = false; }
}

/** 到 Google 選帳號登入，完成後會回到設定頁。path 是 /api/platforms/gdrive 或 /api/youtube/channels。 */
export const googleLogin = target => busy(target, async () => location.assign((await api(target.value, {})).url));

/** 各平台的連接狀況，由「上傳平台」讀到後通知；還不知道時是 null。 */
let linked = null;

/** Odysee 帳號裡的頻道，還沒讀到時是 null。 */
let channels = null;

/** 這個平台還缺什麼才能上傳，都辦好了就是 null。 */
function missing(name, {youtubeChannel, odyseeChannel}) {
  if (!linked) return null;
  const link = h('a', {href: '#platforms'}, '去處理');
  const ready = name === 'youtube' && youtubeChannel ? linked.channels.some(({id, connected}) => id === youtubeChannel && connected) : linked[name]?.connected;
  if (!ready) return ['還沒連接，連接後會自動補傳。', link];
  if (name === 'gjw' && linked.gjw.playlists === false) return ['沒有播放清單權限，開通後會自動補傳。', link];
  if (name === 'odysee' && !odyseeChannel) return ['還沒選頻道，選好後會自動補傳。'];
  return null;
}

/** 還沒存到雲端硬碟的影片大約要多大，超過剩下的空間就提醒。 */
function crowded(bytes) {
  const free = linked?.gdrive?.connected ? linked.gdrive.free : null;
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
  youtube: {label: 'YouTube 頻道', setting: 'youtubeChannel', list: () => linked?.channels, more: () => h('button', {className: 'btn small', type: 'button', value: '/api/youtube/channels', onclick: event => googleLogin(event.currentTarget)}, '加入另一個頻道')},
  odysee: {label: 'Odysee 頻道', setting: 'odyseeChannel', list: () => channels && [{id: '', name: '請選擇頻道'}, ...channels], more: () => h('a', {className: 'btn small', href: 'https://odysee.com/$/channel/new', target: '_blank', rel: 'noopener'}, '開新頻道')},
};
function channelPicker(platform, onpick) {
  const {label, setting, list, more} = CHANNELS[platform];
  const select = h('select', {'aria-label': label, onchange: () => onpick({[setting]: select.value})});
  const node = h('div', {className: 'field'}, h('span', {}, label), select, h('div', {className: 'row'}, more()));
  let shown = '';
  return {node, update({targets, [setting]: picked}) {
    node.hidden = !targets.includes(platform) || !linked?.[platform]?.connected;
    const known = list();
    const options = [...(known || [{id: '', name: '讀取中…'}]), ...(picked && !known?.some(({id}) => id === picked) ? [{id: picked, name: known ? '原本的頻道已經不在了' : '已選好的頻道'}] : [])].map(({id, name}) => [id, name]);
    // 內容沒變就不重畫，才不會把正在打開的選單關掉。
    if (shown !== JSON.stringify(options)) {
      shown = JSON.stringify(options);
      select.replaceChildren(...options.map(([value, label]) => h('option', {value}, label)));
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

/** 先下載哪些影片：一批一批排，都不符合的最後做。只是排順序，不會重新讀清單，所以不花錢。 */
function batchPicker(save) {
  const rows = h('ol', {className: 'batches'}), rest = h('p', {className: 'batch-rest'});
  let batches = [], drawn = '';
  const change = next => save({batches: next});
  const add = h('button', {className: 'btn', type: 'button', onclick: () => change([...batches, {list: '', seconds: [180, 60][batches.length] ?? 0}])}, '加一批');
  const node = h('fieldset', {className: 'batch-box'}, h('legend', {}, '先下載哪些影片'), rows, rest, h('div', {className: 'row'}, add));
  const row = (batch, index, lists) => {
    const edit = fields => change(batches.map((item, place) => place === index ? {...item, ...fields} : item));
    const list = h('select', {'aria-label': `第 ${index + 1} 批的清單`, onchange: () => edit({list: list.value})},
      h('option', {value: ''}, '全部清單'), lists.map(({id, name}) => h('option', {value: id}, name)));
    list.value = batch.list;
    const length = batch.seconds ? Math.round(batch.seconds / 6) / 10 : '';
    const minutes = h('input', {type: 'number', min: 0, max: 600, step: 'any', inputMode: 'decimal', 'aria-label': `第 ${index + 1} 批至少幾分鐘`, placeholder: '不限', value: length, onchange: () => {
      if (!minutes.checkValidity()) {
        minutes.value = length;
        return toast('請填 0 到 600 的數字，空白是不限長度', 'bad');
      }
      return edit({seconds: Math.round(minutes.value * 60)});
    }});
    return h('li', {}, h('strong', {}, `第 ${index + 1} 批`), h('span', {className: 'batch-count'}),
      list, h('label', {}, minutes, '分鐘以上'),
      h('div', {className: 'row'},
        index > 0 && h('button', {className: 'link', type: 'button', onclick: () => change(batches.map((item, place) => place === index - 1 ? batches[index] : place === index ? batches[index - 1] : item))}, '往前移'),
        h('button', {className: 'link', type: 'button', onclick: () => change(batches.filter((_, place) => place !== index))}, '刪掉')));
  };
  const tally = ({total, done, saved}, drive) => `${total} 支${drive ? `・已存 ${saved}` : ''}・傳完 ${done}`;
  return {node, update({settings, lists, batches: counts}) {
    batches = settings.batches;
    const known = settings.lists ? lists.filter(({enabled}) => enabled) : [], next = JSON.stringify([batches, known.map(({id, name}) => [id, name])]);
    if (next !== drawn) rows.replaceChildren(...batches.map((batch, index) => row(batch, index, known)));
    drawn = next;
    const drive = settings.targets.includes('gdrive');
    rows.querySelectorAll('.batch-count').forEach((item, index) => { item.textContent = tally(counts[index], drive); });
    rest.textContent = counts.length ? `最後：剩下的 ${tally(counts.at(-1), drive)}` : '現在沒有分批，全部一起排。';
    add.disabled = batches.length >= 20;
  }};
}

/** 現在的狀況：[標題, 說明, 顏色]。work 會有動畫。 */
function state(source) {
  const {now, count, settings} = source, quota = source.pauses.find(({platform}) => platform === 'youtube');
  if (source.status === 'paused') return ['已暫停', '按「繼續同步」，就從上次的地方接著做。', ''];
  if (source.error) return ['先停下來了', source.error, 'bad'];
  if (now) return [now.kind === 'backup' ? '正在備份到雲端硬碟' : '正在上傳', now.title, 'work'];
  if (source.reading) return source.checkedAt ? ['正在檢查有沒有新影片', '好了就會接著上傳。', 'work'] : ['正在讀取影片清單', '影片很多時，大約要一個小時。', 'work'];
  if (source.status === 'new') return ['影片清單讀好了', '看一下設定，再按「開始同步」。', 'wait'];
  if (source.running) return ['同步中', '正在準備下一支影片。', 'work'];
  if (source.backup.left) return ['正在備份到雲端硬碟', '幾分鐘內接著做。', 'work'];
  if (!count.waiting) return ['全部同步完成', '有新影片會自動上傳。', 'done'];
  if (quota) return ['YouTube 先休息', `${quota.reason}（${when(quota.until)} 繼續）`, 'wait'];
  if (source.resumeAt > Date.now()) return [`今天的 ${settings.perDay} 支傳完了`, `${when(source.resumeAt)} 之後自動傳下一批。想快一點，就到「同步設定」調高每天的數量。`, 'rest'];
  return ['同步中', '幾分鐘內接著傳下一支。', 'work'];
}

/** 一個平台的進度條，以及它現在怎麼了。 */
function lane(name, source) {
  const {done, failed, total} = source.platforms[name], {now, backup, settings} = source;
  const pause = source.pauses.find(({platform}) => platform === name), blocked = missing(name, settings);
  const live = source.status !== 'paused' && (name === 'gdrive' && now?.kind === 'backup' ? 'working' : now?.platforms?.[name]);
  const hours = name === 'gdrive' && backup.hourly >= 20 && Math.ceil(backup.left / backup.hourly);
  const lost = name === 'gdrive' ? backup.lost : 0;
  const note = blocked || (pause && [`${pause.reason}（${when(pause.until)} 再試）`]) || (name === 'gdrive' && crowded(source.bytes))
    || [live === 'working' ? (name === 'gdrive' ? '儲存中…' : '上傳中…') : done >= total && total ? '全部完成' : '', hours > 0 && `大約再 ${hours} 小時存完`, failed + lost > 0 && `${failed + lost} 支失敗`].filter(Boolean).join('・');
  const percent = total ? done / total * 100 : 0;
  const bar = h('div', {className: 'bar', role: 'progressbar', 'aria-label': PLATFORMS[name], 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done}, h('i'));
  bar.firstChild.style.width = `${percent}%`;
  return h('li', {dataset: {platform: name, ...(live === 'working' && {live: ''}), ...((blocked || pause) && {held: ''}), ...(done > 0 && {some: ''})}},
    h('img', {src: `/platforms/${LOGOS[name]}.svg`, alt: '', width: 26, height: 26}), h('strong', {}, PLATFORMS[name]),
    h('span', {className: 'tally'}, h('b', {}, String(done)), `／${total}`), bar, note.length > 0 && h('p', {}, ...[note].flat()),
    name === 'gdrive' && source.folder && h('a', {className: 'btn', href: source.folder.url, target: '_blank', rel: 'noopener'}, `打開資料夾「${source.folder.name}」`));
}

const perPlatform = counts => Object.entries(counts).filter(([, total]) => total).map(([name, total]) => `${PLATFORMS[name]} ${total} 支`).join('、');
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
      h('li', {}, '同步會先暫停，之後上傳的影片也會是私人。'),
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

/** redraw 用來重畫整張卡片：瀏覽權限改變時，設定裡的選項也要跟著變。 */
function sourceCard(source, onremove, redraw) {
  const path = `/api/sync/${source.id}`;
  const act = (event, body) => busy(event.currentTarget, async () => update(await api(path, body)));
  const save = settings => api(path, {settings}).then(next => { toast('已儲存'); update(next); }, error => toast(error.message, 'bad'));

  const headline = h('strong'), detail = h('p');
  const live = h('div', {className: 'live', role: 'status'}, h('i', {'aria-hidden': 'true'}), h('div', {}, headline, detail));
  const away = h('p', {className: 'away'}, '關掉網頁也會繼續。');
  const lanes = h('ul', {className: 'lanes', 'aria-label': '各平台的進度'});
  const plan = h('p');
  const news = h('div', {className: 'problems'});
  const start = button('開始同步', event => act(event, {action: 'start'}), 'btn sun');
  const pause = button('暫停', event => act(event, {action: 'pause'}));
  const resume = button('馬上再試', event => act(event, {action: 'resume'}).then(() => toast('幾分鐘內就會開始')));
  const check = button(`檢查新影片（約 ${money(PRICE * 2)}）`, event => act(event, {action: 'check'}).then(() => toast('幾分鐘內就會開始')));
  const retry = button('', event => act(event, {action: 'retry'}));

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
      ...pauses.map(({platform, reason, until}) => h('p', {}, `${PLATFORMS[platform]}：${reason}（${when(until)} 再試）`)),
      h('div', {className: 'row'}, button('停止', event => busy(event.currentTarget, () => changeAll({action: 'stop'})))),
    ] : refused ? [h('p', {className: 'bad'}, `有 ${refused} 支影片改不了瀏覽權限，請到平台上手動改。`)] : []);
  };

  const pickers = Object.keys(CHANNELS).map(name => channelPicker(name, save));
  const batches = batchPicker(save);
  const prefix = h('input', {type: 'text', maxLength: 60, value: source.settings.prefix, onchange: () => save({prefix: prefix.value}).then(() => { drawn = ''; draw(); })});
  const perDay = h('select', {onchange: () => save({perDay: Number(perDay.value)})},
    [...new Set([...PER_DAY, source.settings.perDay])].sort((a, b) => (a || Infinity) - (b || Infinity)).map(value => h('option', {value}, value ? `${value} 支` : '不限')));
  perDay.value = source.settings.perDay;
  const skip = h('input', {type: 'number', min: 0, max: 3600, step: 1, inputMode: 'numeric', value: source.settings.skipSeconds, onchange: () => {
    if (skip.value === '' || !skip.checkValidity()) {
      skip.value = source.settings.skipSeconds;
      return toast('請填 0 到 3600 的整數', 'bad');
    }
    return save({skipSeconds: Number(skip.value)});
  }});
  const loose = h('input', {type: 'checkbox', checked: source.settings.loose, onchange: () => save({loose: loose.checked})});
  const useLists = h('input', {type: 'checkbox', checked: source.settings.lists, onchange: () => save({lists: useLists.checked})});
  const backup = h('input', {type: 'checkbox', checked: source.settings.backup, onchange: () => save({backup: backup.checked})});
  const backupField = h('label', {className: 'check'}, backup, '全部影片（不管幾秒）都存到 Google 雲端硬碟，之後不用再付費');
  // 沒有取名時跟著播放清單的開頭，所以每次更新都要重填。
  const folder = h('input', {type: 'text', maxLength: 60, onchange: () => save({driveFolder: folder.value})});
  const folderField = h('label', {className: 'field'}, h('span', {}, '雲端硬碟的資料夾名稱（全部影片都存在這裡）'), folder);
  const sorted = h('input', {type: 'checkbox', checked: source.settings.driveLists, onchange: () => save({driveLists: sorted.checked})});
  const sortedField = h('label', {className: 'check'}, sorted, '資料夾裡再依播放清單分成子資料夾');
  const prefixField = h('label', {className: 'field'}, h('span', {}, '播放清單名稱的開頭'), prefix);
  const looseField = h('label', {className: 'check'}, loose, '沒有放進合集的影片也要同步');

  const lists = h('ul', {className: 'sync-lists'});
  const listsTitle = h('summary', {});
  const listsBox = h('details', {}, listsTitle, lists);
  const recent = h('ul', {className: 'sync-recent'});
  const recentBox = h('details', {open: true}, h('summary', {}, '最近同步'), recent);

  let drawn = '';
  const draw = () => {
    listsTitle.textContent = `播放清單（${source.lists.filter(list => list.enabled).length}／${source.lists.length}）`;
    // 正在打字時不重畫，才不會把輸入到一半的名稱蓋掉。
    const key = JSON.stringify(source.lists.map(({id, title, total, done, enabled, made}) => [id, title, total, done, enabled, made]));
    if (key === drawn || lists.contains(document.activeElement)) return;
    drawn = key;
    lists.replaceChildren(...source.lists.map(list => {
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
        h('span', {}, `${list.done}／${list.total}`));
    }));
  };

  const options = h('details', {open: source.status === 'new'}, h('summary', {}, '同步設定'));
  const openSkip = () => {
    options.open = true;
    skip.scrollIntoView({block: 'center'});
    skip.focus({preventScroll: true});
  };

  function update(next) {
    source = next;
    const {total, waiting, failed, short} = source.count, {perDay} = source.settings;
    const [title, text, tone] = state(source);
    if (headline.textContent !== title) headline.textContent = title;
    if (detail.textContent !== text) detail.textContent = text;
    live.dataset.tone = tone;
    away.textContent = source.now?.kind === 'backup' || (!source.now && source.backup.left) ? '備份不花錢，也不算在每天的上限裡。關掉網頁也會繼續。' : '關掉網頁也會繼續。';
    away.hidden = source.status === 'paused' || !['work', 'rest'].includes(tone);
    lanes.replaceChildren(...Object.keys(source.platforms).map(name => lane(name, source)));
    lanes.hidden = !total;
    const {backup: keep, skipSeconds, targets} = source.settings;
    plan.replaceChildren(...!total || source.reading ? [] : [`要上傳的共 ${total} 支。`,
      tone === 'work' && waiting && source.resumeAt > Date.now() ? `今天的 ${perDay} 支已經傳完，${when(source.resumeAt)} 之後傳下一批。` : '',
      source.status === 'active' && waiting && perDay !== 1 ? `照現在的設定，大約 ${Math.ceil(waiting / (perDay || MOST))} 天傳完。` : '',
      ...short ? [h('br'), `另外 ${short} 支 ${skipSeconds} 秒以下的短影片${keep && targets.includes('gdrive') ? '只存到雲端硬碟，不上傳' : '不上傳'}。`, h('button', {className: 'link', type: 'button', onclick: openSkip}, '改秒數')] : []]);
    plan.hidden = !plan.childNodes.length;
    news.replaceChildren(...source.news.map(({title, at}) => h('p', {}, `${when(at)} 新的播放清單：`, h('strong', {}, title))));
    for (const picker of pickers) picker.update(source.settings);
    batches.update(source);
    for (const node of [prefixField, looseField, listsBox]) node.hidden = !source.settings.lists;
    for (const node of [backupField, folderField, sortedField]) node.hidden = !source.settings.targets.includes('gdrive');
    if (document.activeElement !== folder) folder.value = source.settings.driveFolder || source.settings.prefix;
    start.hidden = source.status === 'active' || source.privacy.active;
    start.textContent = source.status === 'paused' ? '繼續同步' : '開始同步';
    pause.hidden = source.status !== 'active';
    check.hidden = source.status !== 'active' || Boolean(source.error);
    resume.hidden = !source.error && !(source.status === 'active' && source.pauses.length);
    resume.parentNode.hidden = start.hidden && resume.hidden;
    showPrivacy(source.privacy);
    retry.hidden = !failed;
    retry.textContent = `重試失敗的 ${failed} 支`;
    recentBox.hidden = !source.recent.length;
    recent.replaceChildren(...source.recent.map(video => h('li', {dataset: {status: video.status}},
      h('strong', {}, video.title || '未命名影片'),
      h('span', {}, video.status === 'working' ? '處理中…' : video.links.map(({platform, url}) => h('a', {href: url, target: '_blank', rel: 'noopener'}, PLATFORMS[platform]))),
      (video.error || video.notes.length > 0) && h('span', {className: 'bad'}, video.error || video.notes.join('；')))));
    draw();
  }
  live.append(away, h('div', {className: 'row'}, start, resume));
  update(source);

  options.append(
    h('div', {className: 'sync-settings'},
      targetPicker(source.settings.targets, targets => save({targets})), pickers.map(({node}) => node),
      choices('誰看得到', PRIVACY, source.settings.privacy, privacy => save({privacy})),
      batches.node, choices(source.settings.batches.length ? '同一批裡的順序' : '舊影片的順序', ORDER, source.settings.order, order => save({order})),
      h('label', {className: 'field'}, h('span', {}, '舊影片每天最多'), perDay),
      h('label', {className: 'field'}, h('span', {}, '幾秒以下的短影片不上傳（填 0 就全部上傳）'), skip),
      backupField, folderField, sortedField, h('label', {className: 'check'}, useLists, LISTS), prefixField, looseField));
  const node = h('article', {className: 'sync'},
    h('h3', {}, source.name), live, lanes, plan, news, hiding,
    h('div', {className: 'row'}, h('a', {className: 'btn', href: `/videos?source=${source.id}`}, '影片庫'), pause, check, retry),
    options,
    listsBox, recentBox, danger,
    button('移除這個帳號', async () => {
      if (!confirm(`停止同步「${source.name}」並清除進度？已經上傳的影片和播放清單都會保留。`)) return;
      try { await api(path, {}, 'DELETE'); toast('已移除'); onremove(); } catch (error) { toast(error.message, 'bad'); }
    }, 'link'));
  return {node, update, refresh: () => update(source), id: source.id};
}

/** returned 是從 Google 登入回來時網址上的結果。 */
export function syncSection(returned = new URLSearchParams()) {
  const body = h('div', {className: 'sync-body'}, h('p', {}, '讀取中…'));
  const cards = h('div', {className: 'sync-body'});
  let shown = [];

  const key = h('input', {type: 'password', required: true, autocomplete: 'off', placeholder: '貼上 TikHub 金鑰', 'aria-label': 'TikHub 金鑰'});
  const connect = h('button', {className: 'btn sun', type: 'submit'}, '連接');
  const setup = h('div', {className: 'sync-body'},
    h('p', {}, '微信不讓外部程式列出帳號的影片，所以要透過付費服務 TikHub 讀取，每查一次約 US$0.01。'),
    h('ol', {className: 'steps'},
      h('li', {}, '到 ', h('a', {href: TIKHUB, target: '_blank', rel: 'noopener'}, 'TikHub 後台（user.tikhub.io）'), ' 註冊並登入。'),
      h('li', {}, '儲值。贈送的試用額度不能查視頻號；第一次讀 1,000 支影片的清單，大約需要 US$1.3。'),
      h('li', {}, '在後台建立 API 金鑰，複製後貼到這裡。')),
    h('form', {className: 'row', onsubmit: event => {
      event.preventDefault();
      void busy(connect, async () => {
        await api('/api/sync/key', {key: key.value});
        key.value = '';
        toast('TikHub 已連接');
        await load();
      });
    }}, key, connect));

  const balance = h('span', {});
  const service = h('div', {className: 'sync-key'}, h('strong', {}, 'TikHub'), balance, h('a', {className: 'btn small', href: TIKHUB, target: '_blank', rel: 'noopener'}, '打開 TikHub'), button('更換金鑰', () => { setup.hidden = !setup.hidden; if (!setup.hidden) key.focus(); }, 'btn small'),
    button('中斷', async event => {
      if (!confirm('中斷 TikHub？所有帳號都會停止同步，進度會保留。')) return;
      await busy(event.target, async () => { await api('/api/sync/key', {}, 'DELETE'); await load(); });
    }, 'btn small'));

  const channel = h('input', {type: 'text', required: true, autocomplete: 'off', spellcheck: false, placeholder: 'https://weixin.qq.com/sph/…', 'aria-label': '影片分享連結'});
  const submit = h('button', {className: 'btn sun', type: 'submit'}, '加入帳號');
  // 加入前就能決定的設定，加入後在帳號卡片裡都還能改。
  const joined = /^UC/.test(returned.get('youtube')) ? returned.get('youtube') : '';
  let pending = Boolean(joined) || returned.get('drive') === 'new';
  const picked = {targets: Object.keys(PLATFORMS), youtubeChannel: joined, odyseeChannel: '', privacy: 'unlisted', lists: true, prefix: '微信安利君'};
  let chosen = Boolean(joined);
  const pickers = Object.keys(CHANNELS).map(name => channelPicker(name, choice => { chosen ||= 'youtubeChannel' in choice; Object.assign(picked, choice); remind(); }));
  const hints = h('div', {className: 'problems'});
  const example = h('span');
  const prefix = h('input', {type: 'text', maxLength: 60, value: picked.prefix, oninput: () => { picked.prefix = prefix.value; remind(); }});
  const useLists = h('input', {type: 'checkbox', checked: true, onchange: () => { picked.lists = useLists.checked; remind(); }});
  const prefixField = h('label', {className: 'field'}, example, prefix);
  const remind = () => {
    prefixField.hidden = !picked.lists;
    hints.replaceChildren(...picked.targets.map(name => [name, missing(name, picked)]).filter(([, text]) => text).map(([name, text]) => h('p', {className: 'warn'}, `${PLATFORMS[name]}${/[a-z]$/i.test(PLATFORMS[name]) ? ' ' : ''}`, ...text)));
    for (const picker of pickers) picker.update(picked);
    example.textContent = `播放清單名稱的開頭，例如「${`${picked.prefix.trim()} 紐崔萊`.trim()}」`;
  };
  const add = h('form', {className: 'sync-settings', onsubmit: event => {
    event.preventDefault();
    void busy(submit, async () => {
      await api('/api/sync', {channelId: channel.value, ...picked});
      channel.value = '';
      adder.open = false;
      toast('已加入，正在讀取影片清單');
      await load();
    });
  }}, h('p', {}, '貼上這個帳號任何一支影片的分享連結。'), channel,
  targetPicker(picked.targets, targets => { picked.targets = targets; remind(); }), pickers.map(({node}) => node),
  choices('誰看得到', PRIVACY, picked.privacy, privacy => { picked.privacy = privacy; }),
  h('label', {className: 'check'}, useLists, LISTS), prefixField, hints, h('div', {className: 'row'}, submit));
  const adder = h('details', {className: 'sync'}, h('summary', {}, '加入帳號'), add);
  remind();
  const bell = pushSupported() && Notification.permission !== 'granted' && h('button', {className: 'btn', type: 'button', onclick: async () => { if (await enablePush()) bell.remove(); }}, '有新的播放清單時通知我');
  const redraw = () => { remind(); shown.forEach(card => card.refresh()); };
  const readChannels = async () => {
    if (!linked?.odysee?.connected) return;
    ({channels} = await api('/api/platforms/odysee'));
    redraw();
  };
  document.addEventListener('platforms', ({detail}) => {
    linked = detail;
    if (!chosen) picked.youtubeChannel = detail.defaultChannel; // 和一鍵上傳用同一個預設頻道
    redraw();
    readChannels().catch(error => toast(error.message, 'bad'));
  });
  // 到 Odysee 開好新頻道再切回來，就看得到新的頻道。
  document.addEventListener('visibilitychange', () => { if (!document.hidden) readChannels().catch(() => {}); });

  let running = false;
  const show = data => {
    running = data.sources.some(source => source.running);
    setup.hidden = data.connected;
    service.hidden = !data.connected;
    adder.hidden = !data.connected;
    if (!data.sources.length) adder.open = true;
    if (shown.map(({id}) => id).join() !== data.sources.map(({id}) => id).join()) {
      shown = data.sources.map(source => sourceCard(source, load, async () => { shown = []; await load(); }));
      cards.replaceChildren(...shown.map(({node}) => node));
    } else data.sources.forEach((source, index) => shown[index].update(source));
  };
  /** 剛連接好的雲端硬碟與 YouTube 頻道，直接用在同步上，不必再找一次設定。已經開始的帳號不換頻道。 */
  const adopt = async sources => {
    for (const source of sources) {
      const settings = {
        ...(returned.get('drive') === 'new' && !source.settings.targets.includes('gdrive') && {targets: [...source.settings.targets, 'gdrive']}),
        ...(joined && source.status === 'new' && {youtubeChannel: joined}),
      };
      if (!Object.keys(settings).length) continue;
      await api(`/api/sync/${source.id}`, {settings});
      toast(`「${source.name}」會同步到${settings.targets ? ' Google 雲端硬碟' : '新的 YouTube 頻道'}`);
    }
  };
  const load = async () => {
    let data = await api('/api/sync');
    if (pending) {
      pending = false;
      await adopt(data.sources);
      data = await api('/api/sync');
    }
    show(data);
    if (!body.contains(cards)) body.replaceChildren(...[service, setup, cards, bell, adder].filter(Boolean));
    if (data.connected) {
      api('/api/sync/key').then(result => { balance.textContent = result.balance === null ? '已連接' : result.balance < PRICE ? '還沒儲值，要先到 TikHub 儲值才能使用' : `餘額 ${money(result.balance)}`; }, error => { balance.textContent = error.message; });
    }
  };
  load().catch(error => body.replaceChildren(h('p', {}, error.message)));
  // 正在處理影片時更新得快一點；切回這個頁面時馬上更新。
  let skipped = 0;
  const refresh = () => {
    skipped = 0;
    if (!document.hidden && shown.length) api('/api/sync').then(show, () => {}); // 暫時連不上就等下一次
  };
  setInterval(() => { if (running || ++skipped >= 3) refresh(); }, 5000);
  document.addEventListener('visibilitychange', refresh);

  return h('section', {className: 'box', id: 'sync'}, h('h2', {}, '微信自動同步'),
    h('p', {}, '把一個視頻號帳號的影片全部搬到你的平台，合集變成播放清單，之後有新影片也會自動上傳。'), body);
}
