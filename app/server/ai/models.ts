import { z } from 'zod';
import type { QaModel } from '../../shared/ai';
import type { Env } from '../core/env';
import { HttpError } from '../core/http';

export type Message = { role: 'system' | 'user' | 'assistant'; content: string };
export type Ask = { model: string; messages: Message[]; maxTokens: number };

const OPENAI_MODEL = 'gpt-6-luna';
export const QA_MODELS: QaModel[] = [
  { id: '@cf/qwen/qwen3-30b-a3b-fp8', label: 'Qwen3 30B', strength: '繁體中文、推理問答' },
  { id: OPENAI_MODEL, label: 'ChatGPT API · GPT-6 Luna', strength: '自然對話，OpenAI 依用量計費' },
  { id: '@cf/qwen/qwen3.8-27b', label: 'Qwen 3.8 27B', strength: '繁體中文問答' },
  { id: '@cf/zai-org/glm-4.7-flash', label: 'GLM-4.7 Flash', strength: '多語對話、長篇理解' },
  { id: '@cf/google/gemma-4-26b-a4b-it', label: 'Gemma 4', strength: '長文整理、摘要' },
  { id: '@cf/meta/llama-3.1-8b-instruct-fp8', label: 'Llama 3.1 8B', strength: '輕量、簡單提問' },
  { id: '@cf/nvidia/nemotron-3-120b-a12b', label: 'Nemotron 3', strength: '複雜問題、多步驟分析' }
];
const BACKUPS = ['@cf/qwen/qwen3-30b-a3b-fp8', '@cf/meta/llama-3.1-8b-instruct-fp8'];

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

export const runModel = async (env: Env, ask: Ask): Promise<string> =>
  finalText(isOpenAi(ask.model) ? await askOpenAi(env, ask) : await env.AI.run(ask.model, { messages: ask.messages, max_tokens: ask.maxTokens, temperature: .1 }));

/** 背景整理文章用的模型。關掉思考過程，否則額度會先被它用光，沒有答案。 */
export const WRITER_MODEL = '@cf/zai-org/glm-4.7-flash';
export const runWriter = async (env: Env, system: string, user: string, maxTokens: number, temperature: number): Promise<string> =>
  finalText(await env.AI.run(WRITER_MODEL, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: maxTokens, temperature, chat_template_kwargs: { enable_thinking: false } }));

/** 先用選定的模型，沒有回答才換備用的；一題最多試三個。各個模型一次讀得了多長不一樣，所以指令由 messagesFor 分別準備。 */
export async function runWithBackup(env: Env, model: string, messagesFor: (model: string) => Message[]): Promise<{ text: string; model: string }> {
  for (const [i, candidate] of [...new Set([model, ...BACKUPS])].slice(0, 3).entries()) {
    try {
      const text = await runModel(env, { model: candidate, messages: messagesFor(candidate), maxTokens: i ? 1200 : 1800 });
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
