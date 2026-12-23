import { isIos } from '../../install/state';
import { prefs } from './prefs';

/**
 * 震動。Android 用標準功能；iPhone 的瀏覽器沒有開放，改用系統開關被撥動時那一下輕點，
 * 只有手指按下去的當下有效，舊的 iOS 沒有反應也不影響使用。
 */
let lever: HTMLLabelElement | null = null;
function nudge() {
  if (!lever) {
    lever = document.createElement('label');
    lever.ariaHidden = 'true';
    lever.dataset.silent = ''; // 聽按鈕點擊的程式要略過它，不然會自己觸發自己
    lever.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
    const input = document.createElement('input');
    input.type = 'checkbox'; input.tabIndex = -1; input.setAttribute('switch', '');
    lever.append(input);
    lever.addEventListener('click', event => event.stopPropagation());
    document.body.append(lever);
  }
  lever.click();
}

/** 毫秒；陣列是震、停、震、停…… */
export function buzz(pattern: number | number[]) {
  if (!prefs.get().haptics) return;
  if ('vibrate' in navigator) { try { navigator.vibrate(pattern); } catch { /* 有些瀏覽器會擋 */ } } else if (isIos()) nudge();
}
export const canBuzz = () => 'vibrate' in navigator && matchMedia('(pointer: coarse)').matches || isIos();
