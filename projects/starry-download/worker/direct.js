/**
 * 直接從微信讀影片，不經過容器：容器傳出的流量每期只附 500 GB，超過要付費；Worker 轉送不收流量費。
 * 容器仍然負責挑最高畫質、量大小、解開加密的開頭，其餘的內容微信沒有加密，原封不動轉送。
 */
import {callContainer} from './container.js';
import {SourceError} from './stream.js';

const PATIENCE = 6 * 60000; // 整支影片最多讀這麼久，微信卡住時才不會一直等

/**
 * 格式和 stream.js 的 openVideo 相同，多了 first：開頭這一段要自己傳一次，不可以和後面的一起讀，
 * 因為 Cloudflare 不能把兩段內容接起來直接轉送，一塊一塊接又會超過運算上限。不能直接讀時回傳 null，改由容器下載。網址帶有授權，不可以寫進紀錄或錯誤訊息。
 */
export async function openDirect(env, link) {
  try {
    const response = await callContainer(new Request('https://container/api/direct', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({url: link})}), env);
    const found = await response.json();
    if (!response.ok) throw new SourceError(found.error);
    const {url, headers, size} = found, head = Uint8Array.from(atob(found.head), letter => letter.charCodeAt(0)), signal = AbortSignal.timeout(PATIENCE);
    const part = async (start, end) => {
      const answer = await fetch(url, {headers: {...headers, Range: `bytes=${start}-${end - 1}`}, signal}).catch(error => { throw new SourceError(`暫時連不上微信的影片（${error?.name}）`); });
      // 大小要和量到的一模一樣，才確定是同一個版本。
      if (answer.status === 206 && answer.body && answer.headers.get('Content-Range') === `bytes ${start}-${end - 1}/${size}`) return answer.body;
      await answer.body?.cancel();
      throw new SourceError(`暫時讀不到微信的影片（HTTP ${answer.status}）`);
    };
    if (size > head.length) await (await part(head.length, head.length + 1)).cancel(); // 先確定微信肯給
    return {direct: true, first: head.length, size, mimeType: 'video/mp4', async read(start, end) {
      if (start >= head.length) return part(start, end);
      if (end > head.length) throw new Error('the opening has to be read on its own');
      return new Response(head.slice(start, end)).body;
    }};
  } catch (error) {
    console.error('direct read unavailable, using the container', error instanceof SourceError ? error.message : error?.name);
    return null;
  }
}
