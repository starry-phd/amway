import { createFrame } from '../kit/shell';

/** 五格一樣大、一樣高，圖示加上字。上緣那條線會滑到現在這一格。 */
export const Frame = createFrame({ Icon: ({ item }) => <item.icon className="size-7" strokeWidth={2.25} aria-hidden /> });
