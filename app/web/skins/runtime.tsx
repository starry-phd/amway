import { memo, type ComponentType } from 'react';
import { deal, dealt, turns } from '../core/shuffle';
import { createStore, saved } from '../core/store';
import { followSkin } from '../core/theme';
import { DEFAULT_SKIN, SKINS } from './registry';
import type { SkinModule, SkinParts } from './types';

const CHOICE = 'echo_skin', SEEN = 'echo_skin_seen', TURNS = 'echo_skin_turns';
/** 不選哪一款，每次打開網站都換一款。 */
export const RANDOM = 'random';
const IDS = SKINS.map(({ id }) => id);
const known = (id?: string) => IDS.find(one => one === id);
/** 使用者選的：某一款、隨機，或還沒選過。 */
const choice = () => { const id = saved.get<string | undefined>(CHOICE, undefined); return id === RANDOM ? RANDOM : known(id); };

/** 上次選介面之後才出現的新款。沒選過的人是空的，因為他本來就要選。 */
export function freshSkins(): string[] {
  const mine = choice(), seen = saved.get<unknown>(SEEN, null);
  if (!mine) return [];
  // 還沒開始記錄以前就選過的人，那時候只有 3D 星際
  const before = Array.isArray(seen) ? seen : ['cosmos', mine];
  return IDS.filter(id => !before.includes(id));
}

/** 目前這款介面；載入完才會開始畫網站（main.tsx）。random：選的是「隨機」，id 是這次輪到的；chosen：使用者自己選過了；fresh：選過之後又多了哪幾款，登入的會員要重新選一次。 */
export const skin = createStore<{ id: string; module: SkinModule; random: boolean; chosen: boolean; fresh: string[] }>({ id: DEFAULT_SKIN, module: { parts: {} } as SkinModule, random: choice() === RANDOM, chosen: Boolean(choice()), fresh: freshSkins() });
/** 給人看的名稱。 */
export const useSkinName = () => skin.use(({ id, random }) => random ? '隨機' : SKINS.find(item => item.id === id)!.name);

let unmount = () => {};
let turn = 0;

async function apply(id: string): Promise<void> {
  const mine = ++turn;
  const module = (await SKINS.find(item => item.id === id)!.load()).default;
  if (mine !== turn) return; // 等待時又選了別款
  unmount();
  unmount = () => {};
  document.documentElement.dataset.skin = id;
  followSkin(id, module);
  skin.set({ id, module });
  unmount = module.mount();
}

/** 輪到下一款。seen：已經輪過的。 */
async function shuffle(seen: string[]): Promise<void> {
  const id = deal(IDS, seen);
  await apply(id);
  saved.set(TURNS, dealt(IDS, seen, id));
}

/**
 * 打開網站時：用上次選的那款，沒選過就用預設。下載失敗先用別款頂著，下次打開會再試原本那款。
 * 全部都下載失敗才會丟出錯誤，那時候什麼都畫不出來。
 */
export async function startSkin(): Promise<void> {
  const mine = choice(), seen = turns(TURNS);
  try { return await (mine === RANDOM ? shuffle(seen) : apply(mine || DEFAULT_SKIN)); } catch (error) {
    // 沒有網路時，上次輪到的那款通常已經在手機裡，所以排第一
    for (const id of new Set([known(seen.at(-1)), DEFAULT_SKIN, ...IDS])) if (id && id !== mine) try { return await apply(id); } catch { /* 換下一款試 */ }
    throw error;
  }
}

/** 使用者選了一款，或選「隨機」：馬上換，並記住。 */
export async function chooseSkin(id: string): Promise<void> {
  const now = skin.get().id;
  if (id === RANDOM) await shuffle(dealt(IDS, turns(TURNS), now)); // 現在這款算看過了，按下去一定會變
  else if (id !== now) await apply(id);
  saved.set(CHOICE, id);
  saved.set(SEEN, IDS);
  skin.set({ random: id === RANDOM, chosen: true, fresh: [] });
  skin.get().module.welcome();
}

/** 由目前這款介面提供的零件：`export const TrackCard = part('TrackCard')`。 */
export function part<Name extends keyof SkinParts>(name: Name): ComponentType<SkinParts[Name]> {
  const Part = (props: SkinParts[Name]) => {
    const Chosen = skin.use(state => state.module.parts[name]) as ComponentType<SkinParts[Name]> | undefined;
    return Chosen ? <Chosen {...props as any} /> : null;
  };
  Part.displayName = `part(${name})`;
  return memo(Part) as unknown as ComponentType<SkinParts[Name]>;
}
