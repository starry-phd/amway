import { AVATAR_MAX_BYTES } from '../../shared/members';
import { SITE, type Env } from '../core/env';
import { HttpError } from '../core/http';
import type { Viewer } from '../core/viewer';
import { audit } from './audit';
import { withQuota } from './profile';

/** 看檔案開頭幾個位元組判斷格式，不相信檔名和瀏覽器說的類型。 */
function imageType(bytes: Uint8Array): [extension: string, type: string] | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return ['jpg', 'image/jpeg'];
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return ['png', 'image/png'];
  return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP' ? ['webp', 'image/webp'] : null;
}

const store = async (env: Env, viewer: Viewer, url: string) => {
  const db = env.STARRY_ID_DB;
  const before = await db.prepare('SELECT avatar FROM profiles WHERE userId=?').bind(viewer.centralId).first('avatar');
  await db.batch([
    db.prepare('UPDATE profiles SET avatar=?,updatedAt=? WHERE userId=?').bind(url, Date.now(), viewer.centralId),
    // 很舊的頭像是整張圖存在欄位裡，稽核紀錄不需要那張圖
    audit(env, viewer.centralId, viewer.centralId, 'avatar', String(before || '').startsWith('data:') ? '（舊圖片）' : before, url)
  ]);
};

export async function uploadAvatar(env: Env, viewer: Viewer, request: Request) {
  if (Number(request.headers.get('Content-Length') || 0) > AVATAR_MAX_BYTES + 10_000) throw new HttpError(413, '照片太大，請換一張');
  const file = await request.formData().then(form => form.get('file'), () => null) as unknown;
  if (!(file instanceof Blob)) throw new HttpError(400, '請選擇照片', 'INVALID_INPUT');
  if (file.size > AVATAR_MAX_BYTES) throw new HttpError(413, '照片太大，請換一張');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = imageType(bytes);
  if (!kind) throw new HttpError(400, '這個檔案不是可以使用的照片（JPG、PNG、WebP）', 'INVALID_INPUT');
  await withQuota(env, viewer, 'avatar', async () => {
    const name = `${crypto.randomUUID()}.${kind[0]}`;
    await env.R2_BUCKET.put(`avatar/${name}`, bytes, { httpMetadata: { contentType: kind[1] } });
    // 存完整網址，其他繁星網站讀中央資料時才顯示得出來
    await store(env, viewer, `${SITE}/media/upload/${name}`);
  });
}

export async function useGoogleAvatar(env: Env, viewer: Viewer) {
  const avatar = await env.STARRY_ID_DB.prepare('SELECT googleAvatar FROM profiles WHERE userId=?').bind(viewer.centralId).first('googleAvatar');
  if (!avatar) throw new HttpError(409, '你的 Google 帳號沒有頭像');
  await store(env, viewer, avatar);
}
