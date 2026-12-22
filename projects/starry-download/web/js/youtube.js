/** 頻道擁有者專用：把目前的影片直接上傳到自己的 YouTube 頻道。 */
import {api, apiStream} from './api.js';
import {h, icon, publishedText, size, toast} from './dom.js';
import {run, track} from './jobs.js';

const PRIVACY = {private: '私人', unlisted: '不公開', public: '公開', schedule: '預約公開'};
const SAVED = 'youtube';
const PINS = 'youtube-pins';
let status;

const saved = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };
const localInput = date => new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function whenText(value) {
  return new Date(value).toLocaleString('zh-TW', {month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit'});
}

function field(label, control, hint) {
  return h('label', {className: 'field'}, h('span', {}, label), control, hint && h('small', {}, hint));
}

export function youtubePanel(url, info) {
  const body = h('div', {}, h('p', {className: 'hint'}, '正在讀取你的頻道…'));
  const head = h('header', {className: 'yt-head'}, h('h3', {}, h('img', {src: '/platforms/youtube.svg', alt: '', width: 28, height: 28}), '上傳到我的 YouTube'));
  const panel = h('section', {className: 'youtube'}, head, body);
  const load = async () => {
    try {
      status ||= api('/api/youtube');
      const channel = await status;
      if (channel.connected) {
        const {node, submit} = form(url, info, channel);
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

const readPins = () => { try { return JSON.parse(localStorage.getItem(PINS)) || []; } catch { return []; } };

/** 播放清單：釘選的是單選清單，其餘用選單，也能當場新增。選擇改變時呼叫 onChange(清單名稱)。 */
function playlistPicker(channel, initial, onChange) {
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
    const ids = readPins();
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
  pin.onclick = () => {
    const ids = readPins();
    localStorage.setItem(PINS, JSON.stringify(ids.includes(select.value) ? ids.filter(id => id !== select.value) : [...ids, select.value]));
    draw();
  };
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
      draw();
      toast(`已新增「${made.title}」`);
    } catch (error) { toast(error.message, 'bad'); }
    create.disabled = false;
  };
  // 在名稱欄按 Enter 是建立清單，不是送出上傳。
  name.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); create.click(); } };
  fill(initial);
  draw();
  return {select, node: h('div', {className: 'field', role: 'group', 'aria-label': '播放清單'}, h('span', {}, '播放清單'), pinned, select, h('div', {className: 'row'}, pin, add), creator)};
}

function form(url, info, channel) {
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
  const {select: playlist, node: playlistField} = playlistPicker(channel, last.playlistId, name => summary.replaceChildren(
    ...(name ? ['上傳後加入播放清單：', h('strong', {}, name)] : ['這支影片不會加入播放清單'])));

  const publishAt = h('input', {type: 'datetime-local', value: localInput(new Date(Date.now() + 24 * 3600000))});
  const publishField = field('預約公開時間', publishAt, '改這個時間就會切到「預約公開」：先以私人上傳，時間到自動公開');
  const recordingDate = h('input', {type: 'date', max: localInput(new Date()).slice(0, 10), value: draft.recording_date});
  const choices = Object.entries(PRIVACY).map(([value, text]) => h('label', {className: 'chip'},
    h('input', {type: 'radio', name: 'privacy', value, checked: value === (PRIVACY[last.privacy] ? last.privacy : 'private')}), h('span', {}, text)));
  const useCover = h('input', {type: 'checkbox', checked: last.cover !== false});
  const coverField = info.thumbnail && h('label', {className: 'yt-cover'},
    h('img', {src: info.thumbnail, alt: '封面預覽', referrerPolicy: 'no-referrer'}),
    h('span', {}, h('b', {}, useCover, '同時設為 YouTube 封面'), h('small', {}, '使用平台提供的最大原圖')));
  // 按鈕在右上角、表單之外；在欄位裡按 Enter 不會誤觸上傳。
  const submit = h('button', {className: 'btn coral', type: 'button', onclick: () => node.requestSubmit()}, '一鍵上傳');
  const result = h('p', {className: 'hint', role: 'status'});

  const node = h('form', {className: 'yt-form'},
    h('div', {}, h('p', {className: 'hint'}, `頻道：${channel.channelName}`), summary, result),
    coverField, field('標題', title), h('div', {className: 'field'}, field('說明', description), room, technicalField), field('標籤', tags),
    playlistField,
    h('fieldset', {className: 'chips'}, h('legend', {}, '誰看得到'), choices),
    h('div', {className: 'pair'}, publishField, field('拍攝日期（選填）', recordingDate, draft.recording_date && `已填入原發布日期：${publishedText(info.published_at)}`)));

  const privacy = () => new FormData(node).get('privacy');
  // 沒有預約時不檢查時間，避免放太久的預設時間擋住上傳。
  const sync = () => {
    const scheduled = privacy() === 'schedule';
    publishAt.required = scheduled;
    publishAt.min = scheduled ? localInput(new Date(Date.now() + 15 * 60000)) : '';
  };
  publishAt.oninput = () => { node.querySelector('[value="schedule"]').checked = true; sync(); };
  node.onchange = sync;
  sync();

  node.onsubmit = async event => {
    event.preventDefault();
    const choice = privacy();
    localStorage.setItem(SAVED, JSON.stringify({privacy: choice, playlistId: playlist.value, cover: useCover.checked, withTechnical: useTechnical.checked}));
    submit.disabled = true;
    result.textContent = '上傳中，請不要關閉這個頁面';
    const done = await upload(url, coverField && useCover.checked, {
      title: title.value, description: description.value, tags: tags.value, playlistId: playlist.value, recordingDate: recordingDate.value,
      privacy: choice === 'schedule' ? 'private' : choice, publishAt: choice === 'schedule' ? new Date(publishAt.value).toISOString() : '',
    });
    submit.disabled = false;
    submit.textContent = done ? '再上傳一次' : '一鍵上傳';
    result.textContent = done ? '這支影片已經上傳過了' : '';
  };
  return {node, submit};
}

async function upload(url, withCover, metadata) {
  const handle = {stop: () => { handle.stopped = true; }};
  const row = track(`上傳：${metadata.title}`, () => handle.stop());
  const keepOpen = event => event.preventDefault();
  try {
    const job = await run({url, kind: 'video'}, (percent, text) => row.update(percent / 2, text), handle);
    if (!job) { row.stopped(); return false; }
    row.lock();
    // 封面拿不到不影響影片上傳，最後再提醒。
    const cover = withCover && await run({url, kind: 'youtube-cover'}, () => row.update(50, '正在準備封面原圖')).catch(() => null);
    window.addEventListener('beforeunload', keepOpen);
    let last;
    await apiStream('/api/youtube', {...metadata, jobId: job.id, coverJobId: cover ? cover.id : ''}, event => {
      last = event;
      if (event.type === 'progress') row.update(50 + event.sent / event.total * 49, `傳到 YouTube：${size(event.sent)} / ${size(event.total)}`);
    });
    if (last?.type === 'error') throw new Error(last.error);
    if (last?.type !== 'done') throw new Error('連線中斷，請先到 YouTube Studio 確認影片是否已出現，再決定是否重傳');
    const text = [
      last.publishAt ? `上傳成功，${whenText(last.publishAt)}自動公開` : `上傳成功（${PRIVACY[last.privacy] || last.privacy}）`,
      last.playlist === false && '沒有加入播放清單，請到 YouTube Studio 手動加入',
      last.cover === true && '封面已設定',
      last.cover === 'verify' && '封面沒有換上：YouTube 規定頻道要先完成手機驗證（youtube.com/verify）',
      withCover && !last.cover && '封面沒有換上，可到 YouTube Studio 手動設定',
    ].filter(Boolean).join('。');
    row.done(text, [h('a', {className: 'btn small sun', href: `https://studio.youtube.com/video/${last.videoId}/edit`, target: '_blank', rel: 'noopener'}, '在 YouTube 查看'),
      h('button', {className: 'btn small', type: 'button', onclick: () => document.dispatchEvent(new Event('catcher:reset'))}, 'OK')]);
    return true;
  } catch (error) {
    row.fail(error.message);
    return false;
  } finally {
    window.removeEventListener('beforeunload', keepOpen);
  }
}
