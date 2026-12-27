/** 用 Node 內建的 SQLite 模擬 D1，讓測試跑真正的 SQL。 */
import {DatabaseSync} from 'node:sqlite';

/** 影片多的表。D1 照讀到的列數收費，所以每一支影片都不可以再把整個帳號的資料讀一遍。 */
const BIG = 'members|videos|files|links|raw|marks|repeats|shares|sorted|turns|rewrites|spares|picks|erased|names';

/** 查詢計畫裡重複執行的部分（子查詢，或 JOIN 的內層）如果會讀整個帳號，就說出是哪一段。 */
export function wasteful(db, sql) {
  if (!new RegExp(`downloadstarry_sync_(${BIG})`).test(sql)) return '';
  const names = new Set([...sql.matchAll(new RegExp(`(downloadstarry_sync_(?:${BIG}))(?:\\s+(?:AS\\s+)?(\\w+))?`, 'g'))].flatMap(([, table, alias]) => [table, alias]));
  const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(), byId = new Map(plan.map(step => [step.id, step])), looped = new Set(), seen = new Set();
  for (const step of plan) {
    const reads = /^(SCAN|SEARCH) (\S+)/.exec(step.detail), inner = seen.has(step.parent);
    if (step.detail.startsWith('CORRELATED') || looped.has(step.parent) || (byId.has(step.parent) && looped.has(byId.get(step.parent).id))) looped.add(step.id);
    if (!reads) continue;
    // 外層只有同步帳號時，每個帳號只讀一次，不算重複。
    if (!step.detail.includes('downloadstarry_sync_sources')) seen.add(step.parent);
    const whole = reads[1] === 'SCAN' ? names.has(reads[2]) : new RegExp(`downloadstarry_sync_(${BIG})\\w* \\(sourceId=\\?\\)$`).test(step.detail);
    if (whole && (inner || looped.has(step.parent))) return step.detail;
  }
  return '';
}

export function createD1() {
  const db = new DatabaseSync(':memory:'), checked = new Set();
  const check = sql => {
    if (checked.has(sql)) return;
    const found = wasteful(db, sql);
    if (found) throw new Error(`這條查詢會重複讀整個帳號的資料（${found}），正式環境會多花錢：${sql}`);
    checked.add(sql);
  };
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    async all() { check(sql); return {results: db.prepare(sql).all(...values).map(row => ({...row}))}; },
    async first() { return (await this.all()).results[0] ?? null; },
    async run() { check(sql); return {meta: {changes: Number(db.prepare(sql).run(...values).changes)}}; },
  });
  let last = Promise.resolve();
  return {
    exec: sql => db.exec(sql),
    prepare: sql => statement(sql),
    /** 和 D1 一樣，同時送來的批次會排隊。 */
    batch(statements) {
      const work = last.then(async () => {
        db.exec('BEGIN');
        try {
          const results = [];
          for (const item of statements) results.push(await item.all());
          db.exec('COMMIT');
          return results;
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      });
      last = work.catch(() => {});
      return work;
    },
  };
}
