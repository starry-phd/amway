import type { Adjustment, BatteryEntry, BatteryFilter } from '../../shared/batteryApi';
import { isListed } from '../../shared/access';
import { toBatteries } from '../../shared/battery';
import { APP_ID, type Env } from '../core/env';
import { accessOf } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { APPS } from '../ecosystem/index';

const TITLES: Record<string, string> = {
  initial: '會員初始電池', profile_reward: '填完基本資料', rank_approval_reward: '獎銜審核獎勵', lucky_complete_reward: '聽完召喚到的錄音',
  rating_reward: '評價錄音', like_reward: '按讚錄音', keyword_reward: '新增關鍵字', comment_reward: '聽完後分享心得', reply_reward: '回覆他人心得',
  comment_like_reward: '按讚他人心得', comment_reward_reversal: '刪除心得，收回獎勵', track_unlock_cost: '解鎖錄音', account_merge: '合併帳號', vip_upload_cost: '建立私密錄音',
  lucky_cost: '召喚繁星', manual_grant: '收到電池', manual_grant_debit: '送出電池', balance_correction: '系統修正',
  transcript_correction_reward: '修正逐字稿', transcript_correction_reward_reversal: '收回逐字稿獎勵', transcript_unlock_cost: '解鎖逐字稿', transcript_unlock_refund: '逐字稿退回電池',
  transcript_translation_cost: '翻譯逐字稿', ai_speaker_qa_cost: 'AI 講師問答', starry_meteor_reward: '隕石遊戲獎勵'
};
/** 舊紀錄裡的「貼紙」就是現在的電池。 */
const modern = (value: string) => value.replace(/貼紙/g, '電池').replace(/(\d)\s*張/g, '$1 顆').trim();

const PAGE = 30;
const cursorOf = (rows: any[]) => rows.length > PAGE ? `${rows[PAGE - 1].createdAt}~${rows[PAGE - 1].id}` : '';
/** 用「時間＋代碼」往下讀，讀到一半有新紀錄也不會重複或漏掉。 */
const position = (before: string): [number, string] => { const [at, id = ''] = before.split('~'); return [Number(at) || Number.MAX_SAFE_INTEGER, id]; };

const FILTERS: Record<BatteryFilter, string> = { all: '', in: 'AND b.deltaUnits>0', out: 'AND b.deltaUnits<0', gift: "AND b.type IN ('manual_grant','manual_grant_debit')" };

export async function batteryHistory(env: Env, viewer: Viewer, filter: BatteryFilter, before: string) {
  const { results } = await env.STARRY_ID_DB.prepare(`SELECT * FROM battery_transactions b WHERE b.userId=? AND (b.createdAt,b.id)<(?,?) ${FILTERS[filter]}
    ORDER BY b.createdAt DESC,b.id DESC LIMIT ${PAGE + 1}`).bind(viewer.centralId, ...position(before)).all();
  const rows = results.slice(0, PAGE);
  const { results: tracks } = await env.DB.prepare('SELECT * FROM tracks WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(rows.map((row: any) => row.trackId).filter(Boolean))).all();
  const open = new Map<string, any>(tracks.filter((track: any) => isListed(accessOf(track), viewer)).map((track: any) => [track.id, track]));
  const entries = rows.map((row: any): BatteryEntry => {
    const track = open.get(row.trackId);
    const title = TITLES[row.type] || modern(row.description);
    const note = track ? `${track.speaker || ''}－${track.title}` : modern(row.sourceLabel && row.sourceApp === APP_ID ? row.sourceLabel : row.description);
    const app = [APP_ID, 'starry-id'].includes(row.sourceApp) ? '' : APPS[row.sourceApp]?.label || '其他繁星網站';
    return {
      id: row.id, amount: toBatteries(row.deltaUnits), balance: toBatteries(row.balanceAfterUnits), at: row.createdAt, trackId: track ? row.trackId : '',
      title, note: [app, note === title ? '' : note].filter(Boolean).join('・')
    };
  });
  return { entries, next: cursorOf(results) };
}

/** 後台看的：所有人工送出與系統修正。兩種各自照索引取一頁再合併，不必把整段歷史讀出來排序。 */
export async function adjustments(env: Env, before: string) {
  const latest = (type: string) => `SELECT * FROM (SELECT * FROM battery_transactions WHERE type='${type}' AND (createdAt,id)<(?1,?2) ORDER BY createdAt DESC,id DESC LIMIT ${PAGE + 1})`;
  const { results } = await env.STARRY_ID_DB.prepare(`SELECT b.id,b.deltaUnits,b.createdAt,b.description,COALESCE(t.name,'已離開的會員') AS toName,COALESCE(a.name,'系統') AS byName
    FROM (${latest('manual_grant')} UNION ALL ${latest('balance_correction')}) b LEFT JOIN profiles t ON t.userId=b.userId LEFT JOIN profiles a ON a.userId=b.actorUserId
    ORDER BY b.createdAt DESC,b.id DESC LIMIT ${PAGE + 1}`).bind(...position(before)).all();
  const entries = results.slice(0, PAGE).map((row: any): Adjustment => ({ id: row.id, amount: toBatteries(row.deltaUnits), at: row.createdAt, to: row.toName, by: row.byName, note: modern(row.description).replace(/^[^：]*(送給你|人工加電池)：/, '') }));
  return { entries, next: cursorOf(results) };
}
