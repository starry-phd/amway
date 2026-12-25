import { messagesUsd, runWorkersAi } from '../ai/budget';
import { finalText } from '../ai/models';
import type { Env } from '../core/env';

/** Whisper 的中文常是簡體、沒有標點；中文錄音再請模型轉成台灣繁體並補標點。 */
export const TRADITIONAL_MODEL = '@cf/openai/gpt-oss-20b';
export const BATCH = 12;

const count = (text: string, pattern: RegExp) => (text.match(pattern) || []).length;

/** 是不是以中文為主：漢字夠多，而且不是日文、韓文（它們也會夾漢字）。 */
export function isChinese(texts: string[]): boolean {
  const sample = texts.join('').slice(0, 24_000);
  const han = count(sample, /\p{Script=Han}/gu);
  const kana = count(sample, /[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const hangul = count(sample, /\p{Script=Hangul}/gu);
  if (han < 20 || kana > han * .12 || hangul > han * .08) return false;
  return count(sample, /[的了是在我你他们这這個个有和不就也都要會会說说为為跟讓让把嗎吗呢]/g) >= 8
    || han / (han + kana + hangul + count(sample, /[A-Za-z]/g)) >= .45;
}

const rules = (size: number) => `Convert only Chinese-language text within the JSON array items to Taiwan Traditional Chinese (繁體中文／台灣用字) and restore natural Taiwan Chinese punctuation from the spoken meaning and phrasing without changing other languages. Preserve English, Japanese, Korean, Vietnamese, Cantonese and all other non-Chinese spoken phrases verbatim and in their original order, even when mixed within the same segment. Return ONLY one JSON array of exactly ${size} strings in the same order. Do not merge or split array items. Do not add, remove, paraphrase, summarize, translate or reorder spoken content. Keep names, Amway terminology, ranks and spoken style unchanged. Add punctuation only where the meaning clearly supports it; use question marks only for actual questions. Never output Simplified Chinese characters when a Traditional form exists.`;

/** 整理一批句子。模型回傳的格式不對就保留原句：標點沒補上沒關係，不能讓辨識好的內容整場作廢。 */
export async function toTraditional(env: Env, texts: string[]): Promise<string[]> {
  try {
    const messages = [{ role: 'system', content: rules(texts.length) }, { role: 'user', content: JSON.stringify(texts) }];
    const reply = finalText(await runWorkersAi(env, TRADITIONAL_MODEL, { messages, max_tokens: 4096, temperature: .1 }, messagesUsd(TRADITIONAL_MODEL, messages, 4096)));
    const list = JSON.parse(reply.slice(reply.indexOf('['), reply.lastIndexOf(']') + 1));
    if (!Array.isArray(list) || list.length !== texts.length || list.some(item => typeof item !== 'string')) throw new Error('句數不符');
    return list.map((text: string, i: number) => text.trim() || texts[i]);
  } catch (error) {
    console.warn('繁體整理失敗，保留原句', String(error).slice(0, 160));
    return texts;
  }
}
