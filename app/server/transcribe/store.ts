import type { Segment, TranscriptPrices } from '../../shared/transcripts';
import { toBatteries, toUnits } from '../../shared/battery';
import type { Env } from '../core/env';
import { loadCleanup, replaceTypos } from './cleanup';

/** R2 裡 transcripts/<錄音>/transcript.json 的格式；舊稿也是這個格式，不能改。 */
export type TranscriptFile = {
  version: number; trackId: string; model: string; language: string; createdAt: number; durationSeconds: number; text: string;
  segments: Segment[]; cleanupVersion?: number; cleanedSegments?: { id: string; text: string }[];
};
export type Transcript = { segments: Segment[]; original: Segment[]; createdAt: number; r2Key: string; updatedAt: number };

export async function readJson<T>(env: Env, key: string): Promise<T | null> {
  const object = await env.R2_BUCKET.get(key);
  try { return object && JSON.parse(await object.text()); } catch { return null; }
}

/**
 * 讀出現在該顯示的內容：原文 → 清理過的 → 會員修正過的（最新而且沒被退回的一筆），最後套上常錯字。
 * 只要有存過稿就讀得到，重新轉錄期間讀到的是上一份。
 */
export async function loadTranscripts(env: Env, trackIds: string[]): Promise<Map<string, Transcript>> {
  const ids = JSON.stringify(trackIds);
  const [index, corrections, { rules }] = await Promise.all([
    env.DB.prepare("SELECT trackId,r2Key,updatedAt FROM transcript_index WHERE trackId IN (SELECT value FROM json_each(?)) AND COALESCE(r2Key,'')<>''").bind(ids).all(),
    env.DB.prepare(`SELECT trackId,segmentId,createdAt,COALESCE(NULLIF(adminText,''),newText) AS text FROM transcript_correction_events
      WHERE trackId IN (SELECT value FROM json_each(?)) AND status<>'revoked' ORDER BY createdAt,rowid`).bind(ids).all(),
    loadCleanup(env)
  ]);
  const loaded = await Promise.all(index.results.map(async ({ trackId, r2Key, updatedAt }: any): Promise<[string, Transcript] | null> => {
    const file = await readJson<TranscriptFile>(env, r2Key);
    if (!Array.isArray(file?.segments)) return null;
    const createdAt = Number(file.createdAt) || 0;
    const texts = new Map((file.cleanedSegments || []).map(({ id, text }) => [id, text]));
    // 重新轉錄後句子編號會重排，之前的修正不能套到新稿
    for (const row of corrections.results) if (row.trackId === trackId && row.createdAt >= createdAt) texts.set(row.segmentId, row.text);
    const original = file.segments.map(({ id, start, end, text }) => ({ id, start: Number(start) || 0, end: Number(end) || 0, text: String(text ?? '').trim() }));
    return [trackId, { original, segments: original.map(segment => ({ ...segment, text: replaceTypos(texts.get(segment.id) || segment.text, rules) })), createdAt, r2Key, updatedAt }];
  }));
  return new Map(loaded.filter(item => item !== null));
}

export const loadTranscript = async (env: Env, trackId: string) => (await loadTranscripts(env, [trackId])).get(trackId) ?? null;

const PRICE_KEYS = { unlockCost: 'unlock_cost_units', correctionReward: 'correction_reward_units' } as const;

export async function transcriptPrices(env: Env): Promise<TranscriptPrices> {
  const { results } = await env.DB.prepare('SELECT key,valueUnits FROM transcript_settings').all();
  const units = Object.fromEntries(results.map((row: any) => [row.key, row.valueUnits]));
  return { unlockCost: toBatteries(units[PRICE_KEYS.unlockCost] ?? 10), correctionReward: toBatteries(units[PRICE_KEYS.correctionReward] ?? 1) };
}

export async function savePrices(env: Env, prices: TranscriptPrices, by: string) {
  await env.DB.batch(Object.entries(PRICE_KEYS).map(([field, key]) => env.DB.prepare(`INSERT INTO transcript_settings(key,valueUnits,updatedAt,updatedBy) VALUES(?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET valueUnits=excluded.valueUnits,updatedAt=excluded.updatedAt,updatedBy=excluded.updatedBy`).bind(key, toUnits(prices[field as keyof TranscriptPrices]), Date.now(), by)));
}
