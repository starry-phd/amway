// 乾淨世界的播放清單。規格：https://www.ganjingworld.com/developers/docs/api 。
// 不匯入任何 Worker 模組，方便直接以 node --test 測試。
const API = 'https://api.ganjingworld.com/v1/playlist';
const OK = 201000;
const PAGES = 10; // 一個頻道最多 1000 份清單，每頁 100 份

export type Playlist = { title: string; privacy: string };

/** 應用程式或授權沒有 playlist.read／playlist.write。 */
export class MissingScope extends Error {}

async function call(access: string, path: string, body: unknown, fetcher: typeof fetch) {
  const response = await fetcher(`${API}/${path}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: access, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data: any = await response.json().catch(() => ({}));
  if (response.status === 403) throw new MissingScope(String(data.message || 'Insufficient Scope'));
  // 播放清單的錯誤也會回 HTTP 200，要看 result_code。
  if (!response.ok || data.result?.result_code !== OK) throw new Error(String(data.result?.message || data.message || `HTTP ${response.status}`));
  return data.data;
}

/** 只有明確被拒絕才算沒有權限；一時連不上不影響判斷。 */
export async function canUsePlaylists(access: string, channelId: string, fetcher: typeof fetch = fetch) {
  try {
    await call(access, `list?${new URLSearchParams({ owner_id: channelId, type: 'Created', visibility: 'all', page_size: '1' })}`, null, fetcher);
  } catch (error) {
    if (error instanceof MissingScope) return false;
    console.error('Gan Jing World playlists unavailable', error);
  }
  return true;
}

/** 把影片放進同名的播放清單，沒有就先建立一份。channelId 是頻道編號（pid），不是帳號編號。 */
export async function addToPlaylist(access: string, channelId: string, contentId: string, playlist: Playlist, fetcher: typeof fetch = fetch) {
  const name = Array.from(playlist.title).slice(0, 100).join('').trim();
  let id = '';
  let next = '';
  for (let page = 0; page < PAGES && !id; page++) {
    const query = new URLSearchParams({ owner_id: channelId, type: 'Created', visibility: 'all', page_size: '100', ...(next && { start_key: next }) });
    const data = await call(access, `list?${query}`, null, fetcher);
    id = String((data?.list || []).find((item: any) => String(item.name).trim() === name)?.id || '');
    next = String(data?.start_key || '');
    if (!next) break;
  }
  const created = !id;
  if (created) id = String((await call(access, 'create', { owner_id: channelId, type: 'Created', name, visibility: playlist.privacy }, fetcher))?.id || '');
  if (!id) throw new Error('no playlist id');
  await call(access, 'assign', { content_id: contentId, list: [{ id, added: true }] }, fetcher);
  return { id, created };
}
