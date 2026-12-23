import { HEAD_BYTES, PART_BYTES, type NewAudio } from '../../../shared/studio';
import { api, RequestError, url } from '../../core/api';
import { createStore, saved } from '../../core/store';

/**
 * 錄音上傳。放在頁面外面，所以上傳到一半去看別頁也不會中斷。
 * 檔案切成 8 MB 一段，斷線只重傳那一段；重新整理後選同一個檔案，會接著上次的進度傳。
 */
export type UploadState = {
  /** 哪一張表單在用：new 或錄音代碼。 */
  form: string;
  status: 'idle' | 'ready' | 'sending' | 'waiting' | 'done' | 'error';
  name: string;
  size: number;
  sent: number;
  duration: number;
  error: string;
};
const IDLE: UploadState = { form: '', status: 'idle', name: '', size: 0, sent: 0, duration: 0, error: '' };
export const upload = createStore<UploadState>(IDLE);

type Naming = { title: string; speakers: string[]; speakerRank: string };
/** 記在這台裝置上的進度。 */
type Memory = { id: string; form: string; name: string; size: number; modified: number; duration: number };
const MEMORY = 'echo_upload';
const PARALLEL = 2;
const MAX_TRIES = 6;

let file: File | null = null;
let task: { id: string; stop: AbortController; result: Promise<NewAudio> } | null = null;

const sameFile = (memory: Memory | null, form: string, picked: File) => memory?.form === form && memory.name === picked.name && memory.size === picked.size && memory.modified === picked.lastModified;

/** 選好檔案，還沒開始傳（等標題和講師，才能替檔案取名字）。 */
export function choose(form: string, picked: File, duration: number) {
  void cancel(!sameFile(saved.get<Memory | null>(MEMORY, null), form, picked));
  file = picked;
  upload.set({ ...IDLE, form, status: 'ready', name: picked.name, size: picked.size, duration });
}

/** 打開表單時：上次已經傳完、只差儲存的檔案直接接回來。 */
export async function restore(form: string) {
  const memory = saved.get<Memory | null>(MEMORY, null);
  if (memory?.form !== form || upload.get().status !== 'idle') return;
  const state = await api.get<{ done: boolean }>(url`/api/uploads/${memory.id}`).catch(error => { if (error instanceof RequestError && error.status === 404) saved.set(MEMORY, null); return null; });
  if (!state || upload.get().status !== 'idle') return;
  if (!state.done) return upload.set({ ...IDLE, form, status: 'waiting', name: memory.name, size: memory.size });
  task = { id: memory.id, stop: new AbortController(), result: Promise.resolve({ uploadId: memory.id, duration: memory.duration }) };
  upload.set({ ...IDLE, form, status: 'done', name: memory.name, size: memory.size, sent: memory.size, duration: memory.duration });
}

/** 開始上傳；已經在傳就回同一個結果，所以可以重複呼叫。 */
export function start(naming: Naming): Promise<NewAudio> {
  if (task) return task.result;
  if (!file) return Promise.reject(new Error('請先選擇錄音檔'));
  const current = { id: '', stop: new AbortController(), result: null as unknown as Promise<NewAudio> };
  task = current;
  upload.set({ status: 'sending', error: '' });
  addEventListener('beforeunload', warn);
  const release = keepAwake();
  current.result = send(file, naming, current).catch(error => {
    if (task === current) {
      task = null;
      current.stop.abort(); // 同時在傳的另一段也要停，不然按「繼續」時會重複傳
      if (error.name !== 'AbortError') upload.set({ status: 'error', error: error.message || '上傳沒有成功' });
    }
    throw error;
  }).finally(() => { release(); if (!task || upload.get().status === 'done') removeEventListener('beforeunload', warn); });
  // 沒有人在等結果時（還在填表），失敗已經顯示在畫面上，不必再丟出來
  current.result.catch(() => undefined);
  return current.result;
}

/** 取消並請伺服器丟掉已經收到的段落。 */
export async function cancel(discard = true) {
  const memory = saved.get<Memory | null>(MEMORY, null);
  task?.stop.abort();
  task = null;
  file = null;
  removeEventListener('beforeunload', warn);
  upload.set(IDLE);
  if (!discard || !memory) return;
  saved.set(MEMORY, null);
  await api.delete(url`/api/uploads/${memory.id}`).catch(() => undefined); // 沒取消成功的，伺服器幾天後也會自己清掉
}

/** 已經存成錄音，可以忘記這次上傳了。 */
export function forget() {
  task = null;
  file = null;
  saved.set(MEMORY, null);
  upload.set(IDLE);
}

const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };

async function send(picked: File, naming: Naming, current: { id: string; stop: AbortController }): Promise<NewAudio> {
  const { form, duration } = upload.get();
  const signal = current.stop.signal;
  const memory = saved.get<Memory | null>(MEMORY, null);
  const count = Math.ceil(picked.size / PART_BYTES);
  const finished = new Set<number>();
  if (memory && sameFile(memory, form, picked)) {
    const state = await retry(() => api.get<{ done: boolean; parts: number[] }>(url`/api/uploads/${memory.id}`, { signal }), signal).catch(error => { if (error.status === 404) return null; throw error; });
    if (state) {
      current.id = memory.id;
      (state.done ? Array.from({ length: count }, (_, i) => i + 1) : state.parts).forEach(part => finished.add(part));
    }
  }
  if (!current.id) {
    const head = btoa(String.fromCharCode(...new Uint8Array(await picked.slice(0, HEAD_BYTES).arrayBuffer())));
    current.id = (await retry(() => api.post<{ id: string }>('/api/uploads', { fileName: picked.name, size: picked.size, head, ...naming }, { signal }), signal)).id;
  }
  saved.set(MEMORY, { id: current.id, form, name: picked.name, size: picked.size, modified: picked.lastModified, duration } satisfies Memory);

  const sizeOf = (part: number) => part < count ? PART_BYTES : picked.size - PART_BYTES * (count - 1);
  const loading = new Map<number, number>();
  const report = () => upload.set({ sent: [...finished].reduce((sum, part) => sum + sizeOf(part), 0) + [...loading.values()].reduce((sum, value) => sum + value, 0) });
  report();
  const waiting = Array.from({ length: count }, (_, i) => i + 1).filter(part => !finished.has(part));
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let part = waiting.shift(); part; part = waiting.shift()) {
      const number = part;
      const begin = (number - 1) * PART_BYTES;
      await retry(() => putPart(url`/api/uploads/${current.id}/${number}`, picked.slice(begin, begin + sizeOf(number)), signal, sent => { loading.set(number, sent); report(); }), signal);
      loading.delete(number);
      finished.add(number);
      report();
    }
  }));
  await retry(() => api.post(url`/api/uploads/${current.id}/complete`, {}, { signal }), signal);
  upload.set({ status: 'done', sent: picked.size });
  return { uploadId: current.id, duration };
}

/** 網路錯誤與伺服器忙碌會等一下再試；檔案不對、沒有權限這類重試也沒用的直接回報。 */
async function retry<T>(run: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try { return await run(); } catch (error) {
      const status = error instanceof RequestError ? error.status : 0;
      if (signal.aborted) throw new DOMException('已取消', 'AbortError');
      if (status >= 400 && status < 500 || attempt >= MAX_TRIES) throw error;
      await online(signal);
      await new Promise(resolve => setTimeout(resolve, Math.min(15_000, 1000 * 2 ** (attempt - 1))));
    }
  }
}
/** 進電梯、過隧道時先停著，等網路回來。 */
const online = (signal: AbortSignal) => navigator.onLine ? Promise.resolve() : new Promise<void>(resolve => {
  addEventListener('online', () => resolve(), { once: true });
  signal.addEventListener('abort', () => resolve(), { once: true });
});

/** 只有 XMLHttpRequest 能回報「送出去多少」，所以分段上傳不走 api.ts。 */
function putPart(path: string, body: Blob, signal: AbortSignal, onProgress: (sent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fail = (status: number, message: string, code?: string) => { onProgress(0); reject(new RequestError(status, message, code)); };
    request.open('PUT', path);
    request.timeout = 5 * 60_000;
    request.upload.onprogress = event => onProgress(event.loaded);
    request.onload = () => {
      if (request.status < 300) return resolve();
      let data: { error?: string; code?: string } = {};
      try { data = JSON.parse(request.responseText); } catch { /* 不是我們的伺服器回的，用預設訊息 */ }
      fail(request.status, data.error || '上傳中斷，請再試一次', data.code);
    };
    request.onerror = request.ontimeout = () => fail(0, '連線不穩，請檢查網路後再按「繼續上傳」');
    request.onabort = () => reject(new DOMException('已取消', 'AbortError'));
    signal.addEventListener('abort', () => request.abort(), { once: true });
    request.send(body);
  });
}

/** 手機螢幕一關，瀏覽器就會停止上傳；上傳時請系統不要自動關螢幕。不支援的手機照常上傳。 */
function keepAwake() {
  let lock: { release(): Promise<void> } | null = null;
  const request = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then(value => { lock = value; }, () => undefined); };
  request();
  document.addEventListener('visibilitychange', request);
  return () => { document.removeEventListener('visibilitychange', request); void lock?.release().catch(() => undefined); };
}
