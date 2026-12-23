import { useState } from 'react';
import type { Track } from '../../../shared/types';
import { Button, Sheet } from '../../ui';
import { isHiddenBy, showSpeaker } from '../shared/hidden';

/** 首頁最下方：隱藏了誰，隨時可以恢復。 */
export function HiddenSpeakers({ speakers, tracks }: { speakers: string[]; tracks: Track[] }) {
  const [open, setOpen] = useState(false);
  if (!speakers.length) return null;
  const count = (names: string[]) => tracks.filter(isHiddenBy(names)).length;
  return (
    <div className="mt-8 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-muted">
      <p>你隱藏了 {speakers.length} 位講師的 {count(speakers)} 場錄音</p>
      <Button size="sm" variant="soft" onClick={() => setOpen(true)}>查看或恢復</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="隱藏的講師">
        <ul className="grid gap-2">
          {speakers.map(name => (
            <li key={name} className="flex items-center gap-3 rounded-2xl bg-sunken py-2 pl-4 pr-2">
              <span className="min-w-0 flex-1"><b className="block truncate text-lg">{name}</b><span className="text-sm text-muted">{count([name])} 場錄音</span></span>
              <Button size="sm" variant="outline" onClick={() => void showSpeaker(name)}>恢復顯示</Button>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}
