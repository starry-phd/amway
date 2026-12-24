# 部署、還原與費用

- 正式網址：https://echo.starry.phd（Worker `amway-echostars`，Cloudflare 帳號 starry.phd）
- 程式：GitHub `starry-phd/amway`。合併到 `main` 後 Cloudflare 會自動建置並部署。
- `id.starry.phd` 的部分網址（其他繁星 App 的登入、電池）也由這個 Worker 處理，清單在 `docs/architecture.md`。

## 部署前一定會做的檢查

Cloudflare 執行 `npm run build`，依序是型別檢查、全部測試、打包，任何一步沒過就不會部署。測試包含「D1 查詢計畫檢查」：
D1 照讀到的列數收費，每條查詢的內層都要用到索引（`tests/support/plans.ts`）。

本機：

```bash
npm ci
npm run build
npm run dev
```

`npm run dev` 用記憶體裡的假資料跑整個網站，不會碰到正式資料。

## 部署後檢查

```bash
npm run smoke
```

只讀公開內容。GitHub 在合併到 `main` 之後也會自動跑一次（「上線後檢查」）：

1. `scripts/wait-deploy.ts` 每 30 秒看一次正式站的 `/version.json`，等它變成這次提交的版本。最多等 20 分鐘，等不到就顯示失敗並說明原因，這時請看 Cloudflare 的建置紀錄。
2. 確定是新版才跑 `scripts/smoke.mjs`，沒過會再試兩次。

`/version.json` 是打包時寫進去的 commit 代碼。只改 `projects/` 的提交不會重新部署這個網站（Cloudflare 的 Build watch paths 排除 `projects/*`），所以比對的是「除了 `projects/` 以外內容完全相同」；要改那個設定，`wait-deploy.ts` 的 `sameSite()` 也要一起改。

## 出問題時退回上一版

Cloudflare 後台 → Workers → `amway-echostars` → Deployments → 選上一個版本 → Rollback。
資料庫升級只新增、不刪除也不改名（`app/server/db/`），所以退回舊版不會遺失資料。

## 備份與還原

排程每天把兩個資料庫匯出到 R2 `starry-backups` 的 `echo-d1/`（保留 30 天），錄音、封面、逐字稿複製到 `echo-files/`。
- 登入憑證不在備份裡，還原後大家重新登入即可。
- 匯出檔的第一行是建表語法，之後每行是一列資料（`{"table":…,"row":…}`）。
- 只想回到最近 30 天內某個時間點，用 D1 內建的 Time Travel 比較快。

## 會產生費用的地方

| 項目 | 免費或已包含的額度 | 防護 |
|---|---|---|
| D1 讀取 | 每月 250 億列 | 查詢計畫檢查；排行榜一小時最多重算一次；頁面自動更新至少隔 15 秒 |
| R2 儲存 | 每月 10 GB | 原檔加備份到 9 GB 就停止備份新檔，後台總覽會提醒 |
| 逐字稿、AI 問答與介紹 | 依用量 | 轉錄、重寫、分析都要先看過最高金額並同意。會員提問有全站每日題數，**預設 0 元**（擁有者 2026-12-24 指定）：只用 Cloudflare 每天一萬點的免費額度，用完就停；擁有者在後台「問答」打開花錢並設好一天的上限，才會花錢，花到就停（`app/server/ai/budget.ts`，花費帳是 `ai_spend`）；講師介紹自動整理，每天最多 20 位（每位最高 US$0.01） |

## 資料表

`app/server/db/` 只放「從舊版升級」的步驟。全新的資料庫要先建立 `tests/support/echo-schema.sql` 與 `central-schema.sql` 的結構，再啟動網站。
