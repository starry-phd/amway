import { createFrame } from '../kit/shell';
import { Icon, Logo } from './art';
import { arrive } from './scene';

/** 夜市的外框：上下各一條亮著的燈管，圖示都是霓虹燈。 */
export const Frame = createFrame({ Logo, Icon, arrive });
