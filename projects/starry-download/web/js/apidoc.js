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
// playlist 是播放清單名稱，沒有同名的就自動建立。一定要填，只有單獨傳到 Odysee 時可以省略
// agree 是你的確認視窗：最高畫質要付費時才會呼叫，收到 (美元金額, 原因)，擁有者按同意才回傳 true。沒有給就用免費的網頁版
async function linkToPlatforms(url, {platforms = ['youtube', 'gjw', 'odysee', 'gdrive'], privacy = 'unlisted', playlist = '', title, agree} = {}) {
  if (!playlist && platforms.some(platform => platform !== 'odysee')) throw new Error('請選播放清單');
  let info = await call('/api/info', {url, original: true});
  if (info.original_price && await agree?.(info.original_price, info.original_error)) info = await call('/api/info', {url, original: 'pay'});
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
更新日期：2027-01-02
最近更新：
- YouTube 額度可以留一部分給自己：自動上傳和慢慢更新（/rewrite 的 slow）每天最多用 50%，全部頻道和單一頻道可以分開設定，用 POST /api/quota 改
- 影片的播放清單會自動變成 # 標籤：說明裡寫成「#標籤」，YouTube、Odysee 的標籤欄位也放一份（不含 #）。settings.extras 多了 shelf：list 播放清單名稱（預設）、both 帳號名稱和播放清單名稱、none 不加
- 雲端硬碟 .json 的「標籤」每一個前面都有 #；系統加的另外列在「自動加上的標籤」
- 新增 GET、POST /api/sync/tags：一次改全部視頻號的 # 標籤設定
- 影片可以改名稱：GET、POST /api/sync/{id}/rename，雲端硬碟的影片、封面、.json 一起改，平台的標題可以選；改過以後重讀微信清單也不會改回去
- 影片可以永久刪除（雲端硬碟、清單紀錄、YouTube、Odysee 一起刪），只能由擁有者本人在網站上按，API 金鑰不行；刪掉的影片會從 GET /api/sync/{id}/videos 消失，之後也不會再出現。GET /api/sync/erase 可以看還沒刪完的
- 待分類的建議（GET /api/sync/{id}/sort 的 picks）改成以這個視頻號在微信原本的播放清單為主，自己新增的排在後面；GET /api/sync/{id}/videos 的 state 可以用逗號選好幾種。未分類的資訊請只放在一個地方，不要每一頁都顯示
- 【要改程式】會用到 YouTube 額度或 Odysee LBC 的動作（上傳、打開平台、放寬條件、改分類、改名、更新影片資訊、改瀏覽權限、重試），請先顯示會用掉多少，擁有者確認了才送出。每支大約：YouTube 上傳 101 點、換播放清單 102 點、改資訊 51 點（換封面再加 50 點），Odysee 上傳 0.0018 LBC、修改 0.0007 LBC；還剩多少用 GET /api/quota
- 新增播放清單的管理：POST /api/sync/{id}/sort 的 create（建立空的）與 merge（整個併到另一個，微信分好的也可以）；GET /api/sync/{id}/sort?list= 改成每個分類都能看
- 自己建立的分類可以改名和刪除：POST /api/sync/{id}/sort 的 rename 與 delete，GET /api/sync/{id}/sort?list= 先看會影響幾支
- 新增 GET /api/quota：每個平台今天還能傳幾支
- 已經有分類的影片可以改分類，包含微信分好的：POST /api/sync/{id}/sort 的 add 加上 move: true。雲端硬碟的檔案、YouTube 的播放清單、Odysee 標題最前面的名稱會自動跟著換
- 【要改程式】每支影片只能屬於一個播放清單，沒有例外。POST /api/sync/{id}/sort 的 add 如果會讓影片同時在兩個分類，會回 409（同一次放進兩個分類是 400），而且完全不改；要換分類就加上 move: true。POST /api/publish/{平台} 的 playlists 超過一個會回 400
- Odysee 的播放清單只收公開的影片，所以不公開、私人的影片改把播放清單名稱寫在標題最前面，例如「微信安利-企業實力 | 極地科考」。自動同步、更新影片資訊和 POST /api/publish/odysee（有帶 playlist 時）都一樣
- 重複的影片自動只傳一支：已經傳過的優先，再來是檔案較大的。POST /api/sync/overview 可以改要傳哪一支。excluded 多了 twins（因為重複而不傳的），figures 的原因多了 3
- 新增 GET /api/sync/overview：所有視頻號帳號並排比較，並找出重複的影片（兩個帳號都有、同帳號重發、檔案相同、標題一樣），以及封面縮圖 GET /api/sync/{id}/cover。都不收費
- 【要改程式】settings.extras（每支影片固定加上的文字與標籤）改成所有平台共用一份：{"ending": 說明最後的一段文字, "tags": [標籤]}，不能再分平台設定。讀到的格式已經改了；送出時仍用舊的 {平台: {ending, tags}} 也收，但會套用到全部平台
- 單次同步（{"action": "once"}）會補傳後來才選、才連接的平台：影片已經在其他平台的不重複傳，只傳還沒有的那個平台
- 新增 Odysee 固定欄位：settings.fixed 多了 odyseeLanguage 語言、odyseeLicense 授權、odyseeDownload 下載按鈕、odyseeTips 小費和助推，GET /api/sync/fields 的 fixed 多了 platform。寫進已經上傳的影片：POST /api/sync/{id}/rewrite {"videos": "all", "platforms": ["odysee"], "info": false, "fixed": true}
- 更新影片資訊改成馬上做，不等排程：POST /api/sync/{id}/rewrite 送出後就開始，再送 {"action": "go"} 會接著做，做完或約 20 秒後回傳 {progress}，left 是 0 就是都做完了
- 新增 YouTube 固定欄位：settings.fixed，微信沒有的資料（影片語言、類別、付費宣傳…）指定一次，每支影片都填一樣。寫進已經上傳的影片：POST /api/sync/{id}/rewrite {"videos": "all", "platforms": ["youtube"], "info": false, "fixed": true}
- 更新影片資訊可以一起放回播放清單：POST /api/sync/{id}/rewrite 多了 lists 與 info。/api/sync 的 lists 多了 playlistId：YouTube 播放清單的 id，空字串是還沒建立
- 新增更新影片資訊：GET、POST /api/sync/{id}/rewrite，把已經上傳的影片換成最新的欄位對應，不重新上傳、不收費
- 新增單次同步：POST /api/sync/{id} {"action": "once", "count": 5}，不必打開第二階段，只傳這幾支，傳完自動停。進度在回傳的 once
- 【要改程式】影片一定要有明確的分類才會同步到影音平台，沒有例外。settings.lists 與 settings.loose 已取消：送 lists: false 或 loose: true 會回 400，其他值不理會。excluded 多了 unsorted（還沒分類的數量），影片庫的 state 多了 unsorted；用 /api/sync/{id}/sort 放進分類以後，符合條件的會自動排進同步
- 【要改程式】自己上傳也一定要有播放清單：POST /api/youtube 的 playlistId、/api/publish/gjw 與 /api/publish/gdrive 的 playlist 改成必填，沒有會回 400。只有 /api/publish/odysee 可以省略
- POST /api/sync/{id}/sort 的 add 多了 send: true：這個分類也要同步（等於勾選它）。新增的分類預設不同步；「其他」「未分類」這類名稱不能用
- 新增 /api/sync/{id}/sort：替沒有分類的影片分類。GET 列出每支影片最適合的前三個分類，POST 放進分類（可以新增分類）或移出來。自己新增的分類 id 是 own- 開頭，其他用法和微信的合集一樣
- 新增 POST /api/sync/{id}/figures：每支影片的長度、清單與狀態，可以在自己的畫面上即時算出符合條件的數量，不必每改一次就查詢；GET /api/sync/{id}/titles 是每支影片的標題，用 keys 對照
- 雲端硬碟的每支影片旁邊多了同名的 .json：完整資料，同步到平台時以裡面的「中文欄位」為準；檔案的「說明」只給人看
- settings 多了 fields：每個平台要放哪些欄位，{youtube: [欄位 id], gjw: […], odysee: […]}，只送要改的平台就好。有哪些欄位、放到各平台的哪裡，用 GET /api/sync/fields 查。parts 已取消
- 微信標示為 AI 內容的影片，自動同步到 YouTube 時會填進官方的 AI 聲明（containsSyntheticMedia）；自己上傳時也可以帶這個欄位
- 帳號不能再移除，改成隱藏：POST /api/sync/{id} {"action": "hide"}，用 show 恢復。settings.hidden 是 true 的帳號請不要顯示
- 影片庫多了 share（微信視頻號的公開連結）、better（存到的不是最高畫質，值是微信最高的大小）與 refetch（true 是會自動重抓）；?low=1 只列出不是最高畫質的
- 影片庫 GET /api/sync/{id}/videos 多了 size（雲端硬碟裡的實際檔案大小），可以用 minMB、maxMB 篩選，用 sort=largest｜smallest 排序
- 說明的【原始資料】多了「畫質」與「位元率」，是實際下載到的檔案
- 第二階段可以用 # 標籤篩選：settings.withoutTags（標籤有這些的不傳）、batches[].tags（標籤有其中一個），GET /api/sync/{id}/tags 列出這個帳號用過的標籤。excluded 多了 tags
- 讀清單時會自動核對重複：同一個檔案只存一次、只上傳一次。GET /api/sync 多了 repeats（數量），新增 GET /api/sync/{id}/repeats：每一支重複的影片，以及舊檔放在雲端硬碟的哪裡
- 新增 GET /api/guard：這期的 Cloudflare 用量與估計費用。用量異常時會自動暫停，除了單支下載以外的 API 都回 503、code: PAUSED，要等擁有者在設定頁按「恢復」，請不要一直重試
- 帳號可以改名：POST /api/sync/{id} {"name"}。播放清單的開頭一定是「帳號名稱-」，跟著改；settings.prefix 只能看，不能自訂，送了也不會採用。雲端硬碟的資料夾只看 driveFolder；name、driveFolder 和別的帳號相同會回 400
- GET /api/sync 請不要少於 15 秒查一次，平常 60 秒就好：每查一次都要讀資料庫，會用掉擁有者的 Cloudflare 額度
- 第二階段多了 maxSeconds（太長的不傳）與 without（標題有這些字的不傳），POST /api/sync/{id}/preview 可以先試算；GET /api/sync/{id}/videos 可以用 min、max 篩選長度，用 sort 排序
- 可以同時同步多個視頻號帳號，處理時間平均分配。POST /api/sync 可以給 name（帳號名稱），省略時是「微信＋視頻號的名稱」；和別的帳號相同會回 400
- 自動同步存到雲端硬碟的檔案改了放法：封面放在影片旁邊，檔名相同，多一個 -cover；檔名是「發布日期 時間 標題」；沒有合集的放在「未分類」裡的發布月份。以前存的會自動整理，檔案編號不變
- 第一次讀清單時，讀到的影片會馬上存到雲端硬碟，不等整份讀完；先讀 600 支，之後雲端硬碟存到讀到的 70% 才接著讀，下載網址才不會過期。GET /api/sync 多了 listing：讀到哪裡
- /api/info 的 original: true 會先用擁有者雲端硬碟裡的檔案（original_saved），付費抓過的影片也會自動存進雲端硬碟
- 【要改程式】會花錢的操作都要先讓擁有者看過金額並同意，沒有同意回 402、code: PAYMENT，不會扣款。見下面的「會花錢的操作」
- 【要改程式】/api/info 的 original: true 不再付費。要付費時回傳網頁版，並附上 original_price；擁有者同意後改帶 original: "pay"。original: "again" 與 original_expired 已取消
- 【要改程式】自動同步改成兩個階段：第一階段（settings.backup，預設打開）把全部影片存到 Google 雲端硬碟；第二階段（settings.publish，預設關閉）才傳到 YouTube、乾淨世界、Odysee
    targets 不再有 gdrive；hours 改成 checkHours（預設 0，不自動檢查）；driveLists 已取消；error 改成 problems；status 只有 active 與 paused（兩個階段都關閉）
    batches 改成第二階段的篩選條件，可以用長度、日期、標題與合集，都不符合的由 rest 決定要不要傳
- /api/sync 的每個帳號多了 platforms（各平台的進度）、running、now（現在在做什麼）、resumeAt、backup；action 多了 resume（馬上再試，不收費）
- 其他平台一律傳雲端硬碟裡的檔案，不再向 TikHub 付費；/api/sync/usage 的 kind 沒有 links 了
- GET /api/sync/{id}/videos 可以搜尋標題（q）、依狀況篩選（state），回應多了 state、platforms 與 counts
- /api/sync 的每個帳號多了 privacy：「全部改成私人」的進度。這個功能只能由本人在網站上操作，金鑰只能看進度
- 新平台 gdrive：把影片存進擁有者的 Google 雲端硬碟。POST /api/publish/gdrive，/api/platforms 多了 gdrive
- 可以傳到另一個 YouTube 頻道：GET /api/youtube/channels 列出頻道，上傳與播放清單的 API 加上 channelId；自動同步用 settings.youtubeChannel
- 已移除 Facebook：/api/platforms 沒有 facebook，/api/publish/facebook 已關閉。程式裡的平台清單請拿掉 facebook
- POST /api/sync 加入帳號時就能用 targets 選平台，預設 youtube、gjw、odysee（不公開）。要傳到 Odysee 必須指定 odyseeChannel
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

## 會花錢的操作
只有下面這幾項會向 TikHub 付費，每查一次 US$0.01。呼叫以前，請在你的畫面跳出確認視窗、寫出金額，擁有者按同意才帶 pay: true（貼連結是 original: "pay"）。會付費的按鈕，文字上直接寫「需付費」。不可以自動帶，也不要記住上次的同意。
- 貼視頻號連結抓最高畫質：US$0.01。同一支影片之後不再收費
- POST /api/sync 加入帳號、第一次讀清單：每 1,000 支影片約 US$1.3
- action: check 馬上檢查新影片：US$0.01～0.05，系統最多只查 5 次，沒讀完的下次接著讀
- settings.checkHours 自動檢查新影片：每次 US$0.01～0.05，每天一次的話每個月 US$0.30～1.50。打開、檢查得更頻繁，或 checkHours 不是 0 時重新打開 backup 都要同意
- POST /api/sync/{id}/shares 取得重複影片的視頻號連結：每支 US$0.01，取得過的不再收
其他全部不花錢：下載、存到雲端硬碟、上傳到各平台、重試、改條件、改設定。

## 金鑰放哪裡
放在伺服器端的秘密變數 ${KEY_NAME}，不要寫進程式碼，也不要傳到瀏覽器。
Cloudflare Workers 用 env.${KEY_NAME} 讀取；Node.js 用 process.env.${KEY_NAME}。

## 解析與下載
POST /api/info            {"url", "original"} → {title, caption, channel, platform, thumbnail, published_at, fields, youtube, media, duration, qualities, subtitles, has_playlist}
    published_at：原發布時間（台灣時間，ISO 8601；部分平台只有日期 YYYY-MM-DD，沒有提供時是 null）
    fields：微信視頻號的全部欄位 [{key, label, value, youtube, basic}]，youtube 是建議放進 YouTube 的哪個欄位
    original：true 時，視頻號分享連結會改用微信 App 的最高畫質，但只用不花錢的來源：擁有者雲端硬碟裡已經有的、同一支影片之前查過的，或自動同步讀過清單的。永遠不會扣款
        沒有免費來源時照常回傳網頁版，並附上 original_price（美元）與 original_error（原因）。擁有者看過金額並同意，再用同一個網址帶 original: "pay"，才會向 TikHub 查一次
        連網頁版也讀不到時，回 402、code: PAYMENT，同樣附上 original_price
        回應的 source 是下載時要用的網址，把它當成 /api/jobs 的 url；它會過期，請不要儲存。同意付費後還是拿不到時，回傳網頁版並附上 original_error（沒有 original_price）
        original_charged：這次有沒有付費。付費抓過的影片，大約 10 分鐘後會自動存進擁有者的雲端硬碟（資料夾「繁星捕手」）
        original_saved：true 表示用的是雲端硬碟裡的檔案。這時 source 是 ${origin}/backup/… ，只能交給 /api/info 與 /api/jobs，而且要帶金鑰
        original_key：這支影片在雲端硬碟裡的編號。傳到 gdrive 時當成 key 帶上，就不會存兩份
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
    res-downloader 4.0 起欄位改名：{tracks[0].url}#key={tracks[0].processors[0].options.seed}&title={title}&cover={coverUrl}&formats={metadata["wechat.fileFormats"]，用逗號連接}&time={metadata.createdAt ÷ 1000}
    title 與 cover 要先 encodeURIComponent。這種網址有時效，取得後請馬上使用，不要儲存。

## 被平台擋住時（code: BLOCKED）
YouTube 會不定時擋住雲端主機，和速度或同時幾支無關，而且只影響「從 YouTube 下載」，微信等其他平台照常。
1. 建立工作時帶 wait_minutes: 15，讓繁星捕手自己隔一段時間再試。這會提高成功率，但不保證成功，有些影片等了仍會被擋。
2. 還是失敗時，只把那一支排到後面，等 retry_after 秒（0 就等 10 分鐘）再試；不要暫停整個服務，也不要連續重送。
3. 影片如果是從微信視頻號來的，直接用原本的視頻號連結取聲音，最穩定。

## YouTube
GET  /api/youtube            → {connected, channelName, playlists: [{id, title, privacy}], pins: [播放清單 id]}，加上 ?channelId= 讀取另一個頻道
GET  /api/youtube/channels   → {channels: [{id, name, handle, connected}], default}，id 是空字串的是主要頻道；handle 是 YouTube 的帳號代碼，例如 @amwaywechat，沒有就是空字串；default 是擁有者選的預設頻道。上傳時沒有帶 channelId 就用主要頻道，主要頻道中斷後用清單的第一個。加入、中斷頻道與更換預設請用網站的設定頁
POST /api/youtube/pins       {"add": [id], "remove": [id]} → {pins}，釘選的播放清單，所有裝置同步
POST /api/youtube/playlists  {"title", "privacy", "channelId"} → {id, title, privacy}
POST /api/youtube            {"jobId", "coverJobId", "title", "description", "tags", "privacy", "playlistId", "publishAt", "recordingDate", "containsSyntheticMedia", "channelId", "fixed"}
    jobId：已完成的 video 或 trim 工作；coverJobId：已完成的 youtube-cover 工作（選填）
    privacy：private｜unlisted｜public；publishAt：ISO 8601 時間，填了就是預約公開；recordingDate：YYYY-MM-DD；containsSyntheticMedia：true 是向 YouTube 聲明內容經過 AI 變造或合成
    fixed（選填）：{audio 影片語言, language 標題和說明的語言, category 類別, paid 付費宣傳, license 授權, embed 允許嵌入}，可以填的值用 GET /api/sync/fields 的 fixed 查，省略就照平常的填
    channelId（選填）：要傳到哪個 YouTube 頻道，省略就是主要頻道（不是 default）；playlistId（必填）要屬於同一個頻道
    回應是逐行 JSON：{"type":"progress","sent","total"} … 最後一行 {"type":"done","videoId","privacy","publishAt","playlist","cover"} 或 {"type":"error","error"}
    中斷時不要自動重傳，先確認影片是否已經出現，以免重複。

## 乾淨世界、Odysee、Google 雲端硬碟
GET  /api/platforms          → {gjw, odysee, gdrive}，每個都是 {connected, name}。要連接請用網站的設定頁
    gjw 另有 playlists，false 表示沒有播放清單權限；gdrive 另有 free、total（剩餘與全部空間，bytes；null 是沒有上限）
GET  /api/platforms/gjw      → {appId, approved}，approved 是 false 表示乾淨世界還沒核准應用程式，要等通過審核才能連接；null 是暫時問不到
GET  /api/platforms/odysee   → {channel, channels: [{id, name}]}，channel 是一鍵上傳預設使用的頻道
POST /api/publish/{gjw｜odysee｜gdrive}   {"jobId", "coverJobId", "title", "description", "tags", "privacy", "playlist"}
    playlist（必填，只有 odysee 可以省略）：{"title", "privacy"}，用名稱對應，沒有同名清單會自動建立。Odysee 只有 public 的影片能加入
    jobId、coverJobId、privacy 與 /api/youtube 相同，同一個 jobId 可以同時傳到多個平台
    unlisted：有連結才看得到；private：乾淨世界存成草稿，Odysee 是私人。不支援 publishAt
    留言與按讚一律關閉，不能改：odysee 關留言與按讚，gjw 關留言（官方沒有按讚的開關）。YouTube 的 API 不能設定，要在 YouTube Studio 關
    乾淨世界一定要有 coverJobId。Odysee 可以多帶 channelId 指定頻道，省略就用預設的；也可以帶 fixed：{odyseeLanguage, odyseeLicense, odyseeDownload, odyseeTips}，值同樣用 GET /api/sync/fields 查
    gdrive：不管 privacy 是什麼，都只有擁有者本人看得到。playlist 會變成同名的資料夾，檔名是「日期 標題」；可以多帶 folder（最上層的資料夾名稱，預設「繁星捕手」）
        與 key（影片在你那邊的編號，英數字；硬碟裡已經有同一個 key 就不重複上傳）。空間不夠時回傳 error
    回應是逐行 JSON：progress 同上，{"type":"stage","message"} 是處理中，最後一行 {"type":"done","platform","url","privacy","note","playlist","playlistNote"} 或 {"type":"error","error"}
    其中一個平台失敗不影響其他平台，只需要重送失敗的那一個

## 微信自動同步
每 5 分鐘在背景處理一批。讀取影片清單需要 TikHub 金鑰（付費，在設定頁貼上）。分成兩個獨立的階段：
    第一階段 settings.backup：把帳號的全部影片存到 Google 雲端硬碟，不篩選，預設打開
    第二階段 settings.publish：把符合條件的影片從雲端硬碟傳到 YouTube、乾淨世界、Odysee，預設關閉。關掉再打開會從上次的進度接著傳，不會重複
POST   /api/quota {"channel": "all｜YouTube 頻道 id，主要頻道是空字串", "units": 0～100, "uploads": 0～100} → 同下。自動作業每天最多用幾 % 的點數、上傳次數，其餘留給擁有者；0 是不自動用，100 是不限，預設 50。單一頻道送 {"channel", "follow": true} 是照全部頻道
GET    /api/quota            → {youtube: {rules: {all: {units, uploads}, channels: {頻道 id: {units, uploads}}}, channels: {頻道 id: 今天用掉的 {units, uploads}}, left: 今天還能傳約幾支, uploads: {used, limit}, units: {used, limit}, resetAt: 什麼時候重新計算（毫秒）}, odysee: {limit: null 沒有每日上限, balance: 還能用的 LBC, each: 傳一支大約多少 LBC, left: 還夠傳約幾支}, gjw: {limit: null 沒有公布}}。YouTube 是自己記的估計值，實際以 YouTube 的回應為準
GET    /api/sync             → {connected, sources: [{id, name, status, settings, indexed, reading, listing, running, now, problems, pauses, backup, folder, count, platforms, batches, repeats, resumeAt, lists, recent, news, checkedAt, nextAt, privacy, rewrite}]}
POST   /api/sync             {"channelId", "pay": true, "name": 帳號名稱, 任何一項 settings} 加入帳號並讀清單，一邊讀一邊把影片存到雲端硬碟。要付費，見「會花錢的操作」。除了 channelId 與 pay 都可以省略
    channelId：這個帳號任何一支影片的分享連結（https://weixin.qq.com/sph/…，建議），或 sph 開頭的影音號 ID（有些帳號會查不到）
GET    /api/sync/overview    → {accounts, groups, spare}，所有帳號（包含隱藏的）的總覽與重複影片，不收費。每次都會把全部影片讀一遍，請在使用者要看的時候才讀，不要定時讀
    accounts：[{id, name, hidden, videos, saved: 已存幾支, bytes, seconds, first, last: 最早與最新的發布時間（秒）, lists, unsorted, platforms: {平台: 已傳幾支}, shared: 別的帳號也有的}]
    groups：[{kind, match: 標題和說明有多像 0～1, gap: 長度差幾秒, choice: auto 自動只傳一支｜mine 擁有者選的｜all 每一支都傳｜file 只存了一份, videos: [{source, account, id, title, publishedAt, duration, size, width, height, lists: [分類名稱], send: 要不要傳, cover: 有沒有封面, url: 雲端硬碟, share, platforms: {平台: 網址}}]}]，新的在前。kind：both 不同帳號的同一支、again 同帳號重發、file 檔案完全相同（後面的沒有存）、title 標題一樣但長度差很多。file 以外都是推測，要自己打開比對
    spare：{videos, bytes}，因為重複而不傳的有幾支、多大。檔案都留在雲端硬碟
POST   /api/sync/overview    {"source": 帳號 id, "id": 影片 id, "keep": only 只傳這支｜all 這一組都傳｜auto 恢復自動} → 和 GET 相同。馬上生效，請先讓擁有者確認。已經傳到平台上的不會刪除
GET    /api/sync/{id}/cover?id=影片 id → 封面縮圖，沒有封面回 404。不收費
GET    /api/sync/{id}        → 單一帳號，格式和上面的 sources 相同
POST   /api/sync/{id}        {"action": start｜pause｜once｜check｜resume｜retry｜skip｜refetch｜hide｜show}、{"settings": {…}} 或 {"name": 帳號名稱}，會馬上生效，請先讓擁有者確認
    start、pause：打開、關閉第二階段，等於 settings.publish。once：單次同步，第二階段關著時才能用，{"action": "once", "count": 要傳幾支，不填就是全部}，選好現在符合條件而且還沒傳的影片，傳完就停，pause 可以中途停止，進度在 once：{total, done, failed, over: 傳完的時間，0 是還在傳}，沒有就是 null。resume：出錯停下來時馬上再試。retry：重試失敗的影片。skip：略過試到放棄、雲端硬碟沒有的影片（backup.lost），以後不再下載也不上傳。hide、show：隱藏帳號（settings.hidden，全部暫停，紀錄都留著）、恢復。都不收費
    refetch：付費重新取得存不了的影片（backup.lost）的下載網址，{"action": "refetch", "count": 1～50, "pay": true}，每支最多 US$0.01，回傳多一個 refetched：{found, missing: 查不到幾支}，查到的會自動下載
    check：馬上檢查有沒有新影片，要付費，帶 "pay": true。第一階段要打開
    settings（只送要改的，隨時可以改，不會重複下載或上傳）：
        backup：第一階段的開關。driveFolder：雲端硬碟的資料夾名稱，空字串是和帳號同名；改了會直接幫原本的資料夾改名，和別的帳號相同會回 400。裡面照視頻號的合集分資料夾，沒有合集的放在「未分類」裡的發布月份。封面放在影片旁邊，檔名相同，多一個 -cover
        checkHours：幾小時自動檢查一次新影片（1～720），0 是不自動檢查，預設 0。打開要付費，帶 "pay": true
        publish：第二階段的開關。targets：youtube、gjw、odysee，預設都選
        batches：要傳哪些影片，由上往下一批一批傳：[{list: 合集 id（見 lists）, seconds: 至少幾秒, most: 不到幾秒, from, to: 發布日期 YYYY-MM-DD, words: 標題要有的字，空格分開，繁體簡體都可以, tags: 標籤有其中一個就算，寫法同 withoutTags}]，每一項都可以省略，最多 20 批。空陣列是全部
        rest：不符合任何一批的，最後要不要傳，預設 false。例如 batches: [{"seconds": 180}, {"seconds": 60}], rest: true 是先傳 3 分鐘以上，再傳 1 分鐘以上，最後傳剩下的
        skipSeconds：這個秒數以下的短影片不傳（0～3600），預設 40，0 是全部都傳。maxSeconds：這個秒數以上的長影片不傳（0～36000），預設 0 是不限。without：標題有這些字的不傳，空格分開，有一個就算，繁體簡體都可以。withoutTags：# 標籤有這些的不傳，「中國」是標籤裡有這兩個字就算，「#中國」是剛好就是這個標籤，空格分開
        order：同一批裡 new 從最新的開始，或 old
        perDay：每天最多傳幾支（1～80，0 是不限），預設 30。privacy：預設 unlisted
        youtubeChannel：YouTube 頻道 id（見 GET /api/youtube/channels），空字串是主要頻道。odyseeChannel：Odysee 頻道 id（見 GET /api/platforms/odysee），沒有指定時先不傳 Odysee，指定後自動補傳
        fixed：YouTube 和 Odysee 的固定欄位 {欄位 id: 值}，空字串是不指定，可以填的用 GET /api/sync/fields 查。改了只影響之後上傳的，已經上傳的用 /rewrite 寫進去
        extras：每支影片固定加上的 {ending: 說明最後的一段文字, tags: [標籤]}，所有平台都一樣，只送要改的就好
        每個分類（微信的合集，或自己新增的）就是一個播放清單，名稱是「帳號名稱-分類名稱」，開頭（settings.prefix）不能自訂。沒有分類的影片一律不傳
    第一階段：backup：{total, done, left: 還有幾支要存, lost: 存不了幾支, refused: 其中微信不提供的幾支（重試、付費都拿不到，只能 skip）, lower: 不是最高畫質的幾支, kept: 不是最高畫質、但已經略過不再提醒的幾支（不算在 lower 裡）, unsure: 微信沒有列出各種畫質、也不是作者原檔，無法核對的幾支, covers: 幾支有封面圖, records: 幾支已經有同名的 .json 資料檔, hourly: 照最近的速度一小時約存幾支, bytes: 還要大約多少空間}；folder：{name, url} 或 null
    第二階段：count：{total: 符合條件的有幾支, done: 已經傳過（連接中的平台都有了）, waiting: 還沒傳, filing: 已經傳過、只差放進播放清單（也算在 done 裡）, failed, today, short: 不傳的短影片, seconds: 還沒傳的總長度}；excluded：不傳的數量 {unsorted: 還沒分類, short, long, words, tags, lists: 清單沒勾選, batches: 不符合任何一批}；lengths：全部影片裡不到 1 分鐘、1～3 分鐘、3～10 分鐘、10 分鐘以上各幾支；lists 的 done 是已經傳過的、total 是符合條件的、all 是清單全部；platforms：{youtube: {total, done, failed}, …}；batches：每一批的 {total, done, platforms: {youtube: 傳好幾支, …}}，最後一個是不符合的
        resumeAt：每天的數量用完時，什麼時候繼續（毫秒，0 是沒有用完）
    listing：第一次讀清單時讀到哪裡 {read, total, until: 先暫停，存到幾支才接著讀（0 是沒有暫停）}，讀完是 null。running：背景正在執行；now：{kind: upload｜backup｜tidy（整理檔案）, title, platforms: {youtube: working｜done｜failed}} 或 null
    problems：{read, backup, upload}，每個是 null 或 {until, reason}，表示讀清單、存硬碟或上傳暫停到什麼時候；pauses：[{platform, until, reason}] 是只有一個平台暫停
    checkedAt、nextAt：上次與下次檢查新影片的時間，nextAt 0 是不自動檢查；news：30 天內對方新開的合集 [{title, at}]，已自動加入同步，同時推播給擁有者的手機
    privacy：{active, kind: hide｜restore, left: {youtube, gjw, odysee}, uploaded, videos, restorable, refused, pauses}，active 是 true 時第二階段不能打開（409）
    rewrite：「更新影片資訊」的進度 {total, done, failed, left, platforms: {youtube: {total, done, failed}, …}, pauses}，沒有在更新、或更新完超過一天是 null
POST   /api/sync/{id}/preview {"settings": {…}, "changes": [{"id", "enabled"}]} → {settings, count, excluded, lists, batches, platforms}，換成這些設定會傳哪些影片，只計算、不儲存、不收費
POST   /api/sync/{id}/figures {"settings": {without, withoutTags, batches}} → {lists: [合集 id], keys: [影片編號，和 videos 同樣順序], videos: [[長度（秒）, 不傳的原因：0 沒有｜1 標題｜2 標籤, 第幾批, 狀態：0 等待｜1 已傳｜2 失敗, …合集在 lists 的位置（-1 是不在裡面）]]}。長度與合集改變時在自己的程式裡重算；標題、標籤或分批改變時才重新讀取
GET    /api/sync/{id}/titles → {videos: [[影片編號, 標題（最多 80 個字）, 發布時間（秒）, 有沒有存在雲端硬碟（1、0）]]}，?after=編號 只拿之後新增的
GET    /api/sync/{id}/sort → {lists: [{id, name, total, enabled: 要不要同步, own: 是不是自己新增的, more: 還沒勾選的分類，勾了會多傳幾支}], videos: 沒有分類的影片 [{id, title, publishedAt（毫秒）, duration, saved, fits: 長度等條件符不符合, sent: 傳過了沒, tags, level: 第一名有多少把握 high｜maybe｜low｜空字串（看不出來）, picks: 最多三個，只會是這個視頻號自己的，微信原本的優先（自己新增的比微信的都像才排在第三個）[{list, by: 主要依據 tags｜title｜caption, tags: 對得上的是 tags 的第幾個}]}], sorted: 自己分好的 [{id, title, …, lists: [分類 id], filed: 雲端硬碟的檔案搬好了沒}]}。用已經存好的資料算，不付費；影片多時要幾秒，不要自動重複查詢
POST   /api/sync/{id}/sort {"add": [{"list": "分類 id", "videos": ["影片 id"]}, {"name": "新分類的名稱", "send": true, "videos": […]}], "remove": [{"list": "分類 id", "videos": […]}]} → {added, removed, to: add 依序放到哪個分類的 id, lists}。同名的用現有的分類。每支影片只能屬於一個分類：已經有分類的要改放，add 加上 "move": true（微信分好的也可以），回傳多了 moved，已經上傳的平台會跟著換，Odysee 每支約扣 0.0007 LBC 手續費，請先讓擁有者確認。remove 只能移出自己分的。
       {"rename": {"list", "name"}} 改自己建立的分類的名稱，雲端硬碟的資料夾、YouTube 播放清單、Odysee 標題會跟著改；{"delete": "分類 id"} 刪除，裡面的影片變成沒有分類，平台上的不動。一次一個，回傳 {lists, note: 沒有改成功的事}。微信的分類不能改也不能刪（409）
       {"create": "名稱"} 建立一個空的分類，預設不傳，已經有同名的回 409；{"merge": {"list": "分類 id", "to": "另一個分類 id", "send": true}} 把裡面的影片全部改放過去，to 可以換成 "name": "新分類的名稱"，回傳和 add 相同，花費也和 move 相同
GET    /api/sync/{id}/sort?video=影片 id&lists=分類 id,分類 id → {video: {id, file: 雲端硬碟裡的檔名（空字串是還沒存，null 是暫時讀不到）, title, caption: 完整的說明, tags, topic: 微信合集, place: 標記地點, reasons: 每個分類為什麼像 [{list, named: 有沒有寫到分類的名稱, words: 對到的字, like: 最像的影片標題}]}}。給人判斷用，不收費
GET    /api/sync/{id}/sort?list=分類 id → {list: {id, name, total, youtube, odysee: 已經在那個平台的有幾支, loose: 在 YouTube 但還沒放進這個播放清單的幾支, made: YouTube 上有沒有播放清單}}。改名、刪除、合併、要不要傳之前，先用這個讓擁有者確認
GET    /api/sync/{id}/rewrite → {progress: 和上面的 rewrite 相同, videos: 已經上傳的影片 [{id, title, publishedAt, duration, lists, platforms: {youtube: {url, state: old 欄位對應改過了，可以更新｜fresh 已最新｜waiting 更新中｜failed, at: 上次更新的時間, error, note, dated: true 是欄位對應改過了, elsewhere: true 是傳在別的 YouTube 頻道，不是現在設定的那個, unfixed: true 是指定的固定欄位還沒填上}, …}}]}。?progress=1 只回傳 progress，要一直問進度時請用這個，至少隔 15 秒
POST   /api/sync/{id}/rewrite {"videos": ["影片 id"], "platforms": ["youtube", "gjw", "odysee"], "cover": true} 把已經上傳的影片換成最新的欄位對應：標題、說明、標籤、封面、日期。platforms 省略是傳過的都換，cover: false 是不換封面。
    "lists": true 是一起放進現在分類的播放清單：平台上沒有就建立（例如在 YouTube 刪掉了），已經在裡面的不重複放，不會移出別的清單。再加上 "info": false 就只放播放清單，標題等內容與封面都不動
    "fixed" 是填固定欄位（settings.fixed 指定的那幾項，只有 YouTube 和 Odysee 有），省略時和 info 相同；"info": false, "fixed": true 就只填這幾項，標題等內容都不動，沒有指定的平台不會排。"videos": "all" 是已經上傳的全部
    影片不重新上傳，網址、觀看次數、誰看得到、播放清單都不變，也不收費。平台上自己改過的內容會被蓋掉，送出前請先讓擁有者確認。在背景一支一支改；YouTube 一天大約 90 支（不換封面約 180 支），和上傳共用額度，用完會自動接著改。Odysee 每改一支會從帳號裡的 LBC 扣約 0.0007 LBC 手續費，不夠時會先暫停
    {"action": "stop"} 停止還沒改的，{"action": "retry"} 重試失敗的，{"action": "go"} 馬上接著改，做完或約 20 秒後回傳 {progress}；不送的話，其餘的由五分鐘一次的排程接手
GET    /api/sync/{id}/watch?video=影片編號（titles 的編號，或用 ?id=影片 id） → 302，轉到雲端硬碟裡的那支影片；還沒存的回 404
POST   /api/sync/{id}/lists  {"changes": [{"id", "enabled", "title"}]}，已經建立的播放清單不能改 title
GET    /api/sync/{id}/videos → {videos: [{id, title, publishedAt, duration, state, status, error, platforms, lists: [合集 id], links: [{platform, url}]}], counts, page, more}
    state：synced 已同步｜partial 部分平台已同步（其他平台還沒連接或還沒傳）｜waiting 未同步｜working 同步中｜failed 異常｜unsorted 還沒放進播放清單（放進去才會傳）｜excluded 不同步（不符合條件、短影片、圖文、重複的影片或沒有勾選的合集）
    platforms：{youtube: {state: done｜waiting｜working｜failed, url, privacy, error, note}, …}，gdrive 是存在雲端硬碟的檔案；counts：{all, synced, partial, waiting, working, failed, unsorted, excluded}，是符合 q 和 list 的數量
    ?q= 搜尋標題，繁體簡體都可以，空格分開的字詞都要符合；?state= 依狀況篩選，可以用逗號選好幾種，例如 waiting,unsorted
    ?min=、?max= 影片長度（秒），至少 min、不到 max；?sort= new（預設）｜old｜longest｜shortest｜largest｜smallest。seconds 是符合的影片總長度
    size：雲端硬碟裡實際檔案的大小（bytes），還沒存是 null；?minMB=、?maxMB= 依這個大小篩選，至少 minMB、不到 maxMB。bytes 是符合的影片總大小
    share：微信視頻號連結，null 是還沒取得，要用 POST /api/sync/{id}/shares 付費取得，空字串是微信不給
    better：微信列出的最高畫質檔案有多大（bytes），只有存到的比它小時才有，否則是 null；?low=1 只列出這些；kept 是已經略過、不再提醒
    title 優先用創作者在微信填的標題，沒有填才是說明文字；加上 raw=1 會多一個 raw：微信回傳的完整資料（不含下載網址的授權），讀取不收費
    帳號裡的每一支影片，由新到舊，每頁 100 支；more 為 true 時用 ?page=2 取下一頁
    ?status= 篩選 waiting｜working｜done｜failed｜skipped（skipped 是圖文、重複的影片、還沒分類或沒有勾選的合集）；?list= 篩選合集 id（在 lists[].id）
GET    /api/sync/{id}/rename?video= → {title, file, stamp, platforms}：現在的名稱、雲端硬碟的檔名（空字串是還沒存，null 是暫時讀不到）、檔名前面固定的發布時間、已經傳到哪些平台
POST   /api/sync/{id}/rename {"video": 影片 id, "title": 新的名稱，最多 100 個字, "platforms": [標題要一起改的平台，可省略]} → {title}
    馬上開始改雲端硬碟，來不及的幾分鐘內接著做。YouTube 每支約 51 點、Odysee 約 0.0007 LBC，平台的說明和標籤也會換成現在的設定；乾淨世界不用額度
GET    /api/sync/tags → {options: {shelf 的值: 名稱}, mine: 以後加入的視頻號用的 {shelf, tags}, sources: [{id, name, hidden, shelf, tags, old: {平台: 已經上傳、還沒換成現在設定的有幾支}}]}
POST   /api/sync/tags {"shelf": "list｜both｜none", "tags": [每支都加的標籤]} → 同上。全部視頻號一起改，只送要改的；雲端硬碟自動重寫、不花錢，已經上傳到平台的要另外用 /rewrite 更新
GET    /api/sync/erase       → {videos: [{source, account, id, title, working, hand: [{platform, url, why}]}]}，永久刪除還沒做完的：working 是正在自動刪，hand 是要擁有者自己到平台刪的。全部刪完的不列出
    開始刪除是 POST /api/sync/erase，只能由擁有者本人登入網站操作，API 金鑰會回 403
GET    /api/sync/fields      → {targets, groups, fields: [{id, name, group, places: {平台: 放到哪裡}, must: [一定要放的平台]}], fixed: 固定欄位 [{id, platform: youtube｜odysee, name, options: {值: 名稱}, blank: 沒有指定時上傳會填的值}], factory: {fields, extras, fixed} 原廠設定, mine: 擁有者存的預設或 null}
POST   /api/sync/fields      {"fields": {平台: [欄位 id]}, "extras": {ending, tags}, "fixed": {欄位 id: 值}} → {mine}，沒有送的照舊。存成預設，之後新加入的帳號都用這一份，不影響已經加入的帳號
GET    /api/sync/{id}/fields → {sample: {id, title, caption, tags, fields: {中文欄位名稱: 內容}}, mine, have: {中文欄位名稱: 最近 1,000 支裡有幾支}}，拿一支存好的影片當範例，?skip= 從最新的往後數（不附 have）。讀取不收費
POST   /api/sync/{id}        {"action": "refetchLower", "videos": [影片 id，最多 50 個], "pay": true}：存到的不是最高畫質的，付費換一組新的下載網址再試，每支 US$0.01、只能一次（videos 的 asked 是 true 就是付過了）。不保證拿得到更高的；拿到才換掉檔案。回傳多一個 refetched：{found, missing}
POST   /api/sync/{id}        {"action": "keepLower", "videos": [影片 id，最多 100 個], "on": true}：試了 3 次微信都只給較低畫質的，留著現在的檔案、不再提醒；on: false 恢復提醒。還會自動重抓的不能略過
GET    /api/sync/{id}/tags   → {tags: [{name, total}], videos}，用過的 # 標籤，由多到少最多 12 個；?q= 只找含有這些字的，videos 是符合的影片數。讀取不收費
GET    /api/sync/{id}/repeats → {repeats: [{same, source, account, id, title, publishedAt, duration, size, width, height, folder, url, share, first: {…}}]}（size、width、height：存好的是雲端硬碟裡的實際檔案，沒有存的是微信列出、可以下載的最高畫質，不知道是 0），最多 500 組，讀取不收費
    same：true 是檔案完全相同，沒有再存也不會再上傳（url 有值時，是這個功能之前就存了兩份）；false 是說明和長度相同但檔案不同，照樣會存
    first：和它重複的那一支，欄位相同；那個帳號已經移除時是 null。folder 是在雲端硬碟的位置，url 是檔案網址，還沒存好時都是空字串
    share：視頻號連結（https://weixin.qq.com/sph/…），null 是還沒取得，空字串是微信不給
POST   /api/sync/{id}/shares {"ids": [影片 id，最多 5 個], "pay": true} → {links: {id: 視頻號連結}}。要付費，每支 US$0.01，取得過的不再收
POST   /api/sync/{id}/quality {"after": ""} → {checked, lower, unsure, missing, next}，向 Google 核對雲端硬碟裡的檔案是不是最高畫質，一次 100 支，不收費
    next 有值時帶進 after 查下一批，空字串是查完了；lower 是不是最高畫質的，會自動重抓
GET    /api/sync/key         → {connected, balance}，TikHub 儲值餘額（美元，不含不能查視頻號的試用額度）
GET    /api/sync/usage       → {price, today: {day, usd}, rows: [{day, kind, account, count, usd}]}，TikHub 花在哪裡，讀取不收費
    day 是美國西岸的日期（TikHub 的計算方式）；today.usd 是官方的今日金額；usd 是美元，null 是不知道單價
    kind：lists 讀合集｜videos 讀影片清單｜check 檢查新影片｜paste 貼連結抓高畫質｜add 加入帳號｜single 查單支影片｜other 同一把金鑰的其他用途

## Cloudflare 用量
GET    /api/guard            → {ready, accountName, checkedAt, stale, since, cycleDay, extra, items: [{id, name, used, included, share, extra}], paused, problem}，每 5 分鐘更新，不收費
    extra 是這期月費以外的費用（美元，估計值），share 是額度用掉的比例；paused 是 {at, reason} 或 null。金鑰、帳單日與恢復使用只能由本人在設定頁操作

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
