import { BatteryCharging, Play, X } from 'lucide-react';
import { lazy, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { navigate } from 'wouter/use-browser-location';
import { formatBatteries } from '../../../shared/battery';
import type { LuckyDraw } from '../../../shared/catalog';
import { minutesLabel } from '../../../shared/time';
import { to } from '../../core/links';
import { Again } from '../../features/lucky/Again';
import { Ask } from '../../features/lucky/Ask';
import { Title } from '../../features/lucky/Title';
import { FlatLucky } from '../../features/lucky/Lucky';
import { useFullscreen, useSummon } from '../../features/lucky/summon';
import { afterSheet } from '../../features/shared/urlState';
import { play } from '../../player/engine';
import { Button, cx } from '../../ui';
import { Safe } from '../Safe';
import type { SkinParts } from '../types';
import { useFit } from './fit';
import { calm } from './prefs';
import './show.css';

/**
 * 召喚繁星的流程：問要不要花電池 → 玩（每一款自己的玩法）→ 答案。扣電池、斷線重試、返回鍵都在這裡處理好，
 * 每一款只要寫「玩」的部分。phase 除了 ask 和 answer，中間叫什麼由各款決定。
 */
export function useShow<Phase extends string>(onClose: () => void, first: Phase) {
  const summon = useSummon(), dialog = useFullscreen(onClose);
  const [phase, setPhase] = useState<Phase | 'ask' | 'answer'>(() => summon.mustAsk() ? 'ask' : first);
  const [draw, setDraw] = useState<LuckyDraw | null>(null), [problem, setProblem] = useState('');
  const alive = useRef(true), round = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  /** 等幾秒。關掉視窗以後就不會再往下走。 */
  const wait = (seconds: number) => new Promise<void>(resolve => { setTimeout(() => { if (alive.current) resolve(); }, seconds * 1000); });
  return {
    summon, dialog, phase, setPhase, draw, problem, wait, onClose, /** 第幾次，拿來當 key 讓畫面重新開始。 */ round: round.current,
    alive: () => alive.current,
    /** 送出召喚，同時演開場。兩個都好了才回傳結果；失敗會回到詢問畫面並說明原因，回傳 null。關掉視窗後不會回傳。 */
    async call(opening: Promise<unknown>): Promise<LuckyDraw | null> {
      setProblem('');
      try {
        const [result] = await Promise.all([summon.call(), opening]);
        const photo = new Image(); photo.src = result.track.cover || result.track.thumb; // 打開時照片已經在了
        if (!alive.current) return await new Promise<never>(() => undefined);
        setDraw(result);
        return result;
      } catch (error) {
        if (!alive.current) return await new Promise<never>(() => undefined);
        round.current += 1; setProblem((error as Error).message); setDraw(null); setPhase('ask');
        return null;
      }
    },
    /** 看到結果了：下一次才會是新的一場。 */
    reveal() { summon.seen(); setPhase('answer'); },
    ready() { setPhase(first); },
    again() { round.current += 1; setDraw(null); setPhase(summon.mustAsk() ? 'ask' : first); },
    leave(then: () => void) { onClose(); afterSheet(then); }
  };
}
type Show = ReturnType<typeof useShow<any>>;

/** 全螢幕的外框：關閉鍵、詢問、答案。children 是各款自己的場景，會一直在最底下。 */
export function ShowRoom({ show, look, children, hint }: { show: Show; look: string; children: ReactNode; /** 畫面下方的提示 */ hint?: { text: string; small?: string } | null }) {
  const { phase, draw, problem, summon } = show;
  return (
    <dialog ref={show.dialog} aria-label="召喚繁星" className={cx('show', look)} data-phase={phase} onCancel={event => { event.preventDefault(); show.onClose(); }}>
      {children}
      {phase === 'ask' && <div className="show-ask"><Ask summon={summon} problem={problem} art={<span className="show-ask-art" aria-hidden />} onSummon={show.ready} onEarn={() => show.leave(() => navigate(to.battery))} /></div>}
      {hint && phase !== 'ask' && phase !== 'answer' && <p role="status" key={hint.text} className="show-hint">{hint.text}{hint.small && <small>{hint.small}</small>}</p>}
      {phase === 'answer' && draw && <Answer show={show} draw={draw} />}
      <button type="button" aria-label="關閉" onClick={show.onClose} className="show-close"><X className="size-6" aria-hidden /></button>
    </dialog>
  );
}

function Answer({ show, draw: { track, bonus } }: { show: Show; draw: LuckyDraw }) {
  const title = useRef<HTMLHeadingElement>(null), panel = useRef<HTMLDivElement>(null), { cost } = show.summon;
  useFit(panel);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return (
    <div ref={panel} className="show-answer">
      <h1 ref={title} tabIndex={-1} className="line-clamp-2 outline-none"><Title>{track.title}</Title></h1>
      <p>{[track.speakers.join('、'), minutesLabel(track.duration)].join('・')}</p>
      {bonus > 0 && <p className="show-bonus"><BatteryCharging className="size-5" aria-hidden /><span>今天聽完，<span className="inline-block">再送你 {formatBatteries(bonus)} 顆電池</span></span></p>}
      <Button size="lg" block icon={Play} className="mt-1" onClick={() => { show.onClose(); void play(track); }}>現在就聽</Button>
      <div className="mt-1 grid w-full grid-cols-2 gap-3">
        <Button variant="outline" className="px-2! text-[min(1em,4.9vw)]" onClick={() => show.leave(() => navigate(to.track(track.id)))}>看詳細內容</Button>
        <Button variant="outline" className="px-2! text-[min(1em,4.9vw)]" onClick={show.again}><Again cost={cost} /></Button>
      </div>
    </div>
  );
}

/** 晚點才下載的召喚畫面。手機設定了減少動態效果，或場景做不出來，就用平面版。 */
export function lazySummon(load: () => Promise<{ default: ComponentType<{ onClose: () => void }> }>) {
  const Show = lazy(load);
  return {
    /** 首頁閒下來時先下載好，按召喚的時候就不用等。 */
    prepareSummon: () => { if (!calm()) void load().catch(() => undefined); },
    Summon({ open, onClose }: SkinParts['Lucky']) {
      if (!open) return null;
      const flat = <FlatLucky open onClose={onClose} />;
      return calm() ? flat : <Safe fallback={flat} loading={<div role="status" aria-label="準備中" className="show-wait" />}><Show onClose={onClose} /></Safe>;
    }
  };
}
