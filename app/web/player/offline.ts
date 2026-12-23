import type { PlayTicket, Track } from '../../shared/types';
import { api, url } from '../core/api';
import { keys, queryClient } from '../core/query';
import { createStore, saved } from '../core/store';
import { useLocalSource } from './engine';
import { memberId, onMemberLeave } from './reports';

/**
 * 離線收聽：會員把聽得到的錄音整個存在這台裝置。
 * 播放網址會過期、會改變，所以用錄音代碼當鑰匙；換人登入或登出就全部清掉。
 * 這兩個名稱 public/sw.js 也認得，不會被當成舊版快取刪掉。
 */
const AUDIO = 'echo-audio';
const IMAGES = 'echo-images';
const STORAGE = 'echo_offline';
export const canSaveOffline = 'caches' in globalThis;
export type OfflineTrack = { size: number; at: number; track: Track };
type State = { owner: string | null; items: Record<string, OfflineTrack>; /** 下載中的，0 到 1。 */ loading: Record<string, number> };

export const offline = createStore<State>({ ...saved.get<Pick<State, 'owner' | 'items'>>(STORAGE, { owner: null, items: {} }), loading: {} });
const downloads = new Map<string, AbortController>();
const fileKey = (id: string) => `/offline/${encodeURIComponent(id)}`;

function setItems(items: State['items'], owner = offline.get().owner) {
  offline.set({ items, owner });
  saved.set(STORAGE, { owner, items });
}
const setLoading = (id: string, progress?: number) => offline.set(({ loading: { [id]: _old, ...rest } }) => ({ loading: progress === undefined ? rest : { ...rest, [id]: progress } }));
const isFull = (error: unknown) => (error as Error)?.name === 'QuotaExceededError';

export async function saveOffline(track: Track): Promise<void> {
  if (downloads.has(track.id)) return;
  const me = memberId();
  const control = new AbortController();
  downloads.set(track.id, control);
  setLoading(track.id, 0);
  try {
    void navigator.storage?.persist?.(); // 請瀏覽器空間不足時不要先清掉這裡
    const ticket = await api.post<PlayTicket>(url`/api/tracks/${track.id}/play`);
    const response = await fetch(ticket.url, { signal: control.signal, cache: 'no-store' }).catch(error => { throw control.signal.aborted ? error : new Error('下載中斷了，請確認網路後再試'); });
    if (!response.ok || !response.body) throw new Error('這場錄音目前下載不了，請稍後再試');
    const size = Number(response.headers.get('Content-Length')) || 0;
    const reader = response.body.getReader();
    let received = 0, shown = 0;
    // 一邊下載一邊寫進手機，不把整個檔案放在記憶體裡，長錄音也不會讓網頁當掉
    const counted = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) return controller.close();
        received += value.byteLength;
        if (size && received / size - shown > 0.01) setLoading(track.id, shown = received / size);
        controller.enqueue(value);
      },
      cancel: reason => reader.cancel(reason)
    });
    const cache = await caches.open(AUDIO);
    try {
      await cache.put(fileKey(track.id), new Response(counted, { headers: { 'Content-Type': response.headers.get('Content-Type') || 'audio/mpeg' } }));
      if (size && received !== size) throw new Error('下載中斷了，請確認網路後再試');
    } catch (error) {
      await cache.delete(fileKey(track.id));
      throw isFull(error) ? new Error('這台裝置的空間不夠，請先移除幾場再存') : error;
    }
    if (me !== memberId()) { await cache.delete(fileKey(track.id)); return; }
    setItems({ ...offline.get().items, [track.id]: { size: received, at: Date.now(), track } }, me);
    void caches.open(IMAGES).then(images => images.addAll([track.cover, track.thumb].filter(src => src.startsWith('/')))).catch(() => undefined);
    // 先讓伺服器知道有這場，之後在沒有網路的地方聽，補送的進度才算數
    if (!track.listen) void api.post(url`/api/tracks/${track.id}/listen`, { position: 0, duration: track.duration, rate: 1, playing: false }).catch(() => undefined);
  } catch (error) {
    if ((error as Error).name !== 'AbortError') throw error;
  } finally {
    downloads.delete(track.id);
    setLoading(track.id);
  }
}

export const cancelOffline = (id: string) => downloads.get(id)?.abort();

export async function removeOffline(...ids: string[]) {
  const items = { ...offline.get().items };
  const cache = await caches.open(AUDIO);
  for (const id of ids) { delete items[id]; await cache.delete(fileKey(id)); }
  setItems(items);
}

async function clearOffline() {
  downloads.forEach(control => control.abort());
  setItems({}, null);
  await caches.delete(AUDIO);
}

/** 打開網站時對一次：瀏覽器清掉的、已經不能聽的都拿掉；不是這位會員存的就全部清掉。 */
async function tidy(tracks: Track[]) {
  const { items, owner } = offline.get();
  if (!owner || !queryClient.getQueryData(keys.session)) return;
  if (owner !== memberId()) return clearOffline();
  const cache = await caches.open(AUDIO);
  const kept = new Set((await cache.keys()).map(request => new URL(request.url).pathname));
  const gone = Object.keys(items).filter(id => !kept.has(fileKey(id)) || tracks.some(track => track.id === id && track.access !== 'play'));
  if (gone.length) await removeOffline(...gone);
}

if (canSaveOffline) {
  useLocalSource(async track => {
    const { items, owner } = offline.get();
    if (!items[track.id] || owner !== memberId()) return null;
    const file = await (await caches.open(AUDIO)).match(fileKey(track.id));
    return file ? URL.createObjectURL(await file.blob()) : null;
  });
  onMemberLeave(() => void clearOffline().catch(() => undefined));
  queryClient.getQueryCache().subscribe(({ type, query }) => {
    if (type === 'updated' && query.queryKey[0] === keys.tracks[0] && query.state.data) void tidy(query.state.data as Track[]).catch(() => undefined);
  });
}
