import { ALargeSmall, Moon, Palette, Sun } from 'lucide-react';
import { FONT_ZOOMS, PALETTES, setDark, setPalette, setZoom, surprisePalette, theme } from '../core/theme';
import { Button, cx } from '../ui';
import { toast } from '../ui/feedback';

/** 外觀：深淺色、字級、主題色。介面設定和「我的」共用，每一款介面都適用。 */
export function Appearance() {
  const { palette, dark, zoom } = theme.use(state => state);
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" className="flex-1" icon={dark ? Sun : Moon} onClick={() => setDark(!dark)}>{dark ? '淺色' : '深色'}</Button>
        <Button size="sm" variant="outline" className="flex-1" icon={Palette} onClick={() => toast.ok(`今天的心情是「${surprisePalette()}」`)}>好心情</Button>
      </div>
      <div className="flex items-center gap-2" role="group" aria-label="字級">
        <ALargeSmall className="size-6 text-muted" aria-hidden />
        {FONT_ZOOMS.map((value, i) => <button key={value} type="button" aria-pressed={zoom === value} aria-label={`字級 ${Math.round(value * 100)}%`} onClick={() => setZoom(value)} style={{ fontSize: `${14 + i * 3}px` }} className={cx('grid min-h-11 flex-1 place-items-center rounded-xl font-bold', zoom === value ? 'bg-brand text-white' : 'bg-tint text-brand-ink')}>字</button>)}
      </div>
      <div className="grid grid-cols-8 gap-1.5" role="group" aria-label="主題顏色">
        {PALETTES.map(([id, name, color]) => <button key={id} type="button" aria-label={name} title={name} aria-pressed={palette === id} onClick={() => setPalette(id)} className="grid aspect-square place-items-center rounded-full"><span className={cx('aspect-square w-full max-w-8 rounded-full border-2 border-surface ring-2', palette === id ? 'ring-ink' : 'ring-transparent')} style={{ background: color }} /></button>)}
      </div>
    </div>
  );
}
