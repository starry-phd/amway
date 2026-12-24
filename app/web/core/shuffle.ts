import { saved } from './store';

/** 隨機輪流：每次換一個，全部輪過一遍才會重複，也不會連續兩次一樣。龍和「隨機」介面都用它。 */

/** 已經輪到過的，由舊到新。存的東西壞掉就當作沒有。 */
export const turns = (key: string): string[] => { const list = saved.get<unknown>(key, []); return Array.isArray(list) ? list : []; };

/** 挑下一個。 */
export function deal<T extends string>(all: readonly T[], seen: readonly string[], random = Math.random): T {
  const fresh = all.filter(id => !seen.includes(id)), last = seen.at(-1);
  const from = fresh.length ? fresh : all.filter(id => id !== last);
  return from[Math.floor(random() * from.length)];
}
/** 記下這次是誰。全部輪過以後只留最後一個，下一輪才不會馬上重複。 */
export function dealt(all: readonly string[], seen: readonly string[], id: string): string[] {
  const rest = all.every(one => seen.includes(one)) ? [seen.at(-1)!] : seen;
  return [...rest.filter(one => one !== id), id];
}
