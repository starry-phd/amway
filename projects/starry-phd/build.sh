#!/usr/bin/env bash
# 靜態網站打包（與原 .github/workflows/deploy.yml 的 "Prepare static site" 步驟相同）。
# Cloudflare Workers Builds 以 projects/starry-phd 為根目錄執行：bash build.sh && npx wrangler deploy
set -euo pipefail
rm -rf dist
mkdir -p dist
cp index.html styles.css app.js app-v5.js manifest.webmanifest sw.js icon-192.png icon-512.png icon-192.svg icon-512.svg dist/
cat meteor-reward-bands-v41.js meteor-v14.js visual-v15.js interaction-v16.js starry-battery-charge-v1.js battery-game-v18.js site-meta-v24.js pwa-v25.js meteor-feedback-v27.js meteor-density-v28.js rapid-tap-guard-v30.js solid-planets-v32.js universe-readability-v41.js navigation-safe-v44.js solar-hero-v51.js >> dist/app-v5.js
node --check dist/app-v5.js
