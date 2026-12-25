/** 頻道擁有者專用：把目前的影片一次上傳到自己的 YouTube、乾淨世界、Odysee 與 Google 雲端硬碟。 */
import {api, apiStream} from './api.js';
import {confirmCost, EACH, uploadCost} from './cost.js';
import {channelText, h, icon, size, toast} from './dom.js';
import {run, track} from './jobs.js';

const PRIVACY = {private: '私人', unlisted: '不公開', public: '公開'};
const SAVED = 'youtube';
const PINS = 'youtube-pins';
const PLATFORMS = {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee', gdrive: 'Google 雲端硬碟'};
/** 每個頻道的播放清單，讀過就留著；編號是空字串的是主要頻道。 */
const statuses = new Map();
let channels;
let others;
let showPins = () => {};

const saved = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };
const today = () => { const now = new Date(); return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

const field = (label, control) => h('label', {className: 'field'}, h('span', {}, label), control);

async function readChannel(id) {
  if (!statuses.has(id)) statuses.set(id, api(`/api/youtube${id ? `?channelId=${id}` : ''}`).then(channel => ({...channel, id})));
  try {
    const channel = await statuses.get(id);
    if (!channel.connected) statuses.delete(id);
    return channel;
  } catch (error) {
    statuses.delete(id);
    throw error;
  }
}

/** 上傳紀錄用的名稱，格式和 worker/youtube.js 的 channelLabel 相同。 */
const youtubeLabel = ({id, channelName}) => id ? `YouTube（${channelName.replaceAll('、', ' ')}）` : 'YouTube';

/** 上傳成功時呼叫 onUploaded(平台名稱)。 */
export function youtubePanel(url, info, onUploaded) {
  const body = h('div', {}, h('p', {className: 'hint'}, '正在讀取你的頻道…'));
  const head = h('header', {className: 'yt-head'}, h('h3', {}, '上傳到我的平台'));
  const panel = h('section', {className: 'youtube'}, head, body);
  const load = async wanted => {
    try {
      if (statuses.size) void refreshPins();
      channels ||= api('/api/youtube/channels');
      others ||= api('/api/platforms').catch(() => ({}));
      const {channels: list, default: preferred} = await channels;
      const id = wanted ?? preferred;
      const [channel, platforms] = await Promise.all([readChannel(id), others]);
      if (channel.connected) {
        moveOldPins(channel);
        const {node, submit} = form(url, info, channel, list, platforms, onUploaded);
        head.append(submit);
        return body.replaceChildren(node);
      }
      channels = null;
      const name = list.find(item => item.id === id)?.name;
      body.replaceChildren(h('p', {}, `YouTube${name ? `「${name}」` : ''} 授權已失效，需要重新連接一次。`),
        h('div', {className: 'row'},
          h('a', {className: 'btn sun', href: '/settings#platforms'}, '到設定頁重新連接'),
          h('button', {className: 'btn', type: 'button', onclick: () => load(id)}, '我授權好了'),
          list.filter(item => item.id !== id && item.connected).map(item => h('button', {className: 'btn', type: 'button', onclick: () => load(item.id)}, `改傳到「${item.name}」`))));
    } catch (error) {
      channels = null;
      body.replaceChildren(h('p', {}, error.message), h('button', {className: 'btn', type: 'button', onclick: () => load(wanted)}, '再試一次'));
    }
  };
  void load();
  return panel;
}

/** 釘選存在帳號裡。舊版存在瀏覽器的，第一次開啟時合併進帳號，成功後才刪掉。 */
const oldPins = () => { try { return JSON.parse(localStorage.getItem(PINS)) || []; } catch { return []; } };

function moveOldPins(channel) {
  if (channel.id) return; // 舊版只有主要頻道
  // 已經刪除的播放清單不用搬。
  const old = oldPins().filter(id => channel.playlists.some(item => item.id === id));
  channel.pins = [...new Set([...channel.pins || [], ...old])];
  if (old.length) api('/api/youtube/pins', {add: old}).then(() => localStorage.removeItem(PINS), () => {});
  else localStorage.removeItem(PINS);
}

/** 從別的分頁或 App 切回來時，換成其他裝置剛改過的釘選。 */
async function refreshPins() {
  if (!statuses.size) return;
  try {
    const {pins} = await api('/api/youtube/pins');
    for (const channel of await Promise.all(statuses.values())) channel.pins = pins;
    showPins();
  } catch { /* 沒有網路時維持目前的釘選 */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshPins(); });

/** 只傳到這些平台時可以不選播放清單，其他一律要選（擁有者 2026-12-24 指定）。伺服器也會擋。 */
const WITHOUT_LIST = ['odysee'];

/** 播放清單：釘選的是單選清單，其餘用選單，也能當場新增。needed 是現在一定要選。 */
function playlistPicker(channel, initial) {
  const select = h('select', {'aria-label': '所有播放清單'});
  const pinned = h('div', {className: 'pins', role: 'radiogroup', 'aria-label': '釘選的播放清單'});
  const pin = h('button', {className: 'btn small', type: 'button'});
  const add = h('button', {className: 'btn small', type: 'button', 'aria-expanded': 'false', 'aria-label': '新增播放清單'}, icon('plus'), '新增');
  const name = h('input', {type: 'text', maxLength: 150, placeholder: '播放清單名稱', 'aria-label': '新播放清單名稱'});
  const privacy = h('select', {'aria-label': '新播放清單誰看得到'}, ['private', 'unlisted', 'public'].map(value => h('option', {value}, PRIVACY[value])));
  const create = h('button', {className: 'btn sun', type: 'button'}, '建立');
  const creator = h('div', {className: 'row creator', hidden: true}, name, privacy, create);
  const none = h('option', {value: ''}), missing = h('p', {className: 'bad', role: 'alert', hidden: true}, '請先選一個播放清單');
  let needed = true;

  const fill = value => {
    select.replaceChildren(none, ...channel.playlists.map(item => h('option', {value: item.id}, item.title)));
    select.value = channel.playlists.some(item => item.id === value) ? value : '';
  };
  const draw = () => {
    const ids = channel.pins;
    // 依釘選的先後排列，位置固定，新增其他清單時不會跳動。
    const items = ids.map(id => channel.playlists.find(item => item.id === id)).filter(Boolean);
    const shown = [needed, ...items.map(({id}) => id)].join();
    none.textContent = needed ? '請選播放清單' : '不加入播放清單';
    if (select.value || !needed) missing.hidden = true;
    if (pinned.dataset.shown !== shown) {
      pinned.dataset.shown = shown;
      pinned.replaceChildren(...[...items, ...needed ? [] : [{id: '', title: '不加入播放清單'}]].map(item => h('label', {className: 'pin'},
        h('input', {type: 'radio', name: 'pinned-playlist', value: item.id, onchange: () => { select.value = item.id; draw(); }}),
        h('i', {}, icon('check')), h('span', {}, item.title))));
    }
    pinned.querySelectorAll('input').forEach(input => { input.checked = input.value === select.value; });
    pinned.hidden = !items.length;
    pin.hidden = !select.value;
    pin.replaceChildren(icon('pin'), ids.includes(select.value) ? '取消釘選' : '釘選');
    pin.setAttribute('aria-label', ids.includes(select.value) ? '取消釘選' : '釘選這個清單');
  };
  select.onchange = draw;
  pin.onclick = async () => {
    const id = select.value;
    const before = channel.pins;
    const remove = before.includes(id);
    channel.pins = remove ? before.filter(item => item !== id) : [...before, id];
    draw();
    pin.disabled = true;
    try {
      channel.pins = (await api('/api/youtube/pins', remove ? {remove: [id]} : {add: [id]})).pins;
    } catch (error) {
      channel.pins = before;
      toast(error.message, 'bad');
    }
    pin.disabled = false;
    draw();
  };
  showPins = draw;
  add.onclick = () => {
    creator.hidden = !creator.hidden;
    add.setAttribute('aria-expanded', String(!creator.hidden));
    if (!creator.hidden) name.focus();
  };
  create.onclick = () => name.value.trim() ? confirmCost({title: `建立「${name.value.trim()}」`, notes: ['在 YouTube 上新增一個播放清單。'], cost: {youtube: EACH.youtube.list}, yes: '確認建立', run: make}) : name.focus();
  const make = async () => {
    create.disabled = true;
    try {
      const made = await api('/api/youtube/playlists', {title: name.value, privacy: privacy.value, channelId: channel.id});
      channel.playlists.unshift(made);
      fill(made.id);
      name.value = '';
      add.onclick();
      select.dispatchEvent(new Event('change', {bubbles: true}));
      toast(`已新增「${made.title}」`);
    } catch (error) { toast(error.message, 'bad'); }
    create.disabled = false;
  };
  // 在名稱欄按 Enter 是建立清單，不是送出上傳。
  name.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); create.click(); } };
  fill(initial);
  draw();
  return {select, node: h('div', {className: 'field', role: 'group', 'aria-label': '播放清單'}, h('div', {className: 'field-head'}, h('span', {}, '播放清單'), pin, add), pinned, select, missing, creator),
    require(value) { needed = value; draw(); },
    /** 該選沒選就提醒，回傳可不可以上傳。 */
    check() {
      if (!needed || select.value) return true;
      missing.hidden = false;
      select.focus({preventScroll: true});
      select.closest('.field').scrollIntoView({block: 'center', behavior: 'smooth'});
      return false;
    }};
}

/** 要上傳到哪些平台。已連接的預設全選，沒連接的給連接入口。 */
function targetPicker(platforms, off, onChange) {
  const connected = name => name === 'youtube' || platforms[name]?.connected;
  const boxes = Object.entries(PLATFORMS).filter(([name]) => connected(name)).map(([name, label]) => [name, h('label', {className: 'chip tick'},
    h('input', {type: 'checkbox', name: 'target', value: name, checked: !off.includes(name), onchange: () => onChange()}), h('span', {}, icon('check'), label))]);
  const missing = Object.entries(PLATFORMS).filter(([name]) => !connected(name));
  return {
    chosen: () => boxes.filter(([, node]) => node.firstChild.checked).map(([name]) => name),
    unchosen: () => boxes.filter(([, node]) => !node.firstChild.checked).map(([name]) => name),
    uncheck(name) { boxes.find(([key]) => key === name)[1].firstChild.checked = false; onChange(); },
    node: h('fieldset', {className: 'chips even'}, h('legend', {}, '上傳到'), boxes.map(([, node]) => node),
      missing.map(([name, label]) => h('a', {className: 'chip link', href: '/settings#platforms'}, h('span', {}, `連接 ${label}`)))),
  };
}

/** 有兩個以上的頻道時，可以改選這次要傳到哪一個。onpick 收到換好的頻道。 */
function channelPicker(channel, list, onpick) {
  if (list.length < 2) return null;
  const select = h('select', {onchange: async () => {
    const {id, name} = list.find(item => item.id === select.value);
    select.disabled = true;
    try {
      const next = await readChannel(id);
      if (!next.connected) throw new Error(`「${name}」的授權已失效，請到設定頁重新連接`);
      channel = next;
      onpick(next);
    } catch (error) {
      select.value = channel.id;
      toast(error.message, 'bad');
    }
    select.disabled = false;
  }}, list.map(item => h('option', {value: item.id}, channelText(item))));
  select.value = channel.id;
  return field('YouTube 帳號・頻道', select);
}

function form(url, info, channel, list, platforms, onUploaded) {
  const draft = info.youtube;
  const last = saved();
  const title = h('input', {type: 'text', required: true, maxLength: 100, value: draft.title});
  const useTechnical = h('input', {type: 'checkbox', checked: last.withTechnical === true});
  const description = h('textarea', {rows: 12, value: [draft.caption, draft.notes, useTechnical.checked && draft.technical].filter(Boolean).join('\n\n')});
  const tooLong = h('p', {className: 'bad', role: 'status'}, '說明太長，超過的部分上傳時會被截掉');
  const measure = () => { tooLong.hidden = new TextEncoder().encode(description.value).length <= 5000; };
  description.oninput = measure;
  useTechnical.onchange = () => {
    const text = description.value.replace(draft.technical, '').trimEnd();
    description.value = useTechnical.checked ? `${text}\n\n${draft.technical}` : text;
    measure();
  };
  measure();
  const technicalField = draft.technical && h('label', {className: 'check'}, useTechnical, '說明最後附上技術資料');
  const tags = h('input', {type: 'text', value: draft.tags.join(', '), placeholder: '用逗號分開'});
  let playlist = playlistPicker(channel, last.playlistId);
  // 每個頻道的播放清單不同，換頻道就換一份，有同名的就選它；已經填好的內容不變。
  const channelField = channelPicker(channel, list, next => {
    const title = channel.playlists.find(item => item.id === playlist.select.value)?.title;
    const fresh = playlistPicker(next, next.playlists.find(item => item.title === title)?.id);
    playlist.node.replaceWith(fresh.node);
    [channel, playlist] = [next, fresh];
    refresh();
  });
  const recordingDate = h('input', {type: 'date', max: [today(), draft.recording_date].sort().at(-1), value: draft.recording_date});
  const targets = targetPicker(platforms, last.off || [], () => refresh());
  const choices = Object.entries(PRIVACY).map(([value, text]) => h('label', {className: 'chip'},
    h('input', {type: 'radio', name: 'privacy', value, checked: value === 'unlisted'}), h('span', {}, text)));
  const useCover = h('input', {type: 'checkbox', checked: last.cover !== false});
  const coverField = info.thumbnail && h('label', {className: 'yt-cover'},
    h('img', {src: info.thumbnail, alt: '封面預覽', referrerPolicy: 'no-referrer'}),
    h('b', {}, useCover, '同時設為各平台的封面'));
  // 按鈕在右上角、表單之外；在欄位裡按 Enter 不會誤觸上傳。
  const submit = h('button', {className: 'btn coral', type: 'button', onclick: () => node.requestSubmit()}, '一鍵上傳');
  const result = h('p', {className: 'yt-result', role: 'status', hidden: true});
  const say = text => { result.textContent = text; result.hidden = !text; };

  const node = h('form', {className: 'yt-form'},
    result, targets.node, h('fieldset', {className: 'chips side'}, h('legend', {}, '誰看得到'), choices), channelField || [], playlist.node,
    coverField, field('標題', title), h('div', {className: 'field'}, field('說明', description), tooLong, technicalField), field('標籤', tags),
    field('拍攝日期（選填）', recordingDate));

  const refresh = () => {
    submit.disabled = !targets.chosen().length;
    if (channelField) channelField.hidden = !targets.chosen().includes('youtube');
    playlist.require(!targets.chosen().length || targets.chosen().some(name => !WITHOUT_LIST.includes(name)));
  };
  node.onchange = refresh;
  refresh();

  node.onsubmit = event => {
    event.preventDefault();
    const names = targets.chosen();
    if (!names.length || !playlist.check()) return;
    // 會用到 YouTube 額度或 LBC 的，先列出要用多少，確認了才傳（擁有者 2026-12-25 指定）。
    if (names.some(name => ['youtube', 'odysee'].includes(name))) confirmCost({title: '確認上傳', notes: [`傳到 ${names.map(name => PLATFORMS[name]).join('、')}，影片是「${PRIVACY[new FormData(node).get('privacy')]}」。`], cost: uploadCost(Object.fromEntries(names.map(name => [name, 1]))), yes: '確認上傳', run: () => { void send(names); }});
    else void send(names);
  };
  const send = async names => {
    localStorage.setItem(SAVED, JSON.stringify({playlistId: playlist.select.value, cover: useCover.checked, withTechnical: useTechnical.checked, off: targets.unchosen()}));
    submit.disabled = true;
    say('上傳中，請不要關閉這個頁面');
    const target = channel;
    const chosen = target.playlists.find(item => item.id === playlist.select.value);
    const done = await upload(url, names, coverField && useCover.checked, {
      playlist: chosen && {title: chosen.title, privacy: chosen.privacy},
      title: title.value, description: description.value, tags: tags.value, playlistId: chosen?.id || '', recordingDate: recordingDate.value, channelId: target.id,
      privacy: new FormData(node).get('privacy'), key: info.original_key || '',
    });
    submit.disabled = false;
    if (done.length) onUploaded(done.map(name => name === 'youtube' ? youtubeLabel(target) : PLATFORMS[name]).join('、'));
    // 成功的取消勾選，再按一次只會補傳失敗的平台。
    const failed = names.filter(name => !done.includes(name));
    if (failed.length) done.forEach(name => targets.uncheck(name));
    submit.textContent = failed.length ? '一鍵上傳' : '再上傳一次';
    say(failed.length && done.length ? `已完成：${done.map(name => PLATFORMS[name]).join('、')}。再按一次「一鍵上傳」只會補傳其他平台` : '');
  };
  return {node, submit};
}

/** 影片只下載一次，再同時傳到每個平台；其中一個失敗不影響其他平台。回傳成功的平台。 */
async function upload(url, names, withCover, metadata) {
  const handle = {stop: () => { handle.stopped = true; }};
  const first = track(`上傳：${metadata.title}`, () => handle.stop());
  const keepOpen = event => event.preventDefault();
  let job, cover;
  try {
    job = await run({url, kind: 'video'}, (percent, text) => first.update(percent / 2, text), handle);
    if (!job) { first.stopped(); return []; }
    first.lock();
    // 封面拿不到不影響影片上傳，最後再提醒。
    cover = withCover && await run({url, kind: 'youtube-cover'}, () => first.update(50, '正在準備封面原圖')).catch(() => null);
  } catch (error) {
    first.fail(error.message);
    return [];
  }

  window.addEventListener('beforeunload', keepOpen);
  const body = {...metadata, jobId: job.id, coverJobId: cover ? cover.id : ''};
  const rows = names.map((name, index) => index ? track(`${PLATFORMS[name]}：${metadata.title}`) : first);
  if (names.length > 1 || names[0] !== 'youtube') first.rename(`${PLATFORMS[names[0]]}：${metadata.title}`);
  const results = await Promise.all(names.map(async (name, index) => {
    const row = rows[index];
    try {
      const last = await send(name, body, row);
      if (name === 'youtube') finishYouTube(row, last, withCover);
      else row.done(['上傳成功', last.note, last.playlist ? `${name === 'gdrive' ? '已放進資料夾' : '已加入播放清單'}「${metadata.playlist.title}」` : last.playlistNote].filter(Boolean).join('。'), [h('a', {className: 'btn small sun', href: last.url, target: '_blank', rel: 'noopener', 'aria-label': `在 ${PLATFORMS[name]} 查看`}, names.length > 1 ? '查看' : `在 ${PLATFORMS[name]} 查看`)]);
      return true;
    } catch (error) {
      row.fail(error.message);
      return false;
    }
  }));
  window.removeEventListener('beforeunload', keepOpen);
  // 全部成功才出現 OK，避免還有平台要補傳時就把欄位清掉。
  if (results.every(Boolean)) rows.at(-1).add(h('button', {className: 'btn small', type: 'button', onclick: () => document.dispatchEvent(new Event('catcher:reset'))}, 'OK'));
  return names.filter((name, index) => results[index]);
}

/** key 是影片在雲端硬碟裡的編號：已經存過的不會再存一份。 */
async function send(name, {channelId, key, ...body}, row) {
  const label = PLATFORMS[name];
  let last;
  row.update(50, `正在連線到 ${label}`);
  await apiStream(name === 'youtube' ? '/api/youtube' : `/api/publish/${name}`, name === 'youtube' ? {...body, channelId} : name === 'gdrive' ? {...body, key} : body, event => {
    last = event;
    if (event.type === 'progress') row.update(50 + event.sent / event.total * 49, `傳到 ${label}：${size(event.sent)} / ${size(event.total)}`);
    if (event.type === 'stage') row.update(99, event.message);
  });
  if (last?.type === 'error') throw new Error(last.error);
  if (last?.type !== 'done') throw new Error(`連線中斷，請先到 ${label} 確認影片是否已出現，再決定是否重傳`);
  return last;
}

function finishYouTube(row, last, withCover) {
  const text = [
    `上傳成功（${PRIVACY[last.privacy] || last.privacy}）`,
    last.playlist === false && '沒有加入播放清單，請到 YouTube Studio 手動加入',
    last.cover === true && '封面已設定',
    last.cover === 'verify' && '封面沒有換上：YouTube 規定頻道要先完成手機驗證（youtube.com/verify）',
    withCover && !last.cover && '封面沒有換上，可到 YouTube Studio 手動設定',
  ].filter(Boolean).join('。');
  row.done(text, [h('a', {className: 'btn small sun', href: `https://studio.youtube.com/video/${last.videoId}/edit`, target: '_blank', rel: 'noopener'}, '在 YouTube 查看')]);
}
