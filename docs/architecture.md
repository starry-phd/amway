# 繁星回聲 v4 架構

程式全部在 `app/`。3.x 舊版在 2026-12-24 切換時刪除，要查可以看 git 記錄。部署、還原、費用看 `docs/deploy.md`。

```
app/shared/            伺服器與網頁共用的純規則：獎銜、權限、電池單位、時間、資料型別
app/server/index.ts    唯一入口：/media、/api、引導頁、網頁、排程
app/server/core/       登入身分、權限登記、帳本、簽章、會員、錄音、檔案
app/server/modules/    一個功能一個檔，匯出 Module（routes、jobs），在 modules/index.ts 登記
app/server/db/         資料庫升級（只新增，不刪除不改名）
app/web/core/          請求、快取、登入、主題、站內網址
app/web/ui/            共用元件與提示、確認視窗
app/web/player/        全站唯一的播放器
app/web/features/      一個功能一個資料夾
app/web/skins/         可以替換的介面（3D 星際、水墨丹青、金色劇院、霓虹夜市、黑膠時光、黏土樂園、紙雕天燈、至尊簡約），怎麼新增看裡面的 README.md
tests/support/app.ts   用正式資料庫結構跑整個伺服器的測試工具
scripts/dev.mts        本機預覽（假會員、記憶體資料庫）
```

## 規則

**伺服器**
- API 一律用 `route(方法, 路徑, 誰可以用, { body, query }, 處理函式)` 登記。輸入用 zod 驗證，中文錯誤訊息寫在 schema 裡。
- 身分只看 `context.viewer`，絕不相信請求裡自稱的 Email、會員代碼。
- 原始錄音檔不能輕易被用戶取得（擁有者的規定）：不做下載按鈕；`core/media.ts` 的播放網址只給播放器，直接打開或用程式抓都回 403；離線存檔要會員、每天有次數上限，存進裝置的切成小段放在 IndexedDB（`web/player/vault.ts`）。做到不容易找到就好，不加密。
- 要碰某一場錄音，用 `openTrack`（看得到就行）或 `openPlayable`（要能聽）。不要自己寫權限判斷。
- 電池增減只用 `record`（帳本）或 `reward`（互動獎勵，白金以上加倍）。`uniqueKey` 沿用舊格式，才不會重複發給已經領過的人。
- 回傳的資料一律是明確挑過的欄位，不把資料表整列丟出去。別人的 Email、電話、生日、直銷商編號、裝置代碼不出伺服器；頭像用 `people()` 給的網址。
- 出錯丟 `HttpError(狀態碼, 給人看的中文, 代碼)`。
- 一次查完，不要在迴圈裡查資料庫。大量代碼用 `json_each(?)`，D1 一個查詢最多 100 個參數。
- D1 照讀到的列數收費。測試執行過的每條 SQL，結束時都由 `tests/support/plans.ts` 看一次查詢計畫：子查詢與 JOIN 的內層一定要用到索引；會長大的表要整張讀，得在 SQL 裡寫 `/* 整表：原因 */`，而且只能用在後台、每天一次或有快取的查詢。沒過就不能建置，也就不能部署。
- 會付費的動作：伺服器用 `requireConsent()`（沒有 `pay: true` 就回 402），並檢查費用沒有超過 `usd`（視窗上寫的最高金額），再用 `logAdmin` 留下紀錄；按鈕寫「（需付費）」，確認視窗寫金額，按鈕寫「同意付費，…」。背景會付費的工作用 `ai/quota.ts` 設每日上限。
- 問 AI 講師（`ai/qa.ts`、`ai/library.ts`、`ai/questions.ts`）：把這位講師所有「提問的人聽得到」的逐字稿整份交給模型讀，不用關鍵字挑片段；字數上限在 `readingChars()`，一題的最高金額 `answerCostUsd()` 由它算出來。模型在句尾標 `[段落編號]`，伺服器核對後換成可以播放的出處。別人要每一場被引用的錄音都聽得到，才看得到那則問答。問題與回答存成 `authorBadge` 是 `AI_QUESTION`、`AI_SPEAKER` 的留言，不出現在心得區，也沒有心得獎勵。
- 每天能問幾次、每次幾顆電池（擁有者 2026-12-25 指定）：每一個獎銜分開設定，存在 `qa_settings` 的 `limits`（`shared/ai.ts` 的 `LIMIT_ROWS`、`DEFAULT_LIMIT`），後台「問 AI 次數與電池」可以改。沒有免費題數這種東西；訪客沒有電池，只算次數；擁有者不受限制。
- 問答的花費（`ai/budget.ts`，擁有者 2026-12-24 指定）：預設 0 元，只用 Cloudflare 每天的免費額度；擁有者打開花錢後，花到他設的一天上限就停，改用免費的。每一題先用最高金額在 `ai_spend` 佔位，問完換成實際用量。免費額度是整個帳號共用，所以剩多少要讀用量保全每五分鐘存的 `starryguard_state`（只讀，格式有測試守著），查不到就先不回答。其他工作呼叫 Workers AI 一律用 `runWorkersAi()`，才會記進同一本帳。
- 錄音圖卡的摘要（`ai/summary.ts`，擁有者 2026-12-25 指定）：背景從逐字稿整理，每 5 分鐘最多一場、一天最多 40 場，**只用免費額度**：當天整個帳號用超過 5,000 點、或查不到用量就先停，留給問 AI 講師。私密和隱藏的錄音不整理。圖卡的樣子在 `skins/<代碼>/poster.ts`。
- 用到的 AI 模型每週自動檢查一次（`ai/watch.ts`，擁有者 2026-12-25 指定）：要下架、變價或有新的 GLM 輕量版就通知擁有者，不自動更換。改用別的模型時，價格要寫進 `shared/ai.ts` 的 `PRICES`，用途要寫進 `modelsInUse()`。
- 「今天」用 `taiwanDay`、`taiwanDayStart`。
- 新資料表、新欄位寫成 `Migration`，欄位和用到它的資料搬移分成兩步。

**網頁**
- 伺服器資料用 react-query，跨頁狀態用 `createStore`。不寫直接改 DOM 的補丁。
- 顏色只用 `styles.css` 的色名（brand、ink、muted、surface、tint、line…），深色模式和 24 個主題就會自動正確。
- 先用 `ui/` 的元件；按鈕高度至少 44px，只有圖示的按鈕要有中文 label。
- 手機優先：360px 寬不能左右捲動；`grid` 要寫 `grid-cols-1`，否則長標題會撐破版面。
- 有八款介面，改頁面時每一款都要看過；`part(...)` 的元件由各款自己做，在 `skins/<代碼>/`。使用者做了什麼用 `cue('like')` 這類事件說出來，不要在頁面裡直接發聲或震動。
- 自動更新（`refetchInterval`）至少隔 15 秒，分頁在背景時停止；重試要有次數上限。
- 每個畫面都要有載入中、沒有資料、出錯三種狀態。刪除、花電池這類動作要先確認：按鈕在頁面上，用 `await confirm(...)`；按鈕在視窗裡、清單的某一列或展開的區塊裡，用 `ConfirmHere` 在原地確認。視窗裡面不再跳另一個視窗（`tests/layers.test.ts` 會檢查）。
- 文案用台灣繁體中文，說人話：按鈕寫出會發生什麼事，錯誤說明怎麼辦。

**測試**
- 用 `testApp()` 塞資料、`app.call('POST', '/api/…', { as: 'silver', body })` 打真的 API，驗證行為，不比對原始碼文字。
- `node --import tsx --test tests/<檔名>.test.ts`、`npx tsc --noEmit`、`npx vite build`

## 四種登入方式

Google、LINE、Apple、寰宇帳號（擁有者 2026-12-26 指定），一位會員可以全部連結，用哪一種登入都是同一個帳號、同一份紀錄。各家的網址、規定差別在 `app/server/core/oidc.ts` 的 `PROVIDERS`，對應會員的規則在 `app/server/modules/logins.ts`；名稱與順序在 `app/shared/logins.ts`。

- 認人只看對方給的固定編號，存在中央 `identities`（provider＋編號是主鍵）。一個編號只屬於一位會員，一位會員每一種只能有一個；不用名字、信箱合併，原本的會員登入後到「我的 → 登入方式」連結。已經是另一個帳號的，問他要不要合併（下一點）。
- 合併（`app/server/members/merge.ts`）：登入著 A、又剛用 B 的方式登入過，才問；同意後紀錄、收藏、心得、電池、登入方式全部搬到留下的帳號，另一個在中央標成 `merged`。只有「單純」的帳號可以併掉（沒有 Email、不是管理員、獎銜沒審核、沒用過別的繁星 App、沒有共同經營者），正式的一定留著；兩個都正式、或兩邊各連了同一種的不同編號，請管理員處理。新會員、填資料、獎銜送的電池一個人只算一次。新增存會員資料的表時，欄位名稱用 `MEMBER_COLUMNS` 裡的，合併和刪除會員才會自動帶到。
- 不存對方的憑證；授權碼不寫進紀錄（`wrangler.toml` 的 `redact_query_string`）。
- 中央 `users.primaryEmail` 必填又不能重複，LINE、Apple、寰宇不給信箱，所以放代用值 `<編號>@<方式>.invalid`；之後連結 Google 就換成真的 Email。要顯示或給別的程式用的信箱一律經過 `realEmail()`，不可以寄信過去。
- 合併前先把兩邊原本的資料存在備份儲存桶的 `echo-merges/`（存不成就不合併），萬一要拆回才還原得了。
- 寰宇照 <https://id.hglobal1985.com/handoff/echo>（代號 `echo`、不用金鑰；目前做到版本 2026-12-27.4）。
- 寰宇會給登入信箱，存在 `identities.providerEmail`，只能拿來聯絡：不可以拿來認人、找舊帳號、合併，也不可以寫進紀錄或 `primaryEmail`。
- 寰宇的 `previous_subs` 是會員中心確認過、同一個人以前的編號。只有一個編號有帳號，就登入那個並把現在的編號連上去（所以寰宇可以有一個以上的編號）；兩個都有，就登入 `sub` 的那個再問要不要合併。

| 方式 | 對方後台登記的轉回網址 | Cloudflare 的 Secret（沒放齊就不出現） |
| --- | --- | --- |
| LINE | `https://echo.starry.phd/auth/line` | `LINE_CHANNEL_ID`、`LINE_CHANNEL_SECRET` |
| Apple | `https://echo.starry.phd/auth/apple` | `APPLE_CLIENT_ID`（Services ID）、`APPLE_TEAM_ID`、`APPLE_KEY_ID`、`APPLE_PRIVATE_KEY`（.p8 內容） |
| 寰宇 | `https://echo.starry.phd/auth/hglobal` | 不用 |

## 和其他繁星 App 的約定

`app/server/ecosystem/` 掛在 `id.starry.phd` 的部分路徑（Cloudflare 路由指定，其餘路徑是另一個專案），別的專案會直接呼叫，改之前要一起改對方：

| 網址 | 誰在用 | 內容 |
| --- | --- | --- |
| `GET /auth/<app>` | 任意門、捕手、視界、共振、副官、感恩日記 | 登入頁，完成後帶一次性登入碼回到 `https://<app>/auth/callback?code=` |
| `POST /api/google-sync` | 繁星主站、任意門、心鏡 | Google 憑證換 `starry_id_session`（30 天） |
| `GET /api/ecosystem/session`、`POST /api/logout` | 全部 | 讀取、結束登入狀態 |
| `POST /api/apps/<app>/ticket` | 全部 | 產生登入碼。各 App 的伺服器直接從中央資料庫 `starry_app_auth_codes`（SHA-256）兌換 |
| `GET /starry-main-login`、`/api/starry-game/battery` | 繁星主站 | 登入小視窗、隕石遊戲 |
| `GET /api/apps/starry-mirror/session` | 心鏡網頁 | 24 小時通行碼 |
| `https://starry-id.internal/internal/starry-mirror/*` | 心鏡伺服器（service binding） | `verify`、`context`、`birthday`、`ai-activity`、`battery` |

會員能不能用某個 App 一律由 `ecosystem/session.ts` 的 `mayUse` 判斷，後台在 `/manage/apps` 開關。
