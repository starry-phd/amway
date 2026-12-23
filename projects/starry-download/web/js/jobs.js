/** 下載工作：建立、追蹤進度、存檔與分享，並顯示在畫面下方。 */
import {api, ApiError} from './api.js';
import {$, clock, h, icon, mood, size, toast} from './dom.js';

let running = 0;

/** 畫面下方的一列進度。star 沿著軌道跑進網子。 */
export function track(label, onStop) {
  const title = h('strong', {}, label);
  const detail = h('span', {}, '準備中');
  const star = h('i', {className: 'runner'});
  const rail = h('div', {className: 'rail', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100}, star);
  const actions = h('div', {className: 'dock-actions'});
  const row = h('article', {className: 'task'}, h('div', {className: 'task-text'}, title, detail), rail, actions);
  const stop = h('button', {className: 'btn small', type: 'button', onclick: () => { stop.disabled = true; onStop(); }}, '停止');
  if (onStop) actions.append(stop);
  // 同時上傳多個平台時，先完成的那幾列要留著。
  if (!running) $('#dock').querySelectorAll('[data-state]').forEach(finished => finished.remove());
  $('#dock').append(row);
  running += 1;
  mood('busy');

  const finish = (state, text, buttons = []) => {
    running -= 1;
    row.dataset.state = state;
    detail.textContent = text;
    actions.replaceChildren(...buttons, h('button', {className: 'round', type: 'button', 'aria-label': '關閉這一列', onclick: () => row.remove()}, icon('close')));
    if (!running) mood(state === 'done' ? 'happy' : state === 'failed' ? 'sad' : 'idle');
  };
  return {
    update(percent, text) {
      rail.style.setProperty('--at', `${percent}%`);
      rail.setAttribute('aria-valuenow', Math.round(percent));
      if (text) detail.textContent = text;
    },
    rename(text) { title.textContent = text; },
    /** 進入無法中途取消的階段。 */
    lock() { stop.remove(); },
    add(button) { actions.prepend(button); },
    done(text, buttons) { this.update(100); finish('done', text, buttons); },
    fail(text) { finish('failed', text); },
    stopped() { finish('stopped', '已停止'); setTimeout(() => row.remove(), 1600); },
  };
}

function describe(job) {
  if (job.status !== 'downloading' || !job.downloaded) return job.message;
  return [
    job.total ? `${size(job.downloaded)} / ${size(job.total)}` : size(job.downloaded),
    job.speed && `${size(job.speed)}/秒`,
    job.eta && `剩 ${clock(job.eta)}`,
  ].filter(Boolean).join('・');
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** 執行到完成並回傳工作；使用者按停止時回傳 null。handle 提供外部停止的方法。 */
export async function run(request, onUpdate, handle = {}) {
  // 平台暫時擋住時，伺服器會隔一段時間自動再試，不必由使用者重按。
  let job = await api('/api/jobs', {wait_minutes: 10, ...request});
  handle.stop = () => api(`/api/jobs/${job.id}/cancel`, {}).catch(() => {});
  if (handle.stopped) handle.stop();
  for (let misses = 0; ;) {
    onUpdate(job.progress, describe(job));
    if (job.status === 'finished') return job;
    if (job.status === 'cancelled') return null;
    if (job.status === 'error') throw new ApiError(job.error, 422);
    await wait(job.progress ? 700 : 400);
    try {
      job = await api(`/api/jobs/${job.id}`);
      misses = 0;
    } catch (error) {
      if (error.code === 'JOB_EXPIRED') throw new ApiError('下載中斷了，請再試一次', 404);
      if (++misses > 6) throw error;
      await wait(1000);
    }
  }
}

export const fileUrl = job => `/api/jobs/${job.id}/file`;

export function save(job) {
  const link = h('a', {href: fileUrl(job), download: job.filename});
  document.body.append(link);
  link.click();
  link.remove();
}

export const canShareFiles = () => {
  try { return navigator.canShare?.({files: [new File([''], 'a.mp4', {type: 'video/mp4'})]}) === true; } catch { return false; }
};

/** 系統分享需要剛按下的動作；檔案較大時先備妥，再請使用者按一次。 */
export function shareButton(job, className = 'btn small sun') {
  let file;
  const button = h('button', {className, type: 'button', onclick: async () => {
    try {
      if (!file) {
        button.disabled = true;
        button.textContent = '準備檔案…';
        const response = await fetch(fileUrl(job));
        if (!response.ok) throw new Error('expired');
        const blob = await response.blob();
        file = new File([blob], job.filename, {type: blob.type});
        button.disabled = false;
        button.textContent = '分享';
      }
      await navigator.share({files: [file]});
    } catch (error) {
      button.disabled = false;
      if (error.name === 'AbortError') return button.replaceChildren('分享');
      if (error.name === 'NotAllowedError' && file) return button.replaceChildren('備妥了，按一下分享');
      button.textContent = '分享';
      toast('檔案已過期或這個裝置不支援分享，請改用儲存', 'bad');
    }
  }}, '分享');
  return button;
}

/** 一般下載：完成後自動存檔（或等使用者按分享）。 */
export async function download(request, label, {share = false} = {}) {
  const handle = {stop: () => { handle.stopped = true; }};
  const row = track(label, () => handle.stop());
  try {
    const job = await run(request, (percent, text) => row.update(percent, text), handle);
    if (!job) { row.stopped(); return null; }
    if (!share) save(job);
    row.done(share ? '準備好了，按「分享」傳出去' : `已存到下載項目（${size(job.total)}）`, [
      canShareFiles() && shareButton(job),
      h('button', {className: 'btn small', type: 'button', onclick: () => save(job)}, share ? '儲存' : '再存一次'),
    ].filter(Boolean));
    return job;
  } catch (error) {
    row.fail(error.message);
    return null;
  }
}
