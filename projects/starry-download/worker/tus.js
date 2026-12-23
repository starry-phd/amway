/** TUS 1.0 續傳：分段上傳，中斷時問伺服器收到哪裡，再從那裡接著傳。乾淨世界與 Odysee 都使用它。 */
import {countedBody} from './stream.js';

const RETRIES = 4;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export class RemoteError extends Error {
  constructor(status, detail = '') {
    super(`HTTP ${status} ${detail.slice(0, 300)}`);
    this.status = status;
    this.detail = detail;
  }
}

function encode(text) {
  let binary = '';
  for (const byte of new TextEncoder().encode(String(text))) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** 再試一次可能會好的錯誤。 */
export const temporary = error => !(error instanceof RemoteError) || error.status >= 500 || [408, 409, 423, 429].includes(error.status);

export async function tusUpload({endpoint, video, chunk, metadata, authorization, onProgress, delay = 1000}) {
  const send = async (url, method, headers = {}, init = {}) => fetch(url, {
    method, headers: {'Tus-Resumable': '1.0.0', Authorization: await authorization(), ...headers}, ...init,
  });
  const created = await send(endpoint, 'POST', {
    'Upload-Length': String(video.size),
    'Upload-Metadata': Object.entries(metadata).map(([key, value]) => `${key} ${encode(value)}`).join(','),
  });
  const location = created.headers.get('Location');
  if (!created.ok || !location) throw new RemoteError(created.status, await created.text());
  const url = new URL(location, endpoint).href;

  let offset = 0;
  let failures = 0;
  while (offset < video.size) {
    const from = offset;
    const end = Math.min(from + chunk, video.size);
    try {
      let sent = 0;
      const body = countedBody(await video.read(from, end), end - from, onProgress && (bytes => { sent += bytes; onProgress(from + sent); }));
      const response = await send(url, 'PATCH', {'Upload-Offset': String(from), 'Content-Type': 'application/offset+octet-stream'}, {body, duplex: 'half'});
      if (!response.ok) throw new RemoteError(response.status, await response.text());
      const next = Number(response.headers.get('Upload-Offset'));
      if (!(next > from && next <= video.size)) throw new Error(`unexpected offset ${next}`);
      offset = next;
      failures = 0;
    } catch (error) {
      if (++failures > RETRIES || !temporary(error)) throw error;
      console.error('upload chunk failed, resuming', failures, error?.message);
      await pause(delay * 2 ** (failures - 1));
      const state = await send(url, 'HEAD').catch(() => null);
      const known = state?.ok ? Number(state.headers.get('Upload-Offset')) : NaN;
      if (known >= 0 && known <= video.size) offset = known;
    }
  }
  return url;
}
