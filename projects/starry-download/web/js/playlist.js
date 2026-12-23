/** YouTube 播放清單：勾選後依序下載，瀏覽器支援時直接存進指定資料夾。 */
import {api} from './api.js';
import {dialog, h, toast} from './dom.js';
import {fileUrl, run, save, track} from './jobs.js';
import {record} from './library.js';

export async function openPlaylist(url) {
  const body = h('div', {className: 'playlist'}, h('p', {className: 'hint'}, '正在讀取播放清單…'));
  const node = dialog('下載播放清單', body);
  let list;
  try { list = await api('/api/playlist', {url}); } catch (error) {
    body.replaceChildren(h('p', {className: 'notice'}, error.message));
    return;
  }
  const boxes = list.entries.map((entry, index) => h('input', {type: 'checkbox', checked: true, value: index}));
  const kind = h('select', {'aria-label': '格式'},
    [['best', '影片（最佳畫質）'], ['1080', '影片（最高 1080p）'], ['720', '影片（最高 720p）'], ['audio', '音樂 MP3']].map(([value, text]) => h('option', {value}, text)));
  const start = h('button', {className: 'btn sun', type: 'button'});
  const count = () => {
    const total = boxes.filter(box => box.checked).length;
    start.textContent = `下載 ${total} 部`;
    start.disabled = !total;
  };
  const all = h('input', {type: 'checkbox', checked: true, onchange: () => { boxes.forEach(box => { box.checked = all.checked; }); count(); }});
  body.replaceChildren(
    h('p', {}, h('strong', {}, list.title)),
    h('label', {className: 'check'}, all, '全選'),
    h('ol', {onchange: count}, list.entries.map((entry, index) => h('li', {}, h('label', {className: 'check'}, boxes[index], entry.title)))),
    h('div', {className: 'row'}, kind, start));
  count();

  start.onclick = async () => {
    const picked = list.entries.filter((_, index) => boxes[index].checked);
    let folder = null;
    if (window.showDirectoryPicker) {
      try { folder = await window.showDirectoryPicker({mode: 'readwrite'}); } catch { return; }
    } else {
      toast('如果瀏覽器詢問，請允許這個網站下載多個檔案');
    }
    node.close();
    void downloadAll(picked, kind.value, folder);
  };
}

async function downloadAll(entries, choice, folder) {
  let handle = {};
  let stopped = false;
  const failed = [];
  const row = track(`播放清單（${entries.length} 部）`, () => { stopped = true; handle.stop?.(); });
  for (const [index, entry] of entries.entries()) {
    if (stopped) break;
    handle = {};
    const place = `${index + 1}/${entries.length} ${entry.title}`;
    try {
      const request = {url: entry.url, kind: choice === 'audio' ? 'audio' : 'video', quality: choice === 'audio' ? 'best' : choice};
      const job = await run(request, percent => row.update((index + percent / 100) / entries.length * 100, place), handle);
      if (!job) break;
      const keep = () => record(entry.url, {title: entry.title, platform: 'YouTube'}, request.kind, request.quality);
      if (!folder) { save(job); keep(); continue; }
      const response = await fetch(fileUrl(job));
      if (!response.ok) throw new Error('檔案讀取失敗');
      const file = await folder.getFileHandle(`${String(index + 1).padStart(String(entries.length).length, '0')}-${job.filename}`, {create: true});
      await response.body.pipeTo(await file.createWritable());
      keep();
    } catch { failed.push(entry.title); }
  }
  if (stopped) return row.stopped();
  if (failed.length === entries.length) return row.fail('全部都無法下載，請稍後再試');
  row.done(failed.length ? `完成，${failed.length} 部無法下載：${failed.join('、')}` : '全部存好了');
}
