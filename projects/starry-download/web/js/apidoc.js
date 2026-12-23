/** 給另一個 App 的串接說明。設定頁顯示與複製的都是這一份。 */
export const KEY_NAME = 'CATCHER_API_KEY';
export const KEY_PLACEHOLDER = '在這裡填入你的API金鑰';

export function example(origin, key) {
  return `const API = '${origin}';
const KEY = '${key}'; // 請放在伺服器端，不要寫進公開的網頁

async function call(path, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(API + path, {
    method,
    headers: {Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json'},
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

// 建立下載工作並等到完成，回傳工作（job.id 用來取檔或上傳）
async function runJob(request) {
  let job = await call('/api/jobs', request);
  while (!['finished', 'error', 'cancelled'].includes(job.status)) {
    await new Promise(resolve => setTimeout(resolve, 1500));
    job = await call('/api/jobs/' + job.id);
  }
  if (job.status !== 'finished') throw new Error(job.error || '已取消');
  return job;
}

// 一鍵：貼上連結 → 下載 → 連同封面上傳到 YouTube
async function linkToYouTube(url, options = {}) {
  const info = await call('/api/info', {url});
  const video = await runJob({url, kind: 'video'});
  const cover = await runJob({url, kind: 'youtube-cover'}).catch(() => null);
  const response = await fetch(API + '/api/youtube', {
    method: 'POST',
    headers: {Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      jobId: video.id, coverJobId: cover ? cover.id : '',
      title: info.youtube.title,
      description: [info.youtube.caption, info.youtube.notes].filter(Boolean).join('\\n\\n'),
      tags: info.youtube.tags, recordingDate: info.youtube.recording_date,
      privacy: 'private', ...options,
    }),
  });
  if (!response.ok) throw new Error((await response.json()).error);
  // 回應是逐行 JSON，最後一行是結果
  const last = JSON.parse((await response.text()).trim().split('\\n').at(-1));
  if (last.type !== 'done') throw new Error(last.error);
  return last; // {videoId, privacy, publishAt, playlist, cover}
}`;
}

export function guide(origin, key) {
  return `# 繁星捕手 API 串接說明

網址：${origin}
驗證：每個請求都帶標頭 Authorization: Bearer ${key}
格式：請求與回應都是 JSON（Content-Type: application/json）。失敗時回傳 {"error": "原因"}，狀態碼 4xx／5xx。
權限：這把金鑰等於頻道擁有者本人，可以使用全部功能，沒有每分鐘次數限制。瀏覽器跨網域呼叫（CORS）已開放。
排隊：同時處理 2 個下載工作，最多 8 個排隊；額滿回 429，請稍後重試。單一檔案上限 512 MB。

## 金鑰放哪裡
放在伺服器端的秘密變數 ${KEY_NAME}，不要寫進程式碼，也不要傳到瀏覽器。
Cloudflare Workers 用 env.${KEY_NAME} 讀取；Node.js 用 process.env.${KEY_NAME}。

## 解析與下載
POST /api/info            {"url", "original"} → {title, caption, channel, platform, thumbnail, published_at, fields, youtube, media, duration, qualities, subtitles, has_playlist}
    published_at：原發布時間（台灣時間，ISO 8601；部分平台只有日期 YYYY-MM-DD，沒有提供時是 null）
    fields：微信視頻號的全部欄位 [{key, label, value, youtube, basic}]，youtube 是建議放進 YouTube 的哪個欄位
    original：true 時，視頻號分享連結會透過 TikHub 改抓微信 App 的原始畫質（每支 US$0.01，要先在設定頁連接）。
        回應多一個 source，下載時把它當成 /api/jobs 的 url；它會過期，請不要儲存。拿不到時照常回傳網頁版，並附上 original_error
    resolution：微信實際提供的最高畫質，例如「1024×576・H.264・621 kbps・53.9 MB」；其他平台是 null 或沒有這一欄
    youtube：已經對應好的上傳內容 {title, caption, notes, technical, tags, recording_date}，說明由 caption＋notes 組成；technical 是技術資料，需要時再加
GET  /api/details         → {videos: [{url, title, publishedAt, fields, createdAt, updatedAt}]}（解析過的視頻號會自動儲存全部欄位）
POST /api/playlist        {"url"} → {title, entries: [{url, title}]}（YouTube 播放清單網址）
POST /api/jobs            {"url", "kind", "quality", "subtitle", "start", "end", "wait_minutes"} → 工作
    kind：video 影片｜audio MP3｜image 照片｜subtitle 字幕｜trim 裁切｜cover 封面原圖｜youtube-cover 符合 YouTube 規定的封面｜preview 預覽
    quality：best 或 qualities 裡的 value；subtitle：字幕語言代碼；start、end：裁切秒數
    wait_minutes：0～30，平台暫時擋住時願意等多久；期間會自動重試，狀態維持 queued，不必重送
    不需要先呼叫 /api/info，只要聲音就直接送 kind: audio
GET  /api/jobs/{id}       → {id, status, progress, message, error, code, reason, retry_after, tries, filename, total}
    status：queued｜downloading｜processing｜finished｜error｜cancelled。請每 1～2 秒查一次；4 分鐘沒有查詢會自動取消。
GET  /api/jobs/{id}/file  → 檔案內容（完成後保留 15 分鐘，支援 Range）
POST /api/jobs/{id}/cancel

## 微信視頻號的更高畫質
視頻號分享連結只拿得到微信網頁版的畫質（常見 1024×576 或 1280×720）。電腦版微信搭配 res-downloader 攔到的資料可以取得 App 裡的版本：
把「复制数据」得到的內容先 decodeURIComponent 再 JSON.parse，組成下面這個網址，當成 url 傳給 /api/info 和 /api/jobs：
    {Url}#key={DecodeKey}&title={Description}&cover={CoverUrl}&formats={OtherData.wx_file_formats，把 # 換成逗號}
    title 與 cover 要先 encodeURIComponent。這種網址有時效，取得後請馬上使用，不要儲存。

## 被平台擋住時（code: BLOCKED）
YouTube 會不定時擋住雲端主機，和速度或同時幾支無關，而且只影響「從 YouTube 下載」，微信等其他平台照常。
1. 建立工作時帶 wait_minutes: 15，讓繁星捕手自己隔一段時間再試。這會提高成功率，但不保證成功，有些影片等了仍會被擋。
2. 還是失敗時，只把那一支排到後面，等 retry_after 秒（0 就等 10 分鐘）再試；不要暫停整個服務，也不要連續重送。
3. 影片如果是從微信視頻號來的，直接用原本的視頻號連結取聲音，最穩定。

## YouTube
GET  /api/youtube            → {connected, channelName, playlists: [{id, title, privacy}], pins: [播放清單 id]}
POST /api/youtube/pins       {"add": [id], "remove": [id]} → {pins}，釘選的播放清單，所有裝置同步
POST /api/youtube/playlists  {"title", "privacy"} → {id, title, privacy}
POST /api/youtube            {"jobId", "coverJobId", "title", "description", "tags", "privacy", "playlistId", "publishAt", "recordingDate"}
    jobId：已完成的 video 或 trim 工作；coverJobId：已完成的 youtube-cover 工作（選填）
    privacy：private｜unlisted｜public；publishAt：ISO 8601 時間，填了就是預約公開；recordingDate：YYYY-MM-DD
    回應是逐行 JSON：{"type":"progress","sent","total"} … 最後一行 {"type":"done","videoId","privacy","publishAt","playlist","cover"} 或 {"type":"error","error"}
    中斷時不要自動重傳，先確認影片是否已經出現，以免重複。

## 乾淨世界、Odysee、Facebook 粉專
GET  /api/platforms          → {gjw, odysee, facebook}，每個都是 {connected, name}。要連接請用網站的設定頁
POST /api/publish/{gjw｜odysee｜facebook}   {"jobId", "coverJobId", "title", "description", "tags", "privacy", "playlist"}
    playlist（選填）：{"title", "privacy"}，用名稱對應，沒有同名清單會自動建立。Odysee 只有 public 的影片能加入；Facebook 改在貼文最後加上標籤（#清單名稱）
    jobId、coverJobId、privacy 與 /api/youtube 相同，同一個 jobId 可以同時傳到多個平台
    unlisted：乾淨世界與 Odysee 是有連結才看得到，Facebook 存成草稿；private：乾淨世界與 Facebook 存成草稿，Odysee 是私人。不支援 publishAt
    乾淨世界一定要有 coverJobId。Facebook 只能傳到粉絲專頁（官方已關閉社團的發文接口）
    回應是逐行 JSON：progress 同上，{"type":"stage","message"} 是處理中，最後一行 {"type":"done","platform","url","privacy","note","playlist","playlistNote"} 或 {"type":"error","error"}
    其中一個平台失敗不影響其他平台，只需要重送失敗的那一個

## 微信自動同步
每 5 分鐘在背景處理一批：讀取視頻號帳號的合集與影片，傳到選好的平台並放進播放清單。讀取清單需要 TikHub 金鑰（付費，只能在設定頁貼上）。
GET    /api/sync             → {connected, sources: [{id, name, status, settings, count, lists, recent, pauses, error, reading}]}
POST   /api/sync             {"channelId": "sph…", "prefix", "privacy", "targets", "perDay", "order"} 加入帳號，先讀清單，等 start 才上傳
POST   /api/sync/{id}        {"action": start｜pause｜check｜retry} 或 {"settings": {prefix, privacy, targets, perDay（1～80）, order: new｜old, loose, hours}}
    targets：youtube、gjw、odysee、facebook；loose：沒有合集的影片也要同步；hours：幾小時檢查一次新影片
POST   /api/sync/{id}/lists  {"changes": [{"id", "enabled", "title"}]}，已經建立的播放清單不能改 title
DELETE /api/sync/{id}        只移除同步設定，已上傳的影片保留
GET    /api/sync/key         → {connected, balance}，TikHub 儲值餘額（美元，不含不能查視頻號的試用額度）

## 紀錄、收藏與回報
GET    /api/library          → {history, more, favorites, reports}，下載與上傳紀錄每次 100 筆；more 為 true 時用 ?before=最後一筆的 createdAt 取下一頁
POST   /api/reports          {"url", "note"} 回報無法下載的連結
GET    /api/reports          → 所有回報

## 範例（JavaScript，Node.js 18 以上）
${example(origin, key)}

// 使用方式
// await linkToYouTube('https://weixin.qq.com/sph/你的影片', {privacy: 'unlisted', playlistId: ''});
`;
}

export function curl(origin, key) {
  return `curl -X POST ${origin}/api/info \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://weixin.qq.com/sph/你的影片"}'`;
}
