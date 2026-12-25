import { Download, RefreshCw, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Track } from '../../../../shared/types';
import { useMe } from '../../../core/query';
import { Button, cx, ErrorNote, Sheet, Skeleton } from '../../../ui';
import { toast } from '../../../ui/feedback';
import { nextLine } from './lines';
import { prepareCard, type Note } from './make';

/** 做成圖卡：把錄音或一則心得畫成一張海報，風格跟著目前的介面，可以分享或存起來。 */
export function CardSheet({ track, quote, onClose }: { track: Track; quote?: Note; onClose: () => void }) {
  const me = useMe();
  const [draw, setDraw] = useState<((line: string) => Promise<File>) | null>(null);
  const [line, setLine] = useState(nextLine);
  const [image, setImage] = useState<{ file: File; address: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [large, setLarge] = useState(false);
  useEffect(() => {
    let alive = true;
    setError(null);
    prepareCard(track, me, quote).then(ready => alive && setDraw(() => ready), reason => alive && setError(reason));
    return () => { alive = false; };
  }, [attempt]);
  useEffect(() => {
    let alive = true;
    draw?.(line).then(file => alive && setImage({ file, address: URL.createObjectURL(file) })).catch(reason => alive && setError(reason));
    return () => { alive = false; };
  }, [draw, line]);
  // 新的一張換上去以後，才收掉舊的那張
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.address); }, [image]);

  const shareable = Boolean(image && navigator.canShare?.({ files: [image.file] }));
  function download() {
    const link = document.createElement('a');
    link.href = image!.address;
    link.download = image!.file.name;
    link.click();
    toast.ok('圖片已存到你的下載項目');
  }
  const share = () => navigator.share({ files: [image!.file] }).catch(reason => { if (reason.name !== 'AbortError') download(); });
  return (
    <Sheet open onClose={onClose} title={quote ? '心得圖卡' : '錄音圖卡'} footer={<>
      <Button block variant={shareable ? 'outline' : 'primary'} icon={Download} disabled={!image} onClick={download}>存圖片</Button>
      {shareable && <Button block icon={Share2} onClick={() => void share()}>分享圖片</Button>}
    </>}>
      {error ? <ErrorNote error={error} onRetry={() => setAttempt(attempt + 1)} />
        : image ? <button type="button" className="mx-auto block" aria-label={large ? '縮小，看整張圖卡' : '放大圖卡'} onClick={() => setLarge(!large)}>
          <img src={image.address} alt={`${track.title}的圖卡`} className={cx('mx-auto rounded-xl shadow-float', large ? 'w-full max-w-lg cursor-zoom-out' : 'max-h-[58dvh] cursor-zoom-in')} />
        </button>
        : <Skeleton className="mx-auto aspect-[1/2] h-[min(58dvh,34rem)]" />}
      {!quote && !error && <div className="mt-4 text-center"><Button size="sm" variant="ghost" icon={RefreshCw} disabled={!image} onClick={() => setLine(nextLine())}>換一句話</Button></div>}
    </Sheet>
  );
}
