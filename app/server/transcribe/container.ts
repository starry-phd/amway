import { DurableObject } from 'cloudflare:workers';

const PORT = 8080;
const IDLE_MS = 10 * 60_000;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** 執行 container/audio-segmenter（ffmpeg）。每場錄音一個，用完十分鐘自動關掉。 */
export class AudioSegmenterContainer extends DurableObject {
  private starting?: Promise<void>;

  async fetch(request: Request): Promise<Response> {
    this.starting ??= this.start().finally(() => { this.starting = undefined; });
    await this.starting;
    const { pathname, search } = new URL(request.url);
    const forwarded = new Request(`http://container${pathname}${search}`, request);
    forwarded.headers.delete('host');
    return this.ctx.container.getTcpPort(PORT).fetch(forwarded);
  }

  private async start() {
    const { container } = this.ctx;
    if (!container) throw new Error('轉錄容器沒有設定');
    if (!container.running) container.start({ image: container.images.base, instance: 'lite', enableInternet: false });
    // start() 只是送出啟動命令，等到真的在執行才能連線
    for (let i = 0; i < 120 && !container.running; i += 1) await wait(250);
    if (!container.running) throw new Error('轉錄容器沒有啟動');
    await container.setInactivityTimeout(IDLE_MS);
    let reason: unknown;
    for (let i = 0; i < 120; i += 1) {
      try {
        const response = await container.getTcpPort(PORT).fetch('http://container/health', { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        if (response.ok) return;
        reason = response.status;
      } catch (error) { reason = error; }
      await wait(250);
    }
    throw new Error(`轉錄容器沒有準備好：${(reason as Error)?.message ?? reason}`);
  }
}
