import { createStore, saved } from '../../core/store';

/** 音效、震動、特效的開關。每一款介面共用，換款式不用重新設定。 */
export type Motion = 'full' | 'lite';
/** 記憶體很小的手機一開始就用省電模式；使用者自己改過就照他的。 */
const weak = () => ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 2;
export const prefs = createStore({
  sound: saved.get('echo_fx_sound', true),
  volume: saved.get('echo_fx_volume', .6),
  haptics: saved.get('echo_fx_haptics', true),
  motion: saved.get<Motion>('echo_fx_motion', weak() ? 'lite' : 'full'),
  gyro: saved.get('echo_fx_gyro', false)
});
export function setPref<Key extends keyof ReturnType<typeof prefs.get>>(key: Key, value: ReturnType<typeof prefs.get>[Key]) {
  saved.set(`echo_fx_${key}`, value);
  prefs.set({ [key]: value } as Partial<ReturnType<typeof prefs.get>>);
}

/** 手機設定了「減少動態效果」就一律安靜。 */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const lively = () => prefs.get().motion === 'full' && !calm();

/** 體感：拿著手機轉一轉，回報 -1 到 1。只有打開這個設定時才讀感測器，不然白白耗電。 */
export function onLean(run: (x: number, y: number) => void): () => void {
  let on = false;
  const read = ({ gamma, beta }: DeviceOrientationEvent) => { if (gamma !== null) run(Math.max(-1, Math.min(1, gamma / 28)), Math.max(-1, Math.min(1, ((beta || 0) - 45) / 28))); };
  const sync = () => { const want = prefs.get().gyro && lively(); if (want !== on) { on = want; (on ? addEventListener : removeEventListener)('deviceorientation', read as EventListener); } };
  sync();
  const stop = prefs.subscribe(sync);
  return () => { stop(); removeEventListener('deviceorientation', read as EventListener); };
}
