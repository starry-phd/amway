import { BookmarkCheck, BookmarkPlus, EllipsisVertical, EyeOff, Mic, Share2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { navigate } from 'wouter/use-browser-location';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { IconButton, Sheet } from '../../ui';
import { toast } from '../../ui/feedback';
import { toggleFavorite } from './actions';
import { hideSpeaker } from './hidden';
import { afterSheet } from './urlState';

const share = (track: Track) => import('../share/share').then(module => module.shareTrack(track)).catch(toast.error);

const actionsFor = (track: Track): [icon: LucideIcon, label: string, run: () => void][] => [
  track.favorited ? [BookmarkCheck, '取消收藏', () => void toggleFavorite(track)] : [BookmarkPlus, '加入收藏', () => void toggleFavorite(track)],
  [Share2, '分享給朋友', () => void share(track)],
  ...track.speakers.map((name): [LucideIcon, string, () => void] => [Mic, `看${name}的所有錄音`, () => navigate(to.speaker(name))]),
  ...track.speakers.map((name): [LucideIcon, string, () => void] => [EyeOff, `首頁不要出現${name}`, () => void hideSpeaker(name)])
];

/** 卡片右上角的更多選單。 */
export function TrackMenu({ track }: { track: Track }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton label={`更多：${track.title}`} icon={EllipsisVertical} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      {open && <Sheet open onClose={() => setOpen(false)} title={track.title}>
        <ul className="-mx-2 -my-2 grid gap-1">
          {actionsFor(track).map(([Icon, label, run]) => (
            <li key={label}><button type="button" onClick={() => { setOpen(false); afterSheet(run); }} className="flex min-h-14 w-full items-center gap-4 rounded-2xl px-3 text-left text-lg font-semibold hover:bg-tint"><Icon className="size-6 shrink-0 text-brand-ink" aria-hidden />{label}</button></li>
          ))}
        </ul>
      </Sheet>}
    </>
  );
}
