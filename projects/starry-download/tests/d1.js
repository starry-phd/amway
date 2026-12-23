/** 用 Node 內建的 SQLite 模擬 D1，讓測試跑真正的 SQL。 */
import {DatabaseSync} from 'node:sqlite';

export function createD1() {
  const db = new DatabaseSync(':memory:');
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    async all() { return {results: db.prepare(sql).all(...values).map(row => ({...row}))}; },
    async first() { return (await this.all()).results[0] ?? null; },
    async run() { return {meta: {changes: Number(db.prepare(sql).run(...values).changes)}}; },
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
