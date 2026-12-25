import { minutesLabel, taiwanDay } from '../../../../shared/time';
import type { Me, Person, Track } from '../../../../shared/types';
import { api, url } from '../../../core/api';
import { brandColor } from '../../../skins/kit/art';
import { skin } from '../../../skins/runtime';
import { shareLink } from '../share';
import { loadImage, toFile } from './draw';
import type { CardFacts, CardLook } from './poster';

export type Note = { text: string; author: Pick<Person, 'name' | 'avatar'>; at: number };
/** 每一款都會印的字。 */
const ALWAYS = '繁星回聲把這場演講分享給你的聽後心得…0123456789/';

/** 字型一次只載用得到的字。太慢就先用手機內建的字畫。 */
const ready = ({ fonts, words = '' }: CardLook, text: string) => Promise.race([
  Promise.all(fonts.map(font => document.fonts.load(font, ALWAYS + words + text).catch(() => []))),
  new Promise(resolve => { setTimeout(resolve, 8000); })
]);

/** 準備好這張圖卡要的東西，之後只換一句話時就不必再下載。樣子跟著目前這款介面。 */
export async function prepareCard(track: Track, me: Me | null, note?: Note): Promise<(line: string) => Promise<File>> {
  const [{ default: look }, link, summary, photo, face] = await Promise.all([
    skin.get().module.poster(),
    // 私密錄音不印網址，圖片一傳開就等於公開了；不開放分享的錄音也沒有網址可印
    track.isVip ? undefined : shareLink(track).then(shared => shared.url, () => undefined),
    // 摘要拿不到也照樣做得出圖卡
    note ? '' : api.get<{ summary: string }>(url`/api/tracks/${track.id}/summary`).then(data => data.summary, () => ''),
    loadImage(track.cover || track.thumb), loadImage(me?.avatar || '')
  ]);
  const facts: CardFacts = {
    title: track.title, speaker: track.speakers.join('、'), rank: track.speakerRank, about: [track.categories[0], minutesLabel(track.duration)].filter(Boolean),
    summary, line: '', note: note && { text: note.text, name: note.author.name, date: taiwanDay(note.at).replaceAll('-', '/') },
    sharer: me?.name || '', photo, face, link, brand: brandColor()
  };
  const text = [facts.title, facts.speaker, facts.rank, ...facts.about, summary, facts.sharer, note?.text, note?.author.name].join('');
  return async line => {
    await ready(look, text + line);
    return toFile(look.draw({ ...facts, line }), `繁星回聲_${track.title}`);
  };
}
