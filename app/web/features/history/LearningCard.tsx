import { Download, Headphones, Share2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearch } from 'wouter';
import { to } from '../../core/links';
import { Button, ButtonLink, Empty, ErrorNote, Page, Skeleton, Switch, Tabs } from '../../ui';
import { toast } from '../../ui/feedback';
import { MembersOnly } from '../me/MembersOnly';
import { toFile } from '../share/card/draw';
import { drawLearningCard, type CardKind } from './card';
import { useLearning } from './learning';

function download(file: File, address: string) {
  const link = document.createElement('a');
  link.href = address;
  link.download = file.name;
  link.click();
  toast.ok('學習卡已經存到「下載」');
}

function Maker() {
  // 審核員以上可以從會員資料打開別人的：/me/card?member=<代碼>
  const { data, error, refetch } = useLearning(new URLSearchParams(useSearch()).get('member') || '');
  const [kind, setKind] = useState<CardKind>('result');
  const [comments, setComments] = useState(true);
  const [image, setImage] = useState<{ file: File; address: string } | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  useEffect(() => {
    if (!data?.entries.length) return;
    let address = '', alive = true;
    setImage(null);
    setFailed(null);
    drawLearningCard(data, kind, comments).then(canvas => toFile(canvas, `繁星回聲_${data.person.name}_學習卡`)).then(file => {
      if (!alive) return;
      address = URL.createObjectURL(file);
      setImage({ file, address });
    }).catch(reason => alive && setFailed(reason));
    return () => { alive = false; URL.revokeObjectURL(address); };
  }, [data, kind, comments]);

  if (error) return <ErrorNote error={error} onRetry={() => void refetch()} />;
  if (data && !data.entries.length) return <Empty icon={Headphones} title="聽過錄音才做得出學習卡" action={<ButtonLink href={to.home}>去挑一場來聽</ButtonLink>}>聽完幾場、累積多少時間、寫過哪些心得，都會變成一張圖。</Empty>;
  const canShare = image && navigator.canShare?.({ files: [image.file] });
  const share = () => navigator.share({ files: [image!.file], title: `${data!.person.name}的學習卡` }).catch(reason => { if (reason.name !== 'AbortError') toast.error(reason); });
  return (
    <div className="grid grid-cols-1 gap-4">
      <Tabs label="學習卡樣式" value={kind} onChange={setKind} options={[{ value: 'result', label: '成果卡' }, { value: 'full', label: '完整紀錄' }]} />
      {kind === 'full' && <Switch label="附上我寫的心得" checked={comments} onChange={setComments} />}
      {failed ? <ErrorNote error={failed} />
        : image ? <img src={image.address} alt={`${data!.person.name}的學習卡：聽完 ${data!.summary.completed} 場`} className="mx-auto w-full max-w-md animate-fade rounded-3xl shadow-float" />
        : <Skeleton className="mx-auto aspect-[4/5] w-full max-w-md" />}
      <div className="mx-auto flex w-full max-w-md gap-3">
        {canShare && <Button block size="lg" icon={Share2} onClick={() => void share()}>分享</Button>}
        <Button block size="lg" variant={canShare ? 'outline' : 'primary'} icon={Download} disabled={!image} onClick={() => download(image!.file, image!.address)}>存成圖片</Button>
      </div>
    </div>
  );
}

export default function LearningCard() {
  return <Page title="學習卡"><MembersOnly reason="登入後，可以把學習成果做成一張圖"><Maker /></MembersOnly></Page>;
}
