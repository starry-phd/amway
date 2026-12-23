#!/usr/bin/env bash
# 靜態網站打包（與原 .github/workflows/deploy-cloudflare.yml 的建置步驟相同）。
# Cloudflare Workers Builds 以 projects/starry-mirror 為根目錄執行：bash build.sh && npx wrangler deploy
set -euo pipefail
node scripts/build-static.mjs
node scripts/optimize-runtime.mjs
node scripts/apply-mirror-runtime.mjs
node scripts/fit-answer-overlay.mjs
