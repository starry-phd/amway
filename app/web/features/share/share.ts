import type { ShareLink, VipShare } from '../../../shared/discussion';
import type { Track } from '../../../shared/types';
import { api, url } from '../../core/api';
import { toast } from '../../ui/feedback';

/** 複製文字。有些瀏覽器只准在「點下去的當下」複製，失敗時改請使用者再點一次提示上的按鈕。 */
export async function copy(text: string, done = '已複製') {
  try { await navigator.clipboard.writeText(text); toast.ok(done); }
  catch { toast.ok('網址準備好了', { label: '複製', run: () => void navigator.clipboard?.writeText(text).then(() => toast.ok(done), () => prompt('請長按複製這個網址', text)) }); }
}

/** 打開手機的分享選單；電腦或不支援時改成複製。 */
export async function send({ title, text, url: link }: ShareLink) {
  if (navigator.share) {
    try { return await navigator.share({ title, text, url: link }); }
    catch (error) { if ((error as Error).name === 'AbortError') return; }
  }
  await copy(`${text}\n${link}`, '已複製連結，貼給朋友就可以了');
}

/** 可以分享出去的網址。私密錄音要先由上傳者在詳細頁產生連結。 */
export async function shareLink(track: Track): Promise<ShareLink> {
  if (!track.isVip || !track.canEdit) return api.post<ShareLink>(url`/api/tracks/${track.id}/share`);
  const vip = await api.get<VipShare>(url`/api/tracks/${track.id}/vip`);
  if (!vip.url) throw new Error('這是私密錄音，請先到詳細頁的「私密分享」產生連結');
  if (vip.expiresAt && vip.expiresAt < Date.now()) throw new Error('私密連結已經過期，請到詳細頁的「私密分享」延長期限');
  return { url: vip.url, title: track.title, text: `${track.speakers.join('、')}《${track.title}》` };
}

export async function shareTrack(track: Track): Promise<void> {
  try { await send(await shareLink(track)); } catch (error) { toast.error(error); }
}
