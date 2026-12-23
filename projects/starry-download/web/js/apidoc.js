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

// 上傳到一個平台。回應是逐行 JSON，最後一行是結果
async function upload(platform, body) {
  const response = await fetch(API + (platform === 'youtube' ? '/api/youtube' : '/api/publish/' + platform), {
    method: 'POST',
    headers: {Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error((await response.json()).error);
  const last = JSON.parse((await response.text()).trim().split('\\n').at(-1));
  if (last.type !== 'done') throw new Error(last.error);
  return last;
}

// 一鍵：貼上連結 → 用最高畫質下載 → 連同封面同時上傳到選好的平台
// playlist 是播放清單名稱，沒有就自動建立；不需要就留空
async function linkToPlatforms(url, {platforms = ['youtube', 'gjw', 'odysee', 'gdrive'], privacy = 'unlisted', playlist = '', title} = {}) {
  const info = await call('/api/info', {url, original: true});
  const media = info.source || url;
  const video = await runJob({url: media, kind: 'video'});
  const cover = await runJob({url: media, kind: 'youtube-cover'}).catch(() => null);
  const draft = info.youtube;
  let playlistId = '';
  if (playlist && platforms.includes('youtube')) {
    const {playlists} = await call('/api/youtube');
    const found = playlists.find(item => item.title === playlist) || await call('/api/youtube/playlists', {title: playlist, privacy});
    playlistId = found.id;
  }
  const body = {
    jobId: video.id, coverJobId: cover ? cover.id : '', title: title || draft.title,
    description: [draft.caption, draft.notes].filter(Boolean).join('\\n\\n'), tags: draft.tags, recordingDate: draft.recording_date, privacy,
  };
  const results = await Promise.allSettled(platforms.map(platform =>
    upload(platform, platform === 'youtube' ? {...body, playlistId} : {...body, ...(playlist && {playlist: {title: playlist, privacy}})})));
  // {youtube: {ok: true, videoId, …}, gjw: {ok: false, error: '原因'}, …}
  return Object.fromEntries(platforms.map((platform, index) => [platform,
    results[index].status === 'fulfilled' ? {ok: true, ...results[index].value} : {ok: false, error: results[index].reason.message}]));
}

// 取得某個同步帳號已經上傳的全部影片（含各平台網址），用來顯示在自己的 App
async function syncedVideos(sourceId, list = '') {
  const videos = [];
  for (let page = 1, more = true; more; page++) {
    const data = await call('/api/sync/' + sourceId + '/videos?status=done&page=' + page + '&list=' + encodeURIComponent(list));
    videos.push(...data.videos);
    more = data.more;
  }
  return videos;
}`;
}

export function guide(origin, key) {
  return `# 繁星捕手 API 串接說明

網址：${origin}
最新版說明：${origin}/api/docs（不需要金鑰，功能有更新時這裡會同步更新）
更新日期：2026-12-23
最近更新：
- /api/sync 的每個帳號多了 platforms（各平台的進度）、running、now（現在在做什麼）、resumeAt、backup；settings 多了 backup；action 多了 resume（馬上再試，不收費）
- 同步的影片會先備份到 Google 雲端硬碟，之後補傳到其他平台都從備份讀，不再向 TikHub 付費；/api/sync/usage 的 kind 沒有 links 了
- GET /api/sync/{id}/videos 可以搜尋標題（q）、依狀況篩選（state），回應多了 state、platforms 與 counts
- /api/sync 的每個帳號多了 privacy：「全部改成私人」的進度。這個功能只能由本人在網站上操作，金鑰只能看進度
- 新平台 gdrive：把影片存進擁有者的 Google 雲端硬碟。POST /api/publish/gdrive，/api/platforms 多了 gdrive，自動同步的 targets 也能選
- 可以傳到另一個 YouTube 頻道：GET /api/youtube/channels 列出頻道，上傳與播放清單的 API 加上 channelId；自動同步用 settings.youtubeChannel
- 已移除 Facebook：/api/platforms 沒有 facebook，/api/publish/facebook 已關閉。程式裡的平台清單請拿掉 facebook
- POST /api/sync 加入帳號時就能用 targets 選平台，預設 youtube、gjw、odysee、gdrive（不公開）。要傳到 Odysee 必須指定 odyseeChannel
- 新增 GET /api/platforms/odysee（頻道清單）；/api/publish/odysee 可以用 channelId 指定頻道
- 新增 GET /api/platforms/gjw：查乾淨世界的應用程式有沒有通過審核
- /api/platforms 的 gjw 多了 playlists：false 表示乾淨世界還沒開通播放清單權限
- 新增 GET /api/sync/usage（TikHub 花費明細）
- 影片標題改用創作者在微信填的標題（youtube.title），沒有填才從說明判斷；GET /api/sync/{id}/videos 可加 raw=1 讀取微信的完整資料
- 新增 GET /api/sync/{id}/videos（每支影片在各平台的網址）與 skipSeconds（略過短影片）
驗證：每個請求都帶標頭 Authorization: Bearer ${key}
格式：請求與回應都是 JSON（Content-Type: application/json）。失敗時回傳 {"error": "原因"}，狀態碼 4xx／5xx。
權限：這把金鑰等於頻道擁有者本人，可以使用全部功能，沒有每分鐘次數限制。瀏覽器跨網域呼叫（CORS）已開放。
    只有「更換帳號憑證」和「全部改成私人」要在網站的設定頁操作：連接或中斷上傳平台、更換 TikHub 金鑰、建立或撤銷 API 金鑰。連接好之後，API 就能直接使用。
測試金鑰：GET /api/session → {member: {name, avatar, isOwner}}，isOwner 是 true 就代表可以使用全部功能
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
        original_charged：這次有沒有向 TikHub 付費查詢。同一支影片重複解析會用之前的結果，不再收費。微信讓網址失效後也不會自動再付費：回傳網頁版，並附上 original_expired: true；要再付一次才帶 original: "again"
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
GET  /api/youtube            → {connected, channelName, playlists: [{id, title, privacy}], pins: [播放清單 id]}，加上 ?channelId= 讀取另一個頻道
GET  /api/youtube/channels   → {channels: [{id, name, connected}], default}，id 是空字串的是主要頻道；default 是擁有者選的預設頻道。上傳時沒有帶 channelId 就用主要頻道，主要頻道中斷後用清單的第一個。加入、中斷頻道與更換預設請用網站的設定頁
POST /api/youtube/pins       {"add": [id], "remove": [id]} → {pins}，釘選的播放清單，所有裝置同步
POST /api/youtube/playlists  {"title", "privacy", "channelId"} → {id, title, privacy}
POST /api/youtube            {"jobId", "coverJobId", "title", "description", "tags", "privacy", "playlistId", "publishAt", "recordingDate", "channelId"}
    jobId：已完成的 video 或 trim 工作；coverJobId：已完成的 youtube-cover 工作（選填）
    privacy：private｜unlisted｜public；publishAt：ISO 8601 時間，填了就是預約公開；recordingDate：YYYY-MM-DD
    channelId（選填）：要傳到哪個 YouTube 頻道，省略就是主要頻道（不是 default）；playlistId 要屬於同一個頻道
    回應是逐行 JSON：{"type":"progress","sent","total"} … 最後一行 {"type":"done","videoId","privacy","publishAt","playlist","cover"} 或 {"type":"error","error"}
    中斷時不要自動重傳，先確認影片是否已經出現，以免重複。

## 乾淨世界、Odysee、Google 雲端硬碟
GET  /api/platforms          → {gjw, odysee, gdrive}，每個都是 {connected, name}。要連接請用網站的設定頁
    gjw 另有 playlists，false 表示沒有播放清單權限；gdrive 另有 free、total（剩餘與全部空間，bytes；null 是沒有上限）
GET  /api/platforms/gjw      → {appId, approved}，approved 是 false 表示乾淨世界還沒核准應用程式，要等通過審核才能連接；null 是暫時問不到
GET  /api/platforms/odysee   → {channel, channels: [{id, name}]}，channel 是一鍵上傳預設使用的頻道
POST /api/publish/{gjw｜odysee｜gdrive}   {"jobId", "coverJobId", "title", "description", "tags", "privacy", "playlist"}
    playlist（選填）：{"title", "privacy"}，用名稱對應，沒有同名清單會自動建立。Odysee 只有 public 的影片能加入
    jobId、coverJobId、privacy 與 /api/youtube 相同，同一個 jobId 可以同時傳到多個平台
    unlisted：有連結才看得到；private：乾淨世界存成草稿，Odysee 是私人。不支援 publishAt
    乾淨世界一定要有 coverJobId。Odysee 可以多帶 channelId 指定頻道，省略就用預設的
    gdrive：不管 privacy 是什麼，都只有擁有者本人看得到。playlist 會變成同名的資料夾，檔名是「日期 標題」；可以多帶 folder（最上層的資料夾名稱，預設「繁星捕手」）
        與 key（影片在你那邊的編號，英數字；硬碟裡已經有同一個 key 就不重複上傳）。空間不夠時回傳 error
    回應是逐行 JSON：progress 同上，{"type":"stage","message"} 是處理中，最後一行 {"type":"done","platform","url","privacy","note","playlist","playlistNote"} 或 {"type":"error","error"}
    其中一個平台失敗不影響其他平台，只需要重送失敗的那一個

## 微信自動同步
每 5 分鐘在背景處理一批：讀取視頻號帳號的合集與影片，傳到選好的平台並放進播放清單。讀取清單需要 TikHub 金鑰（付費，在設定頁貼上）。
GET    /api/sync             → {connected, sources: [{id, name, status, settings, count, platforms, running, now, resumeAt, folder, backup, lists, recent, news, pauses, error, reading, bytes, privacy}]}
POST   /api/sync             {"channelId": "sph…", "prefix", "privacy", "targets", "youtubeChannel", "odyseeChannel", "lists", "perDay", "batches", "order", "loose", "hours", "skipSeconds", "backup", "driveFolder", "driveLists"} 加入帳號，先讀清單，等 start 才上傳。除了 channelId 都可以省略
    channelId：這個帳號任何一支影片的分享連結（https://weixin.qq.com/sph/…，建議），或 sph 開頭的影音號 ID（有些帳號會查不到）
GET    /api/sync/{id}        → 單一帳號，格式和上面的 sources 相同
POST   /api/sync/{id}        {"action": start｜pause｜check｜resume｜retry} 或 {"settings": {prefix, privacy, targets, youtubeChannel, odyseeChannel, lists, perDay（1～80，0 是不限）, batches, order: new｜old, loose, hours（1～48）, skipSeconds（0～3600）, backup, driveFolder, driveLists}}
    check 會馬上檢查有沒有新影片（約 US$0.02）；resume 是出錯停下來時馬上再試，retry 是重試失敗的影片，都不收費
    backup：趁微信的下載網址還有效，先把全部影片（不管 skipSeconds）存到 Google 雲端硬碟，不算在 perDay 裡，預設 true。沒有備份、網址也過期的影片會標成失敗，不會自動付費重查
    batches：先處理哪些影片，依順序一批一批做：[{list: 合集 id（見 lists，空字串是全部）, seconds: 至少幾秒（0 是不限）}, …]，都不符合的最後做；例如 [{"seconds": 180}, {"seconds": 60}]。只影響順序，隨時可以改，不會重新讀清單、重複下載或收費。GET 回應的 batches 是每批的 {total, done, saved}，最後一個是剩下的
    driveFolder：影片在 Google 雲端硬碟固定存放的資料夾名稱，空字串是跟 prefix 一樣；之後再改會直接幫原本的資料夾改名。driveLists：資料夾裡再依播放清單分子資料夾，預設 false
    targets：youtube、gjw、odysee、gdrive，預設都選；youtubeChannel：YouTube 頻道 id（見 GET /api/youtube/channels），空字串是主要頻道；odyseeChannel：Odysee 頻道 id（見 GET /api/platforms/odysee），沒有指定時先不傳 Odysee，指定後自動補傳；lists：合集變成播放清單，false 就不讀合集、只同步影片（查詢費較省），預設 true；privacy 預設 unlisted；prefix 是播放清單名稱的開頭，預設「微信安利君」，後面接一個空格和合集名稱；loose：沒有合集的影片也要同步；hours：幾小時檢查一次新影片
    skipSeconds：這個秒數以下的短影片不上傳（backup 打開時仍然會存到雲端硬碟），預設 40，0 是全部上傳。隨時可以改，已經上傳的不受影響
    news：30 天內對方新開的合集 [{title, at}]，已自動加入同步，同時推播給擁有者的手機
    bytes：還沒存到雲端硬碟的影片大約多大（依長度估計）
    privacy：{active, kind: hide｜restore, left: {youtube, gjw, odysee}, uploaded, videos, restorable, refused, pauses}，active 是 true 時同步不能開始（409）
    platforms：{youtube: {total, done, failed}, …}，每個平台要傳幾支、傳好幾支；雲端硬碟的 total 包含短影片。running：背景正在執行；now：{kind: upload｜backup, title, platforms: {youtube: working｜done｜failed}} 或 null；resumeAt：每天的數量用完時，什麼時候繼續（毫秒，0 是沒有用完）；backup：{left: 還有幾支要備份, hourly: 照最近的速度，一小時約備份幾支, lost: 備份失敗幾支}；folder：雲端硬碟的資料夾 {name, url} 或 null
    count：{total, done, waiting, failed, today, short}，short 是不上傳的短影片數量，不算在 total 裡
POST   /api/sync/{id}/lists  {"changes": [{"id", "enabled", "title"}]}，已經建立的播放清單不能改 title
GET    /api/sync/{id}/videos → {videos: [{id, title, publishedAt, duration, state, status, error, platforms, lists: [合集 id], links: [{platform, url}]}], counts, page, more}
    state：synced 已同步｜partial 部分平台已同步（其他平台還沒連接或還沒傳）｜waiting 未同步｜working 同步中｜failed 異常｜excluded 不同步（短影片、圖文或沒有勾選的合集）
    platforms：{youtube: {state: done｜waiting｜working｜failed, url, privacy, error, note}, …}；counts：{all, synced, partial, waiting, working, failed, excluded}，是符合 q 和 list 的數量
    ?q= 搜尋標題，繁體簡體都可以，空格分開的字詞都要符合；?state= 依狀況篩選
    title 優先用創作者在微信填的標題，沒有填才是說明文字；加上 raw=1 會多一個 raw：微信回傳的完整資料（不含下載網址的授權），讀取不收費
    帳號裡的每一支影片，由新到舊，每頁 100 支；more 為 true 時用 ?page=2 取下一頁
    ?status= 篩選 waiting｜working｜done｜failed｜skipped（skipped 是短影片、圖文或沒有勾選的合集）；?list= 篩選合集 id（在 lists[].id）
DELETE /api/sync/{id}        只移除同步設定，已上傳的影片保留
GET    /api/sync/key         → {connected, balance}，TikHub 儲值餘額（美元，不含不能查視頻號的試用額度）
GET    /api/sync/usage       → {price, today: {day, usd}, rows: [{day, kind, account, count, usd}]}，TikHub 花在哪裡，讀取不收費
    day 是美國西岸的日期（TikHub 的計算方式）；today.usd 是官方的今日金額；usd 是美元，null 是不知道單價
    kind：lists 讀合集｜videos 讀影片清單｜check 檢查新影片｜paste 貼連結抓高畫質｜add 加入帳號｜single 查單支影片｜other 同一把金鑰的其他用途

## 紀錄、收藏與回報
GET    /api/library          → {history, more, favorites, reports}，下載與上傳紀錄每次 100 筆；more 為 true 時用 ?before=最後一筆的 createdAt 取下一頁
POST   /api/library          {"list": "history", "url", "title", "thumbnail", "kind", "quality"} 新增一筆紀錄；list 是 favorites 時加入收藏
    用 API 下載或上傳不會自動寫進紀錄，要讓它出現在網站的紀錄裡，請自己加這一筆（kind：video、audio、upload…；upload 的 quality 填平台名稱，用「、」分開；傳到另外加入的 YouTube 頻道時填「YouTube（頻道名稱）」，自動同步才認得出來）
DELETE /api/library          {"list": "history", "id"} 或 {"list": "favorites", "url"}
POST   /api/reports          {"url", "note"} 回報無法下載的連結
GET    /api/reports          → 所有回報
POST   /api/reports/{id}     {"status": new｜in_progress｜resolved} 更新處理狀態

## 範例（JavaScript，Node.js 18 以上）
${example(origin, key)}

// 使用方式
// await linkToPlatforms('https://weixin.qq.com/sph/你的影片', {platforms: ['youtube', 'gjw'], privacy: 'unlisted', playlist: '微信安利君 紐崔萊'});
// const {sources} = await call('/api/sync'); await syncedVideos(sources[0].id);
`;
}

export function curl(origin, key) {
  return `curl -X POST ${origin}/api/info \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://weixin.qq.com/sph/你的影片"}'`;
}
