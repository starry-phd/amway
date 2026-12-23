import { useQuery } from '@tanstack/react-query';
import { ImagePlus, Images, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { plain } from '../../../shared/catalog';
import type { CoverItem } from '../../../shared/studio';
import { api } from '../../core/api';
import { queryClient } from '../../core/query';
import { Button, Cover, Empty, ErrorNote, IconButton, Sheet, Skeleton, cx } from '../../ui';
import { toast } from '../../ui/feedback';
import { SearchBox } from '../shared/SearchBox';

/** 還沒上傳的新封面。存檔時才送出，中途放棄就不會在圖庫留下沒人用的圖。 */
export type NewCover = { image: Blob; thumb: Blob; preview: string };
const COVER = 1000;
const THUMB = 320;

// ── 圖片處理 ────────────────────────────────────────────────────────────────

/** 要留下的正方形：中心點與邊長，都用原圖的像素。 */
type Square = { x: number; y: number; size: number };
const wholeSquare = (image: ImageBitmap): Square => ({ x: image.width / 2, y: image.height / 2, size: Math.min(image.width, image.height) });
function keepInside({ x, y, size }: Square, image: ImageBitmap): Square {
  const short = Math.min(image.width, image.height);
  const side = Math.max(short / 5, Math.min(short, size));
  const clamp = (value: number, length: number) => Math.max(side / 2, Math.min(length - side / 2, value));
  return { size: side, x: clamp(x, image.width), y: clamp(y, image.height) };
}

function draw(canvas: HTMLCanvasElement, image: ImageBitmap, { x, y, size }: Square) {
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, x - size / 2, y - size / 2, size, size, 0, 0, canvas.width, canvas.height);
}

async function render(image: ImageBitmap, square: Square, side: number, type: string): Promise<Blob> {
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side });
  draw(canvas, image, square);
  const encode = (format: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, format, .85));
  const blob = await encode(type);
  // iPhone 的 Safari 做不出 WebP，會偷偷改給很大的 PNG
  const result = blob?.type === type ? blob : await encode('image/jpeg');
  if (!result) throw new Error('圖片處理失敗，請換一張再試');
  return result;
}

const open = (file: Blob) => createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('這張圖打不開，請換一張 JPG 或 PNG'); });
async function makeCover(image: ImageBitmap, square: Square): Promise<NewCover> {
  const [full, thumb] = await Promise.all([render(image, square, COVER, 'image/jpeg'), render(image, square, THUMB, 'image/webp')]);
  return { image: full, thumb, preview: URL.createObjectURL(full) };
}
/** 錄音檔裡附的封面，取中間的正方形。 */
export const coverFrom = async (file: Blob) => { const image = await open(file); return makeCover(image, wholeSquare(image)); };

export async function saveNewCover({ image, thumb }: NewCover, name: string): Promise<string> {
  const form = new FormData();
  form.set('name', name);
  form.set('image', image);
  form.set('thumb', thumb);
  const saved = await api.post<CoverItem>('/api/covers', undefined, { form });
  void queryClient.invalidateQueries({ queryKey: ['covers'] });
  return saved.cover;
}

// ── 裁切 ────────────────────────────────────────────────────────────────────

function CropSheet({ image, onDone, onClose }: { image: ImageBitmap; onDone: (cover: NewCover) => void; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [square, setSquare] = useState(() => wholeSquare(image));
  const [busy, setBusy] = useState(false);
  const short = Math.min(image.width, image.height);
  const change = useCallback((edit: (square: Square) => Square) => setSquare(square => keepInside(edit(square), image)), [image]);
  useEffect(() => { if (canvas.current) draw(canvas.current, image, square); }, [image, square]);
  const drag = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!event.buttons) return;
    const scale = event.currentTarget.clientWidth;
    const { movementX, movementY } = event;
    change(square => ({ ...square, x: square.x - movementX / scale * square.size, y: square.y - movementY / scale * square.size }));
  };
  const keys = (event: KeyboardEvent) => {
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] || [0, 0];
    if (!x && !y) return;
    event.preventDefault();
    change(square => ({ ...square, x: square.x + x * square.size * .03, y: square.y + y * square.size * .03 }));
  };
  const finish = async () => {
    setBusy(true);
    try { onDone(await makeCover(image, square)); } catch (error) { toast.error(error); setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title="裁切封面" footer={<><Button block variant="outline" onClick={onClose}>取消</Button><Button block busy={busy} onClick={() => void finish()}>使用這張</Button></>}>
      <div className="grid gap-3">
        <canvas ref={canvas} width={640} height={640} tabIndex={0} role="img" aria-label="封面裁切範圍，可以拖曳，或用方向鍵移動" onKeyDown={keys}
          onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)} onPointerMove={drag} className="mx-auto aspect-square w-full max-w-80 cursor-move touch-none rounded-3xl" />
        <label className="flex min-h-11 items-center gap-3 font-semibold">大小
          <input type="range" min={1} max={5} step={.01} value={short / square.size} onChange={event => { const zoom = Number(event.target.value); change(square => ({ ...square, size: short / zoom })); }} className="h-11 min-w-0 flex-1 accent-brand" />
        </label>
      </div>
    </Sheet>
  );
}

// ── 圖庫 ────────────────────────────────────────────────────────────────────

function Gallery({ onPick, onClose }: { onPick: (item: CoverItem) => void; onClose: () => void }) {
  const { data, error, refetch } = useQuery({ queryKey: ['covers'], queryFn: () => api.get<{ covers: CoverItem[] }>('/api/covers').then(result => result.covers) });
  const [q, setQ] = useState('');
  const shown = data?.filter(item => plain(item.name).includes(plain(q))) || [];
  return (
    <Sheet open onClose={onClose} title="選一張封面" wide>
      <div className="grid gap-4">
        <SearchBox value={q} onSearch={setQ} label="找講師名字" />
        {error ? <ErrorNote error={error} onRetry={refetch} />
          : !data ? <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="aspect-square" />)}</div>
          : !shown.length ? <Empty icon={Images} title={q ? `沒有「${q}」的封面` : '還沒有封面'}>可以從手機或電腦上傳一張新的。</Empty>
          : <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {shown.map(item => (
                <li key={item.cover}><button type="button" onClick={() => onPick(item)} className="group block w-full text-center">
                  <img src={item.thumb} alt="" loading="lazy" className="aspect-square w-full rounded-2xl bg-tint object-cover ring-brand transition group-hover:ring-4" />
                  <span className="mt-1 block truncate text-sm font-medium">{item.name}</span>
                </button></li>
              ))}
            </ul>}
      </div>
    </Sheet>
  );
}

export function CoverPicker({ cover, fresh, speakers, onPick, onFresh }: { cover: string; fresh: NewCover | null; speakers: string[]; onPick: (item: CoverItem | null) => void; onFresh: (cover: NewCover) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [gallery, setGallery] = useState(false);
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const choose = async (file?: File) => {
    if (input.current) input.current.value = '';
    if (file) await open(file).then(setImage, toast.error);
  };
  const shown = fresh?.preview || cover;
  return (
    <div className="flex items-center gap-4">
      <div className="relative w-28 shrink-0 sm:w-32">
        <Cover track={{ cover: shown, thumb: shown, speakers }} className={cx('rounded-2xl', !shown && 'opacity-60')} />
        {shown && <IconButton label="拿掉封面" icon={X} onClick={() => onPick(null)} className="absolute -right-3 -top-3 border border-line bg-surface shadow-card" />}
      </div>
      <div className="grid justify-items-start gap-2">
        <Button variant="soft" icon={Images} onClick={() => setGallery(true)}>從圖庫選</Button>
        <Button variant="outline" icon={ImagePlus} onClick={() => input.current?.click()}>上傳新圖片</Button>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => void choose(event.target.files?.[0])} />
      {gallery && <Gallery onClose={() => setGallery(false)} onPick={item => { onPick(item); setGallery(false); }} />}
      {image && <CropSheet image={image} onClose={() => setImage(null)} onDone={next => { onFresh(next); setImage(null); }} />}
    </div>
  );
}
