import { Camera, RotateCw, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { MyProfile, ProfileSaved } from '../../../shared/members';
import type { Me } from '../../../shared/types';
import { api } from '../../core/api';
import { Avatar, Button, IconButton, Sheet } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { afterProfileSaved } from './profile';

/** 位移用「裁切框邊長的幾倍」表示，所以預覽和輸出可以共用同一份數字。angle 是弧度。 */
type View = { zoom: number; angle: number; x: number; y: number };
type Point = { x: number; y: number };
const START: View = { zoom: 1, angle: 0, x: 0, y: 0 };
const MAX_ZOOM = 5;
const OUTPUT = 512;

const turn = ({ x, y }: Point, angle: number): Point => ({ x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) });

/** 圓框裡一定要填滿照片：拖太遠就停在邊緣。 */
function keepInside(view: View, image: ImageBitmap): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom));
  const short = Math.min(image.width, image.height);
  const roomX = (image.width / short * zoom - 1) / 2;
  const roomY = (image.height / short * zoom - 1) / 2;
  const local = turn(view, -view.angle);
  const limited = turn({ x: Math.max(-roomX, Math.min(roomX, local.x)), y: Math.max(-roomY, Math.min(roomY, local.y)) }, view.angle);
  return { zoom, angle: view.angle, ...limited };
}

function draw(canvas: HTMLCanvasElement, image: ImageBitmap, { zoom, angle, x, y }: View) {
  const size = canvas.width;
  const context = canvas.getContext('2d')!;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size, size);
  context.translate(size / 2 + x * size, size / 2 + y * size);
  context.rotate(angle);
  const scale = size / Math.min(image.width, image.height) * zoom;
  context.scale(scale, scale);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, -image.width / 2, -image.height / 2);
}

async function exportPhoto(image: ImageBitmap, view: View): Promise<Blob> {
  const canvas = Object.assign(document.createElement('canvas'), { width: OUTPUT, height: OUTPUT });
  draw(canvas, image, view);
  const encode = (type: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, .9));
  const webp = await encode('image/webp');
  // iPhone 的 Safari 不會產生 WebP，會偷偷改給很大的 PNG
  const blob = webp?.type === 'image/webp' ? webp : await encode('image/jpeg');
  if (!blob) throw new Error('照片處理失敗，請換一張再試');
  return blob;
}

function Cropper({ image, view, onChange }: { image: ImageBitmap; view: View; onChange: (change: (view: View) => View) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, Point>());
  useEffect(() => { if (canvas.current) draw(canvas.current, image, view); }, [image, view]);
  useEffect(() => {
    // React 的 onWheel 不能擋住捲動，所以自己掛
    const wheel = (event: WheelEvent) => { event.preventDefault(); onChange(view => ({ ...view, zoom: view.zoom * Math.exp(-event.deltaY / 500) })); };
    const target = canvas.current!;
    target.addEventListener('wheel', wheel, { passive: false });
    return () => target.removeEventListener('wheel', wheel);
  }, [onChange]);

  const place = (event: PointerEvent): Point => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: (event.clientX - box.left) / box.width - .5, y: (event.clientY - box.top) / box.height - .5 };
  };
  const move = (event: PointerEvent) => {
    const all = fingers.current;
    const before = all.get(event.pointerId);
    if (!before) return;
    const now = place(event);
    const other = [...all].find(([id]) => id !== event.pointerId)?.[1];
    all.set(event.pointerId, now);
    if (!other) return onChange(view => ({ ...view, x: view.x + now.x - before.x, y: view.y + now.y - before.y }));
    // 兩指：繞著兩指中間縮放、旋轉，並跟著中間點移動
    const [from, to] = [before, now].map(point => ({ x: point.x - other.x, y: point.y - other.y }));
    const rotate = Math.atan2(to.y, to.x) - Math.atan2(from.y, from.x);
    onChange(view => {
      const scale = Math.min(MAX_ZOOM, Math.max(1, view.zoom * Math.hypot(to.x, to.y) / Math.max(.01, Math.hypot(from.x, from.y)))) / view.zoom;
      const middle = { x: (before.x + other.x) / 2, y: (before.y + other.y) / 2 };
      const arm = turn({ x: (view.x - middle.x) * scale, y: (view.y - middle.y) * scale }, rotate);
      return { zoom: view.zoom * scale, angle: view.angle + rotate, x: (now.x + other.x) / 2 + arm.x, y: (now.y + other.y) / 2 + arm.y };
    });
  };
  const keys = (event: KeyboardEvent) => {
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] || [0, 0];
    if (!x && !y) return;
    event.preventDefault();
    onChange(view => ({ ...view, x: view.x + x * .02, y: view.y + y * .02 }));
  };
  const release = (event: PointerEvent) => { fingers.current.delete(event.pointerId); };
  return (
    <div className="relative mx-auto aspect-square w-full max-w-80 overflow-hidden rounded-3xl">
      <canvas ref={canvas} width={640} height={640} tabIndex={0} role="img" aria-label="照片裁切範圍，可以拖曳，或用方向鍵移動" className="size-full cursor-move touch-none" onKeyDown={keys}
        onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); if (fingers.current.size < 2) fingers.current.set(event.pointerId, place(event)); }}
        onPointerMove={move} onPointerUp={release} onPointerCancel={release} />
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgb(8_10_22/.55)] ring-2 ring-white" />
    </div>
  );
}

const DEGREES = 180 / Math.PI;
/** 轉了好幾圈也換算回 -180 到 180。 */
const degrees = (angle: number) => Math.round(angle * DEGREES) - 360 * Math.round(angle * DEGREES / 360);
function Slider({ label, ...rest }: { label: string; min: number; max: number; step: number; value: number; onChange: (value: number) => void }) {
  return <label className="flex min-h-11 items-center gap-3 font-semibold">{label}<input type="range" className="h-11 min-w-0 flex-1 accent-brand" {...rest} onChange={event => rest.onChange(Number(event.target.value))} /></label>;
}

export function AvatarEditor({ me, profile }: { me: Me; profile: MyProfile }) {
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<{ image: ImageBitmap; view: View } | null>(null);
  const [busy, setBusy] = useState(false);
  const change = useCallback((edit: (view: View) => View) => setPhoto(photo => photo && { ...photo, view: keepInside(edit(photo.view), photo.image) }), []);

  const choose = async (file?: File) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    try {
      setPhoto({ image: await createImageBitmap(file, { imageOrientation: 'from-image' }), view: START });
    } catch { toast.error('這個檔案打不開，請換一張 JPG 或 PNG 照片'); }
  };
  const run = async (work: () => Promise<ProfileSaved | { ok: true }>, message: string) => {
    setBusy(true);
    try {
      const saved = await work();
      setPhoto(null);
      await afterProfileSaved({ reward: 'reward' in saved ? saved.reward : 0 }, message);
    } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  const upload = () => run(async () => {
    const form = new FormData();
    form.set('file', await exportPhoto(photo!.image, photo!.view));
    return api.post<ProfileSaved>('/api/me/avatar', undefined, { form });
  }, '頭像換好了');
  const reset = async () => {
    if (await confirm({ title: '改回 Google 頭像？', confirm: '改回 Google 頭像', body: '現在這張照片會換掉。' })) await run(() => api.delete('/api/me/avatar'), '已經改回 Google 頭像');
  };
  const used = profile.avatarsLeft === 0;

  return (
    <div className="flex items-center gap-4">
      <button type="button" aria-label="更換頭像" disabled={used || busy} onClick={() => input.current?.click()} className="relative shrink-0 rounded-full">
        <Avatar person={me} size={88} />
        {!used && <span aria-hidden className="absolute -bottom-1 -right-1 grid size-9 place-items-center rounded-full border-2 border-surface bg-brand text-white"><Camera className="size-5" /></span>}
      </button>
      <div className="grid justify-items-start gap-2">
        <Button size="sm" variant="soft" icon={Camera} disabled={used} busy={busy && !photo} onClick={() => input.current?.click()}>更換頭像</Button>
        {profile.canResetAvatar && <Button size="sm" variant="ghost" icon={Undo2} disabled={busy} onClick={reset}>改回 Google 頭像</Button>}
        {used && <p className="text-sm text-muted">這個月已經換了 5 次，下個月可以再換。</p>}
      </div>
      <input ref={input} type="file" accept="image/*" hidden onChange={event => void choose(event.target.files?.[0])} />
      <Sheet open={Boolean(photo)} onClose={() => setPhoto(null)} title="調整頭像"
        footer={<><Button block variant="outline" onClick={() => setPhoto(null)}>取消</Button><Button block busy={busy} onClick={upload}>使用這張照片</Button></>}>
        {photo && (
          <div className="grid gap-2">
            <Cropper {...photo} onChange={change} />
            <Slider label="大小" min={1} max={MAX_ZOOM} step={.01} value={photo.view.zoom} onChange={zoom => change(view => ({ ...view, zoom }))} />
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1"><Slider label="角度" min={-180} max={180} step={1} value={degrees(photo.view.angle)} onChange={angle => change(view => ({ ...view, angle: angle / DEGREES }))} /></div>
              <IconButton label="轉 90 度" icon={RotateCw} onClick={() => change(view => ({ ...view, ...turn(view, Math.PI / 2), angle: view.angle + Math.PI / 2 }))} />
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
