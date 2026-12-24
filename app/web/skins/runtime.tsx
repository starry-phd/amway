import { memo, type ComponentType } from 'react';
import { createStore, saved } from '../core/store';
import { followSkin } from '../core/theme';
import { BASE_SKIN, DEFAULT_SKIN, SKINS } from './registry';
import type { SkinModule, SkinParts } from './types';

const CHOICE = 'echo_skin', SEEN = 'echo_skin_seen';
const known = (id: string | null) => SKINS.find(item => item.id === id)?.id;

/** 上次選介面之後才出現的新款。沒選過的人是空的，因為他本來就要選。 */
export function freshSkins(): string[] {
  const mine = known(saved.get<string | null>(CHOICE, null)), seen = saved.get<unknown>(SEEN, null);
  if (!mine) return [];
  // 還沒開始記錄以前就選過的人，那時候只有這兩款
  const before = Array.isArray(seen) ? seen : ['cosmos', 'flat', mine];
  return SKINS.filter(({ id }) => !before.includes(id)).map(({ id }) => id);
}

/** 目前這款介面。chosen：使用者自己選過了；fresh：選過之後又多了哪幾款，登入的會員要重新選一次。 */
export const skin = createStore<{ id: string; module: SkinModule; chosen: boolean; fresh: string[] }>({ id: BASE_SKIN, module: {}, chosen: Boolean(known(saved.get<string | null>(CHOICE, null))), fresh: freshSkins() });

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
  unmount = module.mount?.() ?? (() => {});
}

/** 打開網站時：用上次選的那款，沒選過就用預設。下載失敗先用平面版，下次打開會再試。 */
export const startSkin = () => apply(known(saved.get<string | null>(CHOICE, null)) || DEFAULT_SKIN).catch(() => { document.documentElement.dataset.skin = BASE_SKIN; followSkin(BASE_SKIN, {}); });

/** 使用者選了一款：馬上換，並記住。 */
export async function chooseSkin(id: string): Promise<void> {
  if (id !== skin.get().id) await apply(id);
  saved.set(CHOICE, id);
  saved.set(SEEN, SKINS.map(item => item.id));
  skin.set({ chosen: true, fresh: [] });
  skin.get().module.welcome?.();
}

/** 可以被各款介面換掉的零件：`export const TrackCard = part('TrackCard', FlatTrackCard)`。 */
export function part<Name extends keyof SkinParts>(name: Name, Base: ComponentType<SkinParts[Name]>): ComponentType<SkinParts[Name]> {
  const Part = (props: SkinParts[Name]) => {
    const Chosen = (skin.use(state => state.module.parts?.[name]) || Base) as ComponentType<SkinParts[Name]>;
    return <Chosen {...props as any} />;
  };
  Part.displayName = `part(${name})`;
  return memo(Part) as unknown as ComponentType<SkinParts[Name]>;
}
