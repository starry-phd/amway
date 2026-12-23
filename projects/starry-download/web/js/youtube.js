/** 頻道擁有者專用：把目前的影片一次上傳到自己的 YouTube、乾淨世界、Odysee 與 Facebook 粉專。 */
import {api, apiStream} from './api.js';
import {h, icon, publishedText, size, toast} from './dom.js';
import {hashtag} from './hashtag.js';
import {run, track} from './jobs.js';

const PRIVACY = {private: '私人', unlisted: '不公開', public: '公開'};
const SAVED = 'youtube';
const PINS = 'youtube-pins';
const PLATFORMS = {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee', facebook: 'FB 粉專'};
// 各平台能做到的隱藏程度不同，選的時候就說清楚。
const MEANING = {
  private: {youtube: 'YouTube 私人', gjw: '乾淨世界存成私人草稿', odysee: 'Odysee 私人', facebook: 'FB 粉專存成草稿'},
  unlisted: {youtube: 'YouTube 有連結才看得到', gjw: '乾淨世界有連結才看得到', odysee: 'Odysee 有連結才看得到', facebook: 'FB 粉專存成草稿'},
  public: {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee', facebook: 'FB 粉專'},
};

/** 選好的播放清單在每個平台會怎麼處理。 */
function playlistMeaning(names, privacy, title) {
  const odysee = names.includes('odysee');
  const joins = names.filter(name => ['youtube', 'gjw'].includes(name) || (name === 'odysee' && privacy === 'public'));
  return [
    joins.some(name => name !== 'youtube') && `${joins.map(name => PLATFORMS[name]).join('、')} 都會放進這個清單，其他平台沒有同名清單會自動建立`,
    odysee && (privacy === 'public' ? 'Odysee 的播放清單一定是公開的' : 'Odysee 只有「公開」的影片能放進播放清單'),
    names.includes('facebook') && (hashtag(title) ? `FB 粉專不開放加入清單，改在貼文加上 ${hashtag(title)}` : 'FB 粉專不開放加入清單，需要手動加入'),
  ].filter(Boolean).join('。');
}
let status;
let others;
let showPins = () => {};

const saved = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };
const today = () => { const now = new Date(); return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

function field(label, control, hint) {
  return h('label', {className: 'field'}, h('span', {}, label), control, hint && h('small', {}, hint));
}

export function youtubePanel(url, info) {
  const body = h('div', {}, h('p', {className: 'hint'}, '正在讀取你的頻道…'));
  const head = h('header', {className: 'yt-head'}, h('h3', {}, '上傳到我的平台'));
  const panel = h('section', {className: 'youtube'}, head, body);
  const load = async () => {
    try {
      if (status) void refreshPins();
      status ||= api('/api/youtube');
      others ||= api('/api/platforms').catch(() => ({}));
      const [channel, platforms] = await Promise.all([status, others]);
      if (channel.connected) {
        moveOldPins(channel);
        const {node, submit} = form(url, info, channel, platforms);
        head.append(submit);
        return body.replaceChildren(node);
      }
      status = null;
      body.replaceChildren(h('p', {}, 'YouTube 授權已失效，需要重新連接一次。'),
        h('div', {className: 'row'},
          h('a', {className: 'btn sun', href: 'https://sync.starry.phd', target: '_blank', rel: 'noopener'}, '到繁星共振重新授權'),
          h('button', {className: 'btn', type: 'button', onclick: load}, '我授權好了')));
    } catch (error) {
      status = null;
      body.replaceChildren(h('p', {}, error.message), h('button', {className: 'btn', type: 'button', onclick: load}, '再試一次'));
    }
  };
  void load();
  return panel;
}

/** 釘選存在帳號裡。舊版存在瀏覽器的，第一次開啟時合併進帳號，成功後才刪掉。 */
const oldPins = () => { try { return JSON.parse(localStorage.getItem(PINS)) || []; } catch { return []; } };

function moveOldPins(channel) {
  // 已經刪除的播放清單不用搬。
  const old = oldPins().filter(id => channel.playlists.some(item => item.id === id));
  channel.pins = [...new Set([...channel.pins || [], ...old])];
  if (old.length) api('/api/youtube/pins', {add: old}).then(() => localStorage.removeItem(PINS), () => {});
  else localStorage.removeItem(PINS);
}

/** 從別的分頁或 App 切回來時，換成其他裝置剛改過的釘選。 */
async function refreshPins() {
  const channel = await status?.catch(() => null);
  if (!channel?.connected) return;
  try {
    channel.pins = (await api('/api/youtube/pins')).pins;
    showPins();
  } catch { /* 沒有網路時維持目前的釘選 */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refreshPins(); });

/** 播放清單：釘選的是單選清單，其餘用選單，也能當場新增。選擇改變時呼叫 onChange(清單名稱)。 */
function playlistPicker(channel, initial, note, onChange) {
  const select = h('select', {'aria-label': '所有播放清單'});
  const pinned = h('div', {className: 'pins', role: 'radiogroup', 'aria-label': '釘選的播放清單'});
  const pin = h('button', {className: 'btn small', type: 'button'});
  const add = h('button', {className: 'btn small', type: 'button', 'aria-expanded': 'false'}, icon('plus'), '新增播放清單');
  const name = h('input', {type: 'text', maxLength: 150, placeholder: '播放清單名稱', 'aria-label': '新播放清單名稱'});
  const privacy = h('select', {'aria-label': '新播放清單誰看得到'}, ['private', 'unlisted', 'public'].map(value => h('option', {value}, PRIVACY[value])));
  const create = h('button', {className: 'btn sun', type: 'button'}, '建立');
  const creator = h('div', {className: 'row creator', hidden: true}, name, privacy, create);

  const fill = value => {
    select.replaceChildren(h('option', {value: ''}, '不加入播放清單'), ...channel.playlists.map(item => h('option', {value: item.id}, item.title)));
    select.value = channel.playlists.some(item => item.id === value) ? value : '';
  };
  const draw = () => {
    const ids = channel.pins;
    // 依釘選的先後排列，位置固定，新增其他清單時不會跳動。
    const items = ids.map(id => channel.playlists.find(item => item.id === id)).filter(Boolean);
    const shown = items.map(({id}) => id).join();
    if (pinned.dataset.shown !== shown) {
      pinned.dataset.shown = shown;
      pinned.replaceChildren(...[...items, {id: '', title: '不加入播放清單'}].map(item => h('label', {className: 'pin'},
        h('input', {type: 'radio', name: 'pinned-playlist', value: item.id, onchange: () => { select.value = item.id; draw(); }}),
        h('i', {}, icon('check')), h('span', {}, item.title))));
    }
    pinned.querySelectorAll('input').forEach(input => { input.checked = input.value === select.value; });
    pinned.hidden = !items.length;
    onChange(select.value && select.selectedOptions[0].textContent);
    pin.hidden = !select.value;
    pin.replaceChildren(icon('pin'), ids.includes(select.value) ? '取消釘選' : '釘選這個清單');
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
  create.onclick = async () => {
    if (!name.value.trim()) return name.focus();
    create.disabled = true;
    try {
      const made = await api('/api/youtube/playlists', {title: name.value, privacy: privacy.value});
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
  return {select, node: h('div', {className: 'field', role: 'group', 'aria-label': '播放清單'}, h('span', {}, '播放清單'), pinned, select, note, h('div', {className: 'row'}, pin, add), creator)};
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
    node: h('fieldset', {className: 'chips'}, h('legend', {}, '上傳到'), boxes.map(([, node]) => node),
      missing.map(([name, label]) => h('a', {className: 'chip link', href: '/settings#platforms'}, h('span', {}, `連接 ${label}`)))),
  };
}

function form(url, info, channel, platforms) {
  const draft = info.youtube;
  const last = saved();
  const title = h('input', {type: 'text', required: true, maxLength: 100, value: draft.title});
  const useTechnical = h('input', {type: 'checkbox', checked: last.withTechnical === true});
  const description = h('textarea', {rows: 12, value: [draft.caption, draft.notes, useTechnical.checked && draft.technical].filter(Boolean).join('\n\n')});
  const room = h('small', {});
  const measure = () => {
    const used = new TextEncoder().encode(description.value).length;
    room.textContent = used > 5000 ? `說明太長（${used}／5000 位元組），超過的部分上傳時會被截掉` : `已用 ${used}／5000 位元組`;
    room.classList.toggle('bad', used > 5000);
  };
  description.oninput = measure;
  useTechnical.onchange = () => {
    const text = description.value.replace(draft.technical, '').trimEnd();
    description.value = useTechnical.checked ? `${text}\n\n${draft.technical}` : text;
    measure();
  };
  measure();
  const technicalField = draft.technical && h('label', {className: 'check'}, useTechnical, '說明最後附上技術資料');
  const tags = h('input', {type: 'text', value: draft.tags.join(', '), placeholder: '用逗號分開'});
  const summary = h('p', {className: 'yt-summary', 'aria-live': 'polite'});
  const playlistNote = h('small', {'aria-live': 'polite'});
  const {select: playlist, node: playlistField} = playlistPicker(channel, last.playlistId, playlistNote, name => summary.replaceChildren(
    ...(name ? ['上傳後加入播放清單：', h('strong', {}, name)] : ['這支影片不會加入播放清單'])));

  const recordingDate = h('input', {type: 'date', max: [today(), draft.recording_date].sort().at(-1), value: draft.recording_date});
  const meaning = h('small', {className: 'meaning', 'aria-live': 'polite'});
  const targets = targetPicker(platforms, last.off || [], () => explain());
  const choices = Object.entries(PRIVACY).map(([value, text]) => h('label', {className: 'chip'},
    h('input', {type: 'radio', name: 'privacy', value, checked: value === 'unlisted'}), h('span', {}, text)));
  const useCover = h('input', {type: 'checkbox', checked: last.cover !== false});
  const coverField = info.thumbnail && h('label', {className: 'yt-cover'},
    h('img', {src: info.thumbnail, alt: '封面預覽', referrerPolicy: 'no-referrer'}),
    h('span', {}, h('b', {}, useCover, '同時設為各平台的封面'), h('small', {}, '使用平台提供的最大原圖')));
  // 按鈕在右上角、表單之外；在欄位裡按 Enter 不會誤觸上傳。
  const submit = h('button', {className: 'btn coral', type: 'button', onclick: () => node.requestSubmit()}, '一鍵上傳');
  const result = h('p', {className: 'hint', role: 'status'});

  const node = h('form', {className: 'yt-form'},
    h('div', {}, h('p', {className: 'hint'}, `頻道：${channel.channelName}`), summary, result),
    targets.node, playlistField,
    h('fieldset', {className: 'chips'}, h('legend', {}, '誰看得到'), choices, meaning),
    coverField, field('標題', title), h('div', {className: 'field'}, field('說明', description), room, technicalField), field('標籤', tags),
    field('拍攝日期（選填）', recordingDate, draft.recording_date && `已填入原發布日期：${publishedText(info.published_at)}`));

  const explain = () => {
    const names = targets.chosen();
    const privacy = new FormData(node).get('privacy');
    playlistField.hidden = summary.hidden = !names.some(name => name !== 'facebook');
    playlistNote.textContent = playlist.value ? playlistMeaning(names, privacy, playlist.selectedOptions[0].textContent) : '';
    submit.disabled = !names.length;
    const texts = names.map(name => MEANING[privacy][name]);
    meaning.textContent = !names.length ? '請至少選一個平台' : privacy === 'public' ? `上傳後立即公開：${texts.join('、')}` : `${texts.join('、')}`;
  };
  node.onchange = explain;
  explain();

  node.onsubmit = async event => {
    event.preventDefault();
    const names = targets.chosen();
    if (!names.length) return;
    localStorage.setItem(SAVED, JSON.stringify({playlistId: playlist.value, cover: useCover.checked, withTechnical: useTechnical.checked, off: targets.unchosen()}));
    submit.disabled = true;
    result.textContent = '上傳中，請不要關閉這個頁面';
    const chosen = channel.playlists.find(item => item.id === playlist.value);
    const done = await upload(url, names, coverField && useCover.checked, {
      playlist: chosen && {title: chosen.title, privacy: chosen.privacy},
      title: title.value, description: description.value, tags: tags.value, playlistId: playlist.value, recordingDate: recordingDate.value,
      privacy: new FormData(node).get('privacy'),
    });
    submit.disabled = false;
    // 成功的取消勾選，再按一次只會補傳失敗的平台。
    const failed = names.filter(name => !done.includes(name));
    if (failed.length) done.forEach(name => targets.uncheck(name));
    submit.textContent = failed.length ? '一鍵上傳' : '再上傳一次';
    result.textContent = !failed.length ? '這支影片已經上傳過了' : done.length ? `已完成：${done.map(name => PLATFORMS[name]).join('、')}。再按一次「一鍵上傳」只會補傳其他平台` : '';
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
      else row.done(['上傳成功', last.note, last.playlist ? `已加入播放清單「${metadata.playlist.title}」` : last.playlistNote].filter(Boolean).join('。'), [h('a', {className: 'btn small sun', href: last.url, target: '_blank', rel: 'noopener', 'aria-label': `在 ${PLATFORMS[name]} 查看`}, names.length > 1 ? '查看' : `在 ${PLATFORMS[name]} 查看`)]);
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

async function send(name, body, row) {
  const label = PLATFORMS[name];
  let last;
  row.update(50, `正在連線到 ${label}`);
  await apiStream(name === 'youtube' ? '/api/youtube' : `/api/publish/${name}`, body, event => {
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
