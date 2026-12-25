import { z } from 'zod';
import { answerCostUsd, DAILY_USD_MAX, DEFAULT_LIMIT, LIMIT_ROWS, type QaConfig, type QaLimits, type QaPolicy, type QaRules } from '../../shared/ai';
import { toBatteries, toUnits } from '../../shared/battery';
import type { Env } from '../core/env';
import { HttpError, notFound } from '../core/http';
import { parseJson } from '../core/tracks';
import { isOpenAi, openAiReady, QA_MODELS, requireConsent } from './models';
import { DEFAULT_RULES } from './rules';

const directions = z.string().max(2400, '每一段回答指令最多 2400 字');
export const qaRules = z.object({ roleDirections: directions, styleDirections: directions, qualityDirections: directions, qualityEnabled: z.boolean(), emojiMin: z.number().int().min(0).max(8, 'Emoji 數量是 0 到 8') });
export const qaModel = z.enum(QA_MODELS.map(model => model.id) as [string, ...string[]], '請選擇清單裡的模型');
const policy = z.object({
  daily: z.number('請填每天幾次').int('次數要是整數').min(0, '次數不能是負的').max(100, '每天最多 100 次'), cost: z.number('請填幾顆電池').min(0, '電池不能是負的').max(100, '每題最多 100 顆')
});
/** 每一種獎銜都要有，少一個就不收，避免某個獎銜變成沒有限制。 */
export const qaLimits = z.object(Object.fromEntries(LIMIT_ROWS.map(name => [name, policy])));
export const qaConfig = z.object({
  enabled: z.boolean(), model: qaModel, dailyUsd: z.number('請填一天最多花多少錢').min(0, '一天的上限不能是負的').max(DAILY_USD_MAX, `一天的上限最高 US$${DAILY_USD_MAX}`).multipleOf(.01, '金額最小到 0.01').default(0), globalDaily: z.number().int('次數要是整數').min(1, '全站每日次數要在 1 到 100 之間').max(100, '全站每日次數要在 1 到 100 之間'),
  rules: qaRules
});

/** 資料庫以 0.1 顆為單位存。 */
const toStored = (limits: QaLimits) => Object.fromEntries(Object.entries(limits).map(([name, { daily, cost }]) => [name, { daily, cost: toUnits(cost) }]));
/** 沒設定過或存壞的那一列用預設值。 */
function fromStored(stored: Record<string, QaPolicy>): QaLimits {
  return Object.fromEntries(LIMIT_ROWS.map(name => {
    const { daily, cost } = stored[name] || {}, row = policy.safeParse({ daily, cost: typeof cost === 'number' ? toBatteries(cost) : cost });
    return [name, row.success ? row.data : DEFAULT_LIMIT];
  }));
}

export async function loadQaConfig(env: Env): Promise<QaConfig> {
  const { results } = await env.DB.prepare('SELECT key,value FROM qa_settings').all();
  const saved = new Map<string, string>(results.map((row: any) => [row.key, row.value]));
  const model = saved.get('model') || '';
  const emojiMin = Number(saved.get('qaEmojiMin') ?? DEFAULT_RULES.emojiMin);
  const rules: QaRules = {
    roleDirections: saved.get('qaRoleDirections') ?? DEFAULT_RULES.roleDirections,
    styleDirections: saved.get('qaStyleDirections') ?? (saved.get('replyDirections') || DEFAULT_RULES.styleDirections),
    qualityDirections: saved.get('qaQualityDirections') ?? DEFAULT_RULES.qualityDirections,
    qualityEnabled: saved.get('qaQualityEnabled') !== 'false',
    emojiMin: Number.isInteger(emojiMin) && emojiMin >= 0 && emojiMin <= 8 ? emojiMin : DEFAULT_RULES.emojiMin
  };
  return {
    enabled: saved.get('enabled') === 'true', model: QA_MODELS.some(item => item.id === model) ? model : QA_MODELS[0].id,
    dailyUsd: Math.max(0, Math.min(DAILY_USD_MAX, Number(saved.get('dailyUsd')) || 0)),
    globalDaily: Math.max(1, Math.min(100, Number(saved.get('globalDaily')) || 12)), limits: fromStored(parseJson(saved.get('limits'), {})), rules
  };
}

/** 存之前先把目前的設定留一份，才能還原。打開花錢或調高一天的上限，要先同意付費。 */
export async function saveQaConfig(env: Env, config: QaConfig, by: string, consent: { pay?: boolean }, change: 'save' | 'restore' = 'save') {
  if (isOpenAi(config.model) && !openAiReady(env)) throw new HttpError(503, '還沒有設定 OpenAI 金鑰，不能選 ChatGPT', 'AI_UNAVAILABLE');
  const before = await loadQaConfig(env);
  if (config.dailyUsd > 0 && config.dailyUsd < answerCostUsd(config.model)) throw new HttpError(400, `一天的上限至少要 US$${answerCostUsd(config.model).toFixed(2)}，才夠問一題`);
  if (config.dailyUsd > before.dailyUsd) requireConsent(consent);
  const now = Date.now();
  const { rules } = config;
  const values = {
    enabled: config.enabled, model: config.model, dailyUsd: config.dailyUsd, limits: JSON.stringify(toStored(config.limits)), globalDaily: config.globalDaily,
    qaRoleDirections: rules.roleDirections, qaStyleDirections: rules.styleDirections, qaQualityDirections: rules.qualityDirections, qaQualityEnabled: rules.qualityEnabled, qaEmojiMin: rules.emojiMin
  };
  await env.DB.batch([
    ...Object.entries(values).map(([key, value]) => env.DB.prepare('INSERT INTO qa_settings(key,value,updatedAt) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updatedAt=excluded.updatedAt').bind(key, String(value), now)),
    env.DB.prepare('INSERT INTO qa_settings_history(id,createdAt,actorId,changeType,configJson) VALUES(?,?,?,?,?)')
      .bind(`qa-${crypto.randomUUID()}`, now, by, change, JSON.stringify({ enabled: before.enabled, model: before.model, dailyUsd: before.dailyUsd, limits: toStored(before.limits), globalDaily: before.globalDaily, qaRules: before.rules }))
  ]);
}

export async function restoreQaConfig(env: Env, id: string, by: string, consent: { pay?: boolean }) {
  const json = await env.DB.prepare('SELECT configJson FROM qa_settings_history WHERE id=?').bind(id).first('configJson');
  if (!json) throw notFound('這個版本');
  const { qaRules: rules, limits, ...rest } = JSON.parse(json);
  const config = qaConfig.safeParse({ ...rest, rules });
  if (!config.success) throw new HttpError(409, '這個版本太舊，沒辦法還原');
  // 以前的版本還沒有各獎銜的次數，就維持現在的
  await saveQaConfig(env, { ...config.data, limits: limits ? fromStored(limits) : (await loadQaConfig(env)).limits }, by, consent, 'restore');
}
