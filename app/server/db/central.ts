import type { Migration } from './migrate';

/** 中央會員資料庫（繁星 ID、電池）和其他繁星 App 共用，這裡只加索引，不動欄位與資料。 */
export const central: Migration[] = [
  { id: 'central-001-indexes', on: 'central', sql: [
    'CREATE INDEX IF NOT EXISTS battery_transactions_type ON battery_transactions(type,createdAt DESC)',
    'CREATE INDEX IF NOT EXISTS battery_hundredths_user ON battery_hundredth_transactions(userId,sourceApp,createdAt)',
    'CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expiresAt)',
    'CREATE INDEX IF NOT EXISTS starry_app_auth_codes_expiry ON starry_app_auth_codes(expiresAt)',
    'CREATE INDEX IF NOT EXISTS app_access_tokens_expiry ON app_access_tokens(expiresAt)',
    'CREATE INDEX IF NOT EXISTS app_access_tokens_user ON app_access_tokens(userId,appId)'
  ] }
];
