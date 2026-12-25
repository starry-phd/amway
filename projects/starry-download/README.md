# 繁星捕手

正式網址：https://download.starry.phd

貼上連結，把 16 個平台的公開影片、音樂、照片與字幕存到自己的裝置。下載不需要登入；登入只用來同步紀錄與收藏。頻道擁有者登入後，可以把影片一鍵上傳到自己的 YouTube。

## 架構

| 位置 | 內容 |
|---|---|
| `web/` | 網頁。沒有建置步驟，由 Cloudflare 節點直接送出，不必等容器啟動。 |
| `worker/` | Cloudflare Worker：登入、紀錄、回報、通知、YouTube 上傳、微信自動同步（排程），以及轉送影音請求。 |
| `server/` | Python 影音處理服務，在 Cloudflare Container 內執行（yt-dlp、gallery-dl、ffmpeg）。 |
| `yt_dlp_plugins/` | Dcard、乾淨世界與短網址的 yt-dlp 外掛。 |

請求路徑：瀏覽器 → Worker → 單一容器 `personal-downloader`。下載工作存在容器記憶體，所以容器只能有一個，gunicorn 也只能有一個 worker。

### 影音 API（Worker 轉送給容器）

| 方法 | 路徑 | 說明 |
|---|---|---|
| POST | `/api/info` | `{url}` → 標題、封面、原發布時間、畫質、字幕 |
| POST | `/api/playlist` | `{url}` → YouTube 播放清單內容 |
| POST | `/api/jobs` | `{url, kind, quality, subtitle, start, end}`；`kind` 為 video、audio、image、subtitle、preview、trim |
| GET | `/api/jobs/:id` | 進度 |
| GET | `/api/jobs/:id/file` | 檔案，支援續傳；`?inline=1` 供預覽播放 |
| POST | `/api/jobs/:id/cancel` | 停止 |

相同的下載會沿用已完成的檔案，因此下載後再裁切或上傳 YouTube 都不必重抓。解析結果也會保留 5 分鐘，下載時不必再問平台一次。

建立工作時可帶 `wait_minutes`（0–30）：平台擋連線時工作會自動隔 30 秒到 5 分鐘再試，等候期間不佔名額。YouTube 一次只查一支；連續 3 支被擋時，整台主機先休息 1–10 分鐘。

錯誤回應帶有 `code`：`BLOCKED`（平台擋住雲端主機，`reason` 是細項、`retry_after` 是建議等待秒數）、`LOGIN`、`REGION`、`MISSING`、`NO_FORMAT`、`UNREADABLE`。

## 權限

- 解析、下載、分享、裁切、字幕、播放清單、回報：任何人都能使用。每個 IP 每分鐘最多 40 次解析與下載（`wrangler.jsonc` 的 `LIMITER`）。
- 紀錄與收藏：未登入存在瀏覽器，登入後存在帳號。每下載或上傳一次就是一筆，不合併；抓取時先存一筆，第一個下載或上傳會補在同一筆上。存不進帳號的先留在裝置上，下次開啟再補送。
- API 金鑰：擁有者在 `/settings` 產生，其他 App 帶 `Authorization: Bearer` 就擁有和擁有者相同的權限（不限次數、開放 CORS）；只有更換憑證（API 金鑰、Google 與 Odysee 授權、TikHub 金鑰）必須親自登入。完整串接說明在 `web/js/apidoc.js`，設定頁與公開的 `/api/docs` 顯示同一份；**改了 API 要同時更新說明與「更新日期」**。
- 上傳到各平台、處理回報：只限 `worker/session.js` 的 `OWNER_EMAIL`。這兩項會動到擁有者自己的頻道與資料，不可開放。

## 畫面

- 一個畫面要看到最多資訊：手機的大小寫在 `web/app.css` 最後的「手機」一段；進度一行一項，設定一列一項，點了才展開（`web/js/dom.js` 的 `item()`、`section()`）。
- 說明文字不直接寫在畫面上，放進區塊標題旁的「!」（`tip()`），點了才浮出來。狀況、錯誤、「需付費」和會造成損失的提醒要直接看得到。
- 有特殊意義的顏色、圖示或符號，旁邊一定要有「!」，裡面用 `sign()` 畫出一樣的顏色或圖示並說明意思（擁有者 2026-12-24 指定）。
- 以手機直式 333 px 寬為準，280～390 px 都不可以左右捲動或把按鈕擠成直排；電腦版用同一套版面放寬。

## 一鍵上傳 YouTube

1. 容器下載影片。
2. `worker/youtube.js` 用自己保管的授權（`worker/connections.js`）取得上傳網址。
3. Worker 把檔案直接串流到 YouTube，完成後設定封面並加入選定的播放清單。

- 一律要選播放清單才能上傳，只傳到 Odysee 時可以不選（擁有者 2026-12-24 指定）。畫面（`web/js/youtube.js` 的 `WITHOUT_LIST`）和 API（`worker/youtube.js`、`worker/platforms.js`）都會擋。
- 可以當場新增播放清單，也能釘選常用的。釘選存在帳號裡（`downloadstarry_pinned_playlists`），所有裝置同步；舊版存在瀏覽器的會在第一次開啟時合併進來。
- 可以設定標題、說明、播放清單、拍攝日期，以及私人／不公開／公開（每次都預設不公開）。預約公開只在 API 提供（`publishAt`）。
- 封面：取平台提供的最大原圖（微信會去掉網址裡的縮圖參數，並比較各欄位的實際畫素）。符合 YouTube 規定（JPEG／PNG、2 MB 以內）就原檔上傳；橫式影片配直式封面時，封面保持原尺寸，兩側補模糊背景。自訂封面需要頻道完成手機驗證。
- 授權由繁星捕手自己保管（見「平台授權」），失效時到 `/settings` 重新連接。權杖不會送到瀏覽器。
- 可以再加入其他 YouTube 頻道（`/settings`「加入另一個 YouTube 頻道」），每個頻道用自己的 Google 帳號登入，共用同一個 Google Cloud 專案與每日額度。YouTube 不讓「頻道權限」邀請來的管理者使用 API，所以一定要用頻道自己的帳號。主要頻道存在 `downloadstarry_connections` 的 `youtube`，其他的是 `youtube:頻道編號`。
- 每個頻道都能在 `/settings` 中斷，至少留一個。中斷主要頻道時，沒有指定頻道的自動同步改用剩下的第一個，以前傳的影片補記原本的頻道編號。只刪除保存的權杖，不向 Google 撤銷，因為同一個帳號的雲端硬碟會一起失效。
- 一鍵上傳預設的頻道存在 `downloadstarry_preferences`，跟著帳號走；剛加入的頻道自動成為預設，上傳時可以改選。API 沒有帶 `channelId` 時就是主要頻道；主要頻道中斷後是另外加入的第一個。
- 傳到其他頻道時，上傳紀錄的平台名稱是 `YouTube（頻道名稱）`，微信自動同步靠它判斷那個頻道是不是已經有這支影片。擁有者在 YouTube 改頻道名稱後，下次讀取頻道清單時（`channels()`）會換成新名稱，紀錄也一起改；上傳認的是頻道編號，不受影響。畫面上寫「帳號代碼・頻道名稱」（`channelText`，擁有者 2026-12-25 指定），代碼另外記在 `handle:頻道編號` 那一筆。
- 微信視頻號的全部欄位都會讀出（`server/wechat_fields.py` 的對應表）：有對應的放進標題、說明、標籤、拍攝日期、封面，其餘寫進說明備註（技術資料預設不附）；讚、愛心、轉發、留言、內容類型、廣告只存檔。標題優先取《…》裡的文字。登入憑證、下載簽章與臨時存取碼不讀出。擁有者解析過的影片存在 `downloadstarry_video_details`，可在 `/settings` 匯出表格。
- 上傳中斷不會自動重試，避免 YouTube 出現重複影片。

## 其他上傳平台

同一支影片只下載一次，再由 `worker/platforms.js` 同時傳到乾淨世界、Odysee 與 Google 雲端硬碟。授權由繁星捕手自己保管（見下面的「平台授權」）。

| 平台 | 傳輸方式 | 選「不公開」時 | 怎麼連接 |
|---|---|---|---|
| 乾淨世界 | TUS 續傳，每段 10 MB | 不公開是 `unlisted`，私人存成草稿；封面必填 | `/settings` 按「連接」，用乾淨世界帳號登入 |
| Odysee | asynqueries＋TUS，每段 50 MB | `c:unlisted`，附簽名連結 | `/settings` 貼上 auth_token |
| Google 雲端硬碟 | 官方續傳協定，每段 32 MB（`worker/drive.js`） | 一律只有本人看得到 | `/settings` 按「連接」，選自己的 Google 帳號 |

- 除了明確選「公開」，任何平台都不會公開。
- 留言與按讚一律關閉（擁有者 2026-12-24 指定），沒有開關：Odysee 用標籤 `c:disable-comments`、`c:disable-reactions-video`；乾淨世界用 `comment_disabled`，官方 API 沒有按讚的開關；YouTube Data API 兩個都不能設定，只能由擁有者在 YouTube Studio 設定頻道的預設值，或在內容頁批次修改。
- 乾淨世界的規格在 https://www.ganjingworld.com/developers/ 。授權頁出現「Invalid Request」通常是應用程式還沒通過審核、被停用、App ID 不對，或回呼網域不在 Redirect Domain Allow List；更新授權憑證 30 天沒用過就會失效，要重新連接。
- 播放清單以 YouTube 的選擇為準，其他平台用同樣的名稱對應，沒有就自動建立；失敗只提醒，不影響上傳結果：
  - 乾淨世界：官方 playlist API，應用程式要有 `playlist.read`、`playlist.write`。
  - Odysee：`collection_create`／`collection_update`。清單一定是公開的，所以只收「公開」的影片（官網也這樣限制，見 odysee-frontend 的 `isClaimAllowedForCollection`）；其餘的把清單名稱寫在標題最前面，用「 | 」隔開（`web/js/fields.js` 的 `shelved`，擁有者 2026-12-25 指定），網址只用原本的標題；上傳本身不限，不公開和私人都可以。
- 每一段都可以續傳；整個上傳失敗時不自動重來，避免出現重複影片。再按一次「一鍵上傳」只會補傳失敗的平台。
- Google 雲端硬碟：
  - 只要求 `drive.file` 權限，看得到的只有這個程式建立的檔案。Google Cloud 專案要先啟用 Google Drive API；登入的回呼網址見「平台授權」。
  - 自動同步的影片，每個帳號一個資料夾，名稱由擁有者決定（`driveFolder`，沒填就和帳號同名）。資料夾用帳號編號認（`openHome`），改名時就算剛好有一輪在跑，也不會多開一個；存過影片以後，API 只改帳號名稱不會動到資料夾（網頁上兩個同名時會一起改）。以前用名稱認的，第一次會補上記號，並把散在別處的檔案搬回來、把搬空的資料夾丟到垃圾桶（`tidyHome`，只做一次）。`drive.file` 權限放不進使用者自己建立的資料夾，所以資料夾由程式建立；建好以後可以在硬碟裡搬到任何地方。
  - 一鍵上傳存在資料夾「繁星捕手」，播放清單變成裡面的子資料夾。
  - 檔名是「原發布日期 標題」，說明放在檔案的說明欄，建立與修改時間都是原發布時間。
  - 資料夾與影片用 `appProperties` 做記號：使用者改名、搬動都認得；上傳中斷後會先找有沒有傳上去，不會重複。
  - 空間不夠時只暫停這個平台。剩不到 300 MB 就不再下載，免得白花查詢費；清出空間後自動補傳。中斷連接只刪除這裡的授權，不向 Google 撤銷，否則同一個帳號的 YouTube 授權會一起失效。
- Odysee 的登入主機 `api.odysee.com` 會擋掉從 Cloudflare Workers 發出的連線，也不允許其他網站從瀏覽器登入，所以只能由使用者貼上 auth_token；驗證與上傳走 `api.na-backend.odysee.com`。
- Odysee 沒有公開的上傳 API 文件，流程依官方技術參考（https://odysee.com/$/llms.txt ）與官網前端。它改版時最可能先壞的是這一段。發布需要帳號裡有少量 LBC。

### 平台授權

2026-12-24 起，YouTube、Google 雲端硬碟、乾淨世界、Odysee 與 TikHub 的授權都由繁星捕手自己保管，不再經過繁星共振：

- 加密後存在 `downloadstarry_connections`，只有 `TOKEN_ENCRYPTION_KEY` 解得開（`worker/vault.js`）。**這把金鑰不可以換掉或刪除**，否則每個平台都要重新連接。
- 各平台的呼叫在 `worker/connections.js`、`google.js`、`youtube-api.js`、`gjw.js`。
- 登入後回來的網址（`worker/google.js` 的 `CALLBACKS`）：Google 是 `https://download.starry.phd/auth/google`，乾淨世界是 `https://download.starry.phd/auth/gjw`。平台那邊還沒登記新網址時，自動改用以前登記的 `sync.starry.phd`，由繁星共振轉送回來。
- 切換用的 `worker/move.js` 與兩個 service binding（`YOUTUBE`、`PLATFORMS`）暫時留著：把 `downloadstarry_connections` 裡 `moved` 那一筆的 `accountId` 改成 `yes` 以外的值，一分鐘內會切回繁星共振。兩個新網址都登記好、確認正常以後，再一起刪掉。

## 微信視頻號

微信給網頁的影片只有少數幾個版本，`server/wechat_quality.py` 會逐一量出實際解析度再挑最高的。網址帶有簽章，不能自行改成更高畫質；常見的上限是 1024×576 或 1280×720。

更高的畫質只有登入的微信 App 拿得到，有兩種來源，之後的流程相同：

- **TikHub**（`worker/original.js`）：擁有者在設定頁接上 TikHub 後，貼上分享連結就會同時讀網頁版（欄位最完整）與 App 版（畫質最好）並合併，每支 0.01 美元。回應的 `source` 是下載用的網址，也記在 `downloadstarry_original_links`：同一支影片（用發布時間、帳號、標題認，不同的分享連結也算）重貼時先試舊網址，自動同步的帳號則用清單附的網址，都不收費。雲端硬碟裡已經有的（`worker/copies.js`）最優先，`source` 是 `/backup/來源/影片`，只有擁有者能用；Worker 換上檔案編號與授權後才交給容器（`server/drive_copy.py`），網頁與記錄都看不到授權。檔案壞了就丟進垃圾桶再重貼：改用還沒過期的網址重抓並重存，一樣不收費。付費抓過的影片記在 `downloadstarry_sync_files`（`paste-使用者`），由排程存進資料夾「繁星捕手」。沒有免費的來源時回報金額（`original_price`），擁有者在確認視窗同意後（`original: "pay"`）才查一次。`original_charged` 表示這次有沒有付費。拿不到 App 版時，網頁會先問要不要改用畫質較低的網頁版。微信自動同步也用同一份資料。`original: true` 永遠不會扣款。
- **res-downloader**：不付費，但要開電腦。

res-downloader 的做法來自 [res-downloader](https://github.com/putyy/res-downloader)：它在使用者的電腦上當代理，攔下電腦版微信頁面裡的 `objectDesc.media[0]`（網址、`urlToken`、`decodeKey`、畫質清單）。雲端沒有登入的微信，無法自己取得這份資料，所以由使用者把它的「复制数据」貼進來：

- `web/js/platforms.js` 的 `capturedUrl` 轉成 `影片網址#key=…&title=…&cover=…&formats=…`，之後的流程與一般連結相同。
- `server/wechat_capture.py` 只接受微信影片網域，逐一量出原始版本（只留 `encfilekey` 與 `token`）和清單中的每個畫質，挑最高且不超過 512 MB 的（TikHub 給的網址帶有簽名，只能用 `basedata` 清單裡的畫質，去掉參數會被回 400，所以不試原始版本）。清單裡只要有一個畫質因為連線問題量不到，就回報錯誤、稍後再試，不會悄悄改用較低的；下載後用 ISAAC64 解開前 128 KB。
- 這種網址會過期且帶有授權：不寫進說明、收藏、回報或欄位存檔；下載紀錄只留標題與時間。
- 給使用者看的操作步驟在 `/settings`。

支援 `https://weixin.qq.com/sph/...`。以騰訊元寶登入解析，登入 Cookie 存在 Worker Secret `YUANBAO_COOKIE`，只會送給騰訊元寶官方 API。出現「騰訊元寶登入已過期」時，重新登入元寶並更新這個 Secret，再等容器休眠（約 2 分鐘沒有人使用）後重新啟動就會生效。

## 微信自動同步

設定頁的「微信自動同步」分成兩個獨立的階段，各有一個開關：

1. **存到 Google 雲端硬碟**（`backup`，預設打開）：帳號的全部影片都存，不篩選。可以另外打開「自動檢查新影片」（`checkHours`，要付費，預設關閉）。
2. **同步到影音平台**（`publish`，預設關閉）：擁有者設好條件再打開，把雲端硬碟裡的檔案傳到 YouTube、乾淨世界與 Odysee。合集變成播放清單（名稱是「帳號名稱-」加上繁體的合集名稱；開頭跟著帳號名稱，不能自訂，見 `prefixOf`；單一清單可以自己取名）。每支影片在每個平台的結果都記在 `done`，關掉再打開、改條件、換平台都從原本的進度接著傳。

**會花錢的操作一律先跳出確認視窗**（擁有者的規定）：網頁用 `web/js/pay.js` 的 `agree()` 顯示金額，同意才送出 `pay: true`；伺服器用 `requireConsent` 檢查，沒有同意就回 402。新增任何付費的步驟都要走這兩個地方。

| 檔案 | 內容 |
|---|---|
| `worker/tikhub.js` | 讀取帳號的合集與影片。微信沒有對外提供清單，所以用付費服務 [TikHub](https://docs.tikhub.io)，每次 0.01 美元；規格在 https://api.tikhub.io/openapi.json 。金鑰由繁星共振加密保存（`platform_tokens` 的 `tikhub`）。 |
| `worker/sync.js` | 排程每 5 分鐘執行一次 `tick`：讀清單，同時把已經讀到的存到雲端硬碟（第一階段）；整份讀完後先上傳（第二階段），剩下的時間繼續存。三件事各自出錯各自暫停（`state.stuck`）。 |
| `worker/backup.js` | 雲端硬碟裡的備份：影片、封面，以及上傳要用的標題與說明（`downloadstarry_sync_files`）。 |
| `worker/copies.js` | 貼連結時使用雲端硬碟裡的檔案，並把付費抓過的影片排進去存。 |
| `worker/sources.js` | 設定頁用的 `/api/sync`。 |
| `web/js/cost.js` | 「會用掉多少」：會用到 YouTube 額度或 LBC 的按鈕，確認視窗一律放 `costBox()`。 |
| `worker/videos.js` | 影片庫（`/videos`）與其他 App 用的影片清單：狀況、搜尋、篩選。 |
| `worker/quality.js` | 「檢查畫質」：逐支向 Google 核對實際檔案是不是微信列出的最高版本，一次 100 支，不付費。不是的馬上重抓。 |
| `worker/record.js` | 影片旁邊的資料檔（同名的 .json）與說明的內容。同步到平台時以資料檔的「中文欄位」為準，雲端硬碟的「說明」只給人看。 |
| `web/js/fields.js` | 欄位對應：每個中文欄位在三個平台放到哪裡（專屬欄位或說明）、原廠設定，以及實際填入的內容（`fill`）。網頁的預覽和伺服器的上傳用同一份。 |
| `web/js/overview.js`、`worker/overview.js` | 「總覽與重複影片」：帳號頁最上面的一列，點開才算。所有帳號並排比較，並用標題、說明、長度與發布日期找出重複的影片（規則與依據寫在檔案開頭，2026-12-25 用正式資料核對：跨帳號 261 組）。文字相符八成以上的自動只傳一支（擁有者 2026-12-25 指定）：已經傳過的優先，再來是檔案較大的，擁有者可以改（`downloadstarry_sync_picks`）。不傳的記在 `downloadstarry_sync_spares`，由 `worker/sync.js` 的 `spare` 擋下，檔案都留著。打開總覽、要開始傳之前與每 6 小時重新比對一次。讀清單時認得同一個檔案的是 `worker/repeats.js`。 |
| `web/js/fixed-card.js` | YouTube、Odysee 固定欄位的視窗與確認。可以填的欄位和值在 `web/js/fields.js` 的 `FIXED`。 |
| `worker/fields.js` | 擁有者存的欄位預設（`downloadstarry_preferences` 的 `fields`）與預覽用的範例。 |
| `worker/sort.js`、`worker/suggest.js` | 整理分類（`/sort`）：對沒有分類的影片提出前三個適合的分類，由擁有者決定；也能新增分類、移出來。不查微信、不付費。 |
| `worker/repeats.js` | 核對重複的影片：同一個檔案只存一次、只上傳一次，並列出舊檔的位置。 |
| `worker/privacy.js` | 「全部改成私人」與恢復。 |
| `worker/rewrite.js` | 更新影片資訊（`/rewrite`）：把已經上傳的影片換成最新的欄位對應，不重新上傳影片。 |
| `worker/simplified.js` | 繁簡對照（取自 OpenCC 的 TSCharacters），只用來搜尋。 |
| `downloadstarry_sync_*` | 帳號、合集、合集裡有哪些影片、每支影片在各平台的結果，以及暫存的下載網址。 |

- 對方新開合集時，下次讀合集（有新影片時，或每週一次）會自動加入，並推播通知擁有者；設定頁顯示 30 天。
- 花費：每次付費查詢依用途記在 `downloadstarry_tikhub_usage`，再用 TikHub 官方的每日次數（免費）補上沒記到的（逾時但已扣款、記帳功能上線以前）。視頻號不適用階梯折扣，每次固定 US$0.01。
- 帳號的影片清單要讀到空的那一頁才算讀完：TikHub 的 `upContinueFlag` 一直是 0，不能用。整頁都重複就停，避免一直付費；`state.listed` 是有沒有從頭到尾讀過，沒有就會自動補讀。
- 每次查詢拿到的完整資料都存在 `downloadstarry_sync_raw`（去掉下載授權、金鑰與其他使用者的名單），長期保存：以後要改用或增加欄位時從這裡讀，不必再付費。下載網址另外保存，會過期。
- 標題：優先用創作者在微信填的標題（原始資料的 `objectDesc.shortTitle`，只有 TikHub 的 raw 回應有），沒有填才從說明判斷（《…》或第一行）。
- **改設定要先確認**（擁有者的規定）：頁面上的修改先記在草稿（`sync-card.js` 的 `draft`、`listDraft`），畫面下方列出「原本 → 改成」，按「確認修改」才送出；開關與預設頻道用確認視窗。新增設定時要在 `SETTINGS` 補上名稱。例外是「要傳哪些影片」的篩選條件（`filters.js`）：擁有者要求直接儲存，不必確認，畫面上有「復原」可以退回；存不到時改回原本的條件並說明。
- 多個帳號（`/accounts`）：每一輪平分時間，提早做完的把時間讓給還沒做完的，後加入的帳號才不會等到下載網址過期。加入時沒有取名就叫「微信＋視頻號的名稱」，帳號名稱不能重複，資料夾與播放清單才不會混在一起。
- **每支影片只能屬於一個播放清單**（擁有者 2026-12-25 指定）：寫進 `downloadstarry_sync_members` 一律要加 `unfiled` 這個條件（`worker/sync.js`），先放進去的留著，所以微信把同一支放進第二個合集、或擁有者放好以後微信才分類，都不變。擁有者可以在影片庫勾選影片改分類，微信分好的也能改（`/sort` 的 `move`，`worker/sort.js`）；重讀微信清單不會改回去。沒有寫 `move` 就放進第二個分類會被擋（`onlyOne`）。自己建立的分類（編號是 `own-` 開頭）可以改名和刪除。選分類的視窗（`web/js/placing.js` 的 `pick`）會列出所有視頻號的分類並寫出來源與支數，選了別的視頻號的，就在這個帳號建立同名的一個：每個帳號的分類、播放清單、資料夾各自分開，不共用。已經上傳的換到新的播放清單以後，YouTube 會從原本的拿掉（`leaveYouTube`，只動程式自己放的，每支約 100 點額度）；乾淨世界要自己移除。Odysee 標題上的名稱記在 `done.odysee.shelf`；改分類時由 `followMoves`（`worker/rewrite.js`）排進「更新影片資訊」換掉，每支約 0.0007 LBC。
- **沒有明確分類的影片不會傳到影音平台，也沒有開關可以略過**（擁有者 2026-12-24 指定）。分類是微信的合集，或擁有者在「整理分類」放好的；至少要有一個分類是勾選的才傳（`included`，`worker/sync.js`）。沒有分類的在網頁上是「待分類」（`excluded.unsorted`、影片庫的 `state=unsorted`），放進有勾選的分類以後，下一輪就自動接著傳。「其他」「未分類」這類名稱不能當分類（`web/js/category.js`）。存到雲端硬碟不受影響。
- 單次同步（`worker/once.js`、`web/js/once.js`）：第二階段關著時，擁有者按一下，選好這次傳幾支，傳完自動停，開關不會打開（擁有者 2026-12-24 指定）。要傳哪些在按下去時就選好（`downloadstarry_sync_turns`），之後多出來的影片不會跟著傳；每天的上限照樣算。進度記在 `settings.once`，按停止或打開第二階段就清掉；有失敗的按重試，會接著同一次傳。
- 已傳、還沒傳：連接中的平台都有了就算已傳（`sent`，`worker/sync.js`），只差放進播放清單的也算。網頁上的「會傳 N 支」只算還沒傳的，播放清單後面的數字是「已傳/符合條件的」；符合條件的是 0 支時不顯示紫色勾選（`web/js/filters.js`），設定留著，條件放寬就回來。之後才連接的平台要補傳時，才會再算進還沒傳的。
- 加入帳號：貼任何一支影片的分享連結，或影音號 ID。TikHub 用微信搜尋來找 ID，有些帳號（例如安利）會查不到，所以網頁只教分享連結。
- 流程：合集 → 每個合集的影片 → 帳號的所有影片 → 存到雲端硬碟；第二階段打開後，先比對 YouTube 頻道已有的，再上傳。每讀一頁就存進度，中斷了從同一頁接著讀。
- **同一支影片不再付費查詢第二次**（擁有者的規定）。影片只從兩個地方取得：
  - 下載網址：清單查詢每一頁都附上約 15 支影片的網址與解密金鑰（兩者必須來自同一次回應），存在 `downloadstarry_sync_links`，滿 30 天一定清空。微信沒有公布能用多久，所以直接試。組成 `網址#key=…&time=…&author=…` 交給 `server/wechat_capture.py`，之後和「一鍵上傳」用同一套程式。
  - 雲端硬碟的備份：有備份就優先用。乾淨世界規定要有封面，所以封面也存一份，放在影片旁邊。
  - 檔案的放法：影片是「發布日期 時間 標題.mp4」，封面放在旁邊，檔名相同，多一個 `-cover`（時間用來分辨同名的影片）。有合集的放進合集的資料夾，沒有合集的放進「未分類／2026-12」（發布月份），免得一個資料夾有上千個檔案。程式認的是檔案上的記號，不是檔名，擁有者可以自由改名或搬動。以前存的由 `pairCovers` 自動整理，不必重新下載。
  - 都沒有時標成失敗並說明原因。設定頁的「馬上再試」與「重試失敗的」都不收費；只有「現在檢查」與自動檢查會查詢。
- 篩選（`batches`）：只影響第二階段。擁有者可以依合集、長度、發布日期或標題分批，例如先傳 3 分鐘以上的，再傳 1 分鐘以上的；由上往下傳，同一批裡再照發布時間。都不符合的由 `rest` 決定最後要不要傳。執行到一半改了，下一支就照新的；不讀清單，也不會重複處理。
- 資料夾：檔案照視頻號的合集分資料夾（用合集編號認，擁有者可以改名），沒有合集的在「未分類」；沒有勾選的合集也照分。放好的合集記在 `done.gdrive.lists`；還沒放好的（以前存的、後來才加進合集的）每一輪最多搬 100 個，全部放好後記下 `state.arranged`，下次讀完合集才再看。
- 第一次讀清單：一邊讀、一邊存。先讀 600 支（`AHEAD`），之後雲端硬碟存到讀到的 70%（`SAVED`）才付費讀下一頁，讓下載網址在過期之前用掉。看的是儲存進度，不是時間。還在讀清單的帳號排在最前面；上一次排程還沒做完時，下一次會等著接手，中間不會空著。清單還差很多就中斷時，隔一陣子再試，不當作讀完。
- 畫質：微信清單列出每個版本的檔案大小（`size_ps`），最高畫質的那個記在 `downloadstarry_sync_videos.best`。下載的檔案比它小超過 0.5%，就是拿到較低的版本：不收，隔一小時再試，試 3 次還是一樣才留下並在網頁標出來（`backup.lower`、影片庫的「不是最高畫質的」）。以前存到較低的，在網址過期前重抓，換掉同一個檔案的內容。
- 資料檔：帳號該存的影片都存完，就馬上在旁邊幫 `recordedAt = 0` 的檔案寫說明與 `.json`，不等其他帳號；其他帳號還在存影片時一次只寫 `SIDE` 個，把連線留給影片（下載網址會過期，資料檔不會）。第二階段不必等它：要傳到平台的那一支會先寫，只用資料庫裡的資料，不查微信也不付費。取得公開連結、加進合集、換成更高畫質時，把 `recordedAt` 改回 0 就會更新；擁有者改過的欄位會保留（和資料庫裡上次寫的不同，就記在 `own`）。
- 欄位對應（`settings.fields`）：每個平台各自勾選要放的欄位。平台有專屬欄位的放進去（標題、標籤、封面、日期、播放清單），沒有的一律寫在說明的【原始資料】。微信的「AI 標示」（作者聲明或微信判斷的都算）填進 YouTube 的 `containsSyntheticMedia`。每支影片固定加上一段文字與標籤（`settings.extras`，`{ending, tags}`）：所有平台強制共用同一份，不能各平台分開設定，之後新增的平台自動套用（擁有者 2026-12-25 指定；以前每個平台各存一份的，讀取時由 `cleanExtras` 合併）。說明超過 5,000 bytes 時只縮短說明文字，資料與固定的文字不會被切掉。要增加欄位時，在 `web/js/fields.js` 加一行，並在 `worker/record.js` 的 `read()` 填值，之後把 `recordedAt` 改回 0，資料檔就會更新。
- 運算時間：一次排程最多用 30 秒 CPU。背景上傳不可以逐塊經過 JavaScript（`countedBody` 不給 `onBytes`），否則一輪轉幾 GB 就會被中止。處理中的帳號每分鐘續一次鎖定，被中止時 3 分鐘內由下一輪接手。
- 影音服務重新啟動（部署新版時一定會發生）：傳到一半的影片算試過一次，但不算連續失敗，停一分鐘後同一輪就接著存。
- 隱藏（`settings.hidden`）取代移除：排程完全不處理，紀錄全部留著。沒有移除帳號的 API。
- 重複的影片：每讀到一頁清單就核對擁有者的所有帳號，和新增影片在同一個 batch，影片才不會在核對之前就被拿去存。檔案指紋（微信的 `md5Sum`）相同的標成 `skipped`，不存也不上傳；第一份還沒有分類時，就用它的合集。說明和長度相同但檔案不同的只列為「疑似」，照樣存，因為下載網址過期以後要再付費才拿得回來。第一份是哪一支記在 `downloadstarry_sync_marks`，重複的記在 `downloadstarry_sync_repeats`。以前就存了兩份的只列出來，不刪。兩支並排列出雲端硬碟的位置與視頻號連結；視頻號連結要向 TikHub 付費取得（每支 US$0.01，擁有者同意才查），存在 `downloadstarry_sync_shares`，只付一次。
- 第一階段：每一輪先上傳，剩下的時間同時存 4 支，不算在「每天最多」裡。同一支試 3 次就放棄，由擁有者決定要不要重試。擁有者自己從硬碟刪掉的不會再存，除非他重貼連結或按重試。第二階段輪到還沒存的影片時，會先存再傳。
- 檢查新影片：自動的要擁有者打開（預設不檢查），平常只查詢一次（帳號最新的影片）；有新影片或滿一週才讀合集，而且只重讀數量有變的。**一次檢查最多付費查 5 次**（`CHECK_LIMIT`，也是確認視窗上的最高金額），沒讀完的記在 `state.rest`，下次接著讀。新影片優先上傳，不受「每天最多」限制。
- 平台：預設 YouTube、乾淨世界與 Odysee，每個平台的開關直接放在第二階段最外層（擁有者 2026-12-25 指定），撥了先確認才生效，至少留一個。後來才選或才連接的平台會補傳：第二階段打開時由排程（`connect`）認得，關著時在換平台或按單次同步的當下認得（`relink`，2026-12-25 以前單次同步不會補傳）。Odysee 的頻道每個帳號分開指定（`odyseeChannel`），可以和一鍵上傳用的不同；沒有指定就先不傳，因為發布會寫進區塊鏈，傳錯頻道很難收拾。乾淨世界沒有 `playlist.read`／`playlist.write` 權限時先不上傳，免得影片進不了清單；開通後自動補傳。
- YouTube 頻道每個帳號分開指定（`youtubeChannel`，空的是主要頻道）。換頻道時會重新比對新頻道已有的影片；由同步傳到原本頻道的不重傳。
- `bytes` 是還沒存到雲端硬碟的影片大約多大，依長度估計（實測平均每秒約 150 KB），網頁用它提醒空間不夠。
- 避免重複上傳：
  - 說明裡的「原發布時間：」（精確到秒）用來認出頻道上已有的影片；沒有這一行的用標題比對，每個標題只對應一次。**不要更改這一行的格式。**
  - 其他平台比對使用者自己的上傳紀錄。
  - 上傳到一半斷線時，YouTube 會先查頻道、Google 雲端硬碟會先找檔案，沒有出現才重傳；其他平台不能查，標成失敗，由使用者確認後按「重試」。
- 遇到問題時：
  - YouTube 每天有兩種額度：上傳 100 支，以及其他功能共 10,000 點（換封面 50、放進一份清單 50、建立清單 50、改資訊 50）。一支約用 100 點，所以多半是點數先用完，一天約 80～95 支（2026-12-25 實測 84 支）。封面剛好碰到用完時記 `done.youtube.bare`，恢復後由 `dress` 補上，不重傳影片。
  - 各平台各等各的：額度、授權或餘額有問題只暫停那一個平台，其餘照常傳，恢復後再補（2026-12-25 以前，YouTube 額度用完時新影片連其他平台也不傳）。YouTube 的額度停到太平洋時間午夜。
  - 今天還能傳幾支（`/api/quota`，`worker/quota.js`）：YouTube 沒有提供查詢，每次呼叫由 `metered` 記進 `downloadstarry_quota`；Odysee 沒有每日上限，看 LBC 餘額。
  - TikHub 金鑰或餘額有問題：讀清單停 6 小時，或等使用者按「馬上再試」；兩個階段照常。
  - 單支影片失敗：最多試 3 次。連續 3 支失敗，那個階段就先停一陣子。影音服務正在重新啟動時只等 1 分鐘，不算影片失敗。
- 短影片：`skipSeconds`（預設 40）以下的不上傳（雲端硬碟照存），0 是全部都傳。長度取自清單，清單沒有寫的在下載前量；改了設定會立刻重新計算，不必重讀清單。`maxSeconds` 以上的、標題有 `without` 任何一個字的、# 標籤符合 `withoutTags` 的也不上傳（「中國」是標籤裡有這些字，「#中國」是剛好這個標籤；標籤存在 `downloadstarry_sync_videos.tags`，篩選時不必多讀別的表）。網頁的數量在瀏覽器裡算：打開時用 `POST /api/sync/{id}/figures` 讀一次每支影片的長度、清單與狀態，拖拉時間軸（`length.js`）時由 `tally.js` 重算，不查資料庫。`tally.js` 的規則要和 `sync.js` 的 `included` 等一致，`tests/sync.test.js` 會逐一比對。時間軸下面固定三行標題，「看全部」列出每一支（`titles.js`），照上傳的順序；標題打開時用 `GET /api/sync/{id}/titles` 讀一次，之後只拿新增的。其他 App 可以用 `POST /api/sync/{id}/preview` 試算。
- 整理分類（`/sort`）：微信那邊沒有分類的影片，拿已經分好的影片當範例，找最像的 15 支看它們在哪個分類，列出前三名。依據的順序由擁有者指定：1. # 標籤，2. 標題，3. 說明文字。放進分類就是在 `downloadstarry_sync_members` 加一筆，另外記在 `downloadstarry_sync_sorted`（只有這裡的可以移出來；`filed` 是雲端硬碟的檔案搬好了沒）。重讀微信的清單只增不減，不會蓋掉；自己新增的分類（`own-` 開頭）不會拿去查微信。檔案由 `sync.js` 的 `refile()` 搬，還在存影片的帳號等存完才做。標題、標籤、說明都沒有線索的，另外列在「看不出來」。
- 影片庫（`/videos`）：每支影片標示已同步、部分同步、未同步、同步中、異常或不同步，並列出各平台的結果；可以搜尋、篩選、分享到 LINE（私人影片和雲端硬碟的不提供）。資料來自 `GET /api/sync/{id}/videos`，其他 App（例如行動大學）也用它。
- 更新影片資訊（`/rewrite`，擁有者 2026-12-24 指定）：改了「欄位對應」以後，已經上傳的影片不會自己變；勾選一批，按確認，就把標題、說明、標籤、封面、日期整份換成最新的。
  - 內容用和上傳完全相同的程式算出來（`Run.request`），來源是雲端硬碟的 `.json` 與 `-cover`，不查 TikHub。讀不到雲端硬碟時不會改，免得用不完整的資料蓋掉平台上的。
  - 要改的記在 `downloadstarry_sync_rewrites`，按下確認就馬上開始（`sync.js` 的 `hurry`），頁面開著時一直接著改（`go`，網頁的 `keepGoing`，最多十分鐘）；關掉頁面以後由排程接手，排程最多用掉一輪一半的時間，其餘留給存影片。每一項最多試 3 次。
    2026-12-25 以前只先改 6 秒就等下一次排程，兩支影片等了 5 分鐘。
  - 每支影片記著是用哪一份欄位對應傳的（`done.<平台>.form`），和現在的不同就顯示「可更新」。
  - YouTube 改文字 50 點、換封面 50 點，和上傳共用一天 10,000 點；用完就和上傳一起停到額度重新計算。內容已經相同的不重送。
  - 播放清單（`place`）：可以一起或只放回現在分類的播放清單，給在 YouTube 刪掉錯誤清單的時候用。清單不見了就用現在的帳號名稱重建（`fileYouTube`），已經在裡面的不重複放，不會移出別的清單。剛建立的清單 YouTube 可能還沒列出來，所以在 `state.made` 記 30 分鐘，免得再建一份。
  - YouTube 固定欄位（`settings.fixed`，擁有者 2026-12-24 指定）：微信沒有的資料（影片語言、標題和說明的語言、類別、付費宣傳、授權、允許嵌入）指定一次，每支影片都填一樣。之後上傳的自動填；已經上傳的可以一次全部寫進去（`videos: "all"`、`info: false`、`fixed: true`），只動這幾項，不讀雲端硬碟。填好的記在 `done.youtube.fixed`，和現在指定的不同就顯示「可更新」；沒有指定的欄位不碰。
  - Odysee 固定欄位（擁有者 2026-12-25 指定）：語言、授權、下載按鈕、小費和助推，做法和 YouTube 相同，記在 `done.odysee.fixed`。下載與小費是 Odysee 自己的標籤（`c:disable-download`、`disable-support`），改的時候其他標籤原樣留著。押金、價格、限制內容不做：要用 LBC、只有公開影片能設、要先開頻道會員。
  - Odysee 每改一支會從帳號裡扣 LBC 手續費（2026-12-25 查鏈上紀錄，兩支各約 0.0007 LBC），確認視窗會寫出大約多少；內容已經相同的不送。
  - LBC 的算法（2026-12-25 查鏈上紀錄）：手續費照交易的大小，1,000 bytes 約 0.0005 LBC。上傳一支押 0.001（刪除影片時退回）加手續費約 0.00055；改資訊、改瀏覽權限都是整份重寫，每次約 0.0007。公開影片放進播放清單要更新整份清單，清單越長越貴（239 支的約 0.0031）。Odysee 錢包頁已公告 LBC 會停用、改用 AR，停用時上傳與更新的做法要跟著改。
  - 影片地點、字幕認證、自動章節、Shorts 重混、留言、片尾、資訊卡這些，YouTube 的 API 不能寫，只能請擁有者到 YouTube Studio 改。
  - 送 `status` 可能清掉「AI 聲明」（YouTube 讀取時不回報），所以沒有要改授權或嵌入時整個不送。
  - 不會動到：瀏覽權限、預約時間、影片分類，以及在 YouTube Studio 自己勾的「變造或合成內容」。乾淨世界的更新 API 要整份送，所以用建立時保存的完整資料改。
- 全部改成私人：`POST /api/sync/{id}/privacy`，`{"action": "hide", "confirm": "全部改成私人"}`、`restore` 或 `stop`。
  - 只有本人登入網站才能用，API 金鑰會被拒絕；網頁有兩個確認視窗。
  - 開始後同步會暫停，之後上傳的也是私人。由排程分批處理，YouTube 改一支要 50 點，一天大約 200 支，和上傳共用額度。
  - 原本的狀態記在每支影片 `done` 的 `was`，恢復時還原。平台不接受的記在 `refused`，不會擋住其他影片。
  - 乾淨世界的 `content/update` 沒有帶到的欄位會被清空，所以上傳時把整份資料存在 `downloadstarry_gjw_records`，改的時候原樣送回。Odysee 用標籤（`c:private`）控制，資料已經寫進區塊鏈，不能保證完全收回。
- YouTube 每天最多接受 100 支上傳，所以「每天最多」的上限是 80。0 是不限：一直傳到 YouTube 說額度用完，隔天繼續；那天的一鍵上傳也會沒有額度。

## 設定

Worker Secrets：`AUTH_PASSWORD`（至少 20 字元，Worker 與容器之間的內部驗證，不是訪客密碼）、`YUANBAO_COOKIE`、`VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT`、`TOKEN_ENCRYPTION_KEY`（32 bytes 的 base64，加密平台授權用，不可以更換）。不要把 Cookie 或金鑰提交到 GitHub。

容器為 1 台 `basic`（1 GiB 記憶體、1/4 vCPU、4 GB 磁碟），閒置 2 分鐘休眠。單一檔案上限 512 MB；最多同時處理 2 個下載，其餘排隊；完成的檔案保留 15 分鐘。用量費率見 https://developers.cloudflare.com/containers/platform/pricing/ 。

## 部署

部署前一定先跑測試（`wrangler.jsonc` 的 `build`），沒過就不會上線。

D1 照讀到的列數收費。`tests/d1.js` 會看每一條查詢的執行計畫，為每一支影片重複讀整個帳號的，測試直接失敗。逐支影片找合集一律用 `worker/sync.js` 的 `MEMBERS`（指定索引）。頁面自動更新一律用 `web/js/dom.js` 的 `keepFresh()`：處理中 15 秒、平常 60 秒、十分鐘沒操作 5 分鐘，在背景時停止。

Workers Builds 會在推送後自動建置。**先部署 `projects/starry-sync` 與 `projects/starry-guard`，再部署這裡**，否則 service binding 找不到對應的方法。

用量異常時，`projects/starry-guard` 會在 `starryguard_state` 寫下 `pause:download`；`worker/guard.js` 看到就停止排程，除了單支下載以外的 API 都回 503（`PAUSED`），直到擁有者在設定頁按「恢復」。

## 測試

```sh
pip install -r requirements.txt pytest && python -m pytest -q
pnpm install --frozen-lockfile && pnpm test
pnpm exec wrangler deploy --dry-run --containers-rollout=none
```

平台可能拒絕雲端主機、要求登入或限制部分影片；通過程式測試不代表每支影片都能下載。
