import { Check, Volume1, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { Appearance } from '../../shell/Appearance';
import { cue } from '../../skins/cue';
import { buzz, canBuzz } from '../../skins/kit/haptics';
import { prefs, setPref } from '../../skins/kit/prefs';
import { SKINS } from '../../skins/registry';
import { chooseSkin, skin } from '../../skins/runtime';
import { SkinPreview } from '../../skins/SkinPreview';
import type { SkinInfo } from '../../skins/types';
import { Card, cx, Page, Switch, Tip } from '../../ui';
import { toast } from '../../ui/feedback';
import '../../skins/chooser.css';

/** 介面設定：換介面、音效震動、外觀。全部存在這台裝置，馬上生效，也隨時可以換回來。 */
export default function Settings() {
  const current = skin.use(state => state.id);
  const { options } = SKINS.find(({ id }) => id === current)!;
  return (
    <Page title="介面設定" hint="只會改變這台裝置的樣子，換了馬上看得到，也隨時可以換回來。">
      <div className="grid grid-cols-1 gap-4">
        <Skins current={current} />
        {options && <Effects options={options} />}
        <Card title="顏色與字級"><Appearance /></Card>
      </div>
    </Page>
  );
}

function Skins({ current }: { current: string }) {
  const [loading, setLoading] = useState('');
  const choose = async (id: string) => {
    if (id === current || loading) return;
    setLoading(id);
    try { await chooseSkin(id); toast.ok(`換成「${SKINS.find(item => item.id === id)!.name}」了`); } catch { toast.error('沒有下載成功，請檢查網路後再試一次'); }
    setLoading('');
  };
  return (
    <Card title="選一款介面">
      <div role="radiogroup" aria-label="介面" className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {SKINS.map(item => (
          <div key={item.id} className={cx('skin-option relative grid content-start gap-2 rounded-[1.6rem] border-2 p-1.5 pb-3 text-center transition has-[[role=radio]:active]:scale-[.98]', item.id === current ? 'border-brand bg-tint' : 'border-line hover:border-brand/60')}>
            <SkinPreview info={item} />
            <span className="grid content-center gap-1">
              <b className="flex items-center justify-center text-lg">{item.id === current && <Check className="mr-1.5 size-5 text-brand-ink" strokeWidth={3} aria-hidden />}{item.name}<Tip about={item.name} className="z-10">{item.slogan}</Tip></b>
              <span className="font-semibold text-brand-ink">{item.id === current ? '使用中' : loading === item.id ? '下載中…' : '換成這款'}</span>
            </span>
            {/* 整張卡都能點，只有驚嘆號浮在上面 */}
            <button type="button" role="radio" aria-checked={item.id === current} aria-label={item.name} onClick={() => void choose(item.id)} className="absolute inset-0 rounded-[1.4rem]" />
          </div>
        ))}
      </div>
    </Card>
  );
}

function Effects({ options }: { options: NonNullable<SkinInfo['options']> }) {
  const { sound, volume, haptics, motion, gyro } = prefs.use(state => state);
  const lite = motion === 'lite';
  return (
    <Card title="音效與動態">
      <div className="grid gap-3 divide-y divide-line [&>*+*]:pt-3">
        {options.sound && <div className="grid gap-2">
          <Switch label="音效" hint="按按鈕、換頁、召喚時的聲音。播放錄音時會自動變小聲。" checked={sound} onChange={on => { setPref('sound', on); if (on) cue('ok'); }} />
          {sound && <label className="flex min-h-11 items-center gap-3"><Volume1 className="size-6 text-muted" aria-hidden /><span className="sr-only">音效大小</span>
            <input type="range" min={.1} max={1} step={.1} value={volume} style={{ '--at': `${(volume - .1) / .9 * 100}%` } as React.CSSProperties} onChange={event => { setPref('volume', Number(event.target.value)); cue('tick', { level: Number(event.target.value) }); }} className="h-11 min-w-0 flex-1 accent-brand" /><Volume2 className="size-6 text-muted" aria-hidden /></label>}
        </div>}
        {options.haptics && canBuzz() && <Switch label="震動" hint="按按鈕、抽卡時手機會震一下。部分 iPhone 不支援。" checked={haptics} onChange={on => { setPref('haptics', on); if (on) buzz([20, 40, 30]); }} />}
        {options.motion && <Switch label="省電模式" hint="減少背景動畫和粒子，手機覺得熱或卡時打開。" checked={lite} onChange={on => setPref('motion', on ? 'lite' : 'full')} />}
        {options.motion && !lite && matchMedia('(pointer: coarse)').matches && <Switch label="體感" hint="轉動手機，背景會跟著動。" checked={gyro} onChange={on => void setGyro(on)} />}
      </div>
    </Card>
  );
}

/** iPhone 要先問過使用者才能讀取手機的角度。 */
async function setGyro(on: boolean) {
  const sensor = globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  if (on && sensor?.requestPermission && await sensor.requestPermission().catch(() => 'denied') !== 'granted') return toast.error('手機沒有允許讀取動作，請到瀏覽器設定打開');
  setPref('gyro', on);
}
