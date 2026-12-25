import { createStore } from '../core/store';
import { installNow } from './state';

/**
 * 安裝視窗。整個網站只有這一個：「要不要安裝」「圖解步驟」「回桌面點圖示」是換內容，不會再疊一層。
 * must：自己跳出來的，一定要按按鈕才能繼續（擁有者 2026-12-24 指定）。
 */
export type View = 'ask' | 'steps' | 'home';
export const dialog = createStore<{ view: View | null; must: boolean }>({ view: null, must: false });
export const close = () => dialog.set({ view: null, must: false });

/** 按「安裝」：先試一鍵安裝，不行就看圖解。「我的」裡的安裝按鈕也用這個。 */
export async function install() {
  const done = await installNow().catch(() => null);
  if (done === null) dialog.set({ view: 'steps' }); else close();
}
