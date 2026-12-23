/**
 * 跟著手指或滑鼠傾斜、反光。整頁只掛一個監聽，把角度寫成 CSS 變數，要怎麼動由各款的樣式決定：
 * --rx、--ry 傾斜角度；--mx、--my 光點位置。
 */
export function mountTilt(selector: string, most = 9): () => void {
  let current: HTMLElement | null = null;
  const release = () => {
    if (!current) return;
    for (const name of ['--rx', '--ry', '--mx', '--my']) current.style.removeProperty(name);
    current.classList.remove('tilting');
    current = null;
  };
  const lean = (event: PointerEvent) => {
    const target = (event.target as Element | null)?.closest?.<HTMLElement>(selector) ?? null;
    if (target !== current) release();
    if (!target) return;
    const box = target.getBoundingClientRect();
    // 太大的面板只要一點點角度，不然邊緣會翻得很誇張
    const scale = Math.min(1, 340 / Math.max(box.width, box.height)) * most;
    const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    if (!current) { current = target; target.classList.add('tilting'); }
    target.style.setProperty('--ry', `${((x - .5) * 2 * scale).toFixed(2)}deg`);
    target.style.setProperty('--rx', `${((.5 - y) * 2 * scale).toFixed(2)}deg`);
    target.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
    target.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
  };
  const move = (event: PointerEvent) => { if (event.pointerType === 'mouse' || current) lean(event); };
  const off = new AbortController(), options = { passive: true, signal: off.signal };
  addEventListener('pointermove', move, options);
  addEventListener('pointerdown', lean, options);
  addEventListener('pointerup', event => { if (event.pointerType !== 'mouse') release(); }, options);
  addEventListener('pointercancel', release, options);
  document.documentElement.addEventListener('pointerleave', release, options);
  return () => { off.abort(); release(); };
}
