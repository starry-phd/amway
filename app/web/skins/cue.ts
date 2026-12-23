/**
 * 畫面上發生了什麼事。頁面只負責說「按了讚」「拿到電池」，要不要發出聲音、震動、噴火花由目前這款介面決定。
 * 平面版沒有人在聽，所以什麼都不會發生。
 */
export type CueName =
  | 'tap' | 'select' | 'toggle-on' | 'toggle-off' | 'open' | 'close' | 'travel' | 'tick'
  | 'like' | 'unlike' | 'favorite' | 'rate' | 'reward' | 'ok' | 'error' | 'play' | 'pause';
export type CueDetail = { /** 強度或第幾個，0 到 1 或整數，由聲音自己解讀。 */ level?: number; at?: { x: number; y: number } };

const listeners = new Set<(name: CueName, detail: CueDetail) => void>();
export const cue = (name: CueName, detail: CueDetail = {}) => listeners.forEach(listener => listener(name, detail));
export const onCue = (listener: (name: CueName, detail: CueDetail) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
