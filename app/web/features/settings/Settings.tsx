import { Check, Volume1, Volume2 } from 'lucide-react';
import { useState, type MouseEvent, type ReactNode } from 'react';
import { Appearance } from '../../shell/Appearance';
import { cue } from '../../skins/cue';
import { Dice } from '../../skins/Dice';
import { buzz, canBuzz } from '../../skins/kit/haptics';
import { prefs, setPref } from '../../skins/kit/prefs';
import { SKINS } from '../../skins/registry';
import { chooseSkin, RANDOM, skin } from '../../skins/runtime';
import { AUTHOR_CARD, SkinPreview } from '../../skins/SkinPreview';
import type { SkinInfo } from '../../skins/types';
import { Card, cx, Page, Switch, Tip } from '../../ui';
import { toast } from '../../ui/feedback';
import { useAuthor } from '../credit/open';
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

const nameOf = (id: string) => SKINS.find(item => item.id === id)!.name;

/** 一張牌卡：整張都能點，只有驚嘆號浮在上面。on 是「正在用這一款」；沒有給 on 的不是一款介面，只是一個按鈕。 */
const Option = ({ name, about, art, action, on, onClick }: { name: string; about: string; art: ReactNode; action: string; on?: boolean; onClick: (event: MouseEvent<HTMLElement>) => void }) => (
  <div className={cx('skin-option relative grid content-start gap-2 rounded-[1.6rem] border-2 p-1.5 pb-3 text-center transition has-[>button:active]:scale-[.98]', on ? 'border-brand bg-tint' : 'border-line hover:border-brand/60')}>
    {art}
    <span className="grid content-center gap-1">
      <b className="flex items-center justify-center text-lg">{name}<Tip about={name} className="z-10">{about}</Tip></b>
      <span className="flex items-center justify-center gap-1 font-semibold text-brand-ink">{on && <Check className="size-5" strokeWidth={3} aria-hidden />}{action}</span>
    </span>
    <button type="button" {...on !== undefined && { role: 'radio', 'aria-checked': on }} aria-label={name} onClick={onClick} className="absolute inset-0 rounded-[1.4rem]" />
  </div>
);

function Skins({ current }: { current: string }) {
  const author = useAuthor();
  const [loading, setLoading] = useState(''), random = skin.use(state => state.random);
  const choose = async (id: string) => {
    if (loading || (id === current && !random)) return;
    setLoading(id);
    try { await chooseSkin(id); toast.ok(id === RANDOM ? `這次輪到「${nameOf(skin.get().id)}」` : `換成「${nameOf(id)}」了`); } catch { toast.error('沒有下載成功，請檢查網路後再試一次'); }
    setLoading('');
  };
  const option = (id: string, name: string, about: string, art: ReactNode, on: boolean, action: string) =>
    <Option key={id} name={name} about={about} art={art} on={on} action={loading === id ? '下載中…' : action} onClick={() => void choose(id)} />;
  return (
    <Card title="選一款介面">
      <div role="radiogroup" aria-label="介面" className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {option(RANDOM, '隨機', `每次打開 App 都換一款，${SKINS.length} 款輪過一遍才會重複。`, <Dice />, random, random ? '再換一款' : '每次換一款')}
        {SKINS.map(item => {
          const here = item.id === current;
          return option(item.id, item.name, item.slogan, <SkinPreview info={item} />, here && !random, !here ? '換成這款' : random ? '固定用這款' : '使用中');
        })}
        <Option name={AUTHOR_CARD.name} about={AUTHOR_CARD.about} art={AUTHOR_CARD.art} action={AUTHOR_CARD.go} onClick={event => { if (!loading) void author.open(event); }} />
      </div>
      {author.screen}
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
        {options.motion && <Switch label="省電模式" hint="減少背景動畫和粒子，手機覺得熱或卡時打開。打開後「體感」會先收起來。" checked={lite} onChange={on => setPref('motion', on ? 'lite' : 'full')} />}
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
