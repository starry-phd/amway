/**
 * 存在裝置裡的錄音檔：切成小段、每段各自加密，不會有完整的錄音躺在裝置裡。
 * 鑰匙由瀏覽器保管、不能匯出，把資料夾複製到別的地方也打不開。
 * public/sw.js 用同樣的格式邊播邊解密，這裡的名稱、分段大小、IV 改了要一起改。
 *
 * 'key' → 鑰匙；['file', 錄音代碼] → Saved；['part', 錄音代碼, 第幾段] → 加密過的內容
 */
const PART = 4 * 1024 * 1024;
const RETRY_AFTER = [1000, 3000, 8000];
type Saved = { size: number; type: string; salt: Uint8Array<ArrayBuffer> };

const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
let opened: Promise<IDBDatabase> | undefined;
const database = () => opened ||= (() => {
  const request = indexedDB.open('echo-offline', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('files');
  return done(request).catch(error => { opened = undefined; throw error; });
})();
const read = async <T>(key: IDBValidKey) => done((await database()).transaction('files').objectStore('files').get(key)) as Promise<T | undefined>;
/** 等到真的寫進去才算數；空間不夠是在這時候才知道。 */
async function change(run: (store: IDBObjectStore) => void) {
  const work = (await database()).transaction('files', 'readwrite');
  run(work.objectStore('files'));
  await new Promise<void>((resolve, reject) => { work.oncomplete = () => resolve(); work.onabort = work.onerror = () => reject(work.error); });
}

async function deviceKey(): Promise<CryptoKey> {
  const known = await read<CryptoKey>('key');
  if (known) return known;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await change(store => store.put(key, 'key'));
  return key;
}
const cipher = (salt: Uint8Array, part: number) => {
  const iv = new Uint8Array(12);
  iv.set(salt);
  new DataView(iv.buffer).setUint32(8, part);
  return { name: 'AES-GCM', iv };
};

/** 抓一段。網路斷斷續續就等一下再試，試完還是不行才放棄。 */
async function fetchPart(url: string, part: number, signal: AbortSignal) {
  for (let tried = 0; ; tried++) {
    try {
      const response = await fetch(url, { signal, cache: 'no-store', headers: { Range: `bytes=${part * PART}-${(part + 1) * PART - 1}` } });
      if (response.status === 206) {
        const size = Number(response.headers.get('Content-Range')?.split('/')[1]);
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength === Math.min(PART, size - part * PART)) return { bytes, size, type: response.headers.get('Content-Type') || 'audio/mpeg' };
      } else if (response.status < 500) throw new RangeError();
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof RangeError) throw new Error('這場錄音目前存不了，請稍後再試');
    }
    if (tried >= RETRY_AFTER.length) throw new Error('網路不穩，沒有存完。請換個網路好一點的地方再按一次');
    await new Promise(resolve => setTimeout(resolve, RETRY_AFTER[tried]));
    signal.throwIfAborted();
  }
}

/** 存一場，回傳大小。中途失敗會把存到一半的清掉。 */
export async function keep(id: string, url: string, signal: AbortSignal, progress: (part: number) => void): Promise<number> {
  const key = await deviceKey();
  const salt = crypto.getRandomValues(new Uint8Array(8));
  let size = 1, type = '';
  try {
    for (let part = 0; part * PART < size; part++) {
      const piece = await fetchPart(url, part, signal);
      ({ size, type } = piece);
      const sealed = await crypto.subtle.encrypt(cipher(salt, part), key, piece.bytes);
      await change(store => store.put(sealed, ['part', id, part]));
      progress(Math.min(1, (part + 1) * PART / size));
    }
    signal.throwIfAborted();
    await change(store => store.put({ size, type, salt } satisfies Saved, ['file', id]));
    return size;
  } catch (error) {
    await discard(id).catch(() => undefined);
    throw error;
  }
}

/**
 * 給播放器的網址。平常由 sw.js 一小段一小段解密，畫面上拿不到完整的檔案；
 * Safari 不一定會把錄音交給 sw.js，還沒有 sw.js 時也一樣，就在記憶體裡解開再播。
 */
export async function source(id: string): Promise<string | null> {
  const file = await read<Saved>(['file', id]);
  if (!file) return null;
  const agent = navigator.userAgent;
  if (navigator.serviceWorker?.controller && !(agent.includes('AppleWebKit') && !agent.includes('Chrome/'))) return `/offline/${encodeURIComponent(id)}`;
  const key = await deviceKey();
  const parts: Blob[] = [];
  for (let part = 0; part * PART < file.size; part++) parts.push(new Blob([await crypto.subtle.decrypt(cipher(file.salt, part), key, (await read<ArrayBuffer>(['part', id, part]))!)]));
  return URL.createObjectURL(new Blob(parts, { type: file.type }));
}

export const discard = (id: string) => change(store => { store.delete(['file', id]); store.delete(IDBKeyRange.bound(['part', id], ['part', id, []])); });
export const discardAll = () => change(store => store.clear());
export const kept = async () => new Set((await done((await database()).transaction('files').objectStore('files').getAllKeys(IDBKeyRange.bound(['file'], ['file', []])))).map(key => (key as string[])[1]));
