# Cloudflare 搬遷對照表（yukidu → starry.phd）

2026-12-09，舊 Cloudflare 帳號（yukidu）上的 App 全部搬到 starry.phd 帳號。
新帳號裡由這次搬遷建立的 Worker 一律以 **`amway-`** 開頭，方便和原本就在新帳號的 Worker 區分。

- 新帳號的 workers.dev 網址格式：`https://<worker 名稱>.starry-phd.workers.dev`
- 程式碼都在本 repo（`starry-phd/amway`）。「由 repo 自動部署」的 Worker 已接上 Cloudflare Workers Builds：
  **合併進 `main` 且改到該專案資料夾時才會重新部署**，互不影響。

## Worker 對照

### 由 repo 自動部署（Workers Builds）

| 舊 Worker（yukidu） | 新 Worker（starry.phd） | 原始碼位置 | 正式網址 | 建置指令 |
|---|---|---|---|---|
| `echostars` | `amway-echostars` | repo 根目錄 | `echo.starry.phd` | `npm install --legacy-peer-deps && npm run build` |
| `starry-phd` | `amway-starry-phd` | `projects/starry-phd` | `starry.phd` | `bash build.sh` |
| `gratitude-starry` | `amway-gratitude-starry` | `projects/starry-phd/apps/gratitude-starry` | `gratitude.starry.phd` | `npm install && npm run build` |
| `box-starry` | `amway-box-starry` | `projects/starry-eye` | `eye.starry.phd`、`box.starry.phd` | `npm install && npm run build` |
| `starry-mirror` | `amway-starry-mirror` | `projects/starry-mirror` | `mirror.starry.phd` | `bash build.sh` |
| `starsvideosync` | `amway-starsvideosync` | `projects/starry-sync` | `sync.starry.phd` | `npm install && npm run build` |
| `download` | `amway-download` | `projects/starry-download` | `download.starry.phd` | `pnpm install`（含容器映像） |
| `hglobal-restored` | `amway-hglobal-restored` | `projects/hglobal-restored` | workers.dev | 無 |
| `quotes-starry-phd` | `amway-quotes-starry-phd` | `projects/quotes-starry-phd` | workers.dev | 無 |
| Pages `whisper-private-pwa` | `amway-whisper-private-pwa` | `projects/whisper-private-pwa` | `whisper.starry.phd` | `bash scripts/build-cloudflare.sh` |
| Pages `hglobal-preview` | `amway-hglobal-preview` | `projects/hglobal-preview` | workers.dev | `npx wrangler pages functions build --outdir=./.worker` |

部署指令都是 `npx wrangler deploy`（`amway-download` 為 `pnpm exec wrangler deploy`）。

### 直接複製線上版本（程式碼與舊帳號執行中的版本完全相同）

這些 Worker 是用 Cloudflare API 把舊帳號「正在執行的版本」原封不動複製過來，沒有接自動部署。
對應的原始碼仍在 `projects/` 底下，設定檔已改成新名稱，之後要改版可以直接 `npx wrangler deploy`。

| 舊 Worker（yukidu） | 新 Worker（starry.phd） | 原始碼位置 | 正式網址 |
|---|---|---|---|
| `go-starry` | `amway-go-starry` | `projects/starry-go` | `go.starry.phd` |
| `starry-ai` | `amway-starry-ai` | `projects/starry-ai` | `ai.starry.phd` |
| `life-starry` | `amway-life-starry` | `projects/starry-life` | workers.dev |
| `starry-battery-engine-production` | `amway-starry-battery-engine-production` | `projects/starry-battery` | （內部服務） |
| `starry-battery-archive-production` | `amway-starry-battery-archive-production` | `projects/starry-battery` | （內部服務） |
| `starry-battery-gateway-production` | `amway-starry-battery-gateway-production` | `projects/starry-battery` | （內部服務） |
| `starry-persona` | `amway-starry-persona` | `projects/starry-phd`（分支在 bundle） | workers.dev |
| `starry-gcloud-management` | `amway-starry-gcloud-management` | — | workers.dev |
| `starry-recorder-ai-lab` | `amway-starry-recorder-ai-lab` | — | （佇列消費者） |
| `starry-recorder-preview` | `amway-starry-recorder-preview` | — | workers.dev |
| `dream-starry-ui-preview` | `amway-dream-starry-ui-preview` | — | workers.dev |
| `hglobal-central-id-v2` | `amway-hglobal-central-id-v2` | — | workers.dev |
| `hglobal-central-id-v2-preview` | `amway-hglobal-central-id-v2-preview` | — | workers.dev |

## 資料庫（D1）對照

D1 無法跨帳號搬移，也無法改名，所以是在新帳號建立新資料庫後逐筆複製，並逐表比對內容一致。

| 舊資料庫（yukidu） | 新資料庫（starry.phd） | 新 database_id |
|---|---|---|
| `echoes_db` | `echoes_db` | `1348a77d-8c20-41e2-aa18-692847e18b1f` |
| `starry_id_db` | `starry_id_db` | `85d09ab9-a3bc-4d03-ba44-ea111e7a8b01` |
| `box-starry-db` | `amway-box-starry-db` | `548c0279-aa60-4d3b-9600-0ede759d6029` |
| `go-starry-db` | `amway-go-starry-db` | `7ca0982d-cc57-46cd-9497-af48b3b4a923` |
| `gratitude-starry-db` | `amway-gratitude-starry-db` | `14d5a51a-89ee-4702-84ec-f7f72eb4c5ec` |
| `starry_mirror_db` | `amway-starry_mirror_db` | `11e35836-82b5-4251-8969-8ee413089fe4` |
| `starsvideosync_db` | `amway-starsvideosync_db` | `52d3dece-6c25-4479-aab4-2d211981359f` |
| `central_id_v2` | `amway-central_id_v2` | `f2acd86f-4235-4ca9-85c5-c51b2cf54e6b` |
| `dream-starry-db` | `amway-dream-starry-db` | `241fc77e-1198-48bc-8070-9bf877940f02` |
| `starry-battery-production` | `amway-starry-battery-production` | `69eca64a-b52d-4a0a-8734-3a0a4cfcba1c` |
| `starry-gcloud-management-auth` | `amway-starry-gcloud-management-auth` | `5aa9ff01-fa5b-453e-81a3-6cddb26898cb` |
| `starry-recorder-preview-db` | `amway-starry-recorder-preview-db` | `ff2f7f3c-2a4c-4360-a22c-11bd80265f26` |
| `hglobal-preview-db` | `amway-hglobal-preview-db` | `9320729d-4426-42a0-a168-3b5bfa396fe2` |
| `preview-db` | `amway-preview-db` | `9bfc2501-7d60-493c-94f0-4318d853d0d3` |
| `central_id_v2_compat_preview_20261023` | `amway-central_id_v2_compat_preview_20261023` | `889ecba6-be9a-4f5c-9ce5-b43b4052b69c` |
| `central_id_legacy_snapshot_20261023` | `amway-central_id_legacy_snapshot_20261023` | `ef4975b7-8e7d-42ea-bd2b-692159320edf` |
| `box-starry-preview-db`（空） | `amway-box-starry-preview-db` | `afd0ed75-5aff-4283-a23b-09f2d48e562d` |
| `box-starry-preview-id-db`（空） | `amway-box-starry-preview-id-db` | `3e4ac504-fc8b-47d2-b739-c3c78eb5b882` |

`echoes_db` 與 `starry_id_db` 是最早搬的兩個，當時還沒有加前綴的規則，因此維持原名。

## 其他資源

| 類型 | 舊（yukidu） | 新（starry.phd） |
|---|---|---|
| KV | `echostars_kv` | `echostars_kv`（`0e2af992ed6e4f338f744407625e38af`） |
| KV | `starry-gcloud-management-oauth` | `amway-starry-gcloud-management-oauth` |
| KV | `preview-kv` | `amway-preview-kv` |
| R2 | `echoes-audio-bucket`（繁星回聲的音檔與封面） | `echo-starry`（先前已搬好的 116 個音檔、98 張封面；與新版 `echo-starry` Worker 共用） |
| R2 | `gratitude-starry-media` | `amway-gratitude-starry-media`（新的空 bucket） |
| R2 | `starry-battery-ledger-production` | `amway-starry-battery-ledger-production`（新的空 bucket） |
| R2 | （原為 Worker 靜態資源） | `amway-hglobal-restored`（寰宇舊站全部 380 個檔案） |
| Queue | `starry-recorder-ai-lab-jobs`、`-dlq` | `amway-starry-recorder-ai-lab-jobs`、`-dlq` |
| Container | `savevideo-videodownloader` | `amway-download-videodownloader` |

## 密鑰（Secrets）

舊帳號各 Worker 的 20 把密鑰已**原樣複製**到新帳號對應的 Worker（過程中密鑰內容沒有顯示或留存在任何地方），不需要重新輸入。

| Worker | 已複製的密鑰 |
|---|---|
| `amway-echostars` | `OPENAI_API_KEY` |
| `amway-go-starry` | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` |
| `amway-box-starry` | `YOUTUBE_CLIENT_SECRET`、`YOUTUBE_TOKEN_ENCRYPTION_KEY` |
| `amway-starsvideosync` | `GJW_CLIENT_ID`、`GJW_CLIENT_SECRET`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`META_APP_ID`、`META_APP_SECRET`、`THREADS_APP_ID`、`THREADS_APP_SECRET`、`TOKEN_ENCRYPTION_KEY` |
| `amway-download` | `AUTH_PASSWORD`、`VAPID_PRIVATE_KEY`、`VAPID_PUBLIC_KEY`、`VAPID_SUBJECT`、`YUANBAO_COOKIE` |
| `amway-starry-gcloud-management` | `CONFIG_KEY` |

之後要更換某一把：Cloudflare 控制台 → Workers & Pages → 點該 Worker → Settings → Variables and Secrets → 該密鑰右側 Edit（或 Add → Type 選 **Secret**）。

## 沒有搬的項目

| 項目 | 原因 |
|---|---|
| 22 個名稱帶 `20261024` 的 Worker（`starry-battery-*-20261024`、`hglobal-central-*-20261024`、`central-id-acceptance-20261024`）與 10 個同日期的 D1 | 2026-10-24 當天做端對端測試用的一次性沙盒，不是正式服務 |
| `life-api`、`life-api-staging` 及其 D1／KV | starry.phd 帳號已有同名的正式版本（`life.starry.phd`） |
| `ios_hglobal_appstore`、`ios_starry_appstore`（D1） | 空資料庫，沒有任何資料表 |
| 舊帳號 R2 裡的檔案（`gratitude-starry-media`、`starry-battery-ledger-production`） | 舊帳號的 R2 訂閱已於 2026-11-27 終止，API 無法讀取 |
| Durable Object 內部儲存、Worker 版本歷史 | Cloudflare 不提供跨帳號匯出 |

## 舊帳號（yukidu）目前剩下什麼

已搬完並驗證的資源都已從舊帳號刪除（20 個 Worker、2 個 Pages 專案、18 個 D1、4 個 KV、2 個 Queue）。剩下：

| 項目 | 用途 |
|---|---|
| Worker `echostars` | 只做轉址：`echostars.yukidu.workers.dev` → `echo.starry.phd` |
| Worker `hglobal-restored` | 只做轉址：`hglobal-restored.yukidu.workers.dev` → `amway-hglobal-restored.starry-phd.workers.dev` |
| 上表「沒有搬的項目」 | 原樣保留，未更動（僅停掉其中一個每分鐘執行的排程） |

## 其他注意事項

- **舊版 App 的「繁星通行證」登入（2026-12-10 修復）**：go／eye／box／gratitude／sync／ai／download 及 starry.phd 首頁
  的 Google 登入會呼叫 `id.starry.phd` 上的舊版 API（`/api/google-sync`、`/api/ecosystem/session`、
  `/api/apps/<app>/ticket`、`/auth/<app>` 等）。自 2026-11-09 這個網域改由新版 Starry ID（Worker `starry-id`）
  使用後，這些路徑一律回 404，瀏覽器顯示「Failed to fetch」，會員無法登入。
  舊版 API 的程式其實一直在 `amway-echostars` 裡（依 hostname `id.starry.phd` 分流），因此在 starry.phd zone
  加了以下 **Workers Routes → `amway-echostars`**，只接走舊路徑，其餘路徑仍由新版 `starry-id` 處理
  （Route 會先於 Custom Domain 執行）：
  `id.starry.phd/api/google-sync*`、`/api/ecosystem/*`、`/api/apps/*`、`/api/logout*`、`/api/session*`、
  `/api/mobile-login/*`、`/api/starry-game/*`、`/starry-main-login*`，以及
  `/auth/{echostars,gostarry,downloadstarry,boxstarry,starry-eye,starry-sync,starry-ai,gratitude}*`。
  這些 Route 是以 API 建立，未寫進 `wrangler.toml`（避免部署時改動 `echo.starry.phd` 的 Custom Domain）。
  新版 `starry-id` 目前沒有使用 `/api/*`（只有 `/api` 與 `/api/openapi.json` 文件頁），若日後新版要用上述路徑，
  需先移除對應 Route。
- **`amway-download` 的回報通知信**：新帳號的 Email Routing 尚未驗證原本的收件信箱，因此通知信暫時寄不出去
  （其餘功能不受影響）。到 Email Routing → Destination addresses 驗證該信箱即可恢復。
- **登入狀態**：各 App 的登入狀態存在瀏覽器 cookie，搬遷後使用者需要重新登入一次。
- **GitHub Actions**：repo 根目錄 `.github/workflows/` 裡的 `starry-id-*.yml`、`starbeauty-deploy.yml` 仍讀取
  `CLOUDFLARE_API_TOKEN`／`CLOUDFLARE_ACCOUNT_ID` 這兩個 repo secret。部署本身已改由 Cloudflare Workers Builds 負責，
  不依賴它們；若要讓這些 workflow 也能跑，需把兩個 secret 換成 starry.phd 帳號的值。
