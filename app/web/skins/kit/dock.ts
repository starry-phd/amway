import { BarChart3, Bell, House, Sparkles, User, type LucideIcon } from 'lucide-react';
import { useRef, useState, type DragEvent, type MouseEvent, type PointerEvent } from 'react';
import { useLocation } from 'wouter';
import { to } from '../../core/links';
import { askLogin } from '../../core/login';
import { useMe } from '../../core/query';
import { cue } from '../cue';

export type DockItem = { id: 'home' | 'rankings' | 'lucky' | 'notifications' | 'me'; label: string; icon: LucideIcon; href?: string; run?: () => void; badge?: number; active: boolean };
/** 底部選單的五個項目；各款只決定長什麼樣子。「我的」就是主選單，訪客也打得開；其他選單上沒有的頁面都從那裡進去，所以都算「我的」。 */
export function useDockItems(onLucky: () => void): DockItem[] {
  const me = useMe();
  const [path] = useLocation();
  const at = (href?: string) => Boolean(href) && (href === '/' ? path === '/' || path.startsWith('/track/') : path.startsWith(href!));
  const elsewhere = ![to.home, to.rankings, to.notifications].some(at);
  const items: Omit<DockItem, 'active'>[] = [
    { id: 'home', label: '首頁', icon: House, href: to.home }, { id: 'rankings', label: '排行榜', icon: BarChart3, href: to.rankings }, { id: 'lucky', label: '召喚繁星', icon: Sparkles, run: onLucky },
    { id: 'notifications', label: '通知', icon: Bell, href: me ? to.notifications : undefined, run: () => askLogin('登入後就能收到留言回覆和獎勵通知。'), badge: me?.unread },
    { id: 'me', label: '我的', icon: User, href: to.me }
  ];
  return items.map(item => ({ ...item, active: item.id === 'me' ? elsewhere : at(item.href) }));
}

/** 按住底部選單左右滑，經過的按鈕會有反應（hot），放開就進去；滑到外面放開是反悔。 */
export function useSlide() {
  const dock = useRef<HTMLDivElement>(null);
  const slide = useRef<{ x: number; moved: boolean; hot: number } | null>(null);
  const [hot, setHot] = useState(-1);
  const under = (x: number) => {
    const { left, width } = dock.current!.getBoundingClientRect(), count = dock.current!.children.length;
    return Math.max(0, Math.min(count - 1, Math.floor((x - left) / width * count)));
  };
  const move = (event: PointerEvent) => {
    const state = slide.current;
    if (!state) return;
    if (!state.moved && Math.abs(event.clientX - state.x) < 12) return;
    if (!state.moved) { state.moved = true; dock.current!.setPointerCapture(event.pointerId); }
    const next = under(event.clientX);
    if (next !== state.hot) { state.hot = next; setHot(next); cue('tick', { level: next / 5 }); }
  };
  const up = (event: PointerEvent) => {
    const state = slide.current;
    setHot(-1);
    if (state?.moved && event.type === 'pointerup' && event.clientY > dock.current!.getBoundingClientRect().top - 60) (dock.current!.children[state.hot] as HTMLElement).click();
    setTimeout(() => { slide.current = null; });
  };
  return {
    hot,
    slide: {
      ref: dock, onPointerDown: (event: PointerEvent) => { slide.current = { x: event.clientX, moved: false, hot: -1 }; }, onPointerMove: move, onPointerUp: up, onPointerCancel: up,
      onDragStart: (event: DragEvent) => event.preventDefault(),
      onClickCapture: (event: MouseEvent) => { if (event.isTrusted && slide.current?.moved) { event.preventDefault(); event.stopPropagation(); } }
    }
  };
}
