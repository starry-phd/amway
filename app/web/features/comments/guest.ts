import { saved } from '../../core/store';

/** 訪客的暱稱：先隨機取一個，可以換也可以自己打，記在這台裝置。 */
const MOODS = ['爽朗的', '熱情的', '自信的', '溫暖的', '聰慧的', '勇敢的', '樂觀的', '踏實的', '敏銳的', '積極的', '幽默的', '堅毅的', '沉著的', '親切的', '謙遜的', '睿智的', '開朗的', '真誠的', '活力滿滿的', '充滿好奇的'];
const ANIMALS = ['海豚', '獵鷹', '貓頭鷹', '老虎', '獅子', '白兔', '狐狸', '熊貓', '無尾熊', '長頸鹿', '大象', '駿馬', '刺蝟', '企鵝', '紅鶴', '松鼠', '海豹', '野狼', '梅花鹿', '綠頭鴨'];
const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];
const KEY = 'echo_guest_name';

export const randomName = () => pick(MOODS) + pick(ANIMALS);
export const saveGuestName = (name: string) => saved.set(KEY, name);
export function guestName(): string {
  const name = saved.get(KEY, '') || randomName();
  saveGuestName(name);
  return name;
}
