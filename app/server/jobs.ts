import type { Module } from './core/api';
import type { Env } from './core/env';
import { runBackup } from './backup';

/** 排程每 5 分鐘叫醒一次，各工作依自己的間隔執行；一個失敗不影響其他。 */
export async function runJobs(env: Env, modules: Module[], scheduledTime: number) {
  const minute = Math.floor(scheduledTime / 60_000);
  const due = [
    { name: 'backup', everyMinutes: 15, run: () => runBackup(env) },
    { name: 'cleanup', everyMinutes: 60, run: () => cleanup(env) },
    ...modules.flatMap(module => module.jobs || [])
  ].filter(job => minute % job.everyMinutes < 5);
  await Promise.all(due.map(job => Promise.resolve().then(() => job.run(env)).catch(error => console.error('job failed', job.name, error))));
}

async function cleanup(env: Env) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM rate_limits WHERE resetAt<?').bind(now),
    env.DB.prepare('DELETE FROM auth_sessions WHERE expiresAt<?').bind(now)
  ]);
}
