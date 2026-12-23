import { player } from '../../player/engine';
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
