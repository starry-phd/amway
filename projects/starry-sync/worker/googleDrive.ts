// 使用者自己的 Google 雲端硬碟。不匯入任何 Worker 模組，方便直接以 node --test 測試。
export type DriveAccount = { name: string; free: number | null; total: number | null };

/** 專案還沒啟用 Google Drive API。 */
export class DriveDisabled extends Error {}

/** 啟用 Google Drive API 的頁面。用戶端編號的開頭就是專案編號。 */
export const enableUrl = (clientId: string) => `https://console.cloud.google.com/apis/library/drive.googleapis.com?project=${encodeURIComponent(String(clientId || '').split('-')[0])}`;

/** 帳號與剩餘空間；沒有容量上限的帳號，free 與 total 是 null。 */
export async function driveAccount(accessToken: string, fetcher: typeof fetch = fetch): Promise<DriveAccount> {
  const response = await fetcher('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota(limit,usage)', { headers: { Authorization: `Bearer ${accessToken}` } });
  const text = await response.text();
  if (/accessNotConfigured|SERVICE_DISABLED/.test(text)) throw new DriveDisabled('Google Drive API is not enabled');
  if (!response.ok) throw new Error(`Google Drive ${response.status} ${text.slice(0, 200)}`);
  const { user, storageQuota } = JSON.parse(text);
  const total = storageQuota?.limit ? Number(storageQuota.limit) : null;
  return { name: String(user?.emailAddress || user?.displayName || ''), total, free: total === null ? null : Math.max(0, total - Number(storageQuota.usage || 0)) };
}
