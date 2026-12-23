import type { PlayTicket, Track } from '../../shared/types';
import { api, RequestError, url } from '../core/api';
import { patchTrack } from '../core/query';
import { createStore, saved } from '../core/store';
import { toast } from '../ui/feedback';

/** 全站只有一個播放器。畫面用 player.use(...) 讀狀態，用下面的函式操作。 */
export type PlayerState = {
  track: Track | null;
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  position: number;
  duration: number;
  rate: number;
  error: string;
  expanded: boolean;
};
export const RATES = [0.7, 1, 1.25, 1.5, 2, 2.3];
export const player = createStore<PlayerState>({ track: null, status: 'idle', position: 0, duration: 0, rate: saved.get('echo_rate', 1), error: '', expanded: false });

const audio = typeof Audio === 'undefined' ? null! : new Audio();
if (audio) { audio.preload = 'metadata'; (audio as any).preservesPitch = true; }
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
let unlocked = false;
let ticket: PlayTicket | null = null;
let request = 0;
let resumeAt = 0;
let lastReport = 0;

/** 向伺服器要播放網址；由離線功能覆寫時可以先看手機裡有沒有存。 */
let localSource: (track: Track) => Promise<string | null> = async () => null;
export const useLocalSource = (find: typeof localSource) => { localSource = find; };

export async function play(track: Track, at?: number) {
  const { track: current, status } = player.get();
  if (current?.id === track.id && at === undefined && status !== 'error') { void audio.play(); return; }
  report();
  // iPhone 只允許「手指點下去的當下」開始播放，要網址的這段時間先放一段無聲音檔把權限留住。
  if (!unlocked) { audio.src = SILENCE; void audio.play().then(() => { unlocked = true; }, () => undefined); }
  const mine = ++request;
  audio.pause();
  const listened = track.listen;
  resumeAt = at ?? (listened && !listened.completed && listened.position > 10 && listened.progress < 97 ? listened.position : 0);
  player.set({ track, status: 'loading', position: resumeAt, duration: track.duration, error: '' });
  try {
    const source = await localSource(track);
    ticket = source ? null : await api.post<PlayTicket>(url`/api/tracks/${track.id}/play`);
    if (mine !== request) return;
    await start(source || ticket!.url);
  } catch (error) {
    if (mine !== request || (error as Error).name === 'AbortError') return;
    fail(error);
  }
}

async function start(source: string) {
  audio.src = source;
  audio.playbackRate = audio.defaultPlaybackRate = player.get().rate;
  if (resumeAt) audio.addEventListener('loadedmetadata', () => { audio.currentTime = resumeAt; }, { once: true });
  await audio.play();
  unlocked = true;
}

function fail(error: unknown) {
  const blocked = (error as Error).name === 'NotAllowedError';
  if (blocked) return player.set({ status: 'paused' });
  const message = error instanceof RequestError ? error.message : '這場錄音目前無法播放，請檢查網路後再試';
  player.set({ status: 'error', error: message });
  toast.error(message);
}

export function toggle() {
  const { status, track } = player.get();
  if (!track) return;
  if (status === 'error') void play(track, audio.currentTime || resumeAt);
  else if (audio.paused) void audio.play().catch(fail);
  else audio.pause();
}
export const pause = () => audio.pause();
export function seek(position: number) {
  const { duration } = player.get();
  const next = Math.min(Math.max(0, position), Math.max(0, duration - .5));
  if (audio.readyState) audio.currentTime = next; else resumeAt = next;
  player.set({ position: next });
}
export const skip = (seconds: number) => seek(player.get().position + seconds);
export function setRate(rate: number) { audio.playbackRate = audio.defaultPlaybackRate = rate; saved.set('echo_rate', rate); player.set({ rate }); }
export const expand = (expanded: boolean) => player.set({ expanded });
export function stop() {
  report();
  request += 1;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  player.set({ track: null, status: 'idle', position: 0, duration: 0, error: '', expanded: false });
}

/** 回報收聽位置。伺服器自己計算「真的聽了多久」，這裡只告訴它現在播到哪。 */
function report(leaving = false) {
  const { track, position, duration, status } = player.get();
  if (!track || status === 'loading' || status === 'error' || !duration) return;
  lastReport = Date.now();
  const body = JSON.stringify({ position: Math.round(position * 10) / 10, duration: Math.round(duration), rate: audio.playbackRate, playing: !audio.paused });
  const path = url`/api/tracks/${track.id}/listen`;
  if (leaving) { navigator.sendBeacon?.(path, new Blob([body], { type: 'application/json' })); return; }
  void api.post<{ progress: number; completed: boolean }>(path, JSON.parse(body))
    .then(result => patchTrack(track.id, { listen: { position, ...result, lastAt: Date.now() } }))
    .catch(() => undefined);
}

if (audio) {
  audio.addEventListener('playing', () => { if (audio.src !== SILENCE) player.set({ status: 'playing', error: '' }); });
  audio.addEventListener('waiting', () => { if (player.get().status === 'playing') player.set({ status: 'loading' }); });
  audio.addEventListener('pause', () => { if (audio.src !== SILENCE && player.get().status === 'playing') { player.set({ status: 'paused' }); report(); } });
  audio.addEventListener('durationchange', () => { if (Number.isFinite(audio.duration) && audio.src !== SILENCE) player.set({ duration: audio.duration }); });
  audio.addEventListener('timeupdate', () => {
    if (audio.src === SILENCE || player.get().status === 'loading' && audio.currentTime === 0) return;
    player.set({ position: audio.currentTime });
    if (!audio.paused && Date.now() - lastReport > 15_000) report();
  });
  audio.addEventListener('ended', () => { player.set({ position: player.get().duration, status: 'paused' }); report(); });
  audio.addEventListener('error', () => {
    const { track, status } = player.get();
    if (!track || !audio.getAttribute('src') || audio.src === SILENCE || status === 'error') return;
    // 播放網址過期（例如暫停一整晚）：重新要一次，從同一個位置接著播
    if (ticket && ticket.expiresAt < Date.now()) void play(track, player.get().position);
    else fail(new Error());
  });
  addEventListener('pagehide', () => report(true));
}
