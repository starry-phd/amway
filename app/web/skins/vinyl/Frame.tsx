import { createFrame } from '../kit/shell';
import { Icon, Logo } from './art';
import { arrive } from './scene';

/** 上方是一塊胡桃木，下方是擴大機的面板，每一頁是一顆旋鈕。 */
export const Frame = createFrame({ Logo, Icon, arrive });
