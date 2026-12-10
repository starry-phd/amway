/**
 * Hosts served by the legacy EchoStars Worker.
 *
 * On these hosts the Worker authenticates members against its own echoes_db
 * and starry_id_db D1 bindings. They must never hand a session to, read a
 * session from, or log out of the separate v2 Starry ID service.
 *
 * - amway-echostars.starry-phd.workers.dev: workers.dev entry in the starry.phd account.
 * - echo.starry.phd: branded entry once its Custom Domain points at this Worker.
 * - echostars.yukidu.workers.dev: former entry in the retired yukidu account.
 */
export const LEGACY_STANDALONE_HOSTS: readonly string[] = [
  'amway-echostars.starry-phd.workers.dev',
  'echo.starry.phd',
  'echostars.yukidu.workers.dev'
];

/** workers.dev production host of the legacy EchoStars Worker. */
export const LEGACY_WORKERS_DEV_HOST = 'amway-echostars.starry-phd.workers.dev';

export function isLegacyStandaloneHost(hostname: string): boolean {
  return LEGACY_STANDALONE_HOSTS.includes(String(hostname || '').toLowerCase());
}
