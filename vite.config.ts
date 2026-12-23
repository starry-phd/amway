import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** 寫下這一版是哪一次提交，上線後檢查才知道正式站換版了沒（scripts/wait-deploy.ts）。代碼由 Cloudflare 建置時提供。 */
const version: Plugin = {
  name: 'version',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ commit: process.env.WORKERS_CI_COMMIT_SHA || '' }) });
  }
};

export default defineConfig({
  root: resolve(import.meta.dirname, 'app/web'),
  publicDir: resolve(import.meta.dirname, 'public'),
  plugins: [react(), tailwindcss(), version],
  build: { outDir: resolve(import.meta.dirname, 'dist'), emptyOutDir: true, target: 'es2022' }
});
