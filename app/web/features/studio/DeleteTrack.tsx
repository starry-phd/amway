import { api, url } from '../../core/api';
import { toast } from '../../ui/feedback';
import { refreshStudio } from './data';
import { TypedConfirm } from './TypedConfirm';

export function DeleteTrack({ track, onClose, onDeleted }: { track: { id: string; title: string }; onClose: () => void; onDeleted?: () => void }) {
  return (
    <TypedConfirm title="刪除這場錄音？" onClose={onClose} onDone={() => { onDeleted?.(); void refreshStudio(); toast.ok('刪除了'); }}
      onConfirm={confirm => api.delete(url`/api/studio/tracks/${track.id}`, { confirm })}>
      <p><b>{track.title}</b> 的錄音檔、心得、評分、收聽紀錄和逐字稿都會一起刪除，分享出去的連結也會失效。刪除後不能復原。</p>
    </TypedConfirm>
  );
}
