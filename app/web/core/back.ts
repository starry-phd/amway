/**
 * 這次換頁是不是按「返回」回來的：捲到哪裡、首頁推薦的那一排，都要和離開時一樣。
 * 一定要比 wouter 早登記：它一收到 popstate 就會立刻重畫，晚一步就不知道這次是「返回」。關掉視窗也會觸發 popstate，但沒有換頁，不算。
 */
let back = false;
let shown = location.pathname;
addEventListener('popstate', () => { back = location.pathname !== shown; });

export const goingBack = () => back;
/** 新的一頁已經畫好了。 */
export const arrived = () => { back = false; shown = location.pathname; };
