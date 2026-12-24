import { useEffect, useRef, type PointerEvent } from 'react';
import { lively } from '../kit/prefs';
import { scratch } from './sounds';

const TURN = 2600;
/**
 * 會轉的唱片。播放時慢慢轉起來，暫停時慢慢停下；手指按著可以來回搓，放開會順著慣性接回去。
 * 只有一個瀏覽器自己跑的動畫，不用每一格重畫。
 */
export function useSpin(on: boolean, { onStep, onTap }: { /** 橫向一撥：換一張 */ onStep?: (step: 1 | -1) => void; /** 輕輕點一下 */ onTap?: () => void } = {}) {
  const plate = useRef<HTMLSpanElement>(null), my = useRef({ spin: null as Animation | null, rate: 0, goal: 0, frame: 0 }), hand = useRef({ on: false, x: 0, y: 0, lastX: 0, lastY: 0, angle: 0, /** 手指總共走了多長 */ long: 0, at: 0, speed: 0, moved: false });
  const run = (rate: number) => {
    const state = my.current;
    cancelAnimationFrame(state.frame); state.rate = rate;
    const step = () => {
      const spin = state.spin;
      if (!spin) return;
      state.rate += (state.goal - state.rate) * .08;
      const steady = Math.abs(state.goal - state.rate) < .01;
      if (steady) state.rate = state.goal;
      if (steady && !state.goal) { spin.pause(); return; }
      spin.playbackRate = state.rate;
      if (spin.playState !== 'running') spin.play();
      if (!steady) state.frame = requestAnimationFrame(step);
    };
    step();
  };
  useEffect(() => {
    if (!lively() || !plate.current?.animate) return;
    const state = my.current, spin = plate.current.animate({ rotate: ['0deg', '360deg'] }, { duration: TURN, iterations: Infinity });
    spin.currentTime = TURN * 4000; spin.pause(); // 從很後面開始，往回搓才有空間
    state.spin = spin;
    return () => { cancelAnimationFrame(state.frame); spin.cancel(); state.spin = null; };
  }, []);
  useEffect(() => { my.current.goal = on ? 1 : 0; if (!hand.current.on) run(my.current.rate); }, [on]);

  const angleOf = (event: PointerEvent) => { const box = event.currentTarget.getBoundingClientRect(); return Math.atan2(event.clientY - box.top - box.height / 2, event.clientX - box.left - box.width / 2) * 180 / Math.PI; };
  const down = (event: PointerEvent<HTMLElement>) => {
    if (!event.isPrimary || event.button) return;
    event.stopPropagation();
    hand.current = { on: true, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, angle: angleOf(event), long: 0, at: performance.now(), speed: 0, moved: false };
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const state = hand.current, { spin, frame } = my.current;
    if (!state.on) return;
    if (!state.moved) { if (Math.hypot(event.clientX - state.x, event.clientY - state.y) < 8) return; state.moved = true; event.currentTarget.setPointerCapture(event.pointerId); cancelAnimationFrame(frame); spin?.pause(); state.angle = angleOf(event); }
    const angle = angleOf(event), by = (angle - state.angle + 540) % 360 - 180;
    state.long += Math.hypot(event.clientX - state.lastX, event.clientY - state.lastY); state.lastX = event.clientX; state.lastY = event.clientY; state.angle = angle; state.speed = state.speed * .5 + by * .5;
    if (spin) { spin.currentTime = Number(spin.currentTime) + by / 360 * TURN; scratch(by); }
  };
  const up = (event: PointerEvent<HTMLElement>) => {
    const state = hand.current;
    if (!state.on) return;
    state.on = false;
    if (!state.moved) { if (event.type === 'pointerup') onTap?.(); return; }
    const across = event.clientX - state.x, along = Math.abs(event.clientY - state.y);
    run(Math.max(-3, Math.min(3, state.speed / 16.7 * TURN / 360))); // 放手時還有多快，就從多快開始
    // 直直往旁邊一撥是換片；來回搓、畫圓都不算
    if (event.type === 'pointerup' && onStep && Math.abs(across) > 40 && Math.abs(across) > along * 2 && Math.abs(across) > state.long * .85 && performance.now() - state.at < 900) onStep(across < 0 ? 1 : -1);
  };
  return { plate, hold: { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onDragStart: (event: { preventDefault(): void }) => event.preventDefault() } };
}
