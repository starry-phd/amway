/**
 * D1 照「讀到的列數」收費。測試裡執行過的每一條 SQL，結束時都在這裡看一次查詢計畫：
 *   1. 子查詢、EXISTS、JOIN 的內層要用到索引。內層掃整張表＝外層每一列都重讀一次，2026-12-23 就是這樣一天讀了 85 億列。
 *   2. 會一直長大的表不可以從頭讀到尾，除非在 SQL 裡寫明 整表讀取的原因。
 * 沒過就不能部署。
 */
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { after } from 'node:test';

/** 資料量跟著會員活動一直增加的表。tracks、users、categories 這種最多幾百列的不在內。 */
const GROWING = new Set(`listens listen_days comments comment_likes track_likes track_favorites track_ratings share_events auth_sessions member_notifications admin_logs rate_limits
  sticker_lucky_draws sticker_unlocks sticker_comment_rewards qa_claims qa_daily transcript_index track_summaries transcript_correction_events transcript_corrections playback_memories
  battery_transactions battery_hundredth_transactions starry_notifications profile_audit_logs starry_app_auth_codes external_app_auth_codes app_access_tokens`.split(/\s+/));

/** 只有少數幾種值的欄位；索引只用到這一欄，等於整張表都讀。 */
const COARSE = new Set(['sourceApp', 'appId', 'status', 'provider']);

type Step = { id: number; parent: number; detail: string };
const seen = new Map<string, DatabaseSync>();

export function watch(sqlite: DatabaseSync, sql: string) { if (/^\s*(?:select|insert|update|delete|replace|with)\b/i.test(sql)) seen.set(sql, sqlite); }

/** 查詢計畫裡寫的是別名，換回真正的表名；CTE、子查詢和 json_each 不算。 */
function tablesIn(sqlite: DatabaseSync, sql: string): Map<string, string> {
  const real = new Set(sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => String(row.name).toLowerCase()));
  const names = new Map([...real].map(name => [name, name]));
  for (const [, table, alias] of sql.matchAll(/(?:\b(?:from|join|update|into)|,)\s*(\w+)\s+(?:as\s+)?(\w+)/gi)) {
    if (real.has(table.toLowerCase()) && !/^(?:where|join|left|inner|cross|on|order|group|limit|set|union|using|values)$/i.test(alias)) names.set(alias.toLowerCase(), table.toLowerCase());
  }
  return names;
}

export function problemsIn(sqlite: DatabaseSync, sql: string): string[] {
  const steps = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as unknown as Step[];
  const byId = new Map(steps.map(step => [step.id, step]));
  const tables = tablesIn(sqlite, sql);
  const allowed = /\/\*\s*整表：\s*\S/.test(sql);
  const reads = (step: Step) => /^(?:SCAN|SEARCH) /.test(step.detail);
  const perRow = (step: Step): boolean => {
    if (steps.some(other => other !== step && other.parent === step.parent && reads(other) && steps.indexOf(other) < steps.indexOf(step))) return true;
    for (let up = byId.get(step.parent); up; up = byId.get(up.parent)) if (up.detail.startsWith('CORRELATED')) return true;
    return false;
  };
  return steps.flatMap(step => {
    if (/AUTOMATIC/.test(step.detail)) return [`缺索引，資料庫每次都要臨時建一個：${step.detail}`];
    const wide = step.detail.match(/^SEARCH (\w+).*\((\w+)=\?\)/);
    if (wide && COARSE.has(wide[2]) && perRow(step)) return [`索引條件太寬，外層每一列都讀到大半張表：${step.detail}`];
    const table = tables.get(step.detail.match(/^SCAN (\w+)/)?.[1].toLowerCase() || '');
    if (!table) return [];
    if (perRow(step)) return [`外層每一列都重讀整張 ${table}：${step.detail}`];
    const limited = /USING (?:COVERING )?INDEX/.test(step.detail) && /\blimit\b/i.test(sql);
    return GROWING.has(table) && !limited && !allowed ? [`整張 ${table} 從頭讀到尾：${step.detail}`] : [];
  });
}

after(() => {
  const failures = [...seen].flatMap(([sql, sqlite]) => {
    const problems = problemsIn(sqlite, sql);
    return problems.length ? [`${sql.replace(/\s+/g, ' ').trim()}\n    → ${problems.join('\n    → ')}`] : [];
  });
  assert.equal(failures.length, 0, `有 ${failures.length} 條查詢會讓 D1 多讀資料：\n\n${failures.join('\n\n')}\n`);
});
