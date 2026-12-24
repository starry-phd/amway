import { z } from 'zod';
import { backupOf, FREE_MODEL, WRITING, type QaModel } from '../../shared/ai';
import type { Env } from '../core/env';
import { HttpError } from '../core/http';
import { charge, messagesUsd, runWorkersAi, usageUsd, type Tab } from './budget';

export type Message = { role: 'system' | 'user' | 'assistant'; content: string };
export type Ask = { model: string; messages: Message[]; maxTokens: number };

const OPENAI_MODEL = 'gpt-6-luna';
/** 第一個是沒有設定過時用的。Cloudflare 會下架舊模型，新增或更換時要確認清單上還有，並把價格寫進 shared/ai.ts 的 PRICES。 */
export const QA_MODELS: QaModel[] = [
  { id: FREE_MODEL, label: 'GLM-4.7 Flash', strength: '讀完整份演講再回答，一題大約 150 點，最省額度' },
  { id: OPENAI_MODEL, label: 'ChatGPT API · GPT-6 Luna', strength: '讀完整份演講再回答，每一題都要花錢' },
  { id: '@cf/google/gemma-4-26b-a4b-it', label: 'Gemma 4', strength: '長文整理、摘要' },
  { id: '@cf/qwen/qwen3.8-27b', label: 'Qwen 3.8 27B', strength: '繁體中文問答' }
];

export const isOpenAi = (model: string) => model === OPENAI_MODEL;
export const openAiReady = (env: Env) => Boolean(env.OPENAI_API_KEY?.trim());

/** 各家回傳格式不同，取出最後的答案；模型的思考過程不能當成答案顯示出來。 */
export function finalText(value: any): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(finalText).filter(Boolean).join('\n');
  if (!value || typeof value !== 'object' || /^(reasoning|thinking|reasoning_content)$/.test(value.type)) return '';
  for (const part of [value.response, value.result, value.choices?.[0]?.message, value.choices?.[0], value.text, value.content, value.output_text, value.output]) {
    const text = finalText(part);
    if (text) return text;
  }
  return '';
}

async function askOpenAi(env: Env, { model, messages, maxTokens }: Ask) {
  if (!openAiReady(env)) throw new Error('OpenAI 金鑰沒有設定');
  const pick = (system: boolean) => messages.filter(message => (message.role === 'system') === system).map(message => message.content).join('\n');
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST', headers: { Authorization: `Bearer ${env.OPENAI_API_KEY!.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, instructions: pick(true), input: pick(false), reasoning: { effort: 'none' }, max_output_tokens: maxTokens, store: false }),
    signal: AbortSignal.timeout(30_000)
  });
  // 只記狀態碼：回應內容可能帶著會員的提問
  if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}`);
  return response.json();
}

/** 用量記在 tab：先記這次呼叫的最高金額，有回報才換成實際的。 */
export async function runModel(env: Env, ask: Ask, tab: Tab): Promise<string> {
  const { model, messages, maxTokens } = ask;
  const most = messagesUsd(model, messages, maxTokens);
  charge(tab, model, most);
  const reply = isOpenAi(model) ? await askOpenAi(env, ask) : await env.AI.run(model, { messages, max_tokens: maxTokens, temperature: .1, chat_template_kwargs: { enable_thinking: false } });
  charge(tab, model, (usageUsd(model, reply) ?? most) - most);
  return finalText(reply);
}

/** 背景整理文章用的模型。關掉思考過程，否則額度會先被它用光，沒有答案。 */
export const WRITER_MODEL = '@cf/zai-org/glm-4.7-flash';
export async function runWriter(env: Env, system: string, user: string, maxTokens: number, temperature: number): Promise<string> {
  const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
  return finalText(await runWorkersAi(env, WRITER_MODEL, { messages, max_tokens: maxTokens, temperature, chat_template_kwargs: { enable_thinking: false } }, messagesUsd(WRITER_MODEL, messages, maxTokens)));
}

/** 先用選定的模型，沒有回答才換備用的，只換一次。備用的讀得比較少，所以指令由 messagesFor 分別準備。 */
export async function runWithBackup(env: Env, model: string, messagesFor: (model: string, backup: boolean) => Message[], tab: Tab): Promise<{ text: string; model: string }> {
  for (const [i, candidate] of [model, backupOf(model)].entries()) {
    try {
      const text = await runModel(env, { model: candidate, messages: messagesFor(candidate, i > 0), maxTokens: i ? WRITING.backup : WRITING.answer }, tab);
      if (text) return { text, model: candidate };
    } catch (error) { console.warn('問答模型沒有回應', candidate, String(error).slice(0, 160)); }
  }
  return { text: '', model: '' };
}

/** 擁有者的規定：後台按下去會花錢的動作，沒有明確同意就不執行。 */
export const consent = z.object({ pay: z.boolean().optional() });
export function requireConsent({ pay }: { pay?: boolean }) {
  if (!pay) throw new HttpError(402, '這個動作會產生 AI 費用，要先按同意', 'CONSENT_REQUIRED');
}
export function requireAi(env: Env) {
  if (!env.AI) throw new HttpError(503, 'AI 服務目前無法使用，請稍後再試', 'AI_UNAVAILABLE');
}
