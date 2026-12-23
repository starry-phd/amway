import { plainRank } from '../../features/speakers/speakers';

/**
 * 獎銜對應的寶石：卡片邊框、召喚時的光、獎章的反光都用這裡的顏色。
 * glow 是演出的華麗程度（0 到 5），只影響特效，畫面上不會寫出來。
 */
export type Gem = { name: string; main: string; /** 整個場景的光，比寶石本身濃。 */ aura: string; pair: string; glow: number };
const GEMS: [match: RegExp, gem: Gem][] = [
  [/皇冠大使/, { name: '皇冠大使', main: '#ffd34d', aura: '#ffd34d', pair: '#ff5fa2', glow: 5 }],
  [/皇冠/, { name: '皇冠', main: '#ffcf45', aura: '#ffcf45', pair: '#ff8a3c', glow: 5 }],
  [/參鑽石|三鑽石/, { name: '參鑽石', main: '#d9f4ff', aura: '#8f6bff', pair: '#b58cff', glow: 4 }],
  [/雙鑽石/, { name: '雙鑽石', main: '#cfefff', aura: '#4f7dff', pair: '#7fb4ff', glow: 4 }],
  [/專才|EDC/i, { name: '執行專才鑽石', main: '#c4ecff', aura: '#2f9dff', pair: '#8fd0ff', glow: 4 }],
  [/鑽石/, { name: '鑽石', main: '#bfe9ff', aura: '#31a8ff', pair: '#7cc4ff', glow: 3 }],
  [/翡翠/, { name: '翡翠', main: '#3fe08f', aura: '#3fe08f', pair: '#c4ffb0', glow: 3 }],
  [/藍寶石/, { name: '藍寶石', main: '#4f8dff', aura: '#4f8dff', pair: '#9fd0ff', glow: 2 }],
  [/明珠/, { name: '明珠', main: '#f6e9ff', aura: '#ff86cf', pair: '#ffc7e4', glow: 2 }],
  [/紅寶石/, { name: '紅寶石', main: '#ff4d6d', aura: '#ff4d6d', pair: '#ffb199', glow: 2 }],
  [/白金/, { name: '白金', main: '#dfe7f5', aura: '#7f9cff', pair: '#a9bde0', glow: 1 }],
  [/金章/, { name: '金章', main: '#ffcb52', aura: '#ffcb52', pair: '#fff0b8', glow: 1 }],
  [/銀章/, { name: '銀章', main: '#cfd8e6', aura: '#8aa4ff', pair: '#ffffff', glow: 0 }],
  [/銅章/, { name: '銅章', main: '#e09a62', aura: '#e09a62', pair: '#ffd2a8', glow: 0 }]
];
const STAR: Gem = { name: '星辰', main: '#a9b8ff', aura: '#8478ff', pair: '#ffd9f0', glow: 0 };
export const gemOf = (rank: string): Gem => GEMS.find(([match]) => match.test(plainRank(rank)))?.[1] ?? STAR;
export const gemStyle = (rank: string) => { const { main, pair } = gemOf(rank); return { '--gem': main, '--gem2': pair } as React.CSSProperties; };
