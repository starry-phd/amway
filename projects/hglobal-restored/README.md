# hglobal-restored — 寰宇（H-Global）舊站靜態還原版

原本是 yukidu Cloudflare 帳號上的 Worker `hglobal-restored`（沒有對應的 GitHub repo）。
2026-12-09 搬到 starry.phd 帳號，名稱改為 **`amway-hglobal-restored`**：
<https://amway-hglobal-restored.starry-phd.workers.dev>

## 內容

| 路徑 | 說明 |
|---|---|
| `worker.mjs` | 線上執行的 Worker。邏輯與原版相同（舊 WordPress 網址轉址、分段影片合併、Range 支援、404），只把檔案來源從 Workers Static Assets 改成 R2。 |
| `media-map.mjs` | 原版的影片分段對照表與舊網址轉址表，未修改。 |
| `wrangler.jsonc` | 部署設定。R2 binding `SITE` → bucket `amway-hglobal-restored`。 |
| `original/` | 從舊帳號取回的原始 `worker.mjs` 與 `_headers`，僅供對照。 |
| `site/` | 網站的頁面、CSS、JS（75 個檔案）備份。**圖片與影片不在 git 裡**，只存在 R2。 |

## 網站檔案放在哪裡

全部 380 個檔案（約 406 MB：69 個頁面、281 張 webp、14 支 mp4，其中 5 支大影片切成多段）
都在 R2 bucket `amway-hglobal-restored`，物件 key 就是網址路徑（例如 `index.html`、`media/xxx.webp`）。
搬遷時已逐檔比對 sha256，與舊站完全一致。

要更新某個頁面：改 `site/` 裡的檔案後上傳到 R2。

```bash
npx wrangler r2 object put amway-hglobal-restored/index.html --file site/index.html --content-type "text/html; charset=utf-8" --remote
```

## 部署

由 Cloudflare Workers Builds 自動部署（根目錄 `projects/hglobal-restored`，指令 `npx wrangler deploy`）。
