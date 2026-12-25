import type { LuckyDraw } from '../../shared/catalog';
import { plain } from '../../shared/catalog';
import { toBatteries } from '../../shared/battery';
import { withinReach } from '../../shared/listening';
import { taiwanDay, taiwanDayStart } from '../../shared/time';
import type { Track } from '../../shared/types';
import { APP_ID, type Env } from '../core/env';
import { HttpError, notFound } from '../core/http';
import { record } from '../core/ledger';
import { getSettings, type Settings } from '../core/settings';
import { listTracks } from '../core/tracks';
import type { Viewer } from '../core/viewer';

const completeKey = (viewer: Viewer, trackId: string) => `lucky-complete:${viewer.id}:${trackId}`;
/** 設定存的是十分之一；這一項的單位是「次」。 */
const dailyTimes = (settings: Settings) => toBatteries(settings.lucky_daily_limit_units);

export async function hiddenSpeakers(env: Env, viewer: Viewer | null): Promise<string[]> {
  if (!viewer) return [];
  const { results } = await env.DB.prepare("SELECT speakerName FROM user_hidden_speakers WHERE userId=? AND INSTR(speakerName,'&')=0 AND INSTR(speakerName,'＆')=0 ORDER BY createdAt")
    .bind(viewer.id).all();
  return results.map((row: any) => row.speakerName);
}

/** 只抽公開錄音裡自己能聽的，或用電池解鎖就能聽的（擁有者 2026-12-25 指定）。順序是：沒聽過 → 沒聽完 → 今天還沒抽過 → 全部。 */
function pick(tracks: Track[], hidden: string[], drawnToday: Set<string>): Track {
  const skip = new Set(hidden.map(plain));
  const all = tracks.filter(track => withinReach(track) && !track.isVip && !track.speakers.some(name => skip.has(plain(name))));
  const fresh = all.filter(track => !drawnToday.has(track.id));
  const pool = [fresh.filter(track => !track.listen), fresh.filter(track => !track.listen?.completed), fresh, all].find(list => list.length);
  if (!pool) throw new HttpError(404, '目前沒有可以召喚的錄音', 'NOTHING_TO_DRAW');
  return pool[Math.floor(Math.random() * pool.length)];
}

async function bonusFor(env: Env, viewer: Viewer, track: Track, settings: Settings): Promise<number> {
  if (track.listen?.completed) return 0;
  const row = await env.STARRY_ID_DB.prepare(`SELECT EXISTS(SELECT 1 FROM battery_transactions WHERE uniqueKey=?1) AS claimed,
    (SELECT COUNT(*) FROM battery_transactions WHERE userId=?2 AND type='lucky_complete_reward' AND createdAt>=?3) AS today`)
    .bind(`${APP_ID}:${completeKey(viewer, track.id)}`, viewer.centralId, taiwanDayStart()).first();
  return row.claimed || row.today >= dailyTimes(settings) ? 0 : settings.lucky_complete_units;
}

/**
 * 召喚繁星。抽到哪一場由伺服器決定。
 * 先記下抽到的錄音再扣款，兩邊用同一個 operationId：不論停在哪一步，重送都會得到同一場，而且只扣一次。
 */
export async function drawLucky(env: Env, viewer: Viewer | null, listener: string, operationId: string): Promise<LuckyDraw> {
  const [tracks, hidden, settings] = await Promise.all([listTracks(env, viewer, listener), hiddenSpeakers(env, viewer), getSettings(env)]);
  if (!viewer) return { track: pick(tracks, hidden, new Set()), bonus: 0 };

  const id = `${viewer.id}:${operationId}`;
  const today = taiwanDay();
  const { results } = await env.DB.prepare('SELECT operationId,trackId FROM sticker_lucky_draws WHERE (userId=? AND day=?) OR operationId=?').bind(viewer.id, today, id).all();
  let trackId = results.find((row: any) => row.operationId === id)?.trackId;
  if (!trackId) {
    const choice = pick(tracks, hidden, new Set(results.map((row: any) => row.trackId)));
    const [, saved] = await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO sticker_lucky_draws(operationId,userId,trackId,rewardUnits,day,createdAt) VALUES(?,?,?,0,?,?)').bind(id, viewer.id, choice.id, today, Date.now()),
      env.DB.prepare('SELECT trackId FROM sticker_lucky_draws WHERE operationId=?').bind(id)
    ]);
    trackId = saved.results[0].trackId;
  }
  const track = tracks.find(item => item.id === trackId);
  if (!track) throw notFound('這場錄音');

  if (settings.lucky_cost_units > 0) {
    const { status } = await record(env, { account: viewer.centralId, units: -settings.lucky_cost_units, type: 'lucky_cost', key: `lucky:${id}`, description: '召喚繁星', sourceId: operationId, trackId, actor: viewer.id });
    if (status === 'insufficient') {
      await env.DB.prepare('DELETE FROM sticker_lucky_draws WHERE operationId=?').bind(id).run();
      throw new HttpError(402, '電池不夠了，分享聽完的心得就能拿到電池', 'NOT_ENOUGH_BATTERIES');
    }
  }
  const bonus = await bonusFor(env, viewer, track, settings);
  await env.DB.prepare('UPDATE sticker_lucky_draws SET rewardUnits=? WHERE operationId=? AND rewardUnits=0').bind(bonus, id).run();
  return { track, bonus: toBatteries(bonus) };
}

/** 召喚到的錄音當天聽完，發加碼獎勵。回傳這次發了多少單位。 */
export async function settleLuckyRewards(env: Env, viewer: Viewer, trackId?: string): Promise<number> {
  const { results } = await env.DB.prepare(`SELECT d.trackId,MIN(d.rewardUnits) AS units FROM sticker_lucky_draws d
    JOIN listens l ON l.trackId=d.trackId AND l.listener=d.userId AND l.completedAt IS NOT NULL
    WHERE d.userId=?1 AND d.day=?2 AND d.rewardUnits>0 AND (?3='' OR d.trackId=?3) GROUP BY d.trackId`).bind(viewer.id, taiwanDay(), trackId || '').all();
  if (!results.length) return 0;
  const daily = { count: dailyTimes(await getSettings(env)), since: taiwanDayStart() };
  const paid = await Promise.all(results.map((row: any) => record(env, {
    account: viewer.centralId, units: row.units, type: 'lucky_complete_reward', key: completeKey(viewer, row.trackId), description: '聽完召喚到的錄音', trackId: row.trackId, actor: viewer.id, daily
  })));
  return paid.reduce((total, { status, units }) => status === 'applied' ? total + units : total, 0);
}
