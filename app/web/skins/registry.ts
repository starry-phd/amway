import { lazy } from 'react';
import type { SkinInfo } from './types';

/**
 * 所有介面都在這裡登記，選擇畫面和設定頁會自動列出來。
 * 要新增一款：照 README.md 建一個資料夾，再加一筆。
 */
export const SKINS: readonly SkinInfo[] = [
  {
    id: 'cosmos', name: '3D 星際', slogan: '飛進銀河裡聽演講。立體翻牌、會轉的獎章，有音效和震動。',
    Preview: lazy(() => import('./cosmos/Preview')), load: () => import('./cosmos/index')
  },
  {
    id: 'ink', name: '水墨丹青', slogan: '走進一幅活的水墨畫。手指一劃就暈開墨，畫龍點睛召喚繁星，有古琴聲。',
    Preview: lazy(() => import('./ink/Preview')), load: () => import('./ink/index')
  },
  {
    id: 'theatre', name: '金色劇院', slogan: '走進頒獎典禮。布幕、聚光燈、入場券，拉下金繩揭曉今晚的主角。',
    Preview: lazy(() => import('./theatre/Preview')), load: () => import('./theatre/index')
  },
  {
    id: 'neon', name: '霓虹夜市', slogan: '晚上去逛夜市。燈籠、攤車、霓虹招牌，還有一台真的能玩的夾娃娃機。',
    Preview: lazy(() => import('./neon/Preview')), load: () => import('./neon/index')
  },
  {
    id: 'vinyl', name: '黑膠時光', slogan: '回到老唱片行。放下唱針就開始播，手指還能搓唱片，投幣點唱召喚繁星。',
    Preview: lazy(() => import('./vinyl/Preview')), load: () => import('./vinyl/index')
  },
  {
    id: 'clay', name: '黏土樂園', slogan: '走進手捏的黏土世界。星星夥伴陪你聽，按鈕軟軟的，轉扭蛋機召喚繁星。',
    Preview: lazy(() => import('./clay/Preview')), load: () => import('./clay/index')
  },
  {
    id: 'paper', name: '紙雕天燈', slogan: '走進一本立體書。層層紙山、平溪小火車，寫下心願放一盞天燈。',
    Preview: lazy(() => import('./paper/Preview')), load: () => import('./paper/index')
  },
  {
    id: 'simple', name: '至尊簡約', slogan: '字大、顏色少、畫面單純，長輩也看得清楚。只有一條線會動，按鈕的聲音和動畫都還在。',
    Preview: lazy(() => import('./simple/Preview')), load: () => import('./simple/index')
  }
];

/** 還沒選過的人先看到這一款。 */
export const DEFAULT_SKIN = 'cosmos';
