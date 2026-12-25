import type { PlayTicket, Track } from '../../shared/types';
import { api, url } from '../core/api';
import { keys, queryClient } from '../core/query';
import { createStore, saved } from '../core/store';
import { useLocalSource } from './engine';
import { memberId, onMemberLeave } from './reports';
import { discard, discardAll, keep, kept, source } from './vault';

/**
 * 離線收聽：會員把聽得到的錄音存在這台裝置，檔案怎麼放見 vault.ts。
 * 換人登入或登出就全部清掉。
 */
const IMAGES = 'echo-images';
const STORAGE = 'echo_offline';
export const canSaveOffline = 'indexedDB' in globalThis;
export type OfflineTrack = { size: number; at: number; track: Track };
type State = { owner: string | null; items: Record<string, OfflineTrack>; /** 下載中的，0 到 1。 */ loading: Record<string, number> };

export const offline = createStore<State>({ ...saved.get<Pick<State, 'owner' | 'items'>>(STORAGE, { owner: null, items: {} }), loading: {} });
const downloads = new Map<string, AbortController>();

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
    const ticket = await api.post<PlayTicket>(url`/api/tracks/${track.id}/save`);
    const size = await keep(track.id, ticket.url, control.signal, part => setLoading(track.id, part)).catch(error => { throw isFull(error) ? new Error('這台裝置的空間不夠，請先移除幾場再存') : error; });
    if (me !== memberId()) return void await discard(track.id);
    setItems({ ...offline.get().items, [track.id]: { size, at: Date.now(), track } }, me);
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
  for (const id of ids) { delete items[id]; await discard(id); }
  setItems(items);
}

async function clearOffline() {
  downloads.forEach(control => control.abort());
  setItems({}, null);
  await discardAll();
}

/** 打開網站時對一次：瀏覽器清掉的、已經不能聽的都拿掉；不是這位會員存的就全部清掉。 */
async function tidy(tracks: Track[]) {
  const { items, owner } = offline.get();
  if (!owner || !queryClient.getQueryData(keys.session)) return;
  if (owner !== memberId()) return clearOffline();
  const files = await kept();
  const gone = Object.keys(items).filter(id => !files.has(id) || tracks.some(track => track.id === id && track.access !== 'play'));
  if (gone.length) await removeOffline(...gone);
}

if (canSaveOffline) {
  useLocalSource(async track => {
    const { items, owner } = offline.get();
    return items[track.id] && owner === memberId() ? source(track.id) : null;
  }, all => {
    const { items, owner } = offline.get(), now = new Map(all.map(track => [track.id, track]));
    return owner === memberId() ? Object.values(items).map(({ track }) => now.get(track.id) || track) : [];
  });
  onMemberLeave(() => void clearOffline().catch(() => undefined));
  queryClient.getQueryCache().subscribe(({ type, query }) => {
    if (type === 'updated' && query.queryKey[0] === keys.tracks[0] && query.state.data) void tidy(query.state.data as Track[]).catch(() => undefined);
  });
}
