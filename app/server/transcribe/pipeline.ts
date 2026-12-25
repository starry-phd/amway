import { Buffer } from 'node:buffer';
import { markSpeakersDirty } from '../ai/biography';
import { markSummaryDirty } from '../ai/summary';
import { runWorkersAi } from '../ai/budget';
import type { Env } from '../core/env';
import { fileKey } from '../core/tracks';
import { BATCH, isChinese, toTraditional } from './chinese';
import { cleanSegments, loadCleanup } from './cleanup';
import { startNextTranscript } from './schedule';
import type { TranscriptFile } from './store';
import { CHUNK_SECONDS, joinSpeech, readSpeech, spokenPrompt, toVtt, WHISPER_MODEL, WHISPER_USD } from './whisper';

export type Step = { do<T>(name: string, options: object, run: () => Promise<T>): Promise<T> };

/** 每一步最多再試兩次；會付費的步驟也是，金額上限（transcribeCostUsd）就是照這個算的。 */
const RETRY = { retries: { limit: 2, delay: '5 seconds', backoff: 'exponential' }, timeout: '10 minutes' };
const CLEAN_BATCH = 20;
const number = (value: number, digits = 3) => String(value).padStart(digits, '0');

/** ffmpeg 容器：每場錄音一個，先載入整個檔案，再一段一段要。 */
function segmenter(env: Env, trackId: string, key: string) {
  const extension = key.split('/').pop()?.match(/\.([A-Za-z0-9]{1,8})$/)?.[1].toLowerCase() || 'audio';
  const container = env.AUDIO_SEGMENTER.get(env.AUDIO_SEGMENTER.idFromName(trackId));
  const url = (path: string, extra: Record<string, string> = {}) => `https://audio-segmenter/${path}?${new URLSearchParams({ trackId, ext: extension, ...extra })}`;
  const check = async (response: Response, action: string) => { if (!response.ok) throw new Error(`${action}失敗 ${response.status}：${(await response.text()).slice(0, 300)}`); return response; };
  const load = async () => {
    const audio = await env.R2_BUCKET.get(key);
    if (!audio) throw new Error('找不到錄音檔');
    await check(await container.fetch(url('load'), { method: 'POST', headers: { 'Content-Type': audio.httpMetadata?.contentType || 'application/octet-stream' }, body: audio.body }), '載入錄音');
  };
  return {
    load,
    async cut(start: number, duration: number): Promise<ArrayBuffer> {
      const target = url('segment', { start: String(start), duration: String(duration) });
      let response = await container.fetch(target);
      // 容器閒置太久會重開，檔案就不見了，再載入一次
      if (response.status === 404) { await load(); response = await container.fetch(target); }
      return (await check(response, '切割錄音')).arrayBuffer();
    },
    unload: () => container.fetch(url('load'), { method: 'DELETE' }).catch(() => undefined)
  };
}

/**
 * 一場錄音的轉錄流程：切段 → 語音辨識 → 中文轉台灣繁體 → 清理口頭禪 → 存檔 → 接下一場。
 * 每一步的結果由 Workflow 保存，中途重開會從斷掉的那一步繼續，已經付過費的步驟不會重做。
 */
export async function transcribe(env: Env, payload: { trackId?: string } | string, step: Step) {
  const trackId = String((typeof payload === 'string' ? JSON.parse(payload) : payload)?.trackId || '');
  if (!trackId) throw new Error('沒有指定錄音');
  const alive = () => env.DB.prepare("UPDATE transcript_index SET updatedAt=? WHERE trackId=? AND status='processing'").bind(Date.now(), trackId).run();
  let audio: ReturnType<typeof segmenter> | null = null;
  try {
    const loaded = await step.do('load-track', RETRY, async () => {
      // 同一場可能因為重新排隊而有兩個流程，只有搶到的那個往下做，才不會付兩次錢
      if (!await env.DB.prepare("UPDATE transcript_index SET status='processing',updatedAt=? WHERE trackId=? AND status='queued' RETURNING trackId").bind(Date.now(), trackId).first()) return null;
      const track = await env.DB.prepare(`SELECT t.speaker,t.speakerRank,t.audioUrl,t.durationSeconds,l.languageHint FROM tracks t LEFT JOIN transcript_language_hints l ON l.trackId=t.id WHERE t.id=?`).bind(trackId).first();
      const key = fileKey(track?.audioUrl);
      if (!key) throw new Error('找不到錄音檔');
      return { track, key, languageHint: String(track.languageHint || 'auto') };
    });
    if (!loaded) return { trackId };
    const { track, key, languageHint } = loaded;
    audio = segmenter(env, trackId, key);
    const { load, cut } = audio;
    const duration = Math.max(1, Number(track.durationSeconds) || 1);
    await step.do('prepare-audio-container', RETRY, async () => { await load(); return { ok: true }; });

    const chunks: ReturnType<typeof readSpeech>[] = [];
    for (let start = 0; start < duration; start += CHUNK_SECONDS) {
      const result = await step.do<unknown>(`transcribe-${number(chunks.length + 1)}`, RETRY, async () => {
        await alive();
        const seconds = Math.max(1, Math.min(CHUNK_SECONDS, duration - start));
        const mp3 = await cut(start, seconds);
        return runWorkersAi(env, WHISPER_MODEL, { audio: Buffer.from(mp3).toString('base64'), task: 'transcribe', vad_filter: true, condition_on_previous_text: true, initial_prompt: spokenPrompt(track, languageHint) }, seconds / 60 * WHISPER_USD);
      });
      chunks.push(readSpeech(result));
    }
    const segments = joinSpeech(chunks, duration);

    const chinese = isChinese(segments.map(segment => segment.text));
    for (let at = 0; chinese && at < segments.length; at += BATCH) {
      const batch = segments.slice(at, at + BATCH);
      const texts = await step.do(`traditionalize-${number(at / BATCH + 1)}`, RETRY, async () => { await alive(); return toTraditional(env, batch.map(segment => segment.text)); });
      texts.forEach((text, i) => { batch[i].text = text; });
    }

    // 整場用同一版規則，中途有人改設定也不會前後不一致
    const { version, rules } = await step.do('c1-cleanup-settings-v1', RETRY, () => loadCleanup(env));
    const cleanedSegments: { id: string; text: string }[] = [];
    for (let at = 0; at < segments.length; at += CLEAN_BATCH) {
      cleanedSegments.push(...await step.do(`c1-cleanup-part-${number(at / CLEAN_BATCH + 1, 4)}`, RETRY, async () => { await alive(); return cleanSegments(env, segments.slice(at, at + CLEAN_BATCH), rules); }));
    }

    const text = segments.map(segment => segment.text).join('\n');
    const language = chinese ? 'zh-Hant-TW' : 'original';
    const file: TranscriptFile = { version: 5, trackId, model: WHISPER_MODEL, language, createdAt: Date.now(), durationSeconds: duration, text, segments, cleanupVersion: version, cleanedSegments };
    await step.do('store-transcript-formats', RETRY, async () => {
      // 轉錄到一半錄音檔被換掉了，這份稿就不要了；新的檔案已經在排隊
      if (await env.DB.prepare('SELECT audioUrl FROM tracks WHERE id=?').bind(trackId).first('audioUrl') !== track.audioUrl) return { ok: false };
      const folder = `transcripts/${encodeURIComponent(trackId)}`;
      const save = (format: string, contentType: string, body: string) => env.R2_BUCKET.put(`${folder}/transcript.${format}`, body,
        { httpMetadata: { contentType: `${contentType}; charset=utf-8` }, customMetadata: { trackId, model: WHISPER_MODEL, format, language } });
      await Promise.all([save('json', 'application/json', JSON.stringify(file)), save('txt', 'text/plain', text), save('vtt', 'text/vtt', toVtt(segments))]);
      await env.DB.prepare("UPDATE transcript_index SET status='ready',r2Key=?,model=?,chunkCount=?,segmentCount=?,wordCount=?,durationSeconds=?,error=NULL,updatedAt=? WHERE trackId=?")
        .bind(`${folder}/transcript.json`, WHISPER_MODEL, chunks.length, segments.length, text.length, duration, Date.now(), trackId).run();
      return { ok: true };
    });
    // 講師介紹和圖卡摘要會跟著新的逐字稿更新；更新不了不影響這份逐字稿
    await markSummaryDirty(env, trackId).catch((error: unknown) => console.warn('summary not refreshed', error));
    await markSpeakersDirty(env, trackId).catch((error: unknown) => console.warn('speaker profile not refreshed', error));
  } catch (error) {
    await env.DB.prepare("UPDATE transcript_index SET status='failed',error=?,updatedAt=? WHERE trackId=? AND status<>'pending'").bind(String((error as Error)?.message || error).slice(0, 500), Date.now(), trackId).run();
    throw error;
  } finally {
    await audio?.unload();
    // 接不上也沒關係，15 分鐘後排程會補
    await step.do('queue-next-transcript', RETRY, () => startNextTranscript(env)).catch((error: unknown) => console.warn('next transcript not started', error));
  }
  return { trackId };
}
