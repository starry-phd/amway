import { isIos } from '../../install/state';
import { player } from '../../player/engine';
import type { CueDetail, CueName } from '../cue';
import { buzz } from './haptics';
import { prefs } from './prefs';

/**
 * 音效全部即時合成，沒有音檔：不必下載、沒有版權問題，也能跟著動作即時變化。
 * 完全不碰播放錄音的 <audio>，所以鎖定畫面播放、背景播放都不受影響。
 */
let context: AudioContext | null = null;
let dry: GainNode, hall: GainNode, master: GainNode;
let hiss: AudioBuffer;
let sleep = 0;

/** 只能在手指按下去的時候第一次建立；之後沒聲音 15 秒就休眠，不耗電。 */
export function wake(): AudioContext | null {
  if (!prefs.get().sound || document.hidden) return null;
  if (!context) {
    if (typeof AudioContext === 'undefined' || !navigator.userActivation?.hasBeenActive && 'userActivation' in navigator) return null;
    context = new AudioContext({ latencyHint: 'interactive' });
    build(context);
    document.addEventListener('visibilitychange', () => { if (document.hidden) void context?.suspend().catch(() => undefined); });
  }
  if (context.state !== 'running') void context.resume().catch(() => undefined);
  clearTimeout(sleep);
  sleep = window.setTimeout(() => void context?.suspend().catch(() => undefined), 15_000);
  master.gain.setTargetAtTime(volume(), context.currentTime, .02);
  return context;
}
/** 正在聽錄音時，音效退到背景，不蓋過講師的聲音。 */
export const listening = () => ['playing', 'loading'].includes(player.get().status);
/** iPhone 正在播錄音時完全不出聲，不冒任何打斷播放的風險；其他裝置會自動變小聲。 */
export const quiet = () => isIos() && listening();
const volume = () => prefs.get().volume ** 1.6 * (listening() ? .35 : 1);

function build(audio: AudioContext) {
  const { sampleRate } = audio;
  hiss = audio.createBuffer(1, sampleRate * 2, sampleRate);
  const noise = hiss.getChannelData(0);
  for (let i = 0; i < noise.length; i += 1) noise[i] = Math.random() * 2 - 1;
  // 太空的殘響：左右聲道各自衰減的雜訊
  const space = audio.createBuffer(2, sampleRate * 2.2, sampleRate);
  for (const side of [0, 1]) { const data = space.getChannelData(side); for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2; }
  const reverb = audio.createConvolver();
  reverb.buffer = space;
  const limiter = audio.createDynamicsCompressor();
  limiter.threshold.value = -14; limiter.ratio.value = 6; limiter.attack.value = .002; limiter.release.value = .18;
  master = audio.createGain(); master.gain.value = volume();
  dry = audio.createGain(); hall = audio.createGain(); hall.gain.value = .55;
  dry.connect(limiter); hall.connect(reverb).connect(limiter); limiter.connect(master).connect(audio.destination);
}

type Shape = { /** 幾秒後開始 */ at?: number; /** 漸強、漸弱的秒數 */ attack?: number; decay?: number; gain?: number; /** -1 左、1 右 */ pan?: number; /** 殘響多寡 0–1 */ space?: number };
function shape(audio: AudioContext, source: AudioScheduledSourceNode, output: AudioNode, { at = 0, attack = .004, decay = .2, gain = .2, pan = 0, space = .35 }: Shape) {
  const start = audio.currentTime + at + .005, end = start + attack + decay;
  const level = audio.createGain(), side = audio.createStereoPanner(), send = audio.createGain();
  level.gain.setValueAtTime(.0001, start);
  level.gain.exponentialRampToValueAtTime(Math.max(.0002, gain), start + attack);
  level.gain.exponentialRampToValueAtTime(.0001, end);
  side.pan.value = pan; send.gain.value = space;
  output.connect(level).connect(side);
  side.connect(dry); side.connect(send).connect(hall);
  source.start(start); source.stop(end + .02);
  return { start, end };
}

/** 一個音。to：滑到哪個音高；bell：鐘聲感（倍率與深度）。 */
export function tone({ hz, to, type = 'sine', bell, ...rest }: Shape & { hz: number; to?: number; type?: OscillatorType; bell?: [ratio: number, depth: number] }) {
  const audio = wake();
  if (!audio) return;
  const voice = audio.createOscillator();
  voice.type = type;
  const { start, end } = shape(audio, voice, voice, rest);
  voice.frequency.setValueAtTime(hz, start);
  if (to) voice.frequency.exponentialRampToValueAtTime(to, end);
  if (bell) {
    const modulator = audio.createOscillator(), depth = audio.createGain();
    modulator.frequency.value = hz * bell[0];
    depth.gain.setValueAtTime(hz * bell[1], start);
    depth.gain.exponentialRampToValueAtTime(.01, end);
    modulator.connect(depth).connect(voice.frequency);
    modulator.start(start); modulator.stop(end + .02);
  }
}

/** 一陣風。from、to 是濾波器掃過的頻率。 */
export function wind({ from, to, sharp = 1, kind = 'bandpass', ...rest }: Shape & { from: number; to: number; sharp?: number; kind?: BiquadFilterType }) {
  const audio = wake();
  if (!audio) return;
  const source = audio.createBufferSource(), filter = audio.createBiquadFilter();
  source.buffer = hiss; source.loop = true;
  filter.type = kind; filter.Q.value = sharp;
  const { start, end } = shape(audio, source.connect(filter) && source, filter, rest);
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(to, end);
}

/** 持續的聲音（充能）：level 從 0 推到 1，音高和亮度跟著上去；stop 收尾。 */
export function hum(low: number, high: number) {
  const audio = wake();
  if (!audio) return { level() {}, stop() {} };
  const [a, b] = [audio.createOscillator(), audio.createOscillator()], filter = audio.createBiquadFilter(), gain = audio.createGain();
  a.type = 'sawtooth'; b.type = 'sawtooth'; b.detune.value = 9;
  filter.type = 'lowpass'; filter.Q.value = 7; filter.frequency.value = 200; gain.gain.value = 0;
  a.connect(filter); b.connect(filter); filter.connect(gain); gain.connect(dry); gain.connect(hall);
  a.frequency.value = b.frequency.value = low; a.start(); b.start();
  let over = false;
  const glide = (param: AudioParam, value: number, time = .06) => param.setTargetAtTime(value, audio.currentTime, time);
  return {
    level(value: number) { if (over) return; wake(); const hz = low * (high / low) ** value; glide(a.frequency, hz); glide(b.frequency, hz * 1.5); glide(filter.frequency, 180 + 3600 * value ** 2); glide(gain.gain, .02 + .09 * value); },
    stop() { if (over) return; over = true; glide(gain.gain, 0, .05); a.stop(audio.currentTime + .4); b.stop(audio.currentTime + .4); }
  };
}

/** 自己算出來的一段聲音（掌聲、唱片的沙沙聲、彈珠滾動……），算一次就留著重複用。make 填好每一個取樣，rate 是放快放慢。 */
const samples = new Map<string, AudioBuffer>();
export function sample({ name, seconds, make, rate = 1, ...rest }: Shape & { name: string; seconds: number; make: (data: Float32Array, sampleRate: number) => void; rate?: number }) {
  const audio = wake();
  if (!audio) return;
  let buffer = samples.get(name);
  if (!buffer) { buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * seconds), audio.sampleRate); make(buffer.getChannelData(0), audio.sampleRate); samples.set(name, buffer); }
  const voice = audio.createBufferSource();
  voice.buffer = buffer; voice.playbackRate.value = rate;
  shape(audio, voice, voice, rest);
}
/** 掌聲：幾百雙手，各拍各的。 */
export const applause = (seconds = 2.4, gain = .3, at = 0) => sample({ name: 'applause', seconds: 3, at, attack: .25, decay: seconds, gain, space: .6, make(data, rate) {
  for (let n = 0; n < 620; n += 1) { const start = Math.floor(Math.random() * (data.length - rate * .03)), long = rate * (.004 + Math.random() * .012), loud = .1 + Math.random() * .3, tilt = .25 + Math.random() * .5; let low = 0; for (let i = 0; i < long * 3; i += 1) { low += (Math.random() * 2 - 1 - low) * tilt; data[start + i] += low * loud * Math.exp(-i / long); } }
} });

/** 每個事件配一個聲音和一種震動；手機正在播錄音時不出聲，但還是會震。 */
export function reactor(sounds: Record<CueName, (detail: CueDetail) => void>, buzzes: Partial<Record<CueName, number | number[]>>) {
  return (name: CueName, detail: CueDetail = {}) => { if (!quiet()) sounds[name](detail); const pattern = buzzes[name]; if (pattern) buzz(pattern); };
}
/** 召喚、獎章館裡的一個聲音，連同震動。 */
export const effect = (pattern: number | number[], play: () => void) => { buzz(pattern); if (!quiet()) play(); };

/** 撥一根絃。用很短的雜訊在一圈延遲裡繞、每繞一圈就柔和一點，聽起來就是真的絃；算好的會留著重複用。 */
const strings = new Map<number, AudioBuffer>();
const OPEN = [65.41, 130.81, 261.63, 523.25];
function string(audio: AudioContext, hz: number) {
  let buffer = strings.get(hz);
  if (buffer) return buffer;
  const { sampleRate } = audio, long = Math.floor(sampleRate * (hz < 200 ? 3.4 : 2.2)), loop = sampleRate / hz, size = Math.floor(loop), line = new Float32Array(size);
  buffer = audio.createBuffer(1, long, sampleRate);
  const out = buffer.getChannelData(0), keep = .5 ** (1 / (hz * (hz < 200 ? .75 : .45))), bright = Math.min(.92, .52 + hz / 1100);
  let last = 0;
  for (let i = 0; i < size; i += 1) { last += (Math.random() * 2 - 1 - last) * .42; line[i] = last; }
  const pick = Math.floor(size * .19); // 手指撥在絃的哪裡，決定音色
  for (let i = 0, at = 0, low = 0; i < long; i += 1) { const now = line[at], next = line[(at + 1) % size]; low += ((now + next) / 2 - low) * bright; line[at] = low * keep; out[i] = now - .6 * line[(at + size - pick) % size]; at = (at + 1) % size; }
  let top = 0;
  for (const value of out) top = Math.max(top, Math.abs(value));
  for (let i = 0; i < long; i += 1) out[i] *= .9 / top;
  strings.set(hz, buffer);
  return buffer;
}
/** from：從哪個音高滑進來，像左手在絃上移動；shake：按著輕輕搖。 */
export function pluck({ hz, from, shake = 0, ...rest }: Shape & { hz: number; from?: number; shake?: number }) {
  const audio = wake();
  if (!audio) return;
  const base = OPEN.reduce((best, open) => Math.abs(Math.log(hz / open)) < Math.abs(Math.log(hz / best)) ? open : best), voice = audio.createBufferSource();
  voice.buffer = string(audio, base);
  const { start } = shape(audio, voice, voice, { attack: .002, ...rest }), rate = voice.playbackRate, goal = hz / base;
  rate.setValueAtTime((from || hz) / base, start);
  if (from) rate.exponentialRampToValueAtTime(goal, start + .16);
  if (shake) for (let i = 0; i < 7; i += 1) rate.linearRampToValueAtTime(goal * (1 + (i % 2 ? -1 : 1) * shake * (1 - i / 7)), start + .24 + i * .085);
}
