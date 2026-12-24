import { createFrame } from '../kit/shell';
import { Icon } from './art';
import { arrive } from './scene';

/** 紙雕的外框：下方是兩層山坡，中間升起一個太陽。 */
export const Frame = createFrame({ Icon, arrive, bottom: <span className="pa-slope" aria-hidden><i /><i /></span> });
