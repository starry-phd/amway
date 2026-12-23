import { trackAccess } from '../../shared/access';
import { toUnits } from '../../shared/battery';
import type { Env } from '../core/env';
import { record, reward } from '../core/ledger';
import { getSettings } from '../core/settings';
import { accessOf, trackLabel } from '../core/tracks';
import type { Viewer } from '../core/viewer';

/**
 * 心得獎勵：留言當下先記在 sticker_comment_rewards（保留），聽完那場錄音才真的發。
 * 每場錄音的心得只發一次（鑰匙是「會員＋錄音」），所以刪掉重留不會再拿一次。
 */
const TYPES = ['comment_reward', 'reply_reward'];
type Pending = { commentId: string; trackId: string; rewardUnits: number; kind: string };
const keyOf = (viewer: Viewer, item: Pending) => item.kind === 'reply_reward' ? `reply-reward:${viewer.id}:${item.commentId}` : `comment-reward:${viewer.id}:${item.trackId}`;

/** 留言時一起寫入的保留紀錄；回覆自己不算，單位記 0。 */
export async function reserveCommentReward(env: Env, viewer: Viewer, track: any, comment: { id: string; at: number; parent: any | null }) {
  const { id, at, parent } = comment;
  const units = !parent ? toUnits(Math.max(0, Number(track.commentStickerReward) || 0))
    : parent.authorId === viewer.id ? 0 : (await getSettings(env)).reply_reward_units;
  return env.DB.prepare('INSERT OR IGNORE INTO sticker_comment_rewards(commentId,userId,trackId,rewardUnits,kind,createdAt) VALUES(?,?,?,?,?,?)')
    .bind(id, viewer.id, track.id, units, parent ? 'reply_reward' : 'comment_reward', at);
}

/** 把「已經聽完、還沒發」的心得獎勵補發。回傳這次發了多少單位，重複呼叫不會重複發。 */
export async function settleCommentRewards(env: Env, viewer: Viewer, trackId = ''): Promise<number> {
  const { results } = await env.DB.prepare(`SELECT p.commentId,p.trackId,p.rewardUnits,p.kind,t.title,t.speaker,t.speakerRank,t.requiredRank,t.isPrivateVip,t.authorizedOnlyVisible,t.stickerUnlockCost,t.uploaderId,
      EXISTS(SELECT 1 FROM sticker_unlocks WHERE trackId=p.trackId AND userId=p.userId) AS unlocked
    FROM sticker_comment_rewards p JOIN comments c ON c.id=p.commentId JOIN tracks t ON t.id=p.trackId
    JOIN listens l ON l.trackId=p.trackId AND l.listener=p.userId AND l.completedAt IS NOT NULL
    WHERE p.userId=?1 AND p.rewardUnits>0 AND (?2='' OR p.trackId=?2) ORDER BY p.createdAt,p.commentId`).bind(viewer.id, trackId).all();
  // 私密錄音聽得完就表示當時有密碼，之後密碼換了也照發
  const earned = results.filter((row: any) => trackAccess(accessOf(row), viewer, { unlocked: Boolean(row.unlocked), vip: true }) === 'play');
  if (!earned.length) return 0;
  const { results: paid } = await env.STARRY_ID_DB.prepare('SELECT uniqueKey FROM battery_transactions WHERE uniqueKey IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(earned.map((row: any) => `echostars:${keyOf(viewer, row)}`))).all();
  const done = new Set(paid.map((row: any) => row.uniqueKey));
  const full = new Set<string>();
  const { comment_thread_cap_units: units } = await getSettings(env);
  let total = 0;
  for (const row of earned) {
    const key = keyOf(viewer, row);
    if (done.has(`echostars:${key}`) || full.has(row.trackId)) continue;
    done.add(`echostars:${key}`);
    const result = await reward(env, viewer, {
      units: row.rewardUnits, type: row.kind, key, sourceId: row.commentId, commentId: row.commentId, trackId: row.trackId, actor: viewer.centralId,
      label: trackLabel(row), description: row.kind === 'reply_reward' ? '回覆他人心得' : '聽完後分享心得', cap: { units, types: TYPES }
    });
    if (result?.status === 'applied') total += result.units;
    if (result?.status === 'capped') full.add(row.trackId);
  }
  return total;
}

/** 刪掉自己拿過獎勵的心得，要把電池還回去；已經花掉就記成負的。回傳扣回多少單位。 */
export async function reverseCommentReward(env: Env, viewer: Viewer, comment: { id: string; trackId: string }): Promise<number> {
  const paid = await env.STARRY_ID_DB.prepare(`SELECT id,deltaUnits,sourceLabel FROM battery_transactions
    WHERE sourceApp='echostars' AND sourceId=? AND type IN ('comment_reward','reply_reward') AND userId=? AND deltaUnits>0`).bind(comment.id, viewer.centralId).first();
  if (!paid) return 0;
  const { status } = await record(env, {
    account: viewer.centralId, units: -paid.deltaUnits, type: 'comment_reward_reversal', key: `comment-reversal:${paid.id}`, overdraw: true, actor: viewer.centralId,
    sourceId: comment.id, commentId: comment.id, trackId: comment.trackId, label: paid.sourceLabel ?? undefined, description: '刪除領過獎勵的心得，電池收回'
  });
  return status === 'applied' ? paid.deltaUnits : 0;
}

/** 剛送出的這則心得，聽完後會不會有獎勵（給畫面提醒用）。 */
export async function waitingUnits(env: Env, commentId: string): Promise<number> {
  return Number(await env.DB.prepare(`SELECT p.rewardUnits FROM sticker_comment_rewards p WHERE p.commentId=?1 AND p.kind='comment_reward'
    AND NOT EXISTS(SELECT 1 FROM listens WHERE trackId=p.trackId AND listener=p.userId AND completedAt IS NOT NULL)
    AND NOT EXISTS(SELECT 1 FROM sticker_comment_rewards o JOIN comments c ON c.id=o.commentId WHERE o.userId=p.userId AND o.trackId=p.trackId AND o.kind=p.kind AND o.commentId<>p.commentId)`)
    .bind(commentId).first('rewardUnits')) || 0;
}
