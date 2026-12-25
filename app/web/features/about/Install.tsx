import { CircleCheck, Compass, Download, EllipsisVertical, MonitorDown, SquarePlus, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { install } from '../../install/dialog';
import { illustration, iosSteps } from '../../install/illustrations';
import { isIos, isIpad, isStandalone } from '../../install/state';
import { Button, Card, Page, Tabs } from '../../ui';

type Device = 'iphone' | 'ipad' | 'android' | 'desktop';
const NAME = '繁星回聲';
const mine = (): Device => isIpad() ? 'ipad' : isIos() ? 'iphone' : /Android/i.test(navigator.userAgent) ? 'android' : 'desktop';
const STEPS: Record<'android' | 'desktop', [LucideIcon, string][]> = {
  android: [[EllipsisVertical, '點瀏覽器右上角的「⋮」'], [SquarePlus, '點「加入主畫面」或「安裝應用程式」'], [Download, '點「安裝」，桌面就會出現圖示']],
  desktop: [[MonitorDown, 'Chrome、Edge：點網址列最右邊的安裝圖示，再按「安裝」'], [Compass, 'Mac 的 Safari：點上方選單「檔案」，再點「加入 Dock」']]
};

const Step = ({ mark, title, children }: { mark: ReactNode; title: ReactNode; children?: ReactNode }) => (
  <li className="card grid content-start gap-3 p-4"><div className="flex items-center gap-3"><b className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-lg text-white">{mark}</b>{title}</div>{children}</li>
);

export default function Install() {
  const [device, setDevice] = useState<Device>(mine);
  return (
    <Page title="安裝到桌面" hint="裝好之後就像 App 一樣，從桌面點一下就打開。">
      {isStandalone()
        ? <Card className="mb-5 flex items-center gap-4"><CircleCheck className="size-10 shrink-0 text-good" aria-hidden /><p className="text-lg font-bold">這台裝置已經裝好了</p></Card>
        : mine() === 'android' && <Button block size="lg" icon={Download} className="mb-5" onClick={() => void install()}>現在就安裝</Button>}
      <Tabs label="你用的裝置" value={device} onChange={setDevice} options={[{ value: 'iphone', label: 'iPhone' }, { value: 'ipad', label: 'iPad' }, { value: 'android', label: 'Android' }, { value: 'desktop', label: '電腦' }]} />
      <ol className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {device === 'iphone' || device === 'ipad'
          ? iosSteps(device === 'ipad', NAME).map(({ mark, text, art }) => (
              <Step key={mark} mark={mark} title={<p className="text-lg font-bold [&_em]:px-1 [&_em]:not-italic [&_em]:text-brand-ink" dangerouslySetInnerHTML={{ __html: text }} />}>
                {art.map(step => <div key={step} className="mx-auto w-full max-w-96 overflow-hidden rounded-2xl" dangerouslySetInnerHTML={{ __html: illustration(step, NAME) }} />)}
              </Step>
            ))
          // 電腦的兩張卡是「看你用哪個瀏覽器」，不是先後步驟，所以不編號
          : STEPS[device].map(([Icon, text], i) => <Step key={text} mark={device === 'desktop' ? <Icon className="size-6" aria-hidden /> : i + 1} title={<><p className="min-w-0 flex-1 text-lg font-bold">{text}</p>{device === 'android' && <Icon className="size-8 shrink-0 text-brand-ink" aria-hidden />}</>} />)}
      </ol>
    </Page>
  );
}
