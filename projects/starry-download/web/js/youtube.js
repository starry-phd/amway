/** 頻道擁有者專用：把目前的影片直接上傳到自己的 YouTube 頻道。 */
import {api, apiStream} from './api.js';
import {h, size} from './dom.js';
import {run, track} from './jobs.js';

const PRIVACY = {private: '私人', unlisted: '不公開', public: '公開', schedule: '預約公開'};
const SAVED = 'youtube';
let status;

const saved = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };
const localInput = date => new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function whenText(value) {
  return new Date(value).toLocaleString('zh-TW', {month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit'});
}

/** 社群貼文的第一行當標題，其餘保留在說明。 */
export function splitCaption(caption) {
  const text = String(caption || '').replace(/[<>]/g, '').trim();
  const first = text.split(/\n|(?=#)/).map(part => part.trim()).find(Boolean) || '';
  return {title: Array.from(first).slice(0, 100).join(''), description: text};
}

function field(label, control, hint) {
  return h('label', {className: 'field'}, h('span', {}, label), control, hint && h('small', {}, hint));
}

export function youtubePanel(url, info) {
  const body = h('div', {}, h('p', {className: 'hint'}, '正在讀取你的頻道…'));
  const panel = h('section', {className: 'youtube'}, h('h3', {}, h('img', {src: '/platforms/youtube.svg', alt: '', width: 28, height: 28}), '上傳到我的 YouTube'), body);
  const load = async () => {
    try {
      status ||= api('/api/youtube');
      const channel = await status;
      if (channel.connected) return body.replaceChildren(form(url, info, channel));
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

function form(url, info, channel) {
  const fromWeChat = info.platform === 'WeChat';
  const caption = splitCaption(fromWeChat ? info.caption : info.title);
  if (!fromWeChat) caption.description = splitCaption(info.caption).description;
  const last = saved();
  const title = h('input', {type: 'text', required: true, maxLength: 100, value: caption.title});
  const description = h('textarea', {rows: 4, value: caption.description});
  const playlist = h('select', {}, h('option', {value: ''}, '不加入播放清單'), channel.playlists.map(item => h('option', {value: item.id}, item.title)));
  if (channel.playlists.some(item => item.id === last.playlistId)) playlist.value = last.playlistId;

  const publishAt = h('input', {type: 'datetime-local', min: localInput(new Date(Date.now() + 15 * 60000)), value: localInput(new Date(Date.now() + 24 * 3600000))});
  const publishField = field('公開時間', publishAt, '先以私人上傳，時間到 YouTube 會自動公開');
  const recordingDate = h('input', {type: 'date', max: localInput(new Date()).slice(0, 10)});
  const choices = Object.entries(PRIVACY).map(([value, text]) => h('label', {className: 'chip'},
    h('input', {type: 'radio', name: 'privacy', value, checked: value === (PRIVACY[last.privacy] ? last.privacy : 'private')}), h('span', {}, text)));
  const submit = h('button', {className: 'btn coral big', type: 'submit'}, '一鍵上傳');
  const result = h('p', {className: 'hint', role: 'status'});

  const node = h('form', {className: 'yt-form'},
    h('p', {className: 'hint'}, `頻道：${channel.channelName}`),
    field('標題', title), field('說明', description),
    h('div', {className: 'pair'}, field('播放清單', playlist), field('拍攝日期（選填）', recordingDate)),
    h('fieldset', {className: 'chips'}, h('legend', {}, '誰看得到'), choices),
    publishField, h('div', {className: 'row'}, submit, result));

  const privacy = () => new FormData(node).get('privacy');
  const sync = () => {
    const scheduled = privacy() === 'schedule';
    publishField.hidden = !scheduled;
    publishAt.required = scheduled;
    publishAt.disabled = !scheduled;
  };
  node.onchange = sync;
  sync();

  node.onsubmit = async event => {
    event.preventDefault();
    const choice = privacy();
    localStorage.setItem(SAVED, JSON.stringify({privacy: choice, playlistId: playlist.value}));
    submit.disabled = true;
    result.textContent = '上傳中，請不要關閉這個頁面';
    const done = await upload(url, {
      title: title.value, description: description.value, playlistId: playlist.value, recordingDate: recordingDate.value,
      privacy: choice === 'schedule' ? 'private' : choice, publishAt: choice === 'schedule' ? new Date(publishAt.value).toISOString() : '',
    });
    submit.disabled = false;
    submit.textContent = done ? '再上傳一次' : '一鍵上傳';
    result.textContent = done ? '這支影片已經上傳過了' : '';
  };
  return node;
}

async function upload(url, metadata) {
  const handle = {stop: () => { handle.stopped = true; }};
  const row = track(`上傳：${metadata.title}`, () => handle.stop());
  const keepOpen = event => event.preventDefault();
  try {
    const job = await run({url, kind: 'video'}, (percent, text) => row.update(percent / 2, text), handle);
    if (!job) { row.stopped(); return false; }
    row.lock();
    window.addEventListener('beforeunload', keepOpen);
    let last;
    await apiStream('/api/youtube', {...metadata, jobId: job.id}, event => {
      last = event;
      if (event.type === 'progress') row.update(50 + event.sent / event.total * 49, `傳到 YouTube：${size(event.sent)} / ${size(event.total)}`);
    });
    if (last?.type === 'error') throw new Error(last.error);
    if (last?.type !== 'done') throw new Error('連線中斷，請先到 YouTube Studio 確認影片是否已出現，再決定是否重傳');
    const text = [
      last.publishAt ? `上傳成功，${whenText(last.publishAt)}自動公開` : `上傳成功（${PRIVACY[last.privacy] || last.privacy}）`,
      last.playlist === false && '沒有加入播放清單，請到 YouTube Studio 手動加入',
    ].filter(Boolean).join('。');
    row.done(text, [h('a', {className: 'btn small sun', href: `https://studio.youtube.com/video/${last.videoId}/edit`, target: '_blank', rel: 'noopener'}, '在 YouTube 查看')]);
    return true;
  } catch (error) {
    row.fail(error.message);
    return false;
  } finally {
    window.removeEventListener('beforeunload', keepOpen);
  }
}
