# projects/ — 從 yukidu 帳號搬入的專案

2026-12-09 起，原本放在 GitHub `yukidu/*` 底下的專案全部集中到本 repo（`starry-phd/amway`）。
repo 根目錄仍是「繁星回聲」（原 `yukidu/Echo-Starry`）；其餘專案各自放在 `projects/<原 repo 名>/`。

- 每個子資料夾是原 repo **預設分支**的完整內容，並以 subtree merge 保留原始 commit 歷史。
- `projects/_bundles/<原 repo 名>.bundle` 是原 repo **所有分支**的完整備份（含尚未合併的分支）。
- 子資料夾內的 `.github/workflows/` 不會被 GitHub Actions 執行（只有 repo 根目錄的才會），屬於保存用途。
- 根目錄的 TypeScript 檢查與 CodeQL 掃描已排除 `projects/`，子專案不影響繁星回聲的 CI。

## 專案對照

| 資料夾 | 原 repo | 匯入的 commit | 分支數（未合併） | 最後更新 |
|---|---|---|---|---|
| `projects/starry-go/` | `yukidu/starry-go` | `main@5f95e45` | 33（31） | 2026-11-30 |
| `projects/starry-eye/` | `yukidu/starry-eye` | `main@c9b33c6` | 51（47） | 2026-11-30 |
| `projects/starry-download/` | `yukidu/starry-download` | `main@7c4cc96` | 92（81） | 2026-11-30 |
| `projects/starry-mirror/` | `yukidu/starry-mirror` | `main@d3070b4` | 27（26） | 2026-11-30 |
| `projects/starry-phd/` | `yukidu/starry-phd` | `main@8a697d8` | 79（75） | 2026-11-07 |
| `projects/starry-battery/` | `yukidu/starry-battery` | `main@39c215b` | 5（3） | 2026-10-24 |
| `projects/starry-pdf/` | `yukidu/starry-pdf` | `main@9aafeb3` | 2（1） | 2026-10-23 |
| `projects/starry-life/` | `yukidu/starry-life` | `main@92337d2` | 1（0） | 2026-10-23 |
| `projects/whisper-private-pwa/` | `yukidu/whisper-private-pwa` | `main@14ba94c` | 2（1） | 2026-10-23 |
| `projects/hglobal1985/` | `yukidu/hglobal1985` | `main@d57983a` | 18（17） | 2026-10-22 |
| `projects/starry-sync/` | `yukidu/starry-sync` | `main@8553d5a` | 25（24） | 2026-10-19 |
| `projects/starry-ai/` | `yukidu/starry-ai` | `main@5c5e649` | 3（2） | 2026-10-17 |
| `projects/HGlobal-Beauty/` | `yukidu/HGlobal-Beauty` | `main@89ba0c3` | 9（8） | 2026-10-14 |
| `projects/amway_crown/` | `yukidu/amway_crown` | `main@628eb92` | 1（0） | 2026-05-12 |
| `projects/BRI_BMI/` | `yukidu/BRI_BMI` | `main@48b7eb1` | 1（0） | 2026-04-17 |
| `projects/Class/` | `yukidu/Class` | `main@a8b5c67` | 1（0） | 2026-03-17 |
| `projects/Draw-Flash/` | `yukidu/Draw-Flash` | `main@9809558` | 1（0） | 2026-03-10 |
| （僅 bundle） | `yukidu/leanlearn` | `main@dc0a90c` | 1（0） | 2026-11-11 |

`leanlearn` 的預設分支已被原作者清空（0 個檔案），因此沒有子資料夾，原始碼只存在於 bundle 的歷史中。

另外有四個資料夾不是匯入 repo 的預設分支。前三個對應舊 Cloudflare 帳號上實際部署的內容：

| 資料夾 | 原 Worker | 說明 |
|---|---|---|
| `projects/hglobal-restored/` | `hglobal-restored` | 寰宇舊站靜態還原版（圖片與影片放在 R2，不在 git） |
| `projects/quotes-starry-phd/` | `quotes-starry-phd` | 「改變生命未來式」金句頁（單一 HTML） |
| `projects/hglobal-preview/` | Pages 專案 `hglobal-preview` | 寰宇新站測試環境；內容取自 `yukidu/hglobal1985` 的 `feat/test-environment-foundation` 分支（`918ef0c`，舊 Pages 最後部署的版本） |
| `projects/starry-guard/` | （新增，2026-12-24） | 用量保全：每 5 分鐘檢查 Cloudflare 用量，異常時通知並暫停繁星捕手 |

## 取回某個未合併的分支

```bash
git clone projects/_bundles/starry-phd.bundle starry-phd-full
cd starry-phd-full
git branch -a
```

也可以直接從 bundle 抓單一分支到目前的 repo：

```bash
git fetch projects/_bundles/starry-phd.bundle feature/starry-location-geoapify-20261106:restore/starry-location
```

## 對應的 Cloudflare Worker

Worker 已從 yukidu Cloudflare 帳號搬到 starry.phd 帳號，名稱一律加上 `amway-` 前綴。
對照表見 [`CLOUDFLARE_MIGRATION.md`](./CLOUDFLARE_MIGRATION.md)。
