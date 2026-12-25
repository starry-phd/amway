import type { Segment } from '../../shared/transcripts';

export const WHISPER_MODEL = '@cf/openai/whisper-large-v3-turbo';
/** 一次辨識幾秒。錄音先由 ffmpeg 容器切成完整的 MP3，不直接切檔案位元。 */
export const CHUNK_SECONDS = 180;
/** 每一分鐘錄音的官方價格（美元）。 */
export const WHISPER_USD = .000513;

type Speech = { start: number; end: number; text: string };

const vttSeconds = (value: string) => value.trim().replace(',', '.').split(':').reduce((total, part) => total * 60 + (Number(part) || 0), 0);

export function parseVtt(vtt: string): Speech[] {
  const lines = vtt.replace(/\r/g, '').split('\n');
  return lines.flatMap((line, i) => {
    const time = line.match(/([\d:.,]+)\s+-->\s+([\d:.,]+)/);
    if (!time) return [];
    const end = lines.findIndex((next, at) => at > i && !next.trim());
    const text = lines.slice(i + 1, end < 0 ? undefined : end).map(part => part.trim()).join(' ').trim();
    return text ? [{ start: vttSeconds(time[1]), end: vttSeconds(time[2]), text }] : [];
  });
}

/** Whisper 的回傳有三種樣子：分段、VTT 字幕、只有全文。 */
export function readSpeech(result: any): Speech[] {
  const info = result?.transcription_info ?? {};
  const list: any[] = Array.isArray(info.segments) ? info.segments : Array.isArray(result?.segments) ? result.segments : [];
  const segments = list.map(item => ({ start: Number(item.start) || 0, end: Number(item.end) || 0, text: String(item.text ?? '').trim() })).filter(item => item.text);
  if (segments.length) return segments;
  const vtt = String(result?.vtt || info.vtt || '').trim();
  if (vtt) return parseVtt(vtt);
  const text = String(result?.text || info.text || '').trim();
  return text ? [{ start: 0, end: Math.max(1, Number(info.duration_after_vad || info.duration) || 0), text }] : [];
}

/** 每一段的時間從 0 起算，換成整場錄音的時間，排好順序再編號。 */
export function joinSpeech(chunks: Speech[][], duration: number): Segment[] {
  const round = (value: number) => Number(value.toFixed(3));
  return chunks.flatMap((chunk, i) => chunk.map(({ start, end, text }) => {
    const from = Math.max(0, start);
    return { start: Math.min(duration, i * CHUNK_SECONDS + from), end: Math.min(duration, i * CHUNK_SECONDS + Math.max(from + .2, end)), text };
  })).sort((a, b) => a.start - b.start).map(({ start, end, text }, i) => ({
    id: `s${String(i + 1).padStart(6, '0')}`, start: round(start), end: round(Math.min(duration, Math.max(start + .2, end))), text
  }));
}

export const spokenPrompt = (track: { speaker: string; speakerRank: string }, language: string) =>
  `Transcribe exactly in ALL originally spoken languages, preserving arbitrary mixed-language code switching; do not translate or unify languages. Language identification hint (never a forced output language): ${language}. 所有原音語言均須照實保留，遇到國語、台語、英語、日語、越南語、粵語等任意混合時，依發話順序逐字轉錄，不翻譯、不統一成單一語言。Speaker/講者：${track.speaker || ''}。Rank/獎銜：${track.speakerRank || ''}。Common proper nouns/常見專有名詞：Amway/安麗、Platinum/白金、Diamond/鑽石、Emerald/翡翠、Crown/皇冠。`;

const vttTime = (seconds: number) => new Date(Math.max(0, Math.round(seconds * 1000))).toISOString().slice(11, 23);
export const toVtt = (segments: Segment[]) =>
  `WEBVTT\n\n${segments.map(({ start, end, text }, i) => `${i + 1}\n${vttTime(start)} --> ${vttTime(end)}\n${text}\n`).join('\n')}`;
