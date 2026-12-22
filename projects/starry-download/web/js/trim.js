/** 裁切：先載入小尺寸預覽，選好範圍後才處理原始畫質。 */
import {clock, h} from './dom.js';
import {download, fileUrl, run} from './jobs.js';

export function trimPanel(url, getQuality, onDone) {
  const status = h('p', {className: 'hint'}, '正在準備預覽…');
  const panel = h('div', {className: 'panel'}, h('h3', {}, '裁切片段'), status);
  const handle = {};
  let loaded = false;

  const load = async () => {
    if (loaded) return;
    loaded = true;
    try {
      const job = await run({url, kind: 'preview', wait_minutes: 0}, (percent, text) => { status.textContent = `正在準備預覽 ${Math.round(percent)}%・${text}`; }, handle);
      if (job) editor(job);
    } catch (error) {
      loaded = false;
      status.textContent = `預覽失敗：${error.message}`;
    }
  };

  function editor(job) {
    const video = h('video', {src: `${fileUrl(job)}?inline=1`, controls: true, playsInline: true, preload: 'metadata'});
    video.onerror = () => { status.textContent = '這個瀏覽器無法播放預覽，請直接下載完整影片。'; panel.append(status); };
    video.onloadedmetadata = () => {
      const total = video.duration;
      const label = h('output', {className: 'range-label'});
      const range = (name, value) => h('input', {type: 'range', min: 0, max: total, step: 0.1, value, 'aria-label': name});
      const start = range('開始時間', 0);
      const end = range('結束時間', total);
      const rail = h('div', {className: 'range'}, start, end);
      const show = () => {
        rail.style.setProperty('--from', `${start.value / total * 100}%`);
        rail.style.setProperty('--to', `${end.value / total * 100}%`);
        label.textContent = `${clock(start.value)} – ${clock(end.value)}（共 ${(end.value - start.value).toFixed(1)} 秒）`;
      };
      start.oninput = () => { start.value = Math.min(start.value, end.value - 0.5); video.currentTime = start.value; show(); };
      end.oninput = () => { end.value = Math.max(end.value, Number(start.value) + 0.5); video.currentTime = end.value; show(); };
      video.ontimeupdate = () => { if (!video.paused && video.currentTime >= end.value) video.pause(); };
      const play = () => { video.currentTime = start.value; void video.play(); };
      show();
      panel.append(rail, h('div', {className: 'row'}, label,
        h('button', {className: 'btn', type: 'button', onclick: play}, '試播片段'),
        h('button', {className: 'btn sun', type: 'button', onclick: async () => {
          const request = {url, kind: 'trim', quality: getQuality(), start: Number(start.value), end: Number(end.value)};
          if (await download(request, `裁切片段 ${label.textContent}`)) onDone();
        }}, '存下片段')));
    };
    status.remove();
    panel.append(video);
  }
  return {panel, load, stop: () => handle.stop?.()};
}
