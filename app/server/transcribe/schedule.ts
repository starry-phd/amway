import { countJob, jobAllowed } from '../ai/quota';
import type { Env } from '../core/env';
import { WHISPER_MODEL } from './whisper';

/** 轉錄流程每一步都會更新時間；超過一小時沒動靜就是中斷了。 */
const STUCK_MS = 60 * 60_000;
const HAS_AUDIO = "COALESCE(TRIM(t.audioUrl),'')<>''";

/**
 * 挑一場還沒有逐字稿的錄音開始轉錄，同時只做一場。
 * 排程每 15 分鐘叫一次，每場做完也會自己接下一場，每天最多 50 場。失敗的不會自動重試，等管理員按。
 */
export async function startNextTranscript(env: Env): Promise<string | null> {
  if (!env.TRANSCRIPT_WORKFLOW || !env.AI || !env.AUDIO_SEGMENTER) return null;
  const now = Date.now();
  await env.DB.batch([
    // 還沒開始的自動重排；做到一半的已經花過錢，不自動重跑，讓出位置給下一場，由管理員決定要不要重試
    env.DB.prepare(`UPDATE transcript_index SET status=CASE status WHEN 'queued' THEN 'pending' ELSE 'failed' END,
      error=CASE status WHEN 'queued' THEN NULL ELSE '轉錄到一半中斷了，請按重試' END,updatedAt=?1 WHERE status IN ('queued','processing') AND updatedAt<?2`).bind(now, now - STUCK_MS),
    env.DB.prepare(`INSERT OR IGNORE INTO transcript_index(trackId,status,durationSeconds,createdAt,updatedAt) SELECT t.id,'pending',COALESCE(t.durationSeconds,0),?1,?1 FROM tracks t WHERE ${HAS_AUDIO}`).bind(now)
  ]);
  if (!await jobAllowed(env, '__transcripts__')) return null;
  // 搶位和檢查「有沒有別場在做」在同一句完成，兩個排程同時跑也不會開兩場
  const trackId = await env.DB.prepare(`UPDATE transcript_index SET status='queued',model=?1,updatedAt=?2
    WHERE trackId=(SELECT i.trackId FROM transcript_index i JOIN tracks t ON t.id=i.trackId WHERE i.status='pending' AND ${HAS_AUDIO} ORDER BY t.createdAt DESC,t.id LIMIT 1)
      AND NOT EXISTS(SELECT 1 FROM transcript_index WHERE status IN ('queued','processing')) RETURNING trackId`).bind(WHISPER_MODEL, now).first('trackId');
  if (!trackId) return null;
  await countJob(env, '__transcripts__');
  try {
    await env.TRANSCRIPT_WORKFLOW.create({ id: `echo-${trackId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)}-${now}`, params: { trackId } });
    return trackId;
  } catch (error) {
    console.error('transcript workflow failed to start', error);
    await env.DB.prepare("UPDATE transcript_index SET status='pending',error=?,updatedAt=? WHERE trackId=? AND status='queued'").bind('暫時無法啟動，會自動再試', Date.now(), trackId).run();
    return null;
  }
}

/** 重新排隊。舊稿的位置（r2Key）留著，新稿完成前會員看到的還是舊稿。回傳真的排進去的場次。 */
export async function queueTranscripts(env: Env, trackIds: string[]): Promise<string[]> {
  const now = Date.now();
  const { results } = await env.DB.prepare(`INSERT INTO transcript_index(trackId,status,durationSeconds,createdAt,updatedAt)
    SELECT t.id,'pending',COALESCE(t.durationSeconds,0),?2,?2 FROM tracks t WHERE t.id IN (SELECT value FROM json_each(?1)) AND ${HAS_AUDIO}
    ON CONFLICT(trackId) DO UPDATE SET status='pending',error=NULL,updatedAt=excluded.updatedAt WHERE transcript_index.status IN ('ready','failed') RETURNING trackId`).bind(JSON.stringify(trackIds), now).all();
  return results.map((row: any) => row.trackId);
}
