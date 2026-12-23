import type { Env } from './env';
import { HttpError } from './http';

/** 電池規則（單位 0.1 顆；*_seconds 是 0.1 秒）。資料表沿用 sticker_settings，沒有設定過的用這裡的預設值。 */
export const SETTING_DEFAULTS = {
  rating_reward_units: 1,
  like_reward_units: 1,
  keyword_reward_units: 1,
  keyword_reward_cap_units: 10,
  comment_thread_cap_units: 200,
  reply_reward_units: 1,
  lucky_cost_units: 1,
  lucky_complete_units: 10,
  lucky_daily_limit_units: 30,
  profile_reward_units: 10,
  vip_upload_cost_units: 1,
  platinum_rank_reward_units: 1000,
  platinum_rank_multiplier_tenths: 20,
  emerald_rank_reward_units: 3000,
  diamond_rank_reward_units: 5000,
  toast_seconds_units: 10,
  profile_hint_seconds_units: 10
};
export type Settings = typeof SETTING_DEFAULTS;
export type SettingKey = keyof Settings;

export async function getSettings(env: Env): Promise<Settings> {
  const { results } = await env.DB.prepare('SELECT key,valueUnits FROM sticker_settings').all();
  const values: Record<string, number> = { ...SETTING_DEFAULTS };
  for (const { key, valueUnits } of results) if (key in values) values[key] = Number(valueUnits) || 0;
  return values as Settings;
}

export async function saveSettings(env: Env, changes: Partial<Settings>, by: string) {
  const entries = Object.entries(changes).filter(([key]) => key in SETTING_DEFAULTS);
  if (entries.some(([, value]) => !Number.isInteger(value) || Number(value) < 0 || Number(value) > 100_000)) throw new HttpError(400, '數值超出範圍');
  if (!entries.length) return;
  await env.DB.batch(entries.map(([key, value]) => env.DB.prepare(`INSERT INTO sticker_settings(key,valueUnits,updatedAt,updatedBy) VALUES(?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET valueUnits=excluded.valueUnits,updatedAt=excluded.updatedAt,updatedBy=excluded.updatedBy`).bind(key, value, Date.now(), by)));
}
