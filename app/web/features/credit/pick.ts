/** 五條龍。順序不重要，每次隨機。 */
export const DRAGONS = ['gold', 'ink', 'dust', 'baby', 'solid'] as const;
export type Dragon = typeof DRAGONS[number];

/** 隨機挑一條還沒看過的；五條都看過了就重新來過，而且不會連續兩次一樣。seen 由舊到新。 */
export function nextDragon(seen: readonly string[], random = Math.random): Dragon {
  const fresh = DRAGONS.filter(id => !seen.includes(id)), last = seen.at(-1);
  const from = fresh.length ? fresh : DRAGONS.filter(id => id !== last);
  return from[Math.floor(random() * from.length)];
}
/** 看到了才算數。五條都看過以後，只留最後一條，下一輪才不會馬上重複。 */
export function remember(seen: readonly string[], id: Dragon): string[] {
  const fresh = DRAGONS.every(one => seen.includes(one)) ? [seen.at(-1)!] : seen;
  return [...fresh.filter(one => one !== id), id];
}
