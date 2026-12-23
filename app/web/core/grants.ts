/** 從分享連結進來拿到的通行證，按錄音存在這台裝置。伺服器每次都會重新驗證，密碼重設後就失效。 */
const KEY = 'echo_grants';
const read = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

export const grantFor = (trackId: string) => read()[trackId] || '';
export function saveGrant(trackId: string, grant: string) {
  const grants = { ...read(), [trackId]: grant };
  if (!grant) delete grants[trackId];
  try { localStorage.setItem(KEY, JSON.stringify(grants)); } catch { /* 無痕模式存不了，這次開啟期間仍可聽 */ }
}
