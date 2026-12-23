# quotes-starry-phd — 「改變生命未來式」金句頁

原本是 yukidu Cloudflare 帳號上的 Worker `quotes-starry-phd`（純靜態網站，沒有對應的 GitHub repo）。
2026-12-09 搬到 starry.phd 帳號，名稱改為 **`amway-quotes-starry-phd`**：
<https://amway-quotes-starry-phd.starry-phd.workers.dev>

整個網站只有 `public/index.html` 一個檔案（從舊站原樣取回），由 Cloudflare Workers Builds 自動部署
（根目錄 `projects/quotes-starry-phd`，指令 `npx wrangler deploy`）。
