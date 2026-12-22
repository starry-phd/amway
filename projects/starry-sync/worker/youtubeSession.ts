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
