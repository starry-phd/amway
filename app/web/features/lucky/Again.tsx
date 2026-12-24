import { formatBatteries } from '../../../shared/battery';

/** 「再召喚」按鈕的字：第一行做什麼、第二行扣幾顆電池。每一款介面都用這個。 */
export function Again({ cost }: { cost: number }) {
  return cost > 0 ? <span className="grid leading-tight">再召喚<small className="whitespace-nowrap text-[.8em] font-semibold tabular-nums opacity-85">-{formatBatteries(cost)} 顆電池</small></span> : <>再召喚一次</>;
}
