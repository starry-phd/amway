import { Download, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Track } from '../../../../shared/types';
import { Button, ErrorNote, Sheet, Skeleton } from '../../../ui';
import { toast } from '../../../ui/feedback';
import { shareLink } from '../share';
import { drawCard, toFile, type CardContent } from './draw';

/** 做成圖卡：把錄音或一則心得畫成直式圖片，可以分享或存起來。 */
export function CardSheet({ track, quote, onClose }: { track: Track; quote?: CardContent['quote']; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    let address = '';
    setError(null);
    (async () => {
      // 私密錄音不印網址，圖片一傳開就等於公開了；不開放分享的錄音也沒有網址可印
      const link = track.isVip ? undefined : await shareLink(track).then(shared => shared.url, () => undefined);
      const image = await toFile(await drawCard({ track, quote, link }), `繁星回聲_${track.title}`);
      if (!alive) return;
      address = URL.createObjectURL(image);
      setFile(image);
      setPreview(address);
    })().catch(reason => alive && setError(reason));
    return () => { alive = false; URL.revokeObjectURL(address); };
  }, [attempt]);

  const shareable = Boolean(file && navigator.canShare?.({ files: [file] }));
  function download() {
    const link = document.createElement('a');
    link.href = preview;
    link.download = file!.name;
    link.click();
    toast.ok('圖片已存到你的下載項目');
  }
  const share = () => navigator.share({ files: [file!] }).catch(reason => { if (reason.name !== 'AbortError') download(); });
  return (
    <Sheet open onClose={onClose} title={quote ? '心得圖卡' : '錄音圖卡'} footer={<>
      <Button block variant={shareable ? 'outline' : 'primary'} icon={Download} disabled={!file} onClick={download}>存圖片</Button>
      {shareable && <Button block icon={Share2} onClick={() => void share()}>分享圖片</Button>}
    </>}>
      {error ? <ErrorNote error={error} onRetry={() => setAttempt(attempt + 1)} />
        : preview ? <img src={preview} alt={`${track.title}的圖卡`} className="mx-auto max-h-[62dvh] rounded-2xl shadow-float" />
        : <Skeleton className="mx-auto aspect-[4/5] h-[min(62dvh,26rem)]" />}
    </Sheet>
  );
}
