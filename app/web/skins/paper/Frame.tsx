import { createFrame } from '../kit/shell';
import { Icon, Logo } from './art';
import { arrive } from './scene';

/** 紙雕的外框：上方是一層雲朵形的紙，下方是兩層山坡，中間升起一個太陽。 */
export const Frame = createFrame({ Logo, Icon, arrive, top: <span className="pa-eaves" aria-hidden><i /><i /></span>, bottom: <span className="pa-slope" aria-hidden><i /><i /></span> });
