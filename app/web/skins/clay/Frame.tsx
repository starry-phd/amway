import { createFrame } from '../kit/shell';
import { Icon, Logo } from './art';
import { arrive } from './scene';

/** 樂園的外框：上方四塊捏出來的字，下方一條白色黏土板上放五顆球。 */
export const Frame = createFrame({ Logo, Icon, arrive });
