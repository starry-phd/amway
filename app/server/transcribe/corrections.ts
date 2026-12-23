import { toBatteries, toUnits } from '../../shared/battery';
import type { Correction, CorrectionAction, CorrectionStatus } from '../../shared/transcripts';
import { APP_ID, type Env } from '../core/env';
import { HttpError, notFound } from '../core/http';
import { record } from '../core/ledger';
import { notify } from '../core/notify';
import type { Viewer } from '../core/viewer';
import { loadTranscript, transcriptPrices } from './store';

/**
 * 會員修正逐字稿：送出立刻生效並拿到獎勵，超級管理員事後審核；退回就恢復原文並收回獎勵。
 * userId 沿用舊資料，存的是中央會員代碼。
 */
const VALID = "status<>'revoked'";

/** 每句第一次修正才有獎勵。先存修正再發獎，發獎中斷時審核仍然看得到這筆修正。 */
export async function submitCorrection(env: Env, viewer: Viewer, trackId: string, segmentId: string, before: string, text: string): Promise<{ reward: number }> {
  const transcript = await loadTranscript(env, trackId);
  const index = transcript?.segments.findIndex(segment => segment.id === segmentId) ?? -1;
  if (!transcript || index < 0) throw notFound('這句逐字稿');
  const segment = transcript.segments[index];
  if (segment.text !== before) throw new HttpError(409, '這句剛剛有人改過了，畫面會更新成最新的內容', 'CHANGED');
  if (segment.text === text) throw new HttpError(400, '內容沒有改變');
  const latest = await env.DB.prepare(`SELECT id FROM transcript_correction_events WHERE trackId=? AND segmentId=? AND createdAt>=? AND ${VALID} ORDER BY createdAt DESC,rowid DESC LIMIT 1`).bind(trackId, segmentId, transcript.createdAt).first('id');
  const id = `transcript-correction-${crypto.randomUUID()}`;
  const now = Date.now();
  // 兩個人同時改同一句，只有先送出的那個成功
  const saved = await env.DB.prepare(`INSERT INTO transcript_correction_events(id,trackId,segmentId,parentId,segmentStart,segmentEnd,oldText,newText,userId,userName,status,createdAt,updatedAt)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?13,?11,?11 WHERE COALESCE((SELECT id FROM transcript_correction_events WHERE trackId=?2 AND segmentId=?3 AND createdAt>=?12 AND ${VALID} ORDER BY createdAt DESC,rowid DESC LIMIT 1),'')=COALESCE(?4,'') RETURNING id`)
    .bind(id, trackId, segmentId, latest, segment.start, segment.end, segment.text, text, viewer.centralId, viewer.name, now, transcript.createdAt, viewer.role === 'owner' ? 'accepted' : 'pending_review').first();
  if (!saved) throw new HttpError(409, '這句剛剛有人改過了，畫面會更新成最新的內容', 'CHANGED');

  const units = toUnits((await transcriptPrices(env)).correctionReward);
  if (units <= 0) return { reward: 0 };
  const paid = await record(env, {
    account: viewer.centralId, units, type: 'transcript_correction_reward', key: `transcript-correction:${viewer.centralId}:${trackId}:${segmentId}`,
    description: '首次有效修正逐字稿錯字', sourceId: id, trackId, actor: viewer.centralId
  });
  if (paid.status !== 'applied') return { reward: 0 };
  const event = await env.DB.prepare('UPDATE transcript_correction_events SET rewardUnits=?,rewardTransactionId=? WHERE id=? RETURNING status').bind(paid.units, paid.id, id).first();
  // 發獎的同時剛好被退回：獎勵跟著收回，不會變成退回了還留著獎勵
  if (event?.status === 'revoked') { await takeBack(env, id); return { reward: 0 }; }
  return { reward: toBatteries(paid.units) };
}

/** 收回一筆修正的獎勵。鑰匙是這筆修正，按幾次都只收一次。 */
async function takeBack(env: Env, id: string) {
  const event = await env.DB.prepare('SELECT userId,trackId,rewardUnits FROM transcript_correction_events WHERE id=?').bind(id).first();
  if (!event?.rewardUnits) return;
  const taken = await record(env, {
    account: event.userId, units: -event.rewardUnits, type: 'transcript_correction_reward_reversal', key: `transcript-correction-reversal:${id}`, overdraw: true,
    description: '逐字稿修正被退回，獎勵收回', sourceId: id, trackId: event.trackId, actor: event.userId
  });
  await env.DB.prepare('UPDATE transcript_correction_events SET rewardReversalTransactionId=? WHERE id=?').bind(taken.id, id).run();
}

const NEXT: Record<CorrectionAction, { status: CorrectionStatus; from: CorrectionStatus[]; title: string }> = {
  accept: { status: 'accepted', from: ['pending_review'], title: '你的逐字稿修正通過了' },
  supplement: { status: 'supplemented', from: ['pending_review', 'accepted', 'supplemented'], title: '你的逐字稿修正，管理員再補充了一點' },
  revoke: { status: 'revoked', from: ['pending_review', 'accepted', 'supplemented'], title: '你的逐字稿修正被退回了' }
};

export async function reviewCorrection(env: Env, viewer: Viewer, id: string, action: CorrectionAction, text: string) {
  const { status, from, title } = NEXT[action];
  const event = await env.DB.prepare(`UPDATE transcript_correction_events SET status=?1,adminText=CASE ?1 WHEN 'supplemented' THEN ?2 ELSE adminText END,reviewedBy=?3,reviewedByName=?4,reviewedAt=?5,updatedAt=?5
    WHERE id=?6 AND status IN (SELECT value FROM json_each(?7)) RETURNING *`).bind(status, text, viewer.centralId, viewer.name, Date.now(), id, JSON.stringify(from)).first();
  if (!event) throw await env.DB.prepare('SELECT 1 FROM transcript_correction_events WHERE id=?').bind(id).first() ? new HttpError(409, '這筆已經審核過了，請重新整理', 'CHANGED') : notFound('這筆修正');
  if (action === 'revoke') await takeBack(env, id);
  if (event.userId === viewer.centralId) return;
  const [track, local] = await Promise.all([
    env.DB.prepare('SELECT title FROM tracks WHERE id=?').bind(event.trackId).first(),
    env.STARRY_ID_DB.prepare('SELECT sourceUserId FROM legacy_links WHERE sourceApp=? AND userId=?').bind(APP_ID, event.userId).first('sourceUserId')
  ]);
  const about = track ? `《${track.title}》` : '';
  await notify(env, {
    userId: local || event.userId, type: 'transcript_correction', title, link: `/track/${encodeURIComponent(event.trackId)}`, sourceId: `transcript-correction:${id}:${status}`,
    message: action === 'supplement' ? `${about}現在的內容：${text.slice(0, 80)}` : action === 'accept' ? `${about}謝謝你讓逐字稿更正確` : `${about}已恢復原本的內容${event.rewardUnits ? '，獎勵也一併收回' : ''}`
  });
}

export async function listCorrections(env: Env, view: 'pending' | 'done'): Promise<Correction[]> {
  const { results } = await env.DB.prepare(`SELECT e.*,t.title,t.speaker,
      e.id=(SELECT id FROM transcript_correction_events WHERE trackId=e.trackId AND segmentId=e.segmentId AND ${VALID} ORDER BY createdAt DESC,rowid DESC LIMIT 1) AS latest
    FROM transcript_correction_events e LEFT JOIN tracks t ON t.id=e.trackId
    WHERE e.status${view === 'pending' ? '=' : '<>'}'pending_review' ORDER BY e.createdAt DESC LIMIT 100`).all();
  return results.map((row: any): Correction => ({
    id: row.id, trackId: row.trackId, title: row.title || '已刪除的錄音', speaker: row.speaker || '', start: row.segmentStart, before: row.oldText, after: row.newText, finalText: row.adminText || row.newText,
    member: row.userName || '會員', reward: toBatteries(row.rewardUnits), rewardReversed: Boolean(row.rewardReversalTransactionId), status: row.status, current: Boolean(row.latest), createdAt: row.createdAt
  }));
}
