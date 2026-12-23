import { useSyncExternalStore } from 'react';

/** 很小的跨頁狀態：播放器、主題、提示訊息用。伺服器資料一律用 react-query，不放這裡。 */
export function createStore<T>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next: Partial<T> | ((state: T) => Partial<T>)) {
      state = { ...state, ...(typeof next === 'function' ? next(state) : next) };
      listeners.forEach(listener => listener());
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    use<S>(select: (state: T) => S): S {
      return useSyncExternalStore(this.subscribe, () => select(state), () => select(state));
    }
  };
}

export const saved = {
  get<T>(key: string, fallback: T): T { try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); } catch { return fallback; } },
  set(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 存不了就算了 */ } }
};
