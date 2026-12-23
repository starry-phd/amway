// YouTube resumable upload 的建立邏輯，由瀏覽器上傳（index.ts）與繁星捕手的內部呼叫（youtubeRpc.ts）共用。
// 不匯入任何 Worker 模組，方便直接以 node --test 測試。
export type UploadSession = { ok: true; uploadUrl: string } | { ok: false; status: number; error: string };

export function buildUploadRequest(b: any) {
  const scheduled = String(b.publishAt || '').trim();
  const privacy = scheduled ? 'private' : String(b.privacy || 'private');
  const body: any = {
    snippet: { title: b.title, description: b.description, tags: b.tags || [], categoryId: String(b.youtubeCategory || '22'), defaultLanguage: b.language || 'zh-TW' },
    status: {
      privacyStatus: privacy,
      selfDeclaredMadeForKids: !!b.madeForKids,
      containsSyntheticMedia: !!b.containsSyntheticMedia,
      license: b.license === 'creativeCommon' ? 'creativeCommon' : 'youtube',
      embeddable: b.embeddable !== false,
      publicStatsViewable: b.publicStatsViewable !== false,
    },
  };
  if (scheduled) body.status.publishAt = scheduled;
  const recordingDate = String(b.recordingDate || '').trim();
  if (recordingDate) body.recordingDetails = { recordingDate: recordingDate.includes('T') ? recordingDate : `${recordingDate}T00:00:00Z` };
  const query = new URLSearchParams({
    uploadType: 'resumable',
    part: recordingDate ? 'snippet,status,recordingDetails' : 'snippet,status',
    notifySubscribers: b.notifySubscribers === false ? 'false' : 'true',
  });
  return { body, query };
}

export async function startUploadSession(accessToken: string, b: any, origin?: string, fetcher: typeof fetch = fetch): Promise<UploadSession> {
  const { body, query } = buildUploadRequest(b);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'content-type': 'application/json; charset=UTF-8',
    'X-Upload-Content-Length': String(b.fileSize),
    'X-Upload-Content-Type': String(b.mimeType || 'video/mp4'),
  };
  // 只有瀏覽器直傳才需要 Origin，讓 YouTube 對上傳網址開放 CORS。
  if (origin) headers.Origin = origin;
  const r = await fetcher(`https://www.googleapis.com/upload/youtube/v3/videos?${query}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!r.ok) return { ok: false, status: r.status, error: `YouTube 建立上傳工作階段失敗：${(await r.text()).slice(0, 300)}` };
  const uploadUrl = r.headers.get('location');
  if (!uploadUrl) return { ok: false, status: 502, error: 'YouTube 沒有回傳 resumable upload URL' };
  return { ok: true, uploadUrl };
}

export type Playlist = { id: string; title: string; privacy: string };

/** 讀出頻道的所有播放清單；YouTube 每頁最多 50 個，最多讀 10 頁。 */
export async function listPlaylists(accessToken: string, fetcher: typeof fetch = fetch): Promise<Playlist[]> {
  const playlists: Playlist[] = [];
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const query = new URLSearchParams({ part: 'snippet,status', mine: 'true', maxResults: '50', ...(pageToken && { pageToken }) });
    const r = await fetcher(`https://www.googleapis.com/youtube/v3/playlists?${query}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!r.ok) throw new Error(`YouTube 播放清單讀取失敗：${r.status} ${(await r.text()).slice(0, 300)}`);
    const data: any = await r.json();
    for (const item of data.items || []) {
      playlists.push({ id: String(item.id), title: String(item.snippet?.title || item.id), privacy: String(item.status?.privacyStatus || '') });
    }
    pageToken = String(data.nextPageToken || '');
    if (!pageToken) break;
  }
  return playlists;
}

export async function insertPlaylist(accessToken: string, title: string, privacy: string, fetcher: typeof fetch = fetch) {
  const r = await fetcher('https://www.googleapis.com/youtube/v3/playlists?part=snippet,status', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ snippet: { title }, status: { privacyStatus: privacy } }),
  });
  if (!r.ok) return { ok: false as const, status: r.status, error: (await r.text()).slice(0, 300) };
  const item: any = await r.json();
  return { ok: true as const, playlist: { id: String(item.id), title: String(item.snippet?.title || title), privacy } as Playlist };
}

export async function setThumbnail(accessToken: string, videoId: string, image: ArrayBuffer, mimeType: string, fetcher: typeof fetch = fetch) {
  const query = new URLSearchParams({ videoId, uploadType: 'media' });
  const r = await fetcher(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?${query}`, {
    method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'content-type': mimeType }, body: image,
  });
  return r.ok ? { ok: true as const } : { ok: false as const, status: r.status, error: (await r.text()).slice(0, 300) };
}

/** first 為 true 時放到清單最前面；清單設定成自動排序時不能指定位置，改放到最後。 */
export async function insertPlaylistItem(accessToken: string, playlistId: string, videoId: string, first = false, fetcher: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const r = await fetcher('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId }, ...(first && { position: 0 }) } }),
  });
  if (r.ok) return { ok: true };
  const error = (await r.text()).slice(0, 500);
  if (first && r.status === 400 && /manualSortRequired|position/i.test(error)) return insertPlaylistItem(accessToken, playlistId, videoId, false, fetcher);
  return { ok: false, status: r.status, error };
}

export async function inPlaylist(accessToken: string, playlistId: string, videoId: string, fetcher: typeof fetch = fetch) {
  const query = new URLSearchParams({ part: 'id', playlistId, videoId, maxResults: '1' });
  const r = await fetcher(`https://www.googleapis.com/youtube/v3/playlistItems?${query}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!r.ok) return false;
  return ((await r.json() as any).items || []).length > 0;
}

/** 頻道自己上傳過的影片（包含不公開與私人），新的在前，一次 50 支。 */
export async function listUploads(accessToken: string, channelId: string, pageToken = '', fetcher: typeof fetch = fetch) {
  const query = new URLSearchParams({ part: 'snippet', playlistId: channelId.replace(/^UC/, 'UU'), maxResults: '50', ...(pageToken && { pageToken }) });
  const r = await fetcher(`https://www.googleapis.com/youtube/v3/playlistItems?${query}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (r.status === 404) return { items: [], next: '' }; // 還沒上傳過任何影片
  if (!r.ok) throw new Error(`YouTube 影片清單讀取失敗：${r.status} ${(await r.text()).slice(0, 300)}`);
  const data: any = await r.json();
  return {
    items: (data.items || []).map((item: any) => ({ id: String(item.snippet?.resourceId?.videoId || ''), title: String(item.snippet?.title || ''), description: String(item.snippet?.description || '') })),
    next: String(data.nextPageToken || ''),
  };
}
