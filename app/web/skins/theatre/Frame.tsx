import { createFrame } from '../kit/shell';
import { Icon, Logo } from './art';
import { arrive } from './scene';

/** 劇院的外框：上方是橫楣和布幔，下方是舞台口的一排腳燈。 */
export const Frame = createFrame({ Logo, Icon, arrive, top: <span className="th-pelmet" aria-hidden /> });
